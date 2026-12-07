#!/usr/bin/env node
// Real esbuild ESM tree-shaking & gzipped byte-ceiling verification gate (TD-8).
//
// Packs all publishable workspace packages into `.tgz` tarballs and extracts them into an
// isolated temporary `node_modules/@nmdevs/trace-kit-*` tree so `esbuild` bundles the exact published
// artifacts (`dist/*`, nested `exports`, `"sideEffects": false`) with zero fallback to `src/`.
//
// Enforces four invariants across all 13 representative consumer slices:
//   1. Zero bundler warnings (`warnings.length === 0`, including `[ignored-bare-import]`).
//   2. Anti-vacuity positive liveness (`rawBytes > 0`, `gzipBytes > 0`, required output &
//      contributing `metafile.outputs[*].inputs` markers).
//   3. Strict negative symbol/module isolation across minified bundle text, contributing
//      metafile inputs, and external imports.
//   4. Deterministic `zlib.gzipSync(..., { level: 9 }).byteLength <= slice.maxGzipBytes`.

import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { build as esbuildBuild } from "esbuild";
import { findWorkspacePackageDirs } from "./verify-catalog-discipline.mjs";

const VIRTUAL_ENTRY_FILENAME = "__treeshake_entry__.ts";
const PACKED_PACKAGES_DIRNAME = "packed-packages";
const GZIP_LEVEL = 9;

// Step 13.5 negative DCE markers (includes minification-surviving runtime literals).
const STEP_13_5_CORE_ANALYSIS_FORBIDDEN_MARKERS = Object.freeze([
  "SPEED_OF_LIGHT_M_S",
  "299792458",
  "interpolateSampleAtX",
  "refineExtremumVertex",
  "evaluateMarkerAnchor",
  "computeMarkerDelta",
  "detectPeaks",
  "extractOpticalFwhm",
  "extractOpticalQFactor",
  "extractOpticalFsr",
  "gap-before-crossing",
  "left-crossing-not-found",
  "half-prominence",
]);

const STEP_13_5_RENDERER_MARKER_FORBIDDEN_MARKERS = Object.freeze([
  "createMeasurementMarkerController",
  "createMeasurementMarkerOverlay",
  "DEFAULT_MEASUREMENT_MARKER_STYLE",
  "data-trace-kit-marker",
  "data-trace-kit-marker-id",
  "fwhm-bar",
  "delta-bar",
  "mod-click",
]);

// Step 14 negative DCE markers (includes minification-surviving runtime literals).
const STEP_14_CORE_WAFER_FORBIDDEN_MARKERS = Object.freeze([
  "createColorScaleLut",
  "fillColorScaleLut",
  "normalizeColorScaleValue",
  "viridis",
  "cividis",
  "coolwarm",
  "createWaferGeometry",
  "generateWaferGridPayload",
  "hitTestWaferMm",
  "computeWaferYieldSummary",
  "computeWaferRadialProfile",
  "computeWaferDelta",
]);

const STEP_14_RENDERER_WAFER_FORBIDDEN_MARKERS = Object.freeze([
  "Canvas2DWaferRenderer",
  "WebGL2WaferRenderer",
  "createWaferMapController",
  "data-trace-kit-wafer-host",
  "data-trace-kit-wafer-layer",
  "data-trace-kit-wafer-live",
  "u_lutTex",
  "isColorScaleNanBits",
  "sampleColorScaleLut",
  "wafer-webgl2-fallback",
]);

// Step 14.5 negative DCE markers (includes minification-surviving runtime literals).
const STEP_14_5_CORE_HEATMAP_FORBIDDEN_MARKERS = Object.freeze([
  "createMatrixDataPayload",
  "appendMatrixRow",
  "hitTestMatrixPoint",
  "extractMatrixRowToPayload",
  "computeMatrixStats",
  "downsampleMatrix",
]);

const STEP_14_5_RENDERER_HEATMAP_FORBIDDEN_MARKERS = Object.freeze([
  "Canvas2DHeatmapRenderer",
  "WebGL2HeatmapRenderer",
  "createHeatmapController",
  "data-trace-kit-heatmap-host",
  "data-trace-kit-heatmap-layer",
  "data-trace-kit-heatmap-live",
  "heatmap-webgl2-fallback",
  "u_hmDataTex",
  "u_hmTextureMode",
]);

