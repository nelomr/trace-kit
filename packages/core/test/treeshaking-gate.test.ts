import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  TREESHAKING_SLICES,
  bundleTreeshakingSlice,
  evaluateTreeshakingSlice,
  runTreeshakingGate,
  runTreeshakingSlices,
  type TreeshakingSlice,
} from "../../../scripts/verify-treeshaking.mjs";

const testFileDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testFileDir, "../../..");

function withTempConsumerDir<T>(
  setup: (consumerDir: string) => void,
  fn: (consumerDir: string) => Promise<T>,
): Promise<T> {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "trace-kit-treeshake-test-"));
  try {
    writeFileSync(
      path.join(tmpDir, "package.json"),
      JSON.stringify({ name: "treeshake-test-consumer", private: true, type: "module" }),
    );
    setup(tmpDir);
    return fn(tmpDir).finally(() => {
      rmSync(tmpDir, { recursive: true, force: true });
    });
  } catch (err) {
    rmSync(tmpDir, { recursive: true, force: true });
    throw err;
  }
}

function writeFixturePackage(
  consumerDir: string,
  pkgName: string,
  pkgJson: Record<string, unknown>,
  files: Record<string, string>,
): void {
  const pkgRoot = path.join(consumerDir, "packed-packages", ...pkgName.split("/"));
  mkdirSync(pkgRoot, { recursive: true });
  writeFileSync(path.join(pkgRoot, "package.json"), JSON.stringify(pkgJson, null, 2));
  for (const [relPath, content] of Object.entries(files)) {
    const absPath = path.join(pkgRoot, relPath);
    mkdirSync(path.dirname(absPath), { recursive: true });
    writeFileSync(absPath, content);
  }
}

