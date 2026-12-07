#!/usr/bin/env node
// Offline anti-rot verification gate for StackBlitz starter templates under `examples/stackblitz/`.
//
// Validates:
//   1. Discovery of all required templates (`vanilla`, `vue`, `react`) — non-vacuous (>= 3).
//   2. `package.json` manifest integrity (`name`, `private: true`, `license: "MPL-2.0"`,
//      `type: "module"`, `scripts.dev`, `scripts.build`, `scripts.typecheck`, zero `workspace:*`
//      or `file:` specifiers).
//   3. Semver alignment of every `@nmdevs/trace-kit-*` dependency against `packages/*/package.json`.
//   4. Config validity (`index.html` script entry, `tsconfig.json` with `strict: true`,
//      `vite.config.ts`) and zero `Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy`
//      headers across all template files.
//   5. Resolution of every static `@nmdevs/trace-kit-*` import subpath and named value/type symbol
//      against the workspace package's `exports` map, built ESM module, and `.d.ts` declarations.
//
// Pure/injectable helper `verifyStackblitzTemplates` is exported for unit & negative-fixture
// testing in `packages/core/test/stackblitz-templates-gate.test.ts`.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const THIS_FILE_PATH = fileURLToPath(import.meta.url);
const DEFAULT_REPO_ROOT = path.resolve(THIS_FILE_PATH, "../..");
const DEFAULT_EXPECTED_TEMPLATES = ["vanilla", "vue", "react"];

const FORBIDDEN_HEADER_PATTERNS = [
  { name: "Cross-Origin-Opener-Policy", regex: /cross-origin-opener-policy/i },
  { name: "Cross-Origin-Embedder-Policy", regex: /cross-origin-embedder-policy/i },
];

const DEP_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
const SEMVER_SPEC_RE = /^[\^~]?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;
const IMPORT_STATEMENT_RE =
  /\bimport\s+(type\s+)?\{([^}]*)\}\s+from\s+["'](@nmdevs\/trace-kit-[^"']+)["']/g;
const HTML_MODULE_SCRIPT_RE =
  /<script\b[^>]*\btype=["']module["'][^>]*\bsrc=["']([^"']+)["'][^>]*>/i;
const VUE_SCRIPT_BLOCK_RE = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^\s*\/\/.*$/gm, " ")
    .replace(/([^:])\/\/.*$/gm, "$1 ");
}

function collectFilesRecursive(dirPath, filterFn = () => true) {
  const results = [];
  if (!existsSync(dirPath)) {
    return results;
  }
  const entries = readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === "dist") {
      continue;
    }
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(fullPath, filterFn));
    } else if (entry.isFile() && filterFn(fullPath)) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function loadWorkspacePackages(repoRoot) {
  const packagesDir = path.join(repoRoot, "packages");
  const packageMap = new Map();
  if (!existsSync(packagesDir)) {
    return packageMap;
  }
  const entries = readdirSync(packagesDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const pkgDir = path.join(packagesDir, entry.name);
    const pkgJsonPath = path.join(pkgDir, "package.json");
    if (!existsSync(pkgJsonPath)) continue;
    const manifest = JSON.parse(readFileSync(pkgJsonPath, "utf8"));
    if (isPlainObject(manifest) && isNonEmptyString(manifest.name) && isNonEmptyString(manifest.version)) {
      packageMap.set(manifest.name, {
        name: manifest.name,
        version: manifest.version,
        dir: pkgDir,
        manifest,
      });
    }
  }
  return packageMap;
}

function resolveExportEntry(pkgInfo, subpathKey) {
  const exportsField = pkgInfo.manifest.exports;
  if (!isPlainObject(exportsField)) {
    return null;
  }
  const entry = exportsField[subpathKey];
  if (entry === undefined) {
    return null;
  }
  if (typeof entry === "string") {
    return { esmPath: entry, typesPath: null };
  }
  if (!isPlainObject(entry)) {
    return null;
  }
  const importBranch = entry.import;
  let esmPath = null;
  let typesPath = null;
  if (typeof importBranch === "string") {
    esmPath = importBranch;
  } else if (isPlainObject(importBranch)) {
    if (typeof importBranch.default === "string") {
      esmPath = importBranch.default;
    }
    if (typeof importBranch.types === "string") {
      typesPath = importBranch.types;
    }
  }
  if (typesPath === null && typeof entry.types === "string") {
    typesPath = entry.types;
  }
  if (esmPath === null && typeof entry.default === "string") {
    esmPath = entry.default;
  }
  return { esmPath, typesPath };
}