/** @type {readonly import("./verify-treeshaking.d.mts").TreeshakingSlice[]} */
export const TREESHAKING_SLICES = Object.freeze([
  {
    id: "core-lttb",
    description: '@nmdevs/trace-kit-core { lttb }',
    entrySource: 'import { lttb } from "@nmdevs/trace-kit-core";\nexport const __tk_keep = [lttb];\n',
    external: [],
    maxGzipBytes: 2560,
    requiredOutputPatterns: ["threshold"],
    requiredInputPatterns: ["@nmdevs/trace-kit-core/dist/"],
    forbiddenOutputPatterns: [
      "rowsPerChunk",
      "exportCsv",
      "exportToCsv",
      "chunkBytes",
      "exportNpy",
      "exportToNpy",
      "cssWidth",
      "createViewportTransform",
      "INIT_SAB_ERROR",
      "KERNEL_ERROR",
      "handleDecimationMessage",
      "maxRows",
      "projectA11yTable",
      "formatA11yDomainSummary",
      "createCrosshairSyncBus",
      "resolveNearestSample",
      "attachBroadcastSync",
      "publishCrosshair",
      "subscribeCrosshair",
      "publishRange",
      "subscribeRange",
      "clearRange",
      "snapshotRangeState",
      "rangeListenerCount",
      "tk-sync-",
      "originId",
      "isGap",
      "sampleIndex",
      ...STEP_13_5_CORE_ANALYSIS_FORBIDDEN_MARKERS,
      ...STEP_14_CORE_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_5_CORE_HEATMAP_FORBIDDEN_MARKERS,
      "node:worker_threads",
      "d3-",
    ],
    forbiddenInputPatterns: [
      "@nmdevs/trace-kit-core/dist/worker",
      "@nmdevs/trace-kit-core/dist/node",
      "@nmdevs/trace-kit-renderers",
      "@nmdevs/trace-kit-vue",
      "@nmdevs/trace-kit-react",
      "d3-",
    ],
  },
  {
    id: "core-min-max",
    description: '@nmdevs/trace-kit-core { minMaxEnvelope }',
    entrySource:
      'import { minMaxEnvelope } from "@nmdevs/trace-kit-core";\nexport const __tk_keep = [minMaxEnvelope];\n',
    external: [],
    maxGzipBytes: 1536,
    requiredOutputPatterns: ["bucketCount"],
    requiredInputPatterns: ["@nmdevs/trace-kit-core/dist/"],
    forbiddenOutputPatterns: [
      "threshold",
      "lttb",
      "rowsPerChunk",
      "exportCsv",
      "exportToCsv",
      "chunkBytes",
      "exportNpy",
      "exportToNpy",
      "cssWidth",
      "createViewportTransform",
      "INIT_SAB_ERROR",
      "KERNEL_ERROR",
      "handleDecimationMessage",
      "maxRows",
      "projectA11yTable",
      "formatA11yDomainSummary",
      "createCrosshairSyncBus",
      "resolveNearestSample",
      "attachBroadcastSync",
      "publishCrosshair",
      "subscribeCrosshair",
      "publishRange",
      "subscribeRange",
      "clearRange",
      "snapshotRangeState",
      "rangeListenerCount",
      "tk-sync-",
      "originId",
      "isGap",
      "sampleIndex",
      ...STEP_13_5_CORE_ANALYSIS_FORBIDDEN_MARKERS,
      ...STEP_14_CORE_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_5_CORE_HEATMAP_FORBIDDEN_MARKERS,
      "node:worker_threads",
      "d3-",
    ],
    forbiddenInputPatterns: [
      "@nmdevs/trace-kit-core/dist/worker",
      "@nmdevs/trace-kit-core/dist/node",
      "@nmdevs/trace-kit-renderers",
      "@nmdevs/trace-kit-vue",
      "@nmdevs/trace-kit-react",
      "d3-",
    ],
  },
  {
    id: "core-worker",
    description: '@nmdevs/trace-kit-core/worker { handleDecimationMessage }',
    entrySource:
      'import { handleDecimationMessage } from "@nmdevs/trace-kit-core/worker";\nexport const __tk_keep = [handleDecimationMessage];\n',
    external: [],
    maxGzipBytes: 6144,
    requiredOutputPatterns: ["KERNEL_ERROR", "INIT_SAB_ERROR"],
    requiredInputPatterns: ["@nmdevs/trace-kit-core/dist/"],
    forbiddenOutputPatterns: [
      "rowsPerChunk",
      "exportCsv",
      "exportToCsv",
      "chunkBytes",
      "exportNpy",
      "exportToNpy",
      "cssWidth",
      "createViewportTransform",
      "maxRows",
      "projectA11yTable",
      "formatA11yDomainSummary",
      "createCrosshairSyncBus",
      "resolveNearestSample",
      "attachBroadcastSync",
      "publishCrosshair",
      "subscribeCrosshair",
      "publishRange",
      "subscribeRange",
      "clearRange",
      "snapshotRangeState",
      "rangeListenerCount",
      "tk-sync-",
      "originId",
      "isGap",
      "sampleIndex",
      ...STEP_13_5_CORE_ANALYSIS_FORBIDDEN_MARKERS,
      ...STEP_14_CORE_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_5_CORE_HEATMAP_FORBIDDEN_MARKERS,
      "node:worker_threads",
      "d3-",
    ],
    forbiddenInputPatterns: [
      "@nmdevs/trace-kit-core/dist/node",
      "@nmdevs/trace-kit-renderers",
      "@nmdevs/trace-kit-vue",
      "@nmdevs/trace-kit-react",
      "d3-",
    ],
  },
  {
    id: "renderers-canvas2d",
    description: '@nmdevs/trace-kit-renderers { Canvas2DRenderer }',
    entrySource:
      'import { Canvas2DRenderer } from "@nmdevs/trace-kit-renderers";\nexport const __tk_keep = [Canvas2DRenderer];\n',
    external: [],
    maxGzipBytes: 12288,
    requiredOutputPatterns: ["beginPath", "moveTo", "canvas2d"],
    requiredInputPatterns: ["@nmdevs/trace-kit-renderers/dist/index.js"],
    forbiddenOutputPatterns: [
      "WebGL2FigureRenderer",
      'getContext("webgl2"',
      "webgl2",
      "floatBitsToUint",
      "exportToSvg",
      "<svg",
      "data:font/woff2;base64",
      "TRACEKIT_INTER_EMBEDDED_FONT",
      "createSpectrumEngineController",
      "webgl2-fallback",
      "createCrosshairController",
      "createCrosshairOverlay",
      "createBrowserBroadcastBridge",
      "data-trace-kit-crosshair",
      "createRangeSelectionController",
      "createRangeSelectionOverlay",
      "data-trace-kit-selection",
      "data-trace-kit-selection-phase",
      "lost-pointer-capture",
      "sub-threshold",
      "minBrushSizeCss",
      "hideDuringGesture",
      "snapToSample",
      "BroadcastChannel",
      ...STEP_13_5_CORE_ANALYSIS_FORBIDDEN_MARKERS,
      ...STEP_13_5_RENDERER_MARKER_FORBIDDEN_MARKERS,
      ...STEP_14_CORE_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_RENDERER_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_5_CORE_HEATMAP_FORBIDDEN_MARKERS,
      ...STEP_14_5_RENDERER_HEATMAP_FORBIDDEN_MARKERS,
      "node:worker_threads",
      "d3-",
    ],
    forbiddenInputPatterns: [
      "@nmdevs/trace-kit-renderers/dist/webgl2",
      "@nmdevs/trace-kit-renderers/dist/svg",
      "@nmdevs/trace-kit-renderers/dist/font",
      "@nmdevs/trace-kit-renderers/dist/controller",
      "@nmdevs/trace-kit-renderers/dist/wafer",
      "@nmdevs/trace-kit-renderers/dist/heatmap",
      "@nmdevs/trace-kit-vue",
      "@nmdevs/trace-kit-react",
      "d3-",
    ],
  },
  {
    id: "renderers-svg",
    description: '@nmdevs/trace-kit-renderers/svg { exportToSvg }',
    entrySource:
      'import { exportToSvg } from "@nmdevs/trace-kit-renderers/svg";\nexport const __tk_keep = [exportToSvg];\n',
    external: [],
    maxGzipBytes: 12288,
    requiredOutputPatterns: ["<svg", "viewBox"],
    requiredInputPatterns: ["@nmdevs/trace-kit-renderers/dist/svg/index.js"],
    forbiddenOutputPatterns: [
      "Canvas2DRenderer",
      "canvas2d",
      "WebGL2FigureRenderer",
      'getContext("webgl2"',
      "webgl2",
      "floatBitsToUint",
      "data:font/woff2;base64",
      "TRACEKIT_INTER_EMBEDDED_FONT",
      "createSpectrumEngineController",
      "webgl2-fallback",
      "createCrosshairController",
      "createCrosshairOverlay",
      "createBrowserBroadcastBridge",
      "data-trace-kit-crosshair",
      "createRangeSelectionController",
      "createRangeSelectionOverlay",
      "data-trace-kit-selection",
      "data-trace-kit-selection-phase",
      "lost-pointer-capture",
      "sub-threshold",
      "minBrushSizeCss",
      "hideDuringGesture",
      "snapToSample",
      "BroadcastChannel",
      ...STEP_13_5_CORE_ANALYSIS_FORBIDDEN_MARKERS,
      ...STEP_13_5_RENDERER_MARKER_FORBIDDEN_MARKERS,
      ...STEP_14_CORE_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_RENDERER_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_5_CORE_HEATMAP_FORBIDDEN_MARKERS,
      ...STEP_14_5_RENDERER_HEATMAP_FORBIDDEN_MARKERS,
      "node:worker_threads",
      "d3-",
    ],
    forbiddenInputPatterns: [
      "@nmdevs/trace-kit-renderers/dist/index.js",
      "@nmdevs/trace-kit-renderers/dist/webgl2",
      "@nmdevs/trace-kit-renderers/dist/font",
      "@nmdevs/trace-kit-renderers/dist/controller",
      "@nmdevs/trace-kit-renderers/dist/wafer",
      "@nmdevs/trace-kit-renderers/dist/heatmap",
      "@nmdevs/trace-kit-vue",
      "@nmdevs/trace-kit-react",
      "d3-",
    ],
  },
  {
    id: "renderers-webgl2",
    description: '@nmdevs/trace-kit-renderers/webgl2 { WebGL2FigureRenderer }',
    entrySource:
      'import { WebGL2FigureRenderer } from "@nmdevs/trace-kit-renderers/webgl2";\nexport const __tk_keep = [WebGL2FigureRenderer];\n',
    external: [],
    maxGzipBytes: 18432,
    requiredOutputPatterns: ["WebGL2FigureRenderer", "webgl2", "floatBitsToUint"],
    requiredInputPatterns: ["@nmdevs/trace-kit-renderers/dist/webgl2/index.js"],
    forbiddenOutputPatterns: [
      "Canvas2DRenderer",
      "canvas2d",
      "exportToSvg",
      "<svg",
      "data:font/woff2;base64",
      "TRACEKIT_INTER_EMBEDDED_FONT",
      "createSpectrumEngineController",
      "webgl2-fallback",
      "createCrosshairController",
      "createCrosshairOverlay",
      "createBrowserBroadcastBridge",
      "data-trace-kit-crosshair",
      "createRangeSelectionController",
      "createRangeSelectionOverlay",
      "data-trace-kit-selection",
      "data-trace-kit-selection-phase",
      "lost-pointer-capture",
      "sub-threshold",
      "minBrushSizeCss",
      "hideDuringGesture",
      "snapToSample",
      "BroadcastChannel",
      ...STEP_13_5_CORE_ANALYSIS_FORBIDDEN_MARKERS,
      ...STEP_13_5_RENDERER_MARKER_FORBIDDEN_MARKERS,
      ...STEP_14_CORE_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_RENDERER_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_5_CORE_HEATMAP_FORBIDDEN_MARKERS,
      ...STEP_14_5_RENDERER_HEATMAP_FORBIDDEN_MARKERS,
      "node:worker_threads",
      "d3-",
    ],
    forbiddenInputPatterns: [
      "@nmdevs/trace-kit-renderers/dist/index.js",
      "@nmdevs/trace-kit-renderers/dist/svg",
      "@nmdevs/trace-kit-renderers/dist/font",
      "@nmdevs/trace-kit-renderers/dist/controller",
      "@nmdevs/trace-kit-renderers/dist/wafer",
      "@nmdevs/trace-kit-renderers/dist/heatmap",
      "@nmdevs/trace-kit-vue",
      "@nmdevs/trace-kit-react",
      "d3-",
    ],
  },
  {
    id: "renderers-controller",
    description: '@nmdevs/trace-kit-renderers/controller { createSpectrumEngineController }',
    entrySource:
      'import { createSpectrumEngineController } from "@nmdevs/trace-kit-renderers/controller";\nexport const __tk_keep = [createSpectrumEngineController];\n',
    external: [],
    maxGzipBytes: 26624,
    requiredOutputPatterns: ["canvas2d", "webgl2", "webgl2-fallback"],
    requiredInputPatterns: ["@nmdevs/trace-kit-renderers/dist/controller/index.js"],
    forbiddenOutputPatterns: [
      "exportToSvg",
      "<svg",
      "data:font/woff2;base64",
      "TRACEKIT_INTER_EMBEDDED_FONT",
      "createCrosshairController",
      "createCrosshairOverlay",
      "createBrowserBroadcastBridge",
      "data-trace-kit-crosshair",
      "createRangeSelectionController",
      "createRangeSelectionOverlay",
      "data-trace-kit-selection",
      "data-trace-kit-selection-phase",
      "lost-pointer-capture",
      "sub-threshold",
      "minBrushSizeCss",
      "hideDuringGesture",
      "snapToSample",
      "BroadcastChannel",
      "publishCrosshair",
      "publishRange",
      "subscribeRange",
      "tk-sync-",
      ...STEP_13_5_CORE_ANALYSIS_FORBIDDEN_MARKERS,
      ...STEP_13_5_RENDERER_MARKER_FORBIDDEN_MARKERS,
      ...STEP_14_CORE_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_RENDERER_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_5_CORE_HEATMAP_FORBIDDEN_MARKERS,
      ...STEP_14_5_RENDERER_HEATMAP_FORBIDDEN_MARKERS,
      "node:worker_threads",
      "d3-",
    ],
    forbiddenInputPatterns: [
      "@nmdevs/trace-kit-renderers/dist/svg",
      "@nmdevs/trace-kit-renderers/dist/font",
      "@nmdevs/trace-kit-renderers/dist/wafer",
      "@nmdevs/trace-kit-renderers/dist/heatmap",
      "@nmdevs/trace-kit-core/dist/node",
      "@nmdevs/trace-kit-vue",
      "@nmdevs/trace-kit-react",
      "d3-",
    ],
  },
  {
    id: "vue-snapshot-domain",
    description: '@nmdevs/trace-kit-vue { snapshotDomain } (external vue)',
    entrySource:
      'import { snapshotDomain } from "@nmdevs/trace-kit-vue";\nexport const __tk_keep = [snapshotDomain];\n',
    external: ["vue"],
    maxGzipBytes: 1024,
    requiredOutputPatterns: ["Object.freeze", "xMin", "xMax", "yMin", "yMax"],
    requiredInputPatterns: ["@nmdevs/trace-kit-vue/dist/index.js"],
    forbiddenOutputPatterns: [
      "data-trace-kit-viewer",
      "data-trace-kit-a11y",
      "TraceSpectrumViewer",
      "useSpectrumEngine",
      "createSpectrumEngineController",
      "webgl2-fallback",
      "WebGL2FigureRenderer",
      "Canvas2DRenderer",
      "exportToSvg",
      "<svg",
      "data:font/woff2;base64",
      "TRACEKIT_INTER_EMBEDDED_FONT",
      "createCrosshairController",
      "data-trace-kit-crosshair",
      "publishCrosshair",
      "createRangeSelectionController",
      "data-trace-kit-selection",
      "publishRange",
      ...STEP_13_5_CORE_ANALYSIS_FORBIDDEN_MARKERS,
      ...STEP_13_5_RENDERER_MARKER_FORBIDDEN_MARKERS,
      ...STEP_14_CORE_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_RENDERER_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_5_CORE_HEATMAP_FORBIDDEN_MARKERS,
      ...STEP_14_5_RENDERER_HEATMAP_FORBIDDEN_MARKERS,
      "react",
      "d3-",
    ],
    forbiddenInputPatterns: [
      "@nmdevs/trace-kit-renderers/",
      "@nmdevs/trace-kit-renderers/dist/wafer",
      "@nmdevs/trace-kit-renderers/dist/heatmap",
      "@nmdevs/trace-kit-core/",
      "@nmdevs/trace-kit-react",
      "react",
      "d3-",
    ],
  },
  {
    id: "vue-use-spectrum-engine",
    description: '@nmdevs/trace-kit-vue { useSpectrumEngine } (external vue)',
    entrySource:
      'import { useSpectrumEngine } from "@nmdevs/trace-kit-vue";\nexport const __tk_keep = [useSpectrumEngine];\n',
    external: ["vue"],
    maxGzipBytes: 40960,
    requiredOutputPatterns: ["webgl2-fallback", "retryWebGL2", "shallowRef"],
    requiredInputPatterns: [
      "@nmdevs/trace-kit-vue/dist/index.js",
      "@nmdevs/trace-kit-renderers/dist/controller/index.js",
    ],
    forbiddenOutputPatterns: [
      "data-trace-kit-viewer",
      "data-trace-kit-a11y",
      "TraceSpectrumViewer",
      "A11yRegion",
      "projectA11yTable",
      "maxRows",
      "exportToSvg",
      "<svg",
      "data:font/woff2;base64",
      "TRACEKIT_INTER_EMBEDDED_FONT",
      ...STEP_13_5_CORE_ANALYSIS_FORBIDDEN_MARKERS,
      ...STEP_13_5_RENDERER_MARKER_FORBIDDEN_MARKERS,
      ...STEP_14_CORE_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_RENDERER_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_5_CORE_HEATMAP_FORBIDDEN_MARKERS,
      ...STEP_14_5_RENDERER_HEATMAP_FORBIDDEN_MARKERS,
      "react",
      "d3-",
    ],
    forbiddenInputPatterns: [
      "@nmdevs/trace-kit-renderers/dist/svg",
      "@nmdevs/trace-kit-renderers/dist/font",
      "@nmdevs/trace-kit-renderers/dist/wafer",
      "@nmdevs/trace-kit-renderers/dist/heatmap",
      "@nmdevs/trace-kit-react",
      "react",
      "d3-",
    ],
  },
  {
    id: "react-snapshot-domain",
    description: '@nmdevs/trace-kit-react { snapshotDomain } (external react)',
    entrySource:
      'import { snapshotDomain } from "@nmdevs/trace-kit-react";\nexport const __tk_keep = [snapshotDomain];\n',
    external: ["react"],
    maxGzipBytes: 1024,
    requiredOutputPatterns: ["Object.freeze", "xMin", "xMax", "yMin", "yMax"],
    requiredInputPatterns: ["@nmdevs/trace-kit-react/dist/index.js"],
    forbiddenOutputPatterns: [
      "data-trace-kit-viewer",
      "data-trace-kit-a11y",
      "TraceSpectrumViewer",
      "useSpectrumEngine",
      "createSpectrumEngineController",
      "webgl2-fallback",
      "WebGL2FigureRenderer",
      "Canvas2DRenderer",
      "exportToSvg",
      "<svg",
      "data:font/woff2;base64",
      "TRACEKIT_INTER_EMBEDDED_FONT",
      "createCrosshairController",
      "data-trace-kit-crosshair",
      "publishCrosshair",
      "createRangeSelectionController",
      "data-trace-kit-selection",
      "publishRange",
      ...STEP_13_5_CORE_ANALYSIS_FORBIDDEN_MARKERS,
      ...STEP_13_5_RENDERER_MARKER_FORBIDDEN_MARKERS,
      ...STEP_14_CORE_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_RENDERER_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_5_CORE_HEATMAP_FORBIDDEN_MARKERS,
      ...STEP_14_5_RENDERER_HEATMAP_FORBIDDEN_MARKERS,
      "vue",
      "d3-",
    ],
    forbiddenInputPatterns: [
      "@nmdevs/trace-kit-renderers/",
      "@nmdevs/trace-kit-renderers/dist/wafer",
      "@nmdevs/trace-kit-renderers/dist/heatmap",
      "@nmdevs/trace-kit-core/",
      "@nmdevs/trace-kit-vue",
      "vue",
      "d3-",
    ],
  },
  {
    id: "react-use-spectrum-engine",
    description: '@nmdevs/trace-kit-react { useSpectrumEngine } (external react)',
    entrySource:
      'import { useSpectrumEngine } from "@nmdevs/trace-kit-react";\nexport const __tk_keep = [useSpectrumEngine];\n',
    external: ["react"],
    maxGzipBytes: 40960,
    requiredOutputPatterns: ["webgl2-fallback", "retryWebGL2", "useSyncExternalStore"],
    requiredInputPatterns: [
      "@nmdevs/trace-kit-react/dist/index.js",
      "@nmdevs/trace-kit-renderers/dist/controller/index.js",
    ],
    forbiddenOutputPatterns: [
      "data-trace-kit-viewer",
      "data-trace-kit-a11y",
      "TraceSpectrumViewer",
      "A11yHost",
      "projectA11yTable",
      "maxRows",
      "exportToSvg",
      "<svg",
      "data:font/woff2;base64",
      "TRACEKIT_INTER_EMBEDDED_FONT",
      ...STEP_13_5_CORE_ANALYSIS_FORBIDDEN_MARKERS,
      ...STEP_13_5_RENDERER_MARKER_FORBIDDEN_MARKERS,
      ...STEP_14_CORE_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_RENDERER_WAFER_FORBIDDEN_MARKERS,
      ...STEP_14_5_CORE_HEATMAP_FORBIDDEN_MARKERS,
      ...STEP_14_5_RENDERER_HEATMAP_FORBIDDEN_MARKERS,
      "vue",
      "d3-",
    ],
    forbiddenInputPatterns: [
      "@nmdevs/trace-kit-renderers/dist/svg",
      "@nmdevs/trace-kit-renderers/dist/font",
      "@nmdevs/trace-kit-renderers/dist/wafer",
      "@nmdevs/trace-kit-renderers/dist/heatmap",
      "@nmdevs/trace-kit-vue",
      "vue",
      "d3-",
    ],
  },
  {
    id: "renderers-wafer",
    description: '@nmdevs/trace-kit-renderers/wafer { createWaferMapController }',
    entrySource:
      'import { createWaferMapController } from "@nmdevs/trace-kit-renderers/wafer";\nexport const __tk_keep = [createWaferMapController];\n',
    external: [],
    maxGzipBytes: 24576,
    requiredOutputPatterns: [
      "data-trace-kit-wafer-host",
      "data-trace-kit-wafer-layer",
      "u_lutTex",
    ],
    requiredInputPatterns: ["@nmdevs/trace-kit-renderers/dist/wafer"],
    forbiddenOutputPatterns: [
      "Canvas2DRenderer",
      "WebGL2FigureRenderer",
      "exportToSvg",
      "<svg",
      "data:font/woff2;base64",
      "TRACEKIT_INTER_EMBEDDED_FONT",
      "createSpectrumEngineController",
      "exportToCsv",
      "exportToNpy",
      "detectPeaks",
      "createCrosshairSyncBus",
      ...STEP_13_5_RENDERER_MARKER_FORBIDDEN_MARKERS,
      ...STEP_14_5_CORE_HEATMAP_FORBIDDEN_MARKERS,
      ...STEP_14_5_RENDERER_HEATMAP_FORBIDDEN_MARKERS,
      "node:worker_threads",
      "d3-",
    ],
    forbiddenInputPatterns: [
      "@nmdevs/trace-kit-renderers/dist/svg",
      "@nmdevs/trace-kit-renderers/dist/font",
      "@nmdevs/trace-kit-renderers/dist/webgl2",
      "@nmdevs/trace-kit-renderers/dist/controller",
      "@nmdevs/trace-kit-renderers/dist/heatmap",
      "@nmdevs/trace-kit-core/dist/worker",
      "@nmdevs/trace-kit-core/dist/node",
      "@nmdevs/trace-kit-vue",
      "@nmdevs/trace-kit-react",
      "d3-",
    ],
  },
  {
    id: "renderers-heatmap",
    description: '@nmdevs/trace-kit-renderers/heatmap { createHeatmapController }',
    entrySource:
      'import { createHeatmapController } from "@nmdevs/trace-kit-renderers/heatmap";\nexport const __tk_keep = [createHeatmapController];\n',
    external: [],
    maxGzipBytes: 24576,
    requiredOutputPatterns: [
      "data-trace-kit-heatmap-host",
      "data-trace-kit-heatmap-layer",
      "u_hmDataTex",
      "u_lutTex",
    ],
    requiredInputPatterns: ["@nmdevs/trace-kit-renderers/dist/heatmap"],
    forbiddenOutputPatterns: [
      "Canvas2DRenderer",
      "WebGL2FigureRenderer",
      "exportToSvg",
      "<svg",
      "data:font/woff2;base64",
      "TRACEKIT_INTER_EMBEDDED_FONT",
      "createSpectrumEngineController",
      "Canvas2DWaferRenderer",
      "WebGL2WaferRenderer",
      "createWaferMapController",
      "exportToCsv",
      "exportToNpy",
      "detectPeaks",
      ...STEP_13_5_RENDERER_MARKER_FORBIDDEN_MARKERS,
      "node:worker_threads",
      "d3-",
    ],
    forbiddenInputPatterns: [
      "@nmdevs/trace-kit-renderers/dist/svg",
      "@nmdevs/trace-kit-renderers/dist/font",
      "@nmdevs/trace-kit-renderers/dist/webgl2",
      "@nmdevs/trace-kit-renderers/dist/controller",
      "@nmdevs/trace-kit-renderers/dist/wafer",
      "@nmdevs/trace-kit-core/dist/worker",
      "@nmdevs/trace-kit-core/dist/node",
      "@nmdevs/trace-kit-vue",
      "@nmdevs/trace-kit-react",
      "d3-",
    ],
  },
]);