describe("verify-treeshaking contract and negative-fixture anti-vacuity", () => {
  it("declares all 13 required representative slices with exact spec ceilings", () => {
    expect(TREESHAKING_SLICES).toHaveLength(13);

    const ceilings = Object.fromEntries(
      TREESHAKING_SLICES.map((slice) => [slice.id, slice.maxGzipBytes]),
    );
    expect(ceilings).toEqual({
      "core-lttb": 2560,
      "core-min-max": 1536,
      "core-worker": 6144,
      "renderers-canvas2d": 12288,
      "renderers-svg": 12288,
      "renderers-webgl2": 18432,
      "renderers-controller": 26624,
      "vue-snapshot-domain": 1024,
      "vue-use-spectrum-engine": 40960,
      "react-snapshot-domain": 1024,
      "react-use-spectrum-engine": 40960,
      "renderers-wafer": 24576,
      "renderers-heatmap": 24576,
    });

    for (const slice of TREESHAKING_SLICES) {
      expect(
        slice.requiredOutputPatterns.length + slice.requiredInputPatterns.length,
      ).toBeGreaterThan(0);
      expect(slice.forbiddenOutputPatterns.length).toBeGreaterThan(0);
    }
  });

  it("fails anti-vacuity when given an empty slice list", async () => {
    const report = await runTreeshakingGate(repoRoot, []);
    expect(report.ok).toBe(false);
    expect(report.exitCode).not.toBe(0);
    expect(report.failures.join("\n")).toMatch(/at least one slice|empty|0/i);
  });

  it("fails when a slice imports an unresolved @nmdevs/trace-kit-* subpath", async () => {
    const badSlice: TreeshakingSlice = {
      id: "unresolved-subpath",
      description: "non-existent subpath",
      entrySource: `import { ghost } from "@nmdevs/trace-kit-core/does-not-exist";\nexport const __tk_keep = [ghost];\n`,
      external: [],
      maxGzipBytes: 4096,
      requiredOutputPatterns: ["ghost"],
      requiredInputPatterns: ["@nmdevs/trace-kit-core/"],
      forbiddenOutputPatterns: [],
      forbiddenInputPatterns: [],
    };

    await withTempConsumerDir(
      (consumerDir) => {
        writeFixturePackage(
          consumerDir,
          "@nmdevs/trace-kit-core",
          {
            name: "@nmdevs/trace-kit-core",
            version: "0.0.0-test",
            type: "module",
            sideEffects: false,
            exports: {
              ".": { import: { default: "./dist/index.js" } },
            },
          },
          { "dist/index.js": `export function lttb() { return "LTTB_OK"; }\n` },
        );
      },
      async (consumerDir) => {
        await expect(bundleTreeshakingSlice(consumerDir, badSlice)).rejects.toThrow();

        const report = await runTreeshakingSlices(consumerDir, [badSlice]);
        expect(report.ok).toBe(false);
        expect(report.exitCode).not.toBe(0);
        expect(report.failures.join("\n")).toContain("unresolved-subpath");
      },
    );
  });

  it("fails when a top-level side effect leaks a forbidden symbol into the bundle", async () => {
    const slice: TreeshakingSlice = {
      id: "side-effect-leak",
      description: "top-level globalThis side effect leaks forbidden marker",
      entrySource: `import { safeKernel } from "@fixture/leaky";\nexport const __tk_keep = [safeKernel];\n`,
      external: [],
      maxGzipBytes: 4096,
      requiredOutputPatterns: ["SAFE_KERNEL_LIVE"],
      requiredInputPatterns: ["@fixture/leaky/dist/index.js"],
      forbiddenOutputPatterns: ["FORBIDDEN_GLOBAL_LEAK"],
      forbiddenInputPatterns: [],
    };

    await withTempConsumerDir(
      (consumerDir) => {
        writeFixturePackage(
          consumerDir,
          "@fixture/leaky",
          {
            name: "@fixture/leaky",
            version: "0.0.0-test",
            type: "module",
            sideEffects: false,
            exports: { ".": { import: { default: "./dist/index.js" } } },
          },
          {
            "dist/index.js": [
              `globalThis.__leaked = "FORBIDDEN_GLOBAL_LEAK";`,
              `export function safeKernel(x) { return "SAFE_KERNEL_LIVE:" + String(x); }`,
            ].join("\n"),
          },
        );
      },
      async (consumerDir) => {
        const built = await bundleTreeshakingSlice(consumerDir, slice);
        const evaluation = evaluateTreeshakingSlice(built, slice);
        expect(evaluation.ok).toBe(false);
        expect(evaluation.violations.join("\n")).toContain("FORBIDDEN_GLOBAL_LEAK");
      },
    );
  });

  it("fails when omitted sideEffects: false retains an unused re-exported subsystem", async () => {
    const slice: TreeshakingSlice = {
      id: "omitted-side-effects-flag",
      description: "missing sideEffects: false retains unused sibling module",
      entrySource: `import { safeKernel } from "@fixture/no-side-effects-flag";\nexport const __tk_keep = [safeKernel];\n`,
      external: [],
      maxGzipBytes: 4096,
      requiredOutputPatterns: ["SAFE_KERNEL_LIVE"],
      requiredInputPatterns: ["@fixture/no-side-effects-flag/dist/safe.js"],
      forbiddenOutputPatterns: ["FORBIDDEN_SUBSYSTEM_MARKER"],
      forbiddenInputPatterns: ["dist/forbidden-subsystem.js"],
    };

    await withTempConsumerDir(
      (consumerDir) => {
        writeFixturePackage(
          consumerDir,
          "@fixture/no-side-effects-flag",
          {
            name: "@fixture/no-side-effects-flag",
            version: "0.0.0-test",
            type: "module",
            // Deliberately omits `"sideEffects": false`
            exports: { ".": { import: { default: "./dist/index.js" } } },
          },
          {
            "dist/index.js": [
              `export { safeKernel } from "./safe.js";`,
              `export { unusedHeavy } from "./forbidden-subsystem.js";`,
            ].join("\n"),
            "dist/safe.js": `export function safeKernel(x) { return "SAFE_KERNEL_LIVE:" + String(x); }\n`,
            "dist/forbidden-subsystem.js": [
              `globalThis.__subsystemInit = "FORBIDDEN_SUBSYSTEM_MARKER";`,
              `export function unusedHeavy() { return "FORBIDDEN_SUBSYSTEM_MARKER"; }`,
            ].join("\n"),
          },
        );
      },
      async (consumerDir) => {
        const built = await bundleTreeshakingSlice(consumerDir, slice);
        const evaluation = evaluateTreeshakingSlice(built, slice);
        expect(evaluation.ok).toBe(false);
        const joined = evaluation.violations.join("\n");
        expect(joined).toContain("FORBIDDEN_SUBSYSTEM_MARKER");
        expect(joined).toContain("dist/forbidden-subsystem.js");
      },
    );
  });

  it("fails when a bare relative import under sideEffects: false triggers an esbuild warning", async () => {
    const slice: TreeshakingSlice = {
      id: "bare-import-warning",
      description: "bare chunk import under sideEffects: false emits ignored-bare-import",
      entrySource: `import { renderThing } from "@fixture/bare-import";\nexport const __tk_keep = [renderThing];\n`,
      external: [],
      maxGzipBytes: 4096,
      requiredOutputPatterns: ["RENDER_THING_LIVE"],
      requiredInputPatterns: ["@fixture/bare-import/dist/index.js"],
      forbiddenOutputPatterns: [],
      forbiddenInputPatterns: [],
    };

    await withTempConsumerDir(
      (consumerDir) => {
        writeFixturePackage(
          consumerDir,
          "@fixture/bare-import",
          {
            name: "@fixture/bare-import",
            version: "0.0.0-test",
            type: "module",
            sideEffects: false,
            exports: { ".": { import: { default: "./dist/index.js" } } },
          },
          {
            "dist/index.js": [
              `import "./unused-chunk.js";`,
              `export function renderThing() { return "RENDER_THING_LIVE"; }`,
            ].join("\n"),
            "dist/unused-chunk.js": `export const helper = "UNUSED_CHUNK";\n`,
          },
        );
      },
      async (consumerDir) => {
        const built = await bundleTreeshakingSlice(consumerDir, slice);
        expect(built.warnings.length).toBeGreaterThan(0);

        const evaluation = evaluateTreeshakingSlice(built, slice);
        expect(evaluation.ok).toBe(false);
        const joined = evaluation.violations.join("\n");
        expect(joined).toContain("bare-import-warning");
        expect(joined).toContain("ignored-bare-import");
      },
    );
  });

  it("fails when gzipped output exceeds maxGzipBytes and reports slice ID, actual bytes, and ceiling", async () => {
    const slice: TreeshakingSlice = {
      id: "budget-exceeded-slice",
      description: "gzipped output exceeds tight ceiling",
      entrySource: `import { payload } from "@fixture/budget";\nexport const __tk_keep = [payload];\n`,
      external: [],
      maxGzipBytes: 12,
      requiredOutputPatterns: ["BUDGET_PAYLOAD_LIVE"],
      requiredInputPatterns: ["@fixture/budget/dist/index.js"],
      forbiddenOutputPatterns: [],
      forbiddenInputPatterns: [],
    };

    await withTempConsumerDir(
      (consumerDir) => {
        writeFixturePackage(
          consumerDir,
          "@fixture/budget",
          {
            name: "@fixture/budget",
            version: "0.0.0-test",
            type: "module",
            sideEffects: false,
            exports: { ".": { import: { default: "./dist/index.js" } } },
          },
          {
            "dist/index.js": [
              `export function payload(n) {`,
              `  return "BUDGET_PAYLOAD_LIVE:" + JSON.stringify({ n, a: "alpha-1", b: "beta-2", c: "gamma-3" });`,
              `}`,
            ].join("\n"),
          },
        );
      },
      async (consumerDir) => {
        const built = await bundleTreeshakingSlice(consumerDir, slice);
        expect(built.gzipBytes).toBeGreaterThan(slice.maxGzipBytes);

        const evaluation = evaluateTreeshakingSlice(built, slice);
        expect(evaluation.ok).toBe(false);
        const joined = evaluation.violations.join("\n");
        expect(joined).toContain("budget-exceeded-slice");
        expect(joined).toContain(String(built.gzipBytes));
        expect(joined).toContain(String(slice.maxGzipBytes));
      },
    );
  });

  it("fails anti-vacuity when an unused import produces a 0-byte bundle or misses positive liveness markers", async () => {
    const emptySlice: TreeshakingSlice = {
      id: "vacuous-empty-slice",
      description: "consumer imports symbol without using or re-exporting it",
      entrySource: `import { pureHelper } from "@fixture/vacuous";\n`,
      external: [],
      maxGzipBytes: 4096,
      requiredOutputPatterns: ["PURE_HELPER_LIVE"],
      requiredInputPatterns: ["@fixture/vacuous/dist/index.js"],
      forbiddenOutputPatterns: ["NEVER_PRESENT"],
      forbiddenInputPatterns: [],
    };

    const missingMarkerSlice: TreeshakingSlice = {
      id: "missing-marker-slice",
      description: "non-empty output missing expected positive liveness marker",
      entrySource: `import { pureHelper } from "@fixture/vacuous";\nexport const __tk_keep = [pureHelper];\n`,
      external: [],
      maxGzipBytes: 4096,
      requiredOutputPatterns: ["EXPECTED_MARKER_NOT_IN_OUTPUT"],
      requiredInputPatterns: ["@fixture/vacuous/dist/index.js"],
      forbiddenOutputPatterns: [],
      forbiddenInputPatterns: [],
    };

    await withTempConsumerDir(
      (consumerDir) => {
        writeFixturePackage(
          consumerDir,
          "@fixture/vacuous",
          {
            name: "@fixture/vacuous",
            version: "0.0.0-test",
            type: "module",
            sideEffects: false,
            exports: { ".": { import: { default: "./dist/index.js" } } },
          },
          {
            "dist/index.js": `export function pureHelper() { return "PURE_HELPER_LIVE"; }\n`,
          },
        );
      },
      async (consumerDir) => {
        const emptyBuilt = await bundleTreeshakingSlice(consumerDir, emptySlice);
        expect(emptyBuilt.rawBytes).toBe(0);
        const emptyEval = evaluateTreeshakingSlice(emptyBuilt, emptySlice);
        expect(emptyEval.ok).toBe(false);
        expect(emptyEval.violations.join("\n")).toMatch(/empty|vacuous|rawBytes|liveness/i);

        const missingBuilt = await bundleTreeshakingSlice(consumerDir, missingMarkerSlice);
        expect(missingBuilt.rawBytes).toBeGreaterThan(0);
        const missingEval = evaluateTreeshakingSlice(missingBuilt, missingMarkerSlice);
        expect(missingEval.ok).toBe(false);
        expect(missingEval.violations.join("\n")).toContain("EXPECTED_MARKER_NOT_IN_OUTPUT");
      },
    );
  });
});
