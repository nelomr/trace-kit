#!/usr/bin/env node
// Packed-tarball exports, tarball hygiene, publint, @arethetypeswrong/core (node16 profile),
// and isolated consumer smoke (ESM, CJS, tsc node16/bundler, zero-DOM SSR) verification gate.
//
// All pure/injectable verification helpers are exported for negative-fixture meta-tests in
// `packages/core/test/package-exports-gate.test.ts`. Direct CLI invocation is guarded at the
// bottom via `fileURLToPath(import.meta.url)`.
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkPackage, createPackageFromTarballData } from "@arethetypeswrong/core";
import {
  problemAffectsEntrypointResolution,
  problemAffectsResolutionKind,
} from "@arethetypeswrong/core/problems";
import { publint } from "publint";
import { formatMessage } from "publint/utils";
import { findWorkspacePackageDirs, parseWorkspaceYaml } from "./verify-catalog-discipline.mjs";
import { checkNoRootExports } from "./verify-no-root-exports.mjs";

const THIS_FILE_PATH = fileURLToPath(import.meta.url);
const DEFAULT_REPO_ROOT = path.resolve(THIS_FILE_PATH, "../..");

const NODE16_PROFILE_RESOLUTION_KINDS = ["node16-esm", "node16-cjs", "bundler"];

