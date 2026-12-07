/** @vitest-environment node */
import { createCrosshairSyncBus } from "@nmdevs/trace-kit-core";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const packageRoot = fileURLToPath(new URL("../../", import.meta.url));
const dist = (...parts: string[]) => path.join(packageRoot, "dist", ...parts);
interface ConditionalExportEntry {
  import: { types: string; default: string };
  require: { types: string; default: string };
}

const pkg = JSON.parse(readFileSync(path.join(packageRoot, "package.json"), "utf8")) as {
  exports: Record<string, ConditionalExportEntry>;
};

/** Every file a built entry can reach through relative imports. */
function reachable(entry: string): string[] {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop();
    if (file === undefined || seen.has(file) || !existsSync(file)) continue;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/(?:from\s*|import\s*\(\s*|require\s*\(\s*)["'](\.[^"']+)["']/g)) {
      queue.push(path.resolve(path.dirname(file), match[1] ?? ""));
    }
  }
  return [...seen];
}

const EXPECTED_RUNTIME_EXPORTS = [
  "DEFAULT_CROSSHAIR_STYLE",
  "DEFAULT_HYSTERESIS_CONFIG",
  "DEFAULT_KEYBOARD_FINE_PAN_FRACTION",
  "DEFAULT_KEYBOARD_PAN_FRACTION",
  "DEFAULT_KEYBOARD_ZOOM_IN_FACTOR",
  "DEFAULT_KEYBOARD_ZOOM_OUT_FACTOR",
  "DEFAULT_MEASUREMENT_MARKER_STYLE",
  "DEFAULT_MIN_BOX_SIZE_CSS",
  "DEFAULT_RANGE_SELECTION_STYLE",
  "DEFAULT_SETTLE_DEBOUNCE_MS",
  "DEFAULT_WHEEL_LINE_HEIGHT_PX",
  "DEFAULT_WHEEL_PAGE_FALLBACK_PX",
  "DEFAULT_WHEEL_SENSITIVITY",
  "MAX_WHEEL_DELTA_PX",
  "classifyHysteresisBand",
  "classifyPointerRegion",
  "computePayloadSampleCount",
  "computeTracesSampleCount",
  "createBrowserBroadcastBridge",
  "createCrosshairController",
  "createCrosshairOverlay",
  "createMeasurementMarkerController",
  "createMeasurementMarkerOverlay",
  "createRangeSelectionController",
  "createRangeSelectionOverlay",
  "createSpectrumEngineController",
  "createViewportInteractionController",
  "evaluateHysteresisTarget",
  "isInteractiveKeyboardTarget",
  "normalizeWheelDeltaPx",
  "resolveHysteresisConfig",
  "resolveKeyboardViewportAction",
  "resolveWheelAxisMask",
];

const EXPECTED_PUBLIC_TYPES = [
  "BoxSelectEvent",
  "BoxZoomState",
  "BrushCancelReason",
  "BrushMode",
  "BrushState",
  "BrushStateChangeEvent",
  "BrushTrigger",
  "CrosshairController",
  "CrosshairControllerOptions",
  "CrosshairOverlay",
  "CrosshairOverlayOptions",
  "CrosshairReadoutEntry",
  "CrosshairReadoutEvent",
  "CrosshairStyle",
  "CrosshairSyncMode",
  "EngineChangeEvent",
  "EngineChangeReason",
  "EngineKind",
  "EngineSelectionMode",
  "GestureStateChangeEvent",
  "HysteresisBand",
  "HysteresisConfig",
  "HysteresisEvaluationInput",
  "HysteresisEvaluationResult",
  "InteractionDragMode",
  "InteractionGestureState",
  "KeyboardViewportAction",
  "LayoutChangeListener",
  "MarkerDragEvent",
  "MarkerOverlayEntry",
  "MarkerPlacementTrigger",
  "MeasurementMarkerChangeEvent",
  "MeasurementMarkerController",
  "MeasurementMarkerControllerOptions",
  "MeasurementMarkerOverlay",
  "MeasurementMarkerOverlayOptions",
  "MeasurementMarkerStyle",
  "MeasurementOverlayDeltaBar",
  "MeasurementOverlayFwhmBar",
  "PointerRegion",
  "RangeSelectionController",
  "RangeSelectionControllerOptions",
  "RangeSelectionEvent",
  "RangeSelectionOverlay",
  "RangeSelectionOverlayOptions",
  "RangeSelectionStyle",
  "ResizeObserverCallbackLike",
  "ResizeObserverEntryLike",
  "ResizeObserverLike",
  "ResolvedHysteresisConfig",
  "SpectrumEngineController",
  "SpectrumEngineControllerOptions",
  "ViewportDomain",
  "ViewportInteractionController",
  "ViewportInteractionControllerOptions",
  "ViewportInvalidationEvent",
  "ViewportInvalidationPhase",
  "ViewportMutationReason",
  "WebGL2ContextLostEvent",
  "WebGL2ContextRestoredEvent",
  "WebGL2FallbackEvent",
  "WheelZoomAxis",
];

