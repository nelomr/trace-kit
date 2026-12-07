import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const docsRoot = path.resolve(testDir, "..");
const repoRoot = path.resolve(docsRoot, "../..");

interface PackageManifest {
  name?: string;
  private?: boolean;
  type?: string;
  license?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

interface VitePressThemeConfig {
  search?: { provider?: string };
  footer?: { message?: string; copyright?: string };
  sidebar?: unknown;
  nav?: unknown;
}

interface VitePressConfigShape {
  base?: string;
  title?: string;
  description?: string;
  appearance?: boolean | string;
  ignoreDeadLinks?: boolean;
  themeConfig?: VitePressThemeConfig;
}

const INFORMAL_EMOJI_PATTERN =
  /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
const PRE_ALPHA_PATTERN = /\bpre-?alpha\b/i;

function readJson<T>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, "utf8")) as T;
}

describe("@nmdevs/trace-kit-docs package manifest & workspace wiring", () => {
  it("declares valid package metadata, exact vitepress pin, catalog deps, workspace deps, and required scripts", () => {
    const manifestPath = path.join(docsRoot, "package.json");
    expect(existsSync(manifestPath)).toBe(true);

    const pkg = readJson<PackageManifest>(manifestPath);
    expect(pkg.name).toBe("@nmdevs/trace-kit-docs");
    expect(pkg.private).toBe(true);
    expect(pkg.type).toBe("module");
    expect(pkg.license).toBe("MPL-2.0");

    expect(pkg.devDependencies?.vitepress).toBe("2.0.0-alpha.21");

    const requiredWorkspaceDeps = [
      "@nmdevs/trace-kit-core",
      "@nmdevs/trace-kit-renderers",
      "@nmdevs/trace-kit-vue",
      "@nmdevs/trace-kit-react",
    ] as const;
    for (const dep of requiredWorkspaceDeps) {
      expect(pkg.dependencies?.[dep], `dependencies.${dep}`).toBe(
        "workspace:*",
      );
    }

    const allDeps: Record<string, string> = {
      ...(pkg.dependencies ?? {}),
      ...(pkg.devDependencies ?? {}),
    };
    const requiredCatalogDeps = [
      "vue",
      "react",
      "react-dom",
      "@types/react",
      "@types/react-dom",
      "vite",
      "vitest",
      "typescript",
      "eslint",
      "typescript-eslint",
      "happy-dom",
      "@types/node",
    ] as const;
    for (const dep of requiredCatalogDeps) {
      expect(allDeps[dep], `catalog dep ${dep}`).toBe("catalog:");
    }

    const requiredScripts = [
      "dev",
      "build",
      "preview",
      "typecheck",
      "lint",
      "test",
    ] as const;
    for (const scriptName of requiredScripts) {
      expect(
        typeof pkg.scripts?.[scriptName] === "string" &&
          pkg.scripts[scriptName].length > 0,
        `scripts.${scriptName}`,
      ).toBe(true);
    }
  });

  it("provides strict tsconfig.json extending ../../tsconfig.base.json and a local vitest.config.ts", () => {
    const tsconfigPath = path.join(docsRoot, "tsconfig.json");
    expect(existsSync(tsconfigPath)).toBe(true);
    const tsconfig = readJson<{
      extends?: string;
      compilerOptions?: { noEmit?: boolean };
    }>(tsconfigPath);
    expect(tsconfig.extends).toBe("../../tsconfig.base.json");
    expect(tsconfig.compilerOptions?.noEmit).toBe(true);

    expect(existsSync(path.join(docsRoot, "vitest.config.ts"))).toBe(true);
  });

  it("configures VitePress with DOCS_BASE default, ignoreDeadLinks: false, local search, theme toggle, MPL-2.0 footer, and clean text", async () => {
    const configPath = path.join(docsRoot, ".vitepress/config.ts");
    expect(existsSync(configPath)).toBe(true);

    const rawConfig = readFileSync(configPath, "utf8");
    expect(INFORMAL_EMOJI_PATTERN.test(rawConfig)).toBe(false);
    expect(PRE_ALPHA_PATTERN.test(rawConfig)).toBe(false);

    const prevBase = process.env.DOCS_BASE;
    delete process.env.DOCS_BASE;
    let loaded: { default?: VitePressConfigShape };
    try {
      const url = `${pathToFileURL(configPath).href}?t=${String(Date.now())}`;
      loaded = (await import(url)) as { default?: VitePressConfigShape };
    } finally {
      if (prevBase !== undefined) {
        process.env.DOCS_BASE = prevBase;
      }
    }

    const config = loaded.default;
    expect(config).toBeDefined();
    expect(config?.base).toBe("/trace-kit/docs/");
    expect(config?.ignoreDeadLinks).toBe(false);
    expect(config?.appearance).not.toBe(false);
    expect(config?.themeConfig?.search?.provider).toBe("local");

    const footerText = `${config?.themeConfig?.footer?.message ?? ""} ${config?.themeConfig?.footer?.copyright ?? ""}`;
    expect(footerText).toContain("MPL-2.0");
    expect(footerText).toContain("v1.1.0");
    expect(INFORMAL_EMOJI_PATTERN.test(footerText)).toBe(false);
    expect(PRE_ALPHA_PATTERN.test(footerText)).toBe(false);
  });

  it("wires turbo.json build outputs and eslint.config.js ignores for VitePress artifacts", () => {
    const turbo = readJson<{
      tasks?: { build?: { outputs?: string[] } };
    }>(path.join(repoRoot, "turbo.json"));
    expect(turbo.tasks?.build?.outputs).toContain(".vitepress/dist/**");

    const eslintConfig = readFileSync(
      path.join(repoRoot, "eslint.config.js"),
      "utf8",
    );
    expect(eslintConfig).toContain("**/.vitepress/cache/**");
    expect(eslintConfig).toContain("**/.vitepress/dist/**");
  });
});