function normalizePath(filePath) {
  return filePath.replace(/\\/g, "/");
}

function formatEsbuildWarning(warning) {
  const prefix = warning.id ? `[${warning.id}] ` : "";
  const loc =
    warning.location && warning.location.file
      ? ` (${warning.location.file}:${String(warning.location.line)})`
      : "";
  return `${prefix}${warning.text}${loc}`;
}

function discoverPublishablePackages(repoRoot) {
  const workspaceYamlPath = path.join(repoRoot, "pnpm-workspace.yaml");
  const workspaceYamlText = readFileSync(workspaceYamlPath, "utf8");
  const packageDirs = findWorkspacePackageDirs(workspaceYamlText);
  const publishable = [];

  for (const relDir of packageDirs) {
    const absDir = path.join(repoRoot, relDir);
    const pkgJsonPath = path.join(absDir, "package.json");
    let pkg;
    try {
      pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8"));
    } catch {
      continue;
    }
    if (pkg.private === true || typeof pkg.name !== "string" || pkg.name.length === 0) {
      continue;
    }
    publishable.push({ name: pkg.name, dir: relDir, absDir });
  }

  return publishable;
}

function packAndExtractWorkspace(repoRoot, tmpRoot) {
  const publishable = discoverPublishablePackages(repoRoot);
  if (publishable.length === 0) {
    throw new Error(`No publishable workspace packages discovered under ${repoRoot}.`);
  }

  const tarballsRoot = path.join(tmpRoot, "tarballs");
  const consumerDir = path.join(tmpRoot, "consumer");
  const packedPackagesRoot = path.join(consumerDir, PACKED_PACKAGES_DIRNAME);
  mkdirSync(tarballsRoot, { recursive: true });
  mkdirSync(packedPackagesRoot, { recursive: true });
  writeFileSync(
    path.join(consumerDir, "package.json"),
    JSON.stringify({ name: "trace-kit-treeshake-consumer", private: true, type: "module" }),
  );

  for (let i = 0; i < publishable.length; i += 1) {
    const pkg = publishable[i];
    const pkgTarDir = path.join(tarballsRoot, `pkg-${String(i)}`);
    mkdirSync(pkgTarDir, { recursive: true });

    execFileSync("pnpm", ["pack", "--pack-destination", pkgTarDir], {
      cwd: pkg.absDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });

    const tarballs = readdirSync(pkgTarDir).filter((entry) => entry.endsWith(".tgz"));
    if (tarballs.length !== 1) {
      throw new Error(
        `Expected exactly 1 tarball from pnpm pack for ${pkg.name}; found ${String(tarballs.length)}.`,
      );
    }

    const tgzPath = path.join(pkgTarDir, tarballs[0]);
    // Extract outside `node_modules` and resolve via esbuild `nodePaths` so esbuild does NOT
    // suppress `[ignored-bare-import]` or other bundler warnings inside the unpacked packages.
    const targetDir = path.join(packedPackagesRoot, ...pkg.name.split("/"));
    mkdirSync(targetDir, { recursive: true });

    execFileSync("tar", ["-xzf", tgzPath, "-C", targetDir, "--strip-components=1"], {
      stdio: ["ignore", "pipe", "pipe"],
    });
  }

  return realpathSync(consumerDir);
}