const FORBIDDEN_TARBALL_PATTERNS = [
  { pattern: /^package\/src\//, reason: "source file under src/" },
  { pattern: /^package\/test\//, reason: "test file under test/" },
  { pattern: /^package\/bench\//, reason: "benchmark file under bench/" },
  { pattern: /__screenshots__\//, reason: "visual screenshot artifact" },
  { pattern: /^package\/tsconfig.*\.json$/, reason: "TypeScript build configuration" },
  { pattern: /^package\/tsup\.config\./, reason: "tsup build configuration" },
  { pattern: /\.test\.[cm]?[jt]sx?$/, reason: "test file (*.test.*)" },
  { pattern: /lint-violation/, reason: "lint violation fixture" },
];

const PROTOCOL_CHECK_FIELDS = ["dependencies", "peerDependencies", "optionalDependencies"];

const USE_CLIENT_DIRECTIVE_RE = /^["']use client["'];?\r?\n/;

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function expandWorkspaceGlobsForRoot(repoRoot, workspaceYamlText) {
  const { packages } = parseWorkspaceYaml(workspaceYamlText);
  const dirs = [];
  for (const glob of packages) {
    if (!glob.endsWith("/*")) {
      throw new Error(`Unsupported workspace glob shape: ${glob}`);
    }
    const baseDir = glob.slice(0, -2);
    const absBase = path.join(repoRoot, baseDir);
    let entries;
    try {
      entries = readdirSync(absBase, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const relDir = path.join(baseDir, entry.name);
      const pkgJsonPath = path.join(repoRoot, relDir, "package.json");
      try {
        if (statSync(pkgJsonPath).isFile()) {
          dirs.push(relDir);
        }
      } catch {
        // Directory has no package.json; skip.
      }
    }
  }
  return dirs;
}

export function discoverPublishablePackages(repoRoot = DEFAULT_REPO_ROOT) {
  const resolvedRoot = path.resolve(repoRoot);
  const workspaceYamlPath = path.join(resolvedRoot, "pnpm-workspace.yaml");
  const workspaceYamlText = readFileSync(workspaceYamlPath, "utf8");

  const workspaceDirs =
    resolvedRoot === DEFAULT_REPO_ROOT
      ? findWorkspacePackageDirs(workspaceYamlText)
      : expandWorkspaceGlobsForRoot(resolvedRoot, workspaceYamlText);

  const publishable = [];
  for (const dir of workspaceDirs) {
    const absDir = path.join(resolvedRoot, dir);
    const pkgJsonPath = path.join(absDir, "package.json");
    const manifest = JSON.parse(readFileSync(pkgJsonPath, "utf8"));
    if (!isPlainObject(manifest)) {
      throw new Error(`${dir}/package.json must be a JSON object`);
    }
    if (manifest.private === true) {
      continue;
    }
    if (!isNonEmptyString(manifest.name) || !isNonEmptyString(manifest.version)) {
      throw new Error(`${dir}/package.json is non-private but missing valid "name" or "version"`);
    }
    publishable.push({
      dir,
      absDir,
      name: manifest.name,
      version: manifest.version,
      manifest,
    });
  }

  publishable.sort((a, b) => a.name.localeCompare(b.name));

  if (publishable.length === 0) {
    throw new Error(
      `Zero publishable packages discovered in workspace root "${resolvedRoot}" — refusing vacuous pass`,
    );
  }

  return publishable;
}

export function packWorkspacePackage(pkgDir, destDir) {
  mkdirSync(destDir, { recursive: true });
  const before = new Set(readdirSync(destDir));

  execFileSync("pnpm", ["pack", "--pack-destination", destDir], {
    cwd: pkgDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

  const newTgzFiles = readdirSync(destDir).filter(
    (name) => name.endsWith(".tgz") && !before.has(name),
  );
  if (newTgzFiles.length !== 1) {
    throw new Error(
      `Expected pnpm pack in "${pkgDir}" to create exactly 1 .tgz file in "${destDir}", found ${newTgzFiles.length}`,
    );
  }

  const tgzPath = path.join(destDir, newTgzFiles[0]);
  const tarballBuffer = readFileSync(tgzPath);

  const tarListing = execFileSync("tar", ["-tzf", tgzPath], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const entries = tarListing
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^\.\//, ""))
    .filter((line) => line.length > 0 && !line.endsWith("/"));

  const extractedDir = path.join(destDir, "extracted");
  mkdirSync(extractedDir, { recursive: true });
  execFileSync("tar", ["-xzf", tgzPath, "-C", extractedDir], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

  const extractedPackageDir = path.join(extractedDir, "package");
  const packedManifestPath = path.join(extractedPackageDir, "package.json");
  if (!existsSync(packedManifestPath)) {
    throw new Error(`Packed tarball "${tgzPath}" does not contain package/package.json`);
  }
  const packedManifest = JSON.parse(readFileSync(packedManifestPath, "utf8"));

  return {
    tgzPath,
    tarballBuffer,
    entries,
    extractedDir,
    extractedPackageDir,
    packedManifest,
  };
}

export function auditTarballEntries(pkgName, entries) {
  const violations = [];
  const normalized = entries.map((entry) => entry.replace(/^\.\//, ""));
  const entrySet = new Set(normalized);

  if (!entrySet.has("package/package.json")) {
    violations.push(`${pkgName}: tarball missing required entry "package/package.json"`);
  }
  if (!entrySet.has("package/LICENSE")) {
    violations.push(`${pkgName}: tarball missing required entry "package/LICENSE"`);
  }
  const hasDistFile = normalized.some(
    (entry) => entry.startsWith("package/dist/") && !entry.endsWith("/"),
  );
  if (!hasDistFile) {
    violations.push(`${pkgName}: tarball contains no built files under "package/dist/"`);
  }
  if (pkgName === "@nmdevs/trace-kit-renderers") {
    if (!entrySet.has("package/dist/font/LICENSE-Inter.txt")) {
      violations.push(
        `${pkgName}: tarball missing required SIL OFL 1.1 license file "package/dist/font/LICENSE-Inter.txt"`,
      );
    }
  }

  for (const entry of normalized) {
    for (const { pattern, reason } of FORBIDDEN_TARBALL_PATTERNS) {
      if (pattern.test(entry)) {
        violations.push(`${pkgName}: tarball leaks forbidden ${reason}: "${entry}"`);
        break;
      }
    }
  }

  return violations;
}

export function auditWorkspaceRootAndChangeset(repoRoot = DEFAULT_REPO_ROOT) {
  const violations = [];
  const resolvedRoot = path.resolve(repoRoot);

  const rootPkgPath = path.join(resolvedRoot, "package.json");
  try {
    const rootPkg = JSON.parse(readFileSync(rootPkgPath, "utf8"));
    if (!isPlainObject(rootPkg)) {
      violations.push("root package.json must be a JSON object");
    } else {
      violations.push(...checkNoRootExports(rootPkg));
    }
  } catch (err) {
    violations.push(
      `Failed to read root package.json at "${rootPkgPath}": ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const changesetConfigPath = path.join(resolvedRoot, ".changeset", "config.json");
  try {
    const changesetConfig = JSON.parse(readFileSync(changesetConfigPath, "utf8"));
    if (!isPlainObject(changesetConfig) || changesetConfig.access !== "public") {
      const actual = isPlainObject(changesetConfig)
        ? JSON.stringify(changesetConfig.access)
        : typeof changesetConfig;
      violations.push(
        `.changeset/config.json: "access" must be "public" for scoped @nmdevs/trace-kit-* publishing (found ${actual})`,
      );
    }
  } catch (err) {
    violations.push(
      `Failed to read .changeset/config.json at "${changesetConfigPath}": ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  return violations;
}

export function verifyUseClientDirective(fileLabel, sourceText) {
  if (!USE_CLIENT_DIRECTIVE_RE.test(sourceText)) {
    return [
      `${fileLabel}: missing leading byte-0 "use client" directive (must appear at byte 0 before any import, require, or "use strict")`,
    ];
  }
  return [];
}

function resolveInsidePackage(extractedPackageDir, relTarget) {
  const resolvedBase = path.resolve(extractedPackageDir);
  const resolvedTarget = path.resolve(resolvedBase, relTarget);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

function hasNode24OrHigherEngineConstraint(nodeRange) {
  const matches = nodeRange.match(/\d+/g);
  if (!matches) return false;
  return matches.some((token) => Number.parseInt(token, 10) >= 24);
}

function auditConditionalBranch(pkgName, subpath, branchName, branch, expectedExts, extractedPackageDir) {
  const violations = [];
  if (!isPlainObject(branch)) {
    violations.push(
      `${pkgName} exports["${subpath}"].${branchName}: must be a nested object { types, default } (flat exports are forbidden)`,
    );
    return violations;
  }

  const keys = Object.keys(branch);
  if (keys.length !== 2 || keys[0] !== "types" || keys[1] !== "default") {
    violations.push(
      `${pkgName} exports["${subpath}"].${branchName}: keys must be ordered exactly ["types", "default"] (found ${JSON.stringify(keys)})`,
    );
  }

  const typesTarget = branch.types;
  const defaultTarget = branch.default;

  if (!isNonEmptyString(typesTarget) || !typesTarget.startsWith("./dist/") || !typesTarget.endsWith(expectedExts.types)) {
    violations.push(
      `${pkgName} exports["${subpath}"].${branchName}.types: must start with "./dist/" and end with "${expectedExts.types}" (found ${JSON.stringify(typesTarget)})`,
    );
  } else {
    const absTypes = resolveInsidePackage(extractedPackageDir, typesTarget);
    if (!absTypes || !existsSync(absTypes)) {
      violations.push(
        `${pkgName} exports["${subpath}"].${branchName}.types: target "${typesTarget}" does not exist in packed tarball`,
      );
    }
    if (expectedExts.requireDeclarationMap) {
      const mapTarget = typesTarget.replace(/\.d\.ts$/, ".d.ts.map");
      const absMap = resolveInsidePackage(extractedPackageDir, mapTarget);
      if (!absMap || !existsSync(absMap)) {
        violations.push(
          `${pkgName} exports["${subpath}"].${branchName}.types: missing declaration map "${mapTarget}" in packed tarball`,
        );
      }
    }
  }

  if (!isNonEmptyString(defaultTarget) || !defaultTarget.startsWith("./dist/") || !defaultTarget.endsWith(expectedExts.default)) {
    violations.push(
      `${pkgName} exports["${subpath}"].${branchName}.default: must start with "./dist/" and end with "${expectedExts.default}" (found ${JSON.stringify(defaultTarget)})`,
    );
  } else {
    const absDefault = resolveInsidePackage(extractedPackageDir, defaultTarget);
    if (!absDefault || !existsSync(absDefault)) {
      violations.push(
        `${pkgName} exports["${subpath}"].${branchName}.default: target "${defaultTarget}" does not exist in packed tarball`,
      );
    }
  }

  return violations;
}

export function auditPackageManifest(pkgName, packedManifest, extractedPackageDir) {
  const violations = [];

  if (packedManifest.type !== "module") {
    violations.push(`${pkgName}: manifest must declare "type": "module"`);
  }
  if (packedManifest.sideEffects !== false) {
    violations.push(`${pkgName}: manifest must declare "sideEffects": false`);
  }
  if (!isPlainObject(packedManifest.publishConfig) || packedManifest.publishConfig.access !== "public") {
    violations.push(`${pkgName}: manifest must declare "publishConfig": { "access": "public" }`);
  }
  if (packedManifest.license !== "MPL-2.0") {
    violations.push(`${pkgName}: manifest must declare "license": "MPL-2.0"`);
  }

  const authorValid =
    isNonEmptyString(packedManifest.author) ||
    (isPlainObject(packedManifest.author) && isNonEmptyString(packedManifest.author.name));
  if (!authorValid) {
    violations.push(`${pkgName}: manifest missing valid "author"`);
  }

  if (
    !isPlainObject(packedManifest.repository) ||
    !isNonEmptyString(packedManifest.repository.type) ||
    !isNonEmptyString(packedManifest.repository.url) ||
    !isNonEmptyString(packedManifest.repository.directory)
  ) {
    violations.push(
      `${pkgName}: manifest must declare "repository" with non-empty "type", "url", and "directory"`,
    );
  }

  if (!isNonEmptyString(packedManifest.homepage)) {
    violations.push(`${pkgName}: manifest missing valid "homepage"`);
  }

  const bugsValid =
    isNonEmptyString(packedManifest.bugs) ||
    (isPlainObject(packedManifest.bugs) && isNonEmptyString(packedManifest.bugs.url));
  if (!bugsValid) {
    violations.push(`${pkgName}: manifest missing valid "bugs"`);
  }

  if (
    !Array.isArray(packedManifest.keywords) ||
    packedManifest.keywords.length === 0 ||
    !packedManifest.keywords.every((kw) => isNonEmptyString(kw))
  ) {
    violations.push(`${pkgName}: manifest must declare a non-empty "keywords" string array`);
  }

  if (
    !Array.isArray(packedManifest.files) ||
    !packedManifest.files.includes("dist") ||
    !packedManifest.files.includes("LICENSE")
  ) {
    violations.push(`${pkgName}: manifest "files" whitelist must include "dist" and "LICENSE"`);
  }

  for (const field of ["main", "module", "types"]) {
    const val = packedManifest[field];
    if (!isNonEmptyString(val)) {
      violations.push(`${pkgName}: manifest missing top-level legacy fallback "${field}"`);
    } else {
      const absTarget = resolveInsidePackage(extractedPackageDir, val);
      if (!absTarget || !existsSync(absTarget)) {
        violations.push(`${pkgName}: manifest "${field}" target "${val}" does not exist in packed tarball`);
      }
    }
  }

  if (isPlainObject(packedManifest.engines) && isNonEmptyString(packedManifest.engines.node)) {
    if (hasNode24OrHigherEngineConstraint(packedManifest.engines.node)) {
      violations.push(
        `${pkgName}: published package must not declare engines.node >= 24 (found ${JSON.stringify(packedManifest.engines.node)})`,
      );
    }
  }

  for (const depField of PROTOCOL_CHECK_FIELDS) {
    const depMap = packedManifest[depField];
    if (!isPlainObject(depMap)) continue;
    for (const [depName, specifier] of Object.entries(depMap)) {
      if (
        typeof specifier === "string" &&
        (specifier.startsWith("workspace:") || specifier.startsWith("catalog:"))
      ) {
        violations.push(
          `${pkgName}: packed "${depField}"."${depName}" contains unresolved protocol specifier ${JSON.stringify(specifier)}`,
        );
      }
    }
  }

  if (!isPlainObject(packedManifest.exports) || Object.keys(packedManifest.exports).length === 0) {
    violations.push(`${pkgName}: manifest must declare a non-empty "exports" object`);
  } else {
    for (const [subpath, entry] of Object.entries(packedManifest.exports)) {
      if (!isPlainObject(entry)) {
        violations.push(
          `${pkgName} exports["${subpath}"]: must be an object with nested import: { types, default } and require: { types, default } conditions`,
        );
        continue;
      }
      if (
        typeof entry.types === "string" ||
        typeof entry.import === "string" ||
        typeof entry.require === "string"
      ) {
        violations.push(
          `${pkgName} exports["${subpath}"]: flat exports shape is forbidden — nested import: { types, default } and require: { types, default } conditions are required`,
        );
      }
      violations.push(
        ...auditConditionalBranch(
          pkgName,
          subpath,
          "import",
          entry.import,
          { types: ".d.ts", default: ".js", requireDeclarationMap: true },
          extractedPackageDir,
        ),
      );
      violations.push(
        ...auditConditionalBranch(
          pkgName,
          subpath,
          "require",
          entry.require,
          { types: ".d.cts", default: ".cjs", requireDeclarationMap: false },
          extractedPackageDir,
        ),
      );
    }
  }

  if (pkgName === "@nmdevs/trace-kit-react") {
    for (const relBundle of ["dist/index.js", "dist/index.cjs"]) {
      const absBundle = path.join(extractedPackageDir, relBundle);
      if (!existsSync(absBundle)) {
        violations.push(`${pkgName}: missing expected React bundle "${relBundle}"`);
      } else {
        const text = readFileSync(absBundle, "utf8");
        violations.push(...verifyUseClientDirective(`${pkgName}/${relBundle}`, text));
      }
    }
  }

  return violations;
}

export async function runPublintOnTarball(extractedPkgDir, pkgName) {
  // Run publint in strict mode against the extracted tarball package directory (`pack: false`
  // because the directory IS the unpacked `.tgz` artifact). `level: "warning"` with `strict: true`
  // elevates all warnings to errors and enforces 0 errors + 0 warnings while ignoring optional
  // suggestions (such as `USE_ENGINES_NODE`, since published packages intentionally omit
  // `engines.node >= 24`).
  const result = await publint({
    pkgDir: extractedPkgDir,
    pack: false,
    strict: true,
    level: "warning",
  });

  const violations = result.messages.map((message) => {
    const formatted = formatMessage(message, result.pkg) ?? message.code;
    return `${pkgName} [publint/${message.type}/${message.code}]: ${formatted}`;
  });

  return {
    ok: violations.length === 0,
    pkgName,
    issueCount: violations.length,
    violations,
  };
}

function describeAttwProblem(pkgName, problem, affectedLocations) {
  const details = [];
  if ("typesFileName" in problem && typeof problem.typesFileName === "string") {
    details.push(`types=${problem.typesFileName}`);
  }
  if ("implementationFileName" in problem && typeof problem.implementationFileName === "string") {
    details.push(`impl=${problem.implementationFileName}`);
  }
  if ("fileName" in problem && typeof problem.fileName === "string") {
    details.push(`file=${problem.fileName}`);
  }
  if ("moduleSpecifier" in problem && typeof problem.moduleSpecifier === "string") {
    details.push(`specifier=${problem.moduleSpecifier}`);
  }
  const detailSuffix = details.length > 0 ? ` (${details.join(", ")})` : "";
  return `${pkgName} [attw/${problem.kind}] at ${affectedLocations.join(", ")}${detailSuffix}`;
}

export async function runAttwOnTarball(tgzBuffer, pkgName, expectedEntrypointCount) {
  const data = tgzBuffer instanceof Uint8Array ? tgzBuffer : new Uint8Array(tgzBuffer);
  const pkg = createPackageFromTarballData(data);
  const analysis = await checkPackage(pkg);

  if (analysis.types === false) {
    return {
      ok: false,
      pkgName,
      entrypointCount: 0,
      problemCount: 1,
      violations: [`${pkgName} [attw]: package reported as untyped (types: false)`],
    };
  }

  const entrypointNames = Object.keys(analysis.entrypoints);
  const violations = [];

  if (entrypointNames.length !== expectedEntrypointCount) {
    violations.push(
      `${pkgName} [attw]: expected ${expectedEntrypointCount} analyzed entrypoints, got ${entrypointNames.length} (${JSON.stringify(entrypointNames)})`,
    );
  }

  let problemCount = 0;
  for (const problem of analysis.problems) {
    const affectsNode16Profile = NODE16_PROFILE_RESOLUTION_KINDS.some((kind) =>
      problemAffectsResolutionKind(problem, kind, analysis),
    );
    if (!affectsNode16Profile) {
      continue;
    }

    problemCount += 1;
    const affectedLocations = [];
    for (const entrypoint of entrypointNames) {
      for (const kind of NODE16_PROFILE_RESOLUTION_KINDS) {
        if (problemAffectsEntrypointResolution(problem, entrypoint, kind, analysis)) {
          affectedLocations.push(`${entrypoint}[${kind}]`);
        }
      }
    }
    violations.push(
      describeAttwProblem(
        pkgName,
        problem,
        affectedLocations.length > 0 ? affectedLocations : ["unknown"],
      ),
    );
  }

  return {
    ok: violations.length === 0,
    pkgName,
    entrypointCount: entrypointNames.length,
    problemCount,
    violations,
  };
}

function findFirstExistingPath(candidates) {
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return realpathSync(candidate);
    }
  }
  throw new Error(`Unable to locate required workspace dependency in any of: ${candidates.join(", ")}`);
}

function linkPeerDependencies(repoRoot, consumerNodeModules) {
  const peerSpecs = [
    {
      targetName: "vue",
      candidates: [
        path.join(repoRoot, "packages/vue/node_modules/vue"),
        path.join(repoRoot, "node_modules/vue"),
      ],
    },
    {
      targetName: "react",
      candidates: [
        path.join(repoRoot, "packages/react/node_modules/react"),
        path.join(repoRoot, "node_modules/react"),
      ],
    },
    {
      targetName: "react-dom",
      candidates: [
        path.join(repoRoot, "packages/react/node_modules/react-dom"),
        path.join(repoRoot, "node_modules/react-dom"),
      ],
    },
    {
      targetName: "@types/react",
      candidates: [
        path.join(repoRoot, "packages/react/node_modules/@types/react"),
        path.join(repoRoot, "node_modules/@types/react"),
      ],
    },
    {
      targetName: "@types/react-dom",
      candidates: [
        path.join(repoRoot, "packages/react/node_modules/@types/react-dom"),
        path.join(repoRoot, "node_modules/@types/react-dom"),
      ],
    },
    {
      targetName: "@types/node",
      candidates: [
        path.join(repoRoot, "packages/core/node_modules/@types/node"),
        path.join(repoRoot, "packages/react/node_modules/@types/node"),
        path.join(repoRoot, "node_modules/@types/node"),
      ],
    },
  ];

  for (const spec of peerSpecs) {
    const realTarget = findFirstExistingPath(spec.candidates);
    const linkPath = path.join(consumerNodeModules, spec.targetName);
    mkdirSync(path.dirname(linkPath), { recursive: true });
    symlinkSync(realTarget, linkPath, "dir");
  }
}

function buildSmokeEsmScript(expectedRootDir) {
  return `import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

assert.equal(typeof window, "undefined", "window must be undefined in zero-DOM SSR smoke");
assert.equal(typeof document, "undefined", "document must be undefined in zero-DOM SSR smoke");
assert.equal(typeof OffscreenCanvas, "undefined", "OffscreenCanvas must be undefined in zero-DOM SSR smoke");
assert.equal(typeof ResizeObserver, "undefined", "ResizeObserver must be undefined in zero-DOM SSR smoke");

const expectedPrefix = ${JSON.stringify(expectedRootDir + path.sep)};
const specs = [
  ["@nmdevs/trace-kit-core", ["lttb", "minMaxEnvelope", "createSpectrumDataPayload", "commitPayloadRevision"]],
  ["@nmdevs/trace-kit-core/worker", ["handleDecimationMessage"]],
  ["@nmdevs/trace-kit-core/node", ["adaptNodeWorker"]],
  ["@nmdevs/trace-kit-renderers", ["Canvas2DRenderer"]],
  ["@nmdevs/trace-kit-renderers/font", ["TRACEKIT_INTER_EMBEDDED_FONT"]],
  ["@nmdevs/trace-kit-renderers/svg", ["exportToSvg"]],
  ["@nmdevs/trace-kit-renderers/webgl2", ["WebGL2FigureRenderer"]],
  ["@nmdevs/trace-kit-renderers/controller", ["createSpectrumEngineController"]],
  ["@nmdevs/trace-kit-renderers/fixtures", ["SCENARIO_FIXTURES"]],
  [
    "@nmdevs/trace-kit-renderers/wafer",
    [
      "Canvas2DWaferRenderer",
      "WebGL2WaferRenderer",
      "createWaferMapController",
      "DEFAULT_WAFER_STYLE",
      "DEFAULT_WAFER_HYSTERESIS",
    ],
  ],
  [
    "@nmdevs/trace-kit-renderers/heatmap",
    [
      "Canvas2DHeatmapRenderer",
      "WebGL2HeatmapRenderer",
      "createHeatmapController",
      "DEFAULT_HEATMAP_STYLE",
      "DEFAULT_HEATMAP_HYSTERESIS",
    ],
  ],
  ["@nmdevs/trace-kit-vue", ["TraceSpectrumViewer", "useSpectrumEngine", "snapshotDomain"]],
  ["@nmdevs/trace-kit-react", ["TraceSpectrumViewer", "useSpectrumEngine", "snapshotDomain"]],
];

const loaded = new Map();
for (const [specifier, requiredExports] of specs) {
  const resolvedUrl = import.meta.resolve(specifier);
  const resolvedPath = fileURLToPath(resolvedUrl);
  assert.ok(
    resolvedPath.startsWith(expectedPrefix),
    \`ESM \${specifier} resolved outside isolated tarball directory: \${resolvedPath}\`,
  );
  const mod = await import(specifier);
  for (const symbol of requiredExports) {
    assert.ok(symbol in mod && mod[symbol] !== undefined, \`ESM \${specifier} missing export \${symbol}\`);
  }
  loaded.set(specifier, mod);
}

const { createSpectrumDataPayload, commitPayloadRevision } = loaded.get("@nmdevs/trace-kit-core");
const payload = createSpectrumDataPayload({ capacity: 16, xOrigin: 1550, xUnit: "nm", yUnit: "dBm" });
for (let i = 0; i < 16; i += 1) {
  payload.x[i] = i * 0.1;
  payload.y[i] = -40;
}
commitPayloadRevision(payload, 16);

const { createSSRApp, h } = await import("vue");
const { renderToString: vueRenderToString } = await import("vue/server-renderer");
const { TraceSpectrumViewer: VueViewer } = loaded.get("@nmdevs/trace-kit-vue");
const vueHtml = await vueRenderToString(
  createSSRApp({
    render() {
      return h(VueViewer, { data: payload });
    },
  }),
);
assert.ok(vueHtml.includes("<div"), "Vue ESM SSR output must contain <div");
assert.ok(vueHtml.includes("data-trace-kit-viewer"), "Vue ESM SSR output must contain data-trace-kit-viewer");
assert.ok(vueHtml.includes("data-trace-kit-surface"), "Vue ESM SSR output must contain data-trace-kit-surface");
assert.ok(vueHtml.includes('aria-hidden="true"'), 'Vue ESM SSR output must contain aria-hidden="true"');
assert.ok(!vueHtml.includes("<canvas"), "Vue ESM SSR output must not contain <canvas");

const { createElement } = await import("react");
const { renderToString: reactRenderToString } = await import("react-dom/server");
const { TraceSpectrumViewer: ReactViewer } = loaded.get("@nmdevs/trace-kit-react");
const reactHtml = reactRenderToString(createElement(ReactViewer, { data: payload }));
assert.ok(reactHtml.includes("<div"), "React ESM SSR output must contain <div");
assert.ok(reactHtml.includes("data-trace-kit-viewer"), "React ESM SSR output must contain data-trace-kit-viewer");
assert.ok(reactHtml.includes("data-trace-kit-surface"), "React ESM SSR output must contain data-trace-kit-surface");
assert.ok(reactHtml.includes('aria-hidden="true"'), 'React ESM SSR output must contain aria-hidden="true"');
assert.ok(!reactHtml.includes("<canvas"), "React ESM SSR output must not contain <canvas");
`;
}

function buildSmokeCjsScript(expectedRootDir) {
  return `"use strict";
const assert = require("node:assert/strict");

assert.equal(typeof window, "undefined", "window must be undefined in zero-DOM CJS SSR smoke");
assert.equal(typeof document, "undefined", "document must be undefined in zero-DOM CJS SSR smoke");
assert.equal(typeof OffscreenCanvas, "undefined", "OffscreenCanvas must be undefined in zero-DOM CJS SSR smoke");
assert.equal(typeof ResizeObserver, "undefined", "ResizeObserver must be undefined in zero-DOM CJS SSR smoke");

const expectedPrefix = ${JSON.stringify(expectedRootDir + path.sep)};
const specs = [
  ["@nmdevs/trace-kit-core", ["lttb", "minMaxEnvelope", "createSpectrumDataPayload", "commitPayloadRevision"]],
  ["@nmdevs/trace-kit-core/worker", ["handleDecimationMessage"]],
  ["@nmdevs/trace-kit-core/node", ["adaptNodeWorker"]],
  ["@nmdevs/trace-kit-renderers", ["Canvas2DRenderer"]],
  ["@nmdevs/trace-kit-renderers/font", ["TRACEKIT_INTER_EMBEDDED_FONT"]],
  ["@nmdevs/trace-kit-renderers/svg", ["exportToSvg"]],
  ["@nmdevs/trace-kit-renderers/webgl2", ["WebGL2FigureRenderer"]],
  ["@nmdevs/trace-kit-renderers/controller", ["createSpectrumEngineController"]],
  ["@nmdevs/trace-kit-renderers/fixtures", ["SCENARIO_FIXTURES"]],
  [
    "@nmdevs/trace-kit-renderers/wafer",
    [
      "Canvas2DWaferRenderer",
      "WebGL2WaferRenderer",
      "createWaferMapController",
      "DEFAULT_WAFER_STYLE",
      "DEFAULT_WAFER_HYSTERESIS",
    ],
  ],
  [
    "@nmdevs/trace-kit-renderers/heatmap",
    [
      "Canvas2DHeatmapRenderer",
      "WebGL2HeatmapRenderer",
      "createHeatmapController",
      "DEFAULT_HEATMAP_STYLE",
      "DEFAULT_HEATMAP_HYSTERESIS",
    ],
  ],
  ["@nmdevs/trace-kit-vue", ["TraceSpectrumViewer", "useSpectrumEngine", "snapshotDomain"]],
  ["@nmdevs/trace-kit-react", ["TraceSpectrumViewer", "useSpectrumEngine", "snapshotDomain"]],
];

const loaded = new Map();
for (const [specifier, requiredExports] of specs) {
  const resolvedPath = require.resolve(specifier);
  assert.ok(
    resolvedPath.startsWith(expectedPrefix),
    \`CJS \${specifier} resolved outside isolated tarball directory: \${resolvedPath}\`,
  );
  const mod = require(specifier);
  for (const symbol of requiredExports) {
    assert.ok(symbol in mod && mod[symbol] !== undefined, \`CJS \${specifier} missing export \${symbol}\`);
  }
  loaded.set(specifier, mod);
}

async function runSsr() {
  const { createSpectrumDataPayload, commitPayloadRevision } = loaded.get("@nmdevs/trace-kit-core");
  const payload = createSpectrumDataPayload({ capacity: 16, xOrigin: 1550, xUnit: "nm", yUnit: "dBm" });
  for (let i = 0; i < 16; i += 1) {
    payload.x[i] = i * 0.1;
    payload.y[i] = -40;
  }
  commitPayloadRevision(payload, 16);

  const { createSSRApp, h } = require("vue");
  const { renderToString: vueRenderToString } = require("vue/server-renderer");
  const { TraceSpectrumViewer: VueViewer } = loaded.get("@nmdevs/trace-kit-vue");
  const vueHtml = await vueRenderToString(
    createSSRApp({
      render() {
        return h(VueViewer, { data: payload });
      },
    }),
  );
  assert.ok(vueHtml.includes("<div"), "Vue CJS SSR output must contain <div");
  assert.ok(vueHtml.includes("data-trace-kit-viewer"), "Vue CJS SSR output must contain data-trace-kit-viewer");
  assert.ok(vueHtml.includes("data-trace-kit-surface"), "Vue CJS SSR output must contain data-trace-kit-surface");
  assert.ok(vueHtml.includes('aria-hidden="true"'), 'Vue CJS SSR output must contain aria-hidden="true"');
  assert.ok(!vueHtml.includes("<canvas"), "Vue CJS SSR output must not contain <canvas");

  const { createElement } = require("react");
  const { renderToString: reactRenderToString } = require("react-dom/server");
  const { TraceSpectrumViewer: ReactViewer } = loaded.get("@nmdevs/trace-kit-react");
  const reactHtml = reactRenderToString(createElement(ReactViewer, { data: payload }));
  assert.ok(reactHtml.includes("<div"), "React CJS SSR output must contain <div");
  assert.ok(reactHtml.includes("data-trace-kit-viewer"), "React CJS SSR output must contain data-trace-kit-viewer");
  assert.ok(reactHtml.includes("data-trace-kit-surface"), "React CJS SSR output must contain data-trace-kit-surface");
  assert.ok(reactHtml.includes('aria-hidden="true"'), 'React CJS SSR output must contain aria-hidden="true"');
  assert.ok(!reactHtml.includes("<canvas"), "React CJS SSR output must not contain <canvas");
}

runSsr().catch((err) => {
  console.error(err);
  process.exit(1);
});
`;
}

function buildAllEntrypointsTsFixture() {
  return `import {
  lttb,
  minMaxEnvelope,
  createSpectrumDataPayload,
  commitPayloadRevision,
  createColorScaleLut,
  fillColorScaleLut,
  createWaferGeometry,
  generateWaferGridPayload,
  allocateMatrixBuffer,
  createMatrixDataPayload,
  commitMatrixRevision,
  computeMatrixStats,
  createMatrixStats,
  type SpectrumDataPayload,
  type ColorScalePresetId,
  type WaferMapPayload,
  type MatrixDataPayload,
} from "@nmdevs/trace-kit-core";
import { handleDecimationMessage } from "@nmdevs/trace-kit-core/worker";
import { adaptNodeWorker } from "@nmdevs/trace-kit-core/node";
import { Canvas2DRenderer } from "@nmdevs/trace-kit-renderers";
import { TRACEKIT_INTER_EMBEDDED_FONT } from "@nmdevs/trace-kit-renderers/font";
import { exportToSvg } from "@nmdevs/trace-kit-renderers/svg";
import { WebGL2FigureRenderer } from "@nmdevs/trace-kit-renderers/webgl2";
import { createSpectrumEngineController } from "@nmdevs/trace-kit-renderers/controller";
import { SCENARIO_FIXTURES } from "@nmdevs/trace-kit-renderers/fixtures";
import {
  Canvas2DWaferRenderer,
  WebGL2WaferRenderer,
  createWaferMapController,
  DEFAULT_WAFER_STYLE,
  DEFAULT_WAFER_HYSTERESIS,
  type WaferMapController,
  type WaferMapControllerOptions,
} from "@nmdevs/trace-kit-renderers/wafer";
import {
  Canvas2DHeatmapRenderer,
  WebGL2HeatmapRenderer,
  createHeatmapController,
  DEFAULT_HEATMAP_STYLE,
  DEFAULT_HEATMAP_HYSTERESIS,
  type HeatmapController,
  type HeatmapControllerOptions,
} from "@nmdevs/trace-kit-renderers/heatmap";
import {
  TraceSpectrumViewer as VueViewer,
  useSpectrumEngine as useVueEngine,
  snapshotDomain as vueSnapshotDomain,
} from "@nmdevs/trace-kit-vue";
import {
  TraceSpectrumViewer as ReactViewer,
  useSpectrumEngine as useReactEngine,
  snapshotDomain as reactSnapshotDomain,
} from "@nmdevs/trace-kit-react";

export const payload: SpectrumDataPayload = createSpectrumDataPayload({
  capacity: 8,
  xOrigin: 0,
  xUnit: "nm",
  yUnit: "dBm",
});
commitPayloadRevision(payload, 8);

const presetId: ColorScalePresetId = "viridis";
export const lut = fillColorScaleLut(presetId, createColorScaleLut());
export const waferPayload: WaferMapPayload = generateWaferGridPayload(
  createWaferGeometry({ diameterMm: 200, dieWidthMm: 10, dieHeightMm: 10 }),
);
export const matrixPayload: MatrixDataPayload = createMatrixDataPayload({
  rows: 4,
  cols: 4,
  values: allocateMatrixBuffer(16),
});
commitMatrixRevision(matrixPayload);
export const matrixStats = computeMatrixStats(matrixPayload, createMatrixStats());
export type WaferControllerPair = readonly [WaferMapController, WaferMapControllerOptions];
export type HeatmapControllerPair = readonly [HeatmapController, HeatmapControllerOptions];

export const symbols = [
  lttb,
  minMaxEnvelope,
  handleDecimationMessage,
  adaptNodeWorker,
  Canvas2DRenderer,
  TRACEKIT_INTER_EMBEDDED_FONT,
  exportToSvg,
  WebGL2FigureRenderer,
  createSpectrumEngineController,
  SCENARIO_FIXTURES,
  Canvas2DWaferRenderer,
  WebGL2WaferRenderer,
  createWaferMapController,
  DEFAULT_WAFER_STYLE,
  DEFAULT_WAFER_HYSTERESIS,
  Canvas2DHeatmapRenderer,
  WebGL2HeatmapRenderer,
  createHeatmapController,
  DEFAULT_HEATMAP_STYLE,
  DEFAULT_HEATMAP_HYSTERESIS,
  VueViewer,
  useVueEngine,
  vueSnapshotDomain,
  ReactViewer,
  useReactEngine,
  reactSnapshotDomain,
] as const;
`;
}

function buildCoreNoNodeTypesFixture() {
  return `import {
  lttb,
  minMaxEnvelope,
  createSpectrumDataPayload,
  commitPayloadRevision,
  createColorScaleLut,
  fillColorScaleLut,
  createWaferGeometry,
  generateWaferGridPayload,
  allocateMatrixBuffer,
  createMatrixDataPayload,
  commitMatrixRevision,
  computeMatrixStats,
  createMatrixStats,
  type SpectrumDataPayload,
  type WaferMapPayload,
  type MatrixDataPayload,
} from "@nmdevs/trace-kit-core";
import { handleDecimationMessage } from "@nmdevs/trace-kit-core/worker";

export const corePayload: SpectrumDataPayload = createSpectrumDataPayload({
  capacity: 8,
  xOrigin: 0,
  xUnit: "nm",
  yUnit: "dBm",
});
commitPayloadRevision(corePayload, 8);

export const coreLut = fillColorScaleLut("viridis", createColorScaleLut());
export const coreWaferPayload: WaferMapPayload = generateWaferGridPayload(
  createWaferGeometry({ diameterMm: 200, dieWidthMm: 10, dieHeightMm: 10 }),
);
export const coreMatrixPayload: MatrixDataPayload = createMatrixDataPayload({
  rows: 4,
  cols: 4,
  values: allocateMatrixBuffer(16),
});
commitMatrixRevision(coreMatrixPayload);
export const coreMatrixStats = computeMatrixStats(coreMatrixPayload, createMatrixStats());

export const coreSymbols = [lttb, minMaxEnvelope, handleDecimationMessage] as const;
`;
}

function formatSubprocessError(label, err) {
  if (err && typeof err === "object") {
    const stdout = "stdout" in err && typeof err.stdout === "string" ? err.stdout.trim() : "";
    const stderr = "stderr" in err && typeof err.stderr === "string" ? err.stderr.trim() : "";
    const detail = [stdout, stderr].filter((part) => part.length > 0).join("\n");
    if (detail.length > 0) {
      return `${label} failed:\n${detail}`;
    }
  }
  return `${label} failed: ${err instanceof Error ? err.message : String(err)}`;
}

export function runIsolatedConsumerSmoke(repoRoot, extractedTarballs) {
  const resolvedRepoRoot = path.resolve(repoRoot);
  const tmpDir = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trace-kit-consumer-smoke-")));

  if (
    tmpDir === resolvedRepoRoot ||
    tmpDir.startsWith(resolvedRepoRoot + path.sep)
  ) {
    rmSync(tmpDir, { recursive: true, force: true });
    throw new Error(`Isolated consumer temp dir "${tmpDir}" must be outside repoRoot "${resolvedRepoRoot}"`);
  }

  const violations = [];
  const checks = {
    esm: false,
    cjs: false,
    tscNode16: false,
    tscBundler: false,
    coreNoNodeTypes: false,
    ssr: false,
  };

  try {
    const consumerNodeModules = path.join(tmpDir, "node_modules");
    mkdirSync(consumerNodeModules, { recursive: true });

    for (const item of extractedTarballs) {
      const targetDir = path.join(consumerNodeModules, ...item.name.split("/"));
      mkdirSync(path.dirname(targetDir), { recursive: true });
      cpSync(item.extractedPackageDir, targetDir, { recursive: true });
    }

    linkPeerDependencies(resolvedRepoRoot, consumerNodeModules);

    writeFileSync(
      path.join(tmpDir, "package.json"),
      JSON.stringify(
        {
          name: "trace-kit-isolated-consumer",
          private: true,
          type: "module",
        },
        null,
        2,
      ),
      "utf8",
    );

    const traceKitScopeDir = path.join(consumerNodeModules, "@nmdevs");
    const smokeMjsPath = path.join(tmpDir, "smoke.mjs");
    const smokeCjsPath = path.join(tmpDir, "smoke.cjs");
    writeFileSync(smokeMjsPath, buildSmokeEsmScript(traceKitScopeDir), "utf8");
    writeFileSync(smokeCjsPath, buildSmokeCjsScript(traceKitScopeDir), "utf8");

    const allEntrypointsTs = buildAllEntrypointsTsFixture();
    writeFileSync(path.join(tmpDir, "consumer-esm.mts"), allEntrypointsTs, "utf8");
    writeFileSync(path.join(tmpDir, "consumer-cjs.cts"), allEntrypointsTs, "utf8");
    writeFileSync(path.join(tmpDir, "consumer-bundler.ts"), allEntrypointsTs, "utf8");
    writeFileSync(path.join(tmpDir, "consumer-core-no-node.ts"), buildCoreNoNodeTypesFixture(), "utf8");

    const tsconfigNode16Path = path.join(tmpDir, "tsconfig.node16.json");
    writeFileSync(
      tsconfigNode16Path,
      JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            module: "Node16",
            moduleResolution: "Node16",
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            lib: ["ES2022", "DOM"],
          },
          files: ["consumer-esm.mts", "consumer-cjs.cts"],
        },
        null,
        2,
      ),
      "utf8",
    );

    const tsconfigBundlerPath = path.join(tmpDir, "tsconfig.bundler.json");
    writeFileSync(
      tsconfigBundlerPath,
      JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            module: "ESNext",
            moduleResolution: "Bundler",
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            lib: ["ES2022", "DOM"],
          },
          files: ["consumer-bundler.ts"],
        },
        null,
        2,
      ),
      "utf8",
    );

    const tsconfigCoreNoNodePath = path.join(tmpDir, "tsconfig.core-no-node.json");
    writeFileSync(
      tsconfigCoreNoNodePath,
      JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            module: "ESNext",
            moduleResolution: "Bundler",
            strict: true,
            noEmit: true,
            skipLibCheck: false,
            lib: ["ES2022"],
            types: [],
          },
          files: ["consumer-core-no-node.ts"],
        },
        null,
        2,
      ),
      "utf8",
    );

    const tscJsPath = findFirstExistingPath([
      path.join(resolvedRepoRoot, "node_modules/typescript/bin/tsc"),
      path.join(resolvedRepoRoot, "packages/core/node_modules/typescript/bin/tsc"),
    ]);

    try {
      execFileSync(process.execPath, [smokeMjsPath], {
        cwd: tmpDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      checks.esm = true;
    } catch (err) {
      violations.push(formatSubprocessError("Isolated consumer ESM + SSR smoke", err));
    }

    try {
      execFileSync(process.execPath, [smokeCjsPath], {
        cwd: tmpDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      checks.cjs = true;
    } catch (err) {
      violations.push(formatSubprocessError("Isolated consumer CJS + SSR smoke", err));
    }

    checks.ssr = checks.esm && checks.cjs;

    try {
      execFileSync(process.execPath, [tscJsPath, "-p", tsconfigNode16Path, "--noEmit"], {
        cwd: tmpDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      checks.tscNode16 = true;
    } catch (err) {
      violations.push(formatSubprocessError("Isolated consumer tsc (moduleResolution: Node16)", err));
    }

    try {
      execFileSync(process.execPath, [tscJsPath, "-p", tsconfigBundlerPath, "--noEmit"], {
        cwd: tmpDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      checks.tscBundler = true;
    } catch (err) {
      violations.push(formatSubprocessError("Isolated consumer tsc (moduleResolution: Bundler)", err));
    }

    try {
      execFileSync(process.execPath, [tscJsPath, "-p", tsconfigCoreNoNodePath, "--noEmit"], {
        cwd: tmpDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      checks.coreNoNodeTypes = true;
    } catch (err) {
      violations.push(
        formatSubprocessError(
          "Isolated consumer tsc (@nmdevs/trace-kit-core zero @types/node & zero DOM lib)",
          err,
        ),
      );
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }

  return {
    ok: violations.length === 0,
    checks,
    violations,
  };
}

export async function runExportsVerificationGate(repoRoot = DEFAULT_REPO_ROOT) {
  const resolvedRoot = path.resolve(repoRoot);
  const violations = [];
  const packTmpRoot = mkdtempSync(path.join(os.tmpdir(), "trace-kit-pack-exports-"));

  let packageCount = 0;
  let entrypointCount = 0;
  let publintIssueCount = 0;
  let attwProblemCount = 0;
  let consumerSmokePassed = false;

  try {
    violations.push(...auditWorkspaceRootAndChangeset(resolvedRoot));

    const packages = discoverPublishablePackages(resolvedRoot);
    packageCount = packages.length;

    const extractedTarballs = [];

    for (const pkg of packages) {
      const safeDirName = pkg.name.replace(/^@/, "").replace(/\//g, "__");
      const pkgPackDest = path.join(packTmpRoot, safeDirName);
      const packed = packWorkspacePackage(pkg.absDir, pkgPackDest);

      violations.push(...auditTarballEntries(pkg.name, packed.entries));
      violations.push(...auditPackageManifest(pkg.name, packed.packedManifest, packed.extractedPackageDir));

      const declaredExports = isPlainObject(packed.packedManifest.exports)
        ? Object.keys(packed.packedManifest.exports).length
        : 0;
      entrypointCount += declaredExports;

      const publintResult = await runPublintOnTarball(packed.extractedPackageDir, pkg.name);
      publintIssueCount += publintResult.issueCount;
      violations.push(...publintResult.violations);

      const attwResult = await runAttwOnTarball(packed.tarballBuffer, pkg.name, declaredExports);
      attwProblemCount += attwResult.problemCount;
      violations.push(...attwResult.violations);

      extractedTarballs.push({
        name: pkg.name,
        extractedPackageDir: packed.extractedPackageDir,
      });
    }

    const smokeResult = runIsolatedConsumerSmoke(resolvedRoot, extractedTarballs);
    consumerSmokePassed = smokeResult.ok;
    violations.push(...smokeResult.violations);
  } finally {
    rmSync(packTmpRoot, { recursive: true, force: true });
  }

  const status = violations.length === 0 ? "PASS" : "FAIL";
  const smokeStatus = consumerSmokePassed ? "PASS" : "FAIL";
  const summaryLine =
    `[verify:exports] ${status}: ${packageCount} packages, ${entrypointCount} entrypoints, ` +
    `publint=${publintIssueCount} issues, attw(node16)=${attwProblemCount} problems, ` +
    `consumer smoke (ESM/CJS/tsc-node16/tsc-bundler/SSR)=${smokeStatus}`;

  return {
    ok: violations.length === 0,
    packageCount,
    entrypointCount,
    publintIssueCount,
    attwProblemCount,
    consumerSmokePassed,
    violations,
    summaryLine,
  };
}

const isDirectExecution =
  typeof process.argv[1] === "string" &&
  path.resolve(process.argv[1]) === THIS_FILE_PATH;

if (isDirectExecution) {
  runExportsVerificationGate()
    .then((report) => {
      if (!report.ok) {
        for (const violation of report.violations) {
          console.error(`  - ${violation}`);
        }
        console.error(report.summaryLine);
        process.exitCode = 1;
        return;
      }
      console.log(report.summaryLine);
    })
    .catch((err) => {
      console.error(
        `[verify:exports] FAIL: ${err instanceof Error ? err.stack ?? err.message : String(err)}`,
      );
      process.exitCode = 1;
    });
}
