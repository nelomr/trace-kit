/** @vitest-environment node */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const packageRoot = fileURLToPath(new URL("../../", import.meta.url));
const repoRoot = path.resolve(packageRoot, "../..");
const dist = (...parts: string[]) => path.join(packageRoot, "dist", ...parts);

interface ConditionalExportEntry {
  import: { types: string; default: string };
  require: { types: string; default: string };
}

const pkg = JSON.parse(readFileSync(path.join(packageRoot, "package.json"), "utf8")) as {
  exports: Record<string, ConditionalExportEntry>;
};

const EXPECTED_RUNTIME_EXPORTS = [
  "Canvas2DHeatmapRenderer",
  "DEFAULT_HEATMAP_HYSTERESIS",
  "DEFAULT_HEATMAP_STYLE",
  "WebGL2HeatmapRenderer",
  "createHeatmapController",
];

const EXPECTED_PUBLIC_TYPES = [
  "Canvas2DHeatmapRendererOptions",
  "HeatmapActiveEngineKind",
  "HeatmapActiveTexturePrecision",
  "HeatmapCellEvent",
  "HeatmapColorBarOptions",
  "HeatmapColorScaleConfig",
  "HeatmapContextLostEvent",
  "HeatmapContextRestoredEvent",
  "HeatmapController",
  "HeatmapControllerOptions",
  "HeatmapDomain",
  "HeatmapEngineChangeEvent",
  "HeatmapEngineMode",
  "HeatmapHysteresisConfig",
  "HeatmapInterpolationMode",
  "HeatmapRenderState",
  "HeatmapRenderer",
  "HeatmapSliceAxis",
  "HeatmapSliceEvent",
  "HeatmapStyle",
  "HeatmapTexturePrecision",
  "HeatmapWebGL2FallbackEvent",
  "WebGL2HeatmapRendererOptions",
  "WebGL2HeatmapSurfaces",
];

function walkJsFiles(dir: string, out: string[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkJsFiles(abs, out);
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      out.push(abs);
    }
  }
}

describe("the ./heatmap subpath", () => {
  it("declares nested per-condition types-first exports['./heatmap']", () => {
    expect(pkg.exports["./heatmap"]).toEqual({
      import: {
        types: "./dist/heatmap/index.d.ts",
        default: "./dist/heatmap/index.js",
      },
      require: {
        types: "./dist/heatmap/index.d.cts",
        default: "./dist/heatmap/index.cjs",
      },
    });
    expect(Object.keys(pkg.exports["./heatmap"]!.import)).toEqual(["types", "default"]);
    expect(Object.keys(pkg.exports["./heatmap"]!.require)).toEqual(["types", "default"]);
  });

  it("emits ESM, CJS, declarations, declaration maps, and all 24 public types", () => {
    for (const file of ["index.js", "index.cjs", "index.d.ts", "index.d.cts", "index.d.ts.map"]) {
      expect(existsSync(dist("heatmap", file)), `dist/heatmap/${file}`).toBe(true);
    }

    const dtsSource = readFileSync(dist("heatmap", "index.d.ts"), "utf8");
    expect(EXPECTED_PUBLIC_TYPES.length).toBe(24);
    for (const typeName of EXPECTED_PUBLIC_TYPES) {
      expect(dtsSource, `dist/heatmap/index.d.ts must export ${typeName}`).toMatch(
        new RegExp(`\\b${typeName}\\b`),
      );
    }
  });

  it("resolves under ESM and CJS in pure Node with zero DOM globals and exposes exact 5 runtime exports", async () => {
    expect(typeof document).toBe("undefined");
    expect(typeof window).toBe("undefined");
    expect(typeof ResizeObserver).toBe("undefined");
    expect(typeof OffscreenCanvas).toBe("undefined");
    expect(EXPECTED_RUNTIME_EXPORTS.length).toBe(5);

    const esmUrl = `${pathToFileURL(dist("heatmap", "index.js")).href}?node-safe=1`;
    const esm = (await import(esmUrl)) as Record<string, unknown>;
    expect(Object.keys(esm).sort()).toEqual(EXPECTED_RUNTIME_EXPORTS);

    const pkgEsm = (await import("@nmdevs/trace-kit-renderers/heatmap")) as Record<string, unknown>;
    expect(Object.keys(pkgEsm).sort()).toEqual(EXPECTED_RUNTIME_EXPORTS);

    const cjs = createRequire(import.meta.url)(
      "@nmdevs/trace-kit-renderers/heatmap",
    ) as Record<string, unknown>;
    expect(Object.keys(cjs).sort()).toEqual(EXPECTED_RUNTIME_EXPORTS);
  });

  it("emits zero bare relative chunk imports across all built dist/**/*.js files (splitting: false)", () => {
    const jsFiles: string[] = [];
    walkJsFiles(dist(), jsFiles);
    expect(jsFiles.length).toBeGreaterThanOrEqual(8);
    const bareChunkImport = /^import\s+["']\.{1,2}\/chunk-[^"']+["'];?/m;
    for (const file of jsFiles) {
      const source = readFileSync(file, "utf8");
      expect(
        source,
        `${path.relative(packageRoot, file)} must not contain bare chunk imports`,
      ).not.toMatch(bareChunkImport);
    }
  });

  it("preserves strict bidirectional isolation between ./heatmap and all 7 pre-existing subpaths", () => {
    for (const file of [dist("heatmap", "index.js"), dist("heatmap", "index.cjs")]) {
      const source = readFileSync(file, "utf8");
      for (const banned of [
        "Canvas2DRenderer",
        "WebGL2FigureRenderer",
        "exportToSvg",
        "data:font/woff2;base64",
        "TRACEKIT_INTER_EMBEDDED_FONT",
        "createSpectrumEngineController",
        "Canvas2DWaferRenderer",
        "WebGL2WaferRenderer",
        "createWaferMapController",
      ]) {
        expect(source, `${file}: ${banned}`).not.toContain(banned);
      }
    }

    const preExistingOutputs = [
      dist("index.js"),
      dist("index.cjs"),
      dist("font", "index.js"),
      dist("font", "index.cjs"),
      dist("svg", "index.js"),
      dist("svg", "index.cjs"),
      dist("webgl2", "index.js"),
      dist("webgl2", "index.cjs"),
      dist("controller", "index.js"),
      dist("controller", "index.cjs"),
      dist("fixtures", "scenarios.js"),
      dist("fixtures", "scenarios.cjs"),
      dist("wafer", "index.js"),
      dist("wafer", "index.cjs"),
    ];
    for (const file of preExistingOutputs) {
      const source = readFileSync(file, "utf8");
      for (const banned of [
        "Canvas2DHeatmapRenderer",
        "WebGL2HeatmapRenderer",
        "createHeatmapController",
        "data-trace-kit-heatmap-host",
        "data-trace-kit-heatmap-layer",
        "data-trace-kit-heatmap-live",
        "heatmap-webgl2-fallback",
        "u_hmDataTex",
        "u_hmTextureMode",
      ]) {
        expect(source, `${path.relative(packageRoot, file)}: ${banned}`).not.toContain(banned);
      }
    }
  });

  it("keeps root vitest.config.ts untouched at exact 12 projects", () => {
    const vitestConfig = readFileSync(path.join(repoRoot, "vitest.config.ts"), "utf8");
    const projectNames = [...vitestConfig.matchAll(/test:\s*\{\s*\n\s*name:\s*"([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(projectNames).toHaveLength(12);
  });
});