export async function bundleTreeshakingSlice(resolveDir, slice) {
  const realResolveDir = realpathSync(resolveDir);
  const entrySourcefile = path.join(realResolveDir, VIRTUAL_ENTRY_FILENAME);
  const packedPackagesDir = path.join(realResolveDir, PACKED_PACKAGES_DIRNAME);
  const nodePaths = existsSync(packedPackagesDir) ? [packedPackagesDir] : [];

  const result = await esbuildBuild({
    stdin: {
      contents: slice.entrySource,
      resolveDir: realResolveDir,
      loader: "ts",
      sourcefile: entrySourcefile,
    },
    absWorkingDir: realResolveDir,
    nodePaths,
    bundle: true,
    format: "esm",
    platform: "browser",
    treeShaking: true,
    minify: true,
    write: false,
    metafile: true,
    external: [...slice.external],
    logLevel: "silent",
  });

  if (!result.outputFiles || result.outputFiles.length === 0) {
    throw new Error(`esbuild produced no outputFiles for slice "${slice.id}".`);
  }

  const outputFile = result.outputFiles[0];
  const rawBytes = outputFile.contents.byteLength;
  const gzipBytes =
    rawBytes === 0 ? 0 : zlib.gzipSync(outputFile.contents, { level: GZIP_LEVEL }).byteLength;

  const metafileInputs = result.metafile
    ? Object.keys(result.metafile.inputs).map(normalizePath)
    : [];

  const contributingInputs = [];
  const externalImports = [];

  if (result.metafile) {
    for (const outputMeta of Object.values(result.metafile.outputs)) {
      for (const [inputPath, info] of Object.entries(outputMeta.inputs)) {
        const normalized = normalizePath(inputPath);
        if (info.bytesInOutput > 0 && !normalized.endsWith(VIRTUAL_ENTRY_FILENAME)) {
          contributingInputs.push(normalized);
        }
      }
      for (const imp of outputMeta.imports) {
        if (imp.external) {
          externalImports.push(imp.path);
        }
      }
    }
  }

  return {
    sliceId: slice.id,
    code: outputFile.text,
    rawBytes,
    gzipBytes,
    warnings: result.warnings.map(formatEsbuildWarning),
    metafileInputs,
    contributingInputs,
    externalImports,
  };
}

