import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(fileURLToPath(import.meta.url), "../../../..");

const REQUIRED_GLOBS = [
  "packages/core/src/decimation/**/*.ts",
  "packages/core/src/analysis/**/*.ts",
  "packages/core/src/viewport/**/*.ts",
] as const;

const EXPECTED_ROOT_PROJECTS = [
  "core",
  "playground",
  "renderers",
  "renderers-dom",
  "visual",
  "engine-bench",
  "core-worker-transfer",
  "core-worker-shared",
  "vue",
  "vue-dom",
  "react",
  "react-dom",
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asStringArray(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === "string") {
      out.push(item);
    }
  }
  return out;
}

async function loadDefaultExport(filePath: string): Promise<Record<string, unknown>> {
  const mod: unknown = await import(pathToFileURL(filePath).href);
  if (!isRecord(mod) || !isRecord(mod["default"])) {
    throw new Error(`Expected default object export from ${filePath}`);
  }
  return mod["default"];
}

describe("per-glob V8 coverage configuration", () => {
  const coverageConfigPath = path.join(repoRoot, "vitest.coverage.config.ts");
  const rootVitestConfigPath = path.join(repoRoot, "vitest.config.ts");
  const rootPackageJsonPath = path.join(repoRoot, "package.json");

  it("pins provider to v8 and declares independent >= 90% per-glob thresholds for core math directories", async () => {
    expect(existsSync(coverageConfigPath)).toBe(true);

    const config = await loadDefaultExport(coverageConfigPath);
    const testBlock = config["test"];
    expect(isRecord(testBlock)).toBe(true);
    if (!isRecord(testBlock)) {
      return;
    }

    const coverage = testBlock["coverage"];
    expect(isRecord(coverage)).toBe(true);
    if (!isRecord(coverage)) {
      return;
    }

    expect(coverage["provider"]).toBe("v8");

    const thresholds = coverage["thresholds"];
    expect(isRecord(thresholds)).toBe(true);
    if (!isRecord(thresholds)) {
      return;
    }

    for (const glob of REQUIRED_GLOBS) {
      const entry = thresholds[glob];
      expect(isRecord(entry), `missing per-glob threshold entry for ${glob}`).toBe(true);
      if (!isRecord(entry)) {
        continue;
      }

      const lines = entry["lines"];
      const functions = entry["functions"];
      const statements = entry["statements"];
      const branches = entry["branches"];

      expect(typeof lines).toBe("number");
      expect(typeof functions).toBe("number");
      expect(typeof statements).toBe("number");
      expect(typeof branches).toBe("number");

      expect(lines).toBeGreaterThanOrEqual(90);
      expect(functions).toBeGreaterThanOrEqual(90);
      expect(statements).toBeGreaterThanOrEqual(90);
      expect(branches).toBeGreaterThan(0);
    }
  });

  it("isolates coverage runs from benchmark files, browser tests, and root package scripts", async () => {
    expect(existsSync(coverageConfigPath)).toBe(true);

    const config = await loadDefaultExport(coverageConfigPath);
    const testBlock = config["test"];
    expect(isRecord(testBlock)).toBe(true);
    if (!isRecord(testBlock)) {
      return;
    }

    expect(testBlock["environment"]).toBe("node");

    const include = asStringArray(testBlock["include"]);
    const exclude = asStringArray(testBlock["exclude"]);
    expect(include.length).toBeGreaterThan(0);

    for (const pattern of include) {
      expect(pattern).not.toMatch(/bench/i);
      expect(pattern).not.toMatch(/browser/i);
    }

    expect(exclude.some((pattern) => pattern.includes("browser"))).toBe(true);
    expect(exclude.some((pattern) => pattern.includes("bench"))).toBe(true);

    const pkgRaw = readFileSync(rootPackageJsonPath, "utf8");
    const pkg: unknown = JSON.parse(pkgRaw);
    expect(isRecord(pkg)).toBe(true);
    if (!isRecord(pkg)) {
      return;
    }
    const scripts = pkg["scripts"];
    expect(isRecord(scripts)).toBe(true);
    if (!isRecord(scripts)) {
      return;
    }
    const testCoverage = scripts["test:coverage"];
    expect(typeof testCoverage).toBe("string");
    if (typeof testCoverage === "string") {
      expect(testCoverage).toContain("vitest.coverage.config.ts");
      expect(testCoverage).toContain("--coverage");
      expect(testCoverage).not.toMatch(/\bbench\b|bench:deopt|bench:engines/);
    }
  });

  it("leaves root vitest.config.ts untouched at its exact 12-project roster", async () => {
    const config = await loadDefaultExport(rootVitestConfigPath);
    const testBlock = config["test"];
    expect(isRecord(testBlock)).toBe(true);
    if (!isRecord(testBlock)) {
      return;
    }

    const projects = testBlock["projects"];
    expect(Array.isArray(projects)).toBe(true);
    if (!Array.isArray(projects)) {
      return;
    }

    const names: string[] = [];
    for (const project of projects) {
      if (isRecord(project) && isRecord(project["test"]) && typeof project["test"]["name"] === "string") {
        names.push(project["test"]["name"]);
      }
    }

    expect(names).toHaveLength(12);
    expect(names).toEqual([...EXPECTED_ROOT_PROJECTS]);
  });
});