function collectDtsExportedNames(absDtsPath, visited = new Set()) {
  const names = new Set();
  const normalized = path.resolve(absDtsPath);
  if (visited.has(normalized) || !existsSync(normalized)) {
    return names;
  }
  visited.add(normalized);

  const raw = readFileSync(normalized, "utf8");
  const clean = stripComments(raw);

  // Direct declarations: export [declare] (type|interface|class|function|const|let|var|enum) Name
  const declRe =
    /\bexport\s+(?:declare\s+)?(?:abstract\s+)?(?:const\s+enum|enum|interface|type|class|function|const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;
  let match;
  while ((match = declRe.exec(clean)) !== null) {
    names.add(match[1]);
  }

  // Named export lists: export [type] { A, B as C, type D } [from "..."]
  const listRe = /\bexport\s+(?:type\s+)?\{([^}]*)\}/g;
  while ((match = listRe.exec(clean)) !== null) {
    const items = match[1].split(",");
    for (const rawItem of items) {
      const trimmed = rawItem.trim();
      if (!trimmed) continue;
      const withoutType = trimmed.replace(/^type\s+/, "").trim();
      const aliasParts = withoutType.split(/\s+as\s+/);
      const exportedName = (aliasParts[1] ?? aliasParts[0]).trim();
      if (exportedName) {
        names.add(exportedName);
      }
    }
  }

  // Wildcard re-exports: export * from "./sub.js"
  const starRe = /\bexport\s+\*\s+from\s+["']([^"']+)["']/g;
  while ((match = starRe.exec(clean)) !== null) {
    const relTarget = match[1];
    if (!relTarget.startsWith(".")) continue;
    const baseDir = path.dirname(normalized);
    const candidates = [
      path.resolve(baseDir, relTarget),
      path.resolve(baseDir, relTarget.replace(/\.js$/, ".d.ts")),
      path.resolve(baseDir, `${relTarget}.d.ts`),
      path.resolve(baseDir, relTarget, "index.d.ts"),
    ];
    for (const candidate of candidates) {
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        for (const subName of collectDtsExportedNames(candidate, visited)) {
          names.add(subName);
        }
        break;
      }
    }
  }

  return names;
}

function extractTraceKitImports(filePath, content) {
  const isVue = filePath.endsWith(".vue");
  const scripts = [];
  if (isVue) {
    let match;
    VUE_SCRIPT_BLOCK_RE.lastIndex = 0;
    while ((match = VUE_SCRIPT_BLOCK_RE.exec(content)) !== null) {
      scripts.push(match[1]);
    }
  } else {
    scripts.push(content);
  }

  const parsedImports = [];
  for (const scriptText of scripts) {
    const clean = stripComments(scriptText);
    IMPORT_STATEMENT_RE.lastIndex = 0;
    let match;
    while ((match = IMPORT_STATEMENT_RE.exec(clean)) !== null) {
      const isTypeOnlyImport = Boolean(match[1]);
      const rawSpecifiers = match[2];
      const moduleSpecifier = match[3];
      const symbols = [];
      for (const rawPart of rawSpecifiers.split(",")) {
        const trimmed = rawPart.trim();
        if (!trimmed) continue;
        const inlineType = /^type\s+/.test(trimmed);
        const withoutType = trimmed.replace(/^type\s+/, "").trim();
        const originalName = withoutType.split(/\s+as\s+/)[0].trim();
        if (originalName) {
          symbols.push({
            name: originalName,
            isType: isTypeOnlyImport || inlineType,
          });
        }
      }
      parsedImports.push({ moduleSpecifier, symbols });
    }
  }

  return parsedImports;
}

function splitTraceKitSpecifier(specifier) {
  const parts = specifier.split("/");
  const pkgName = `${parts[0]}/${parts[1]}`;
  const subpathKey = parts.length > 2 ? `./${parts.slice(2).join("/")}` : ".";
  return { pkgName, subpathKey };
}