export function evaluateTreeshakingSlice(buildResult, slice) {
  const violations = [];

  // 1. Zero bundler warnings (permanently guards against [ignored-bare-import] regressions).
  if (buildResult.warnings.length > 0) {
    violations.push(
      `Slice "${slice.id}" emitted ${String(buildResult.warnings.length)} esbuild warning(s): ${buildResult.warnings.join(" | ")}`,
    );
  }

  // 2. Anti-vacuity positive liveness (checked BEFORE negative exclusions).
  if (
    buildResult.rawBytes <= 0 ||
    buildResult.gzipBytes <= 0 ||
    buildResult.code.trim().length === 0
  ) {
    violations.push(
      `Slice "${slice.id}" failed anti-vacuity positive liveness: bundle is empty (rawBytes=${String(buildResult.rawBytes)}, gzipBytes=${String(buildResult.gzipBytes)}).`,
    );
  }

  if (slice.requiredOutputPatterns.length + slice.requiredInputPatterns.length === 0) {
    violations.push(
      `Slice "${slice.id}" declares zero positive liveness markers (vacuous slice configuration).`,
    );
  }

  for (const marker of slice.requiredOutputPatterns) {
    if (!buildResult.code.includes(marker)) {
      violations.push(
        `Slice "${slice.id}" failed positive liveness: missing required output marker "${marker}".`,
      );
    }
  }

  for (const inputPattern of slice.requiredInputPatterns) {
    const matched = buildResult.contributingInputs.some((inputPath) =>
      inputPath.includes(inputPattern),
    );
    if (!matched) {
      violations.push(
        `Slice "${slice.id}" failed positive liveness: no contributing metafile input matched "${inputPattern}" (contributing: [${buildResult.contributingInputs.join(", ")}]).`,
      );
    }
  }

  // 3. Strict negative symbol/module isolation (output text, contributing inputs, external imports).
  for (const forbidden of slice.forbiddenOutputPatterns) {
    if (buildResult.code.includes(forbidden)) {
      violations.push(
        `Slice "${slice.id}" leaked forbidden output marker "${forbidden}" into minified bundle.`,
      );
    }
  }

  for (const forbiddenInput of slice.forbiddenInputPatterns) {
    const offendingInput = buildResult.contributingInputs.find((inputPath) =>
      inputPath.includes(forbiddenInput),
    );
    if (offendingInput !== undefined) {
      violations.push(
        `Slice "${slice.id}" retained forbidden contributing metafile input "${offendingInput}" (matched "${forbiddenInput}").`,
      );
    }

    const offendingExternal = buildResult.externalImports.find(
      (ext) => ext === forbiddenInput || ext.includes(forbiddenInput),
    );
    if (offendingExternal !== undefined) {
      violations.push(
        `Slice "${slice.id}" retained forbidden external import "${offendingExternal}" (matched "${forbiddenInput}").`,
      );
    }
  }

  // 4. Deterministic gzipped byte-size ceiling.
  if (buildResult.gzipBytes > slice.maxGzipBytes) {
    violations.push(
      `Slice "${slice.id}" exceeded gzipped byte ceiling: ${String(buildResult.gzipBytes)} B > ${String(slice.maxGzipBytes)} B.`,
    );
  }

  return {
    sliceId: slice.id,
    description: slice.description,
    rawBytes: buildResult.rawBytes,
    gzipBytes: buildResult.gzipBytes,
    maxGzipBytes: slice.maxGzipBytes,
    warnings: buildResult.warnings,
    ok: violations.length === 0,
    violations,
  };
}