// Run after `pnpm --filter @nmdevs/trace-kit-renderers build`; `pnpm run test` builds first.
describe("the ./controller subpath", () => {
  it("is declared with nested per-condition types and default entries", () => {
    expect(pkg.exports["./controller"]).toEqual({
      import: {
        types: "./dist/controller/index.d.ts",
        default: "./dist/controller/index.js",
      },
      require: {
        types: "./dist/controller/index.d.cts",
        default: "./dist/controller/index.cjs",
      },
    });
  });

  it("builds ESM, CJS, declarations and declaration maps with all 62 public types", () => {
    for (const file of ["index.js", "index.cjs", "index.d.ts", "index.d.cts", "index.d.ts.map"]) {
      expect(existsSync(dist("controller", file)), file).toBe(true);
    }

    const dtsSource = readFileSync(dist("controller", "index.d.ts"), "utf8");
    expect(EXPECTED_PUBLIC_TYPES.length).toBe(62);
    for (const typeName of EXPECTED_PUBLIC_TYPES) {
      expect(dtsSource, `dist/controller/index.d.ts must export ${typeName}`).toMatch(
        new RegExp(`\\b${typeName}\\b`),
      );
    }
  });

  it("resolves under ESM and CJS in Node with no DOM/BroadcastChannel access and exposes exact 33 runtime keys", async () => {
    expect(typeof document).toBe("undefined");
    expect(typeof window).toBe("undefined");
    expect(typeof ResizeObserver).toBe("undefined");
    expect(typeof OffscreenCanvas).toBe("undefined");
    expect(EXPECTED_RUNTIME_EXPORTS.length).toBe(33);

    const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "BroadcastChannel");
    let broadcastChannelReads = 0;
    Object.defineProperty(globalThis, "BroadcastChannel", {
      configurable: true,
      get() {
        broadcastChannelReads += 1;
        return undefined;
      },
    });

    try {
      const freshEsmUrl = `${pathToFileURL(dist("controller", "index.js")).href}?bc-guard=1`;
      const freshEsm = (await import(freshEsmUrl)) as Record<string, unknown>;
      expect(broadcastChannelReads).toBe(0);
      expect(Object.keys(freshEsm).sort()).toEqual(EXPECTED_RUNTIME_EXPORTS);

      const esm = (await import("@nmdevs/trace-kit-renderers/controller")) as Record<string, unknown>;
      expect(Object.keys(esm).sort()).toEqual(EXPECTED_RUNTIME_EXPORTS);
      expect(typeof esm["createSpectrumEngineController"]).toBe("function");
      expect(typeof esm["createViewportInteractionController"]).toBe("function");
      expect(typeof esm["createCrosshairController"]).toBe("function");
      expect(typeof esm["createCrosshairOverlay"]).toBe("function");
      expect(typeof esm["createRangeSelectionController"]).toBe("function");
      expect(typeof esm["createRangeSelectionOverlay"]).toBe("function");
      expect(typeof esm["createMeasurementMarkerController"]).toBe("function");
      expect(typeof esm["createMeasurementMarkerOverlay"]).toBe("function");
      expect(typeof esm["createBrowserBroadcastBridge"]).toBe("function");
      expect(typeof esm["DEFAULT_CROSSHAIR_STYLE"]).toBe("object");
      expect(typeof esm["DEFAULT_RANGE_SELECTION_STYLE"]).toBe("object");
      expect(typeof esm["DEFAULT_MEASUREMENT_MARKER_STYLE"]).toBe("object");

      const cjs = createRequire(import.meta.url)(
        "@nmdevs/trace-kit-renderers/controller",
      ) as Record<string, unknown>;
      expect(broadcastChannelReads).toBe(0);
      expect(Object.keys(cjs).sort()).toEqual(EXPECTED_RUNTIME_EXPORTS);
      expect(typeof cjs["createSpectrumEngineController"]).toBe("function");
      expect(typeof cjs["createViewportInteractionController"]).toBe("function");
      expect(typeof cjs["createCrosshairController"]).toBe("function");
      expect(typeof cjs["createMeasurementMarkerController"]).toBe("function");

      // Calling createBrowserBroadcastBridge when BroadcastChannel is undefined returns null safely.
      const bus = createCrosshairSyncBus();
      try {
        const bridgeFn = esm["createBrowserBroadcastBridge"] as (
          syncBus: ReturnType<typeof createCrosshairSyncBus>,
          channelName?: string,
        ) => unknown;
        expect(bridgeFn(bus, "trace-kit-sync")).toBeNull();
      } finally {
        bus.dispose();
      }
    } finally {
      if (originalDescriptor !== undefined) {
        Object.defineProperty(globalThis, "BroadcastChannel", originalDescriptor);
      } else {
        Reflect.deleteProperty(globalThis, "BroadcastChannel");
      }
    }
  });

  it("keeps controller, crosshair, range-selection, measurement-marker, WebGL2, and SVG exporter code out of the root entry", () => {
    for (const file of ["index.js", "index.cjs"]) {
      const source = readFileSync(dist(file), "utf8");
      for (const banned of [
        "createSpectrumEngineController",
        "createViewportInteractionController",
        "createCrosshairController",
        "createCrosshairOverlay",
        "createRangeSelectionController",
        "createRangeSelectionOverlay",
        "createMeasurementMarkerController",
        "createMeasurementMarkerOverlay",
        "createBrowserBroadcastBridge",
        "DEFAULT_CROSSHAIR_STYLE",
        "DEFAULT_RANGE_SELECTION_STYLE",
        "DEFAULT_MEASUREMENT_MARKER_STYLE",
        "data-trace-kit-crosshair",
        "data-trace-kit-selection",
        "data-trace-kit-marker",
        "WebGL2FigureRenderer",
        'getContext("webgl2"',
        "floatBitsToUint",
        "exportToSvg",
      ]) {
        expect(source, `${file}: ${banned}`).not.toContain(banned);
      }
    }
  });

  it("never reaches the SVG exporter or embedded font data URL", () => {
    for (const entry of ["index.js", "index.cjs"]) {
      const files = reachable(dist("controller", entry));
      expect(files.length, `reachable files for controller/${entry}`).toBeGreaterThan(0);
      for (const file of files) {
        const source = readFileSync(file, "utf8");
        for (const banned of [
          "exportToSvg",
          "svg/index",
          "data:font/woff2;base64",
          "TRACEKIT_INTER_EMBEDDED_FONT",
          "tracekit-inter.woff2",
          "base64,",
        ]) {
          expect(source, `${file}: ${banned}`).not.toContain(banned);
        }
      }
    }
  });

  it("is listed in SIDE-EFFECTS.md, file by file, with a no-side-effect statement", () => {
    const note = readFileSync(path.join(packageRoot, "SIDE-EFFECTS.md"), "utf8");
    const controllerFiles = readdirSync(path.join(packageRoot, "src", "controller")).filter((f) =>
      f.endsWith(".ts"),
    );
    expect(controllerFiles.sort()).toEqual([
      "box-zoom-overlay.ts",
      "broadcast-bridge.ts",
      "crosshair-controller.ts",
      "crosshair-overlay.ts",
      "crosshair-types.ts",
      "engine-controller.ts",
      "hysteresis.ts",
      "index.ts",
      "input-normalizer.ts",
      "interaction-types.ts",
      "invalidation-scheduler.ts",
      "measurement-marker-controller.ts",
      "measurement-marker-overlay.ts",
      "measurement-marker-types.ts",
      "range-selection-controller.ts",
      "range-selection-overlay.ts",
      "range-selection-types.ts",
      "types.ts",
      "viewport-interaction-controller.ts",
    ]);
    for (const file of controllerFiles) {
      const pattern = new RegExp(`controller/${file.replace(".", "\\.")}.*\\|\\s*none\\s*\\|`);
      expect(note, `SIDE-EFFECTS.md must document controller/${file} with side effect none`).toMatch(
        pattern,
      );
    }
  });
});