export async function verifyStackblitzTemplates(options = {}) {
  const repoRoot = path.resolve(options.repoRoot ?? DEFAULT_REPO_ROOT);
  const templatesDir = path.resolve(
    options.templatesDir ?? path.join(repoRoot, "examples", "stackblitz"),
  );
  const expectedTemplates = options.expectedTemplates ?? DEFAULT_EXPECTED_TEMPLATES;

  const violations = [];
  const details = [];
  const workspacePackages = loadWorkspacePackages(repoRoot);
  const esmModuleCache = new Map();
  const dtsNameCache = new Map();

  if (!existsSync(templatesDir) || !statSync(templatesDir).isDirectory()) {
    violations.push(`Templates directory does not exist: ${templatesDir}`);
    return {
      ok: false,
      templateCount: 0,
      verifiedTemplates: [],
      totalVerifiedSymbols: 0,
      details,
      violations,
      summaryLine: `StackBlitz templates gate FAILED: missing directory ${templatesDir}`,
    };
  }

  const discoveredDirs = readdirSync(templatesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  for (const requiredName of expectedTemplates) {
    if (!discoveredDirs.includes(requiredName)) {
      violations.push(`Missing required StackBlitz template directory: "${requiredName}"`);
    }
  }

  if (discoveredDirs.length < expectedTemplates.length) {
    violations.push(
      `Expected at least ${expectedTemplates.length} templates (${expectedTemplates.join(", ")}), discovered ${discoveredDirs.length}`,
    );
  }

  let totalVerifiedSymbols = 0;

  for (const templateName of discoveredDirs) {
    const templateDir = path.join(templatesDir, templateName);
    const templateViolations = [];
    let verifiedImportCount = 0;
    let verifiedSymbolCount = 0;

    // 1. Validate package.json manifest & semver alignment
    const pkgJsonPath = path.join(templateDir, "package.json");
    if (!existsSync(pkgJsonPath)) {
      templateViolations.push(`[${templateName}] Missing package.json`);
    } else {
      let manifest = null;
      try {
        manifest = JSON.parse(readFileSync(pkgJsonPath, "utf8"));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        templateViolations.push(`[${templateName}] Invalid package.json JSON: ${message}`);
      }

      if (manifest !== null && !isPlainObject(manifest)) {
        templateViolations.push(`[${templateName}] package.json must be a JSON object`);
      } else if (manifest !== null) {
        if (!isNonEmptyString(manifest.name)) {
          templateViolations.push(`[${templateName}] package.json missing non-empty "name"`);
        }
        if (manifest.private !== true) {
          templateViolations.push(`[${templateName}] package.json must set "private": true`);
        }
        if (manifest.license !== "MPL-2.0") {
          templateViolations.push(
            `[${templateName}] package.json must declare "license": "MPL-2.0" (got ${JSON.stringify(manifest.license)})`,
          );
        }
        if (manifest.type !== "module") {
          templateViolations.push(
            `[${templateName}] package.json must set "type": "module" (got ${JSON.stringify(manifest.type)})`,
          );
        }
        const scripts = isPlainObject(manifest.scripts) ? manifest.scripts : {};
        for (const reqScript of ["dev", "build", "typecheck"]) {
          if (!isNonEmptyString(scripts[reqScript])) {
            templateViolations.push(
              `[${templateName}] package.json missing non-empty scripts.${reqScript}`,
            );
          }
        }

        for (const depField of DEP_FIELDS) {
          const deps = manifest[depField];
          if (!isPlainObject(deps)) continue;
          for (const [depName, rawRange] of Object.entries(deps)) {
            if (typeof rawRange !== "string") {
              templateViolations.push(
                `[${templateName}] ${depField}.${depName} must be a version string`,
              );
              continue;
            }
            if (rawRange.startsWith("workspace:") || rawRange.startsWith("file:")) {
              templateViolations.push(
                `[${templateName}] Forbidden local/workspace specifier in ${depField}.${depName}: "${rawRange}"`,
              );
              continue;
            }
            if (depName.startsWith("@nmdevs/trace-kit-")) {
              const wsPkg = workspacePackages.get(depName);
              if (!wsPkg) {
                templateViolations.push(
                  `[${templateName}] Unknown workspace package in ${depField}: "${depName}"`,
                );
                continue;
              }
              const semverMatch = SEMVER_SPEC_RE.exec(rawRange.trim());
              if (!semverMatch) {
                templateViolations.push(
                  `[${templateName}] Invalid semver specifier for ${depName}: "${rawRange}" (expected ^${wsPkg.version})`,
                );
              } else if (semverMatch[1] !== wsPkg.version) {
                templateViolations.push(
                  `[${templateName}] Version drift for ${depName}: template specifies "${rawRange}" but workspace packages/ declares "${wsPkg.version}"`,
                );
              }
            }
          }
        }
      }
    }

    // 2. Validate index.html script entry
    const indexHtmlPath = path.join(templateDir, "index.html");
    if (!existsSync(indexHtmlPath)) {
      templateViolations.push(`[${templateName}] Missing index.html`);
    } else {
      const htmlContent = readFileSync(indexHtmlPath, "utf8");
      const scriptMatch = HTML_MODULE_SCRIPT_RE.exec(htmlContent);
      if (!scriptMatch) {
        templateViolations.push(
          `[${templateName}] index.html missing <script type="module" src="..."> entry`,
        );
      } else {
        const scriptSrc = scriptMatch[1].replace(/^\/+/, "");
        const resolvedEntry = path.resolve(templateDir, scriptSrc);
        if (!existsSync(resolvedEntry) || !statSync(resolvedEntry).isFile()) {
          templateViolations.push(
            `[${templateName}] index.html script entry "${scriptMatch[1]}" does not exist on disk`,
          );
        }
      }
    }

    // 3. Validate tsconfig.json (strict: true)
    const tsconfigPath = path.join(templateDir, "tsconfig.json");
    if (!existsSync(tsconfigPath)) {
      templateViolations.push(`[${templateName}] Missing tsconfig.json`);
    } else {
      try {
        const tsconfig = JSON.parse(readFileSync(tsconfigPath, "utf8"));
        if (!isPlainObject(tsconfig) || !isPlainObject(tsconfig.compilerOptions)) {
          templateViolations.push(`[${templateName}] tsconfig.json missing compilerOptions object`);
        } else if (tsconfig.compilerOptions.strict !== true) {
          templateViolations.push(`[${templateName}] tsconfig.json must enable compilerOptions.strict: true`);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        templateViolations.push(`[${templateName}] Invalid tsconfig.json JSON: ${message}`);
      }
    }

    // 4. Validate vite.config.ts exists
    const viteConfigPath = path.join(templateDir, "vite.config.ts");
    if (!existsSync(viteConfigPath)) {
      templateViolations.push(`[${templateName}] Missing vite.config.ts`);
    }

    // 5. Assert zero COOP/COEP headers across all template files
    const allTemplateFiles = collectFilesRecursive(templateDir);
    for (const filePath of allTemplateFiles) {
      const text = readFileSync(filePath, "utf8");
      const relFile = path.relative(templateDir, filePath);
      for (const forbidden of FORBIDDEN_HEADER_PATTERNS) {
        if (forbidden.regex.test(text)) {
          templateViolations.push(
            `[${templateName}] Forbidden ${forbidden.name} header reference found in ${relFile}`,
          );
        }
      }
    }

    // 6. Validate all static @nmdevs/trace-kit-* imports and exported symbols in src/**/*.{ts,tsx,vue}
    const srcFiles = collectFilesRecursive(path.join(templateDir, "src"), (p) =>
      /\.(ts|tsx|vue)$/.test(p),
    );
    if (srcFiles.length === 0) {
      templateViolations.push(`[${templateName}] No source files found under src/`);
    }

    for (const srcFile of srcFiles) {
      const relFile = path.relative(templateDir, srcFile);
      const content = readFileSync(srcFile, "utf8");
      const imports = extractTraceKitImports(srcFile, content);

      for (const imp of imports) {
        verifiedImportCount += 1;
        const { pkgName, subpathKey } = splitTraceKitSpecifier(imp.moduleSpecifier);
        const wsPkg = workspacePackages.get(pkgName);
        if (!wsPkg) {
          templateViolations.push(
            `[${templateName}] ${relFile} imports unknown package "${pkgName}"`,
          );
          continue;
        }
        const resolvedExport = resolveExportEntry(wsPkg, subpathKey);
        if (resolvedExport === null) {
          templateViolations.push(
            `[${templateName}] ${relFile} imports undeclared subpath "${subpathKey}" from "${pkgName}"`,
          );
          continue;
        }

        const valueSymbols = imp.symbols.filter((s) => !s.isType);
        const typeSymbols = imp.symbols.filter((s) => s.isType);

        if (valueSymbols.length > 0) {
          if (!resolvedExport.esmPath) {
            templateViolations.push(
              `[${templateName}] ${relFile}: "${pkgName}" subpath "${subpathKey}" has no ESM export path`,
            );
          } else {
            const absEsmPath = path.resolve(wsPkg.dir, resolvedExport.esmPath);
            if (!existsSync(absEsmPath)) {
              templateViolations.push(
                `[${templateName}] Built ESM artifact missing for ${imp.moduleSpecifier}: ${absEsmPath} (run pnpm run build first)`,
              );
            } else {
              let mod = esmModuleCache.get(absEsmPath);
              if (mod === undefined) {
                mod = await import(pathToFileURL(absEsmPath).href);
                esmModuleCache.set(absEsmPath, mod);
              }
              for (const sym of valueSymbols) {
                if (Object.prototype.hasOwnProperty.call(mod, sym.name)) {
                  verifiedSymbolCount += 1;
                } else {
                  templateViolations.push(
                    `[${templateName}] ${relFile} imports non-existent value symbol "${sym.name}" from "${imp.moduleSpecifier}"`,
                  );
                }
              }
            }
          }
        }

        if (typeSymbols.length > 0) {
          if (!resolvedExport.typesPath) {
            templateViolations.push(
              `[${templateName}] ${relFile}: "${pkgName}" subpath "${subpathKey}" has no types (.d.ts) export path`,
            );
          } else {
            const absDtsPath = path.resolve(wsPkg.dir, resolvedExport.typesPath);
            if (!existsSync(absDtsPath)) {
              templateViolations.push(
                `[${templateName}] Built .d.ts artifact missing for ${imp.moduleSpecifier}: ${absDtsPath} (run pnpm run build first)`,
              );
            } else {
              let exportedTypes = dtsNameCache.get(absDtsPath);
              if (exportedTypes === undefined) {
                exportedTypes = collectDtsExportedNames(absDtsPath);
                dtsNameCache.set(absDtsPath, exportedTypes);
              }
              for (const sym of typeSymbols) {
                if (exportedTypes.has(sym.name)) {
                  verifiedSymbolCount += 1;
                } else {
                  templateViolations.push(
                    `[${templateName}] ${relFile} imports non-existent type symbol "${sym.name}" from "${imp.moduleSpecifier}"`,
                  );
                }
              }
            }
          }
        }
      }
    }

    if (verifiedImportCount === 0) {
      templateViolations.push(
        `[${templateName}] Template contains zero @nmdevs/trace-kit-* imports under src/`,
      );
    }

    totalVerifiedSymbols += verifiedSymbolCount;
    violations.push(...templateViolations);
    details.push({
      template: templateName,
      verifiedImportCount,
      verifiedSymbolCount,
      violations: templateViolations,
    });
  }

  const ok = violations.length === 0;
  const summaryLine = ok
    ? `StackBlitz templates gate PASSED: ${discoveredDirs.length} templates (${discoveredDirs.join(", ")}), ${totalVerifiedSymbols} exported TraceKit symbols verified, 0 COOP/COEP headers.`
    : `StackBlitz templates gate FAILED: ${violations.length} violation(s) across ${discoveredDirs.length} template(s).`;

  return {
    ok,
    templateCount: discoveredDirs.length,
    verifiedTemplates: discoveredDirs,
    totalVerifiedSymbols,
    details,
    violations,
    summaryLine,
  };
}

async function runCli() {
  const report = await verifyStackblitzTemplates();
  if (report.ok) {
    console.log(report.summaryLine);
    for (const detail of report.details) {
      console.log(
        `  - ${detail.template}: ${detail.verifiedImportCount} @nmdevs/trace-kit-* import(s), ${detail.verifiedSymbolCount} symbol(s) verified`,
      );
    }
    process.exit(0);
  } else {
    console.error(report.summaryLine);
    for (const violation of report.violations) {
      console.error(`  - ${violation}`);
    }
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === THIS_FILE_PATH) {
  await runCli();
}