export async function runTreeshakingSlices(resolveDir, slices = TREESHAKING_SLICES) {
  if (!Array.isArray(slices) || slices.length === 0) {
    const message = "Treeshaking gate requires at least one slice (received 0).";
    return {
      ok: false,
      exitCode: 1,
      results: [],
      failures: [message],
    };
  }

  const results = [];
  const failures = [];

  for (const slice of slices) {
    try {
      const built = await bundleTreeshakingSlice(resolveDir, slice);
      const evaluation = evaluateTreeshakingSlice(built, slice);
      results.push(evaluation);
      if (!evaluation.ok) {
        failures.push(...evaluation.violations);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      const violation = `Slice "${slice.id}" failed to bundle: ${detail}`;
      results.push({
        sliceId: slice.id,
        description: slice.description,
        rawBytes: 0,
        gzipBytes: 0,
        maxGzipBytes: slice.maxGzipBytes,
        warnings: [],
        ok: false,
        violations: [violation],
      });
      failures.push(violation);
    }
  }

  const ok = failures.length === 0;
  return {
    ok,
    exitCode: ok ? 0 : 1,
    results,
    failures,
  };
}

export async function runTreeshakingGate(repoRoot, slices = TREESHAKING_SLICES) {
  if (!Array.isArray(slices) || slices.length === 0) {
    const message = "Treeshaking gate requires at least one slice (received 0).";
    return {
      ok: false,
      exitCode: 1,
      results: [],
      failures: [message],
    };
  }

  const tmpRoot = mkdtempSync(path.join(os.tmpdir(), "trace-kit-treeshake-gate-"));
  try {
    const consumerDir = packAndExtractWorkspace(repoRoot, tmpRoot);
    return await runTreeshakingSlices(consumerDir, slices);
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true });
  }
}

export function formatTreeshakingReport(report) {
  const headers = ["Slice", "Raw (B)", "Gzip (B)", "Ceiling (B)", "Warnings", "Status"];
  const rows = report.results.map((r) => [
    r.sliceId,
    String(r.rawBytes),
    String(r.gzipBytes),
    String(r.maxGzipBytes),
    String(r.warnings.length),
    r.ok ? "PASS" : "FAIL",
  ]);

  const widths = headers.map((header, colIdx) =>
    Math.max(header.length, ...rows.map((row) => row[colIdx].length)),
  );

  const formatRow = (cols) =>
    cols
      .map((val, idx) => (idx === 0 || idx === 5 ? val.padEnd(widths[idx]) : val.padStart(widths[idx])))
      .join("  ");

  const lines = [
    formatRow(headers),
    widths.map((w) => "-".repeat(w)).join("  "),
    ...rows.map(formatRow),
  ];

  const passedCount = report.results.filter((r) => r.ok).length;
  const totalWarnings = report.results.reduce((sum, r) => sum + r.warnings.length, 0);
  lines.push("");
  lines.push(
    `Treeshaking gate: ${String(passedCount)}/${String(report.results.length)} slices passed (${String(totalWarnings)} warnings)`,
  );

  if (report.failures.length > 0) {
    lines.push("");
    lines.push("Violations:");
    for (const failure of report.failures) {
      lines.push(`  - ${failure}`);
    }
  }

  return lines.join("\n");
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const repoRoot = path.resolve(fileURLToPath(import.meta.url), "../..");
  const report = await runTreeshakingGate(repoRoot, TREESHAKING_SLICES);
  const output = formatTreeshakingReport(report);
  if (report.ok) {
    console.log(output);
  } else {
    console.error(output);
  }
  process.exitCode = report.exitCode;
}
