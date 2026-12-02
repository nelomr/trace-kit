# Capability: treeshaking-bundle-gate

> Changes: `package-exports-and-treeshaking-gates` (initial, Roadmap Step 12 — real `esbuild` ESM bundling, zero-warning gate, anti-vacuity positive liveness, strict DCE isolation, and gzipped byte ceilings across 11 consumer slices); `crosshair-sync-bus` (Roadmap Step 13 — extended negative DCE isolation markers including minification-surviving literals across unrelated slices with all 11 Step 12 gzipped byte ceilings preserved); `range-selection-events` (Roadmap Step 13.3 — extended negative DCE isolation markers including minification-surviving literals for Step 13.3 range-selection modules across unrelated consumer slices while keeping all 11 Step 12 gzipped byte ceilings strictly unchanged and 0 esbuild warnings); `analytical-measurement-markers` (Roadmap Step 13.5 — extended negative DCE isolation markers including minification-surviving literals for Step 13.5 core analysis and renderer measurement-marker modules across all 11 consumer slices while keeping all 11 Step 12 gzipped byte ceilings strictly unchanged and `+0 B` adapter code delta on `@trace-kit/vue` and `@trace-kit/react`).

## Requirements

### Requirement: Real ESM Production Bundling Across All Four Publishable Packages
`scripts/verify-treeshaking.mjs` (invoked via root `package.json` script `"verify:treeshaking"`) MUST execute real `esbuild` production ESM builds (`bundle: true`, `format: "esm"`, `treeShaking: true`, `minify: true`, `metafile: true`) across `11` representative consumer import slices spanning all four publishable packages (`@trace-kit/core`, `@trace-kit/renderers`, `@trace-kit/vue`, and `@trace-kit/react`). Framework peer dependencies (`vue` for `@trace-kit/vue` slices; `react` for `@trace-kit/react` slices) MUST be marked `external`, while all internal `@trace-kit/*` package code MUST be bundled from the built/packed workspace artifacts so transitive dead-code elimination is measured end-to-end. If zero slices execute or any slice fails to bundle, the script MUST exit non-zero.

#### Scenario: All 11 representative consumer slices bundle cleanly with `esbuild`
- **GIVEN**: built artifacts for `@trace-kit/core`, `@trace-kit/renderers`, `@trace-kit/vue`, and `@trace-kit/react`
- **WHEN**: `node scripts/verify-treeshaking.mjs` runs
- **THEN**: all `11` consumer slices across all four packages compile cleanly via `esbuild` with `bundle: true`, `format: "esm"`, `treeShaking: true`, `minify: true`, and `metafile: true`, printing a summary line reporting `11/11` passing slices and exiting `0`

#### Scenario: Zero executed slices or an unresolved entrypoint fails the gate
- **GIVEN**: a slice list fixture that is empty (`[]`) or imports a non-existent `@trace-kit/*` subpath
- **WHEN**: the slice runner exported by `scripts/verify-treeshaking.mjs` evaluates the fixture
- **THEN**: it rejects with a non-zero failure status rather than passing vacuously

### Requirement: Zero Bundler Warnings Including `[ignored-bare-import]` Elimination
Every `esbuild` build across all `11` representative consumer slices MUST emit zero warnings (`result.warnings.length === 0`). Any bundler warning — specifically including `[ignored-bare-import]` caused by bare side-effect-only chunk imports under `"sideEffects": false` — MUST fail the gate with a non-zero exit code and print the offending slice name and warning text.

#### Scenario: All 11 consumer slices emit zero esbuild warnings
- **GIVEN**: `@trace-kit/renderers` built with zero bare ESM chunk imports alongside built `@trace-kit/core`, `@trace-kit/vue`, and `@trace-kit/react`
- **WHEN**: `node scripts/verify-treeshaking.mjs` bundles all `11` slices (including `@trace-kit/renderers/webgl2`, `@trace-kit/renderers/controller`, `@trace-kit/vue`, and `@trace-kit/react`)
- **THEN**: every slice records `warnings.length === 0`, with zero `[ignored-bare-import]` diagnostics

#### Scenario: A package emitting a bare chunk import under `sideEffects: false` fails the zero-warning gate
- **GIVEN**: a temporary negative fixture package declaring `"sideEffects": false` whose ESM entry contains a bare side-effect-only relative import (`import "./unused-chunk.js";`)
- **WHEN**: the tree-shaking evaluator exported by `scripts/verify-treeshaking.mjs` bundles a consumer slice importing that fixture
- **THEN**: `esbuild` emits an `[ignored-bare-import]` warning and the evaluator fails the slice citing the non-zero warning count

### Requirement: Anti-Vacuity Positive Liveness Verification Per Slice
Every consumer slice fixture in `scripts/verify-treeshaking.mjs` MUST actively reference/export its requested symbol so `esbuild` cannot dead-code-eliminate the slice entry itself. Before evaluating negative symbol exclusions, the gate MUST assert for every slice that:
1. Minified raw output bytes and gzipped output bytes are both strictly greater than `0`.
2. At least one declared positive liveness marker (expected execution symbol, output pattern, or `esbuild` `metafile.inputs` path belonging to the target package) is present in the bundled result.

#### Scenario: Every slice retains non-empty bundled code and positive liveness evidence
- **GIVEN**: all `11` representative slices evaluated by `scripts/verify-treeshaking.mjs`
- **WHEN**: the evaluator inspects each bundled output and `esbuild` metafile
- **THEN**: every slice has `rawBytes > 0`, `gzipBytes > 0`, and matches its declared positive liveness markers before negative exclusion checks run

#### Scenario: A vacuous empty bundle fails positive liveness verification
- **GIVEN**: a slice fixture whose entry imports a symbol without using or re-exporting it (producing a `0`-byte or empty minified output)
- **WHEN**: the slice evaluator in `scripts/verify-treeshaking.mjs` validates that bundle result
- **THEN**: it fails the slice on the anti-vacuity positive liveness check even though all negative symbol assertions would trivially hold

### Requirement: Strict Negative Symbol and Cross-Subpath Dead-Code Isolation
For each of the `11` representative consumer slices, `scripts/verify-treeshaking.mjs` MUST inspect both the bundled minified ESM output text (checking both identifier names and minification-surviving property/string/numeric literals) and the `esbuild` `metafile.inputs` map to prove that unreachable subsystems — including Step 13 sync/crosshair modules, Step 13.3 range-selection modules, AND Step 13.5 core analysis and measurement-marker overlay/controller modules — are 100% eliminated:

Let the Step 13.5 core analysis forbidden markers be:
`SPEED_OF_LIGHT_M_S`, `299792458`, `interpolateSampleAtX`, `refineExtremumVertex`, `evaluateMarkerAnchor`, `computeMarkerDelta`, `detectPeaks`, `extractOpticalFwhm`, `extractOpticalQFactor`, `extractOpticalFsr`, `gap-before-crossing`, `left-crossing-not-found`, `half-prominence`.

Let the Step 13.5 renderer measurement-marker forbidden markers be:
`createMeasurementMarkerController`, `createMeasurementMarkerOverlay`, `DEFAULT_MEASUREMENT_MARKER_STYLE`, `data-trace-kit-marker`, `data-trace-kit-marker-id`, `fwhm-bar`, `delta-bar`, `mod-click`.

1. `@trace-kit/core` (`{ lttb }`): MUST exclude CSV/NPY exporters (`exportToCsv`, `exportToNpy`), `projectA11yTable`, `createViewportTransform`, `handleDecimationMessage`, `node:worker_threads`, `d3-`, Step 13 sync/lookup markers (`createCrosshairSyncBus`, `resolveNearestSample`, `attachBroadcastSync`, `publishCrosshair`, `subscribeCrosshair`, `tk-sync-`, `originId`, `isGap`, `sampleIndex`), Step 13.3 range-bus markers (`publishRange`, `subscribeRange`, `clearRange`, `snapshotRangeState`, `rangeListenerCount`), AND all Step 13.5 core analysis markers.
2. `@trace-kit/core` (`{ minMaxEnvelope }`): MUST exclude `lttb`, CSV/NPY exporters (`exportToCsv`, `exportToNpy`), `projectA11yTable`, `handleDecimationMessage`, `node:worker_threads`, `d3-`, Step 13 sync/lookup markers (`createCrosshairSyncBus`, `resolveNearestSample`, `attachBroadcastSync`, `publishCrosshair`, `subscribeCrosshair`, `tk-sync-`, `originId`, `isGap`, `sampleIndex`), Step 13.3 range-bus markers (`publishRange`, `subscribeRange`, `clearRange`, `snapshotRangeState`, `rangeListenerCount`), AND all Step 13.5 core analysis markers.
3. `@trace-kit/core/worker` (`{ handleDecimationMessage }`): MUST exclude CSV/NPY exporters (`exportToCsv`, `exportToNpy`), `createViewportTransform`, `projectA11yTable`, `node:worker_threads`, `d3-`, Step 13 sync/lookup markers (`createCrosshairSyncBus`, `resolveNearestSample`, `attachBroadcastSync`, `publishCrosshair`, `subscribeCrosshair`, `tk-sync-`, `originId`, `isGap`, `sampleIndex`), Step 13.3 range-bus markers (`publishRange`, `subscribeRange`, `clearRange`, `snapshotRangeState`, `rangeListenerCount`), AND all Step 13.5 core analysis markers.
4. `@trace-kit/renderers` (`{ Canvas2DRenderer }`): MUST exclude `WebGL2FigureRenderer`, `floatBitsToUint`, `exportToSvg`, `data:font/woff2;base64`, `TRACEKIT_INTER_EMBEDDED_FONT`, `createSpectrumEngineController`, Step 13 crosshair/broadcast markers (`createCrosshairController`, `createCrosshairOverlay`, `createBrowserBroadcastBridge`, `data-trace-kit-crosshair`, `hideDuringGesture`, `snapToSample`, `BroadcastChannel`), Step 13.3 range-selection markers (`createRangeSelectionController`, `createRangeSelectionOverlay`, `data-trace-kit-selection`, `data-trace-kit-selection-phase`, `lost-pointer-capture`, `sub-threshold`, `minBrushSizeCss`), AND all Step 13.5 core analysis + renderer measurement-marker markers.
5. `@trace-kit/renderers/svg` (`{ exportToSvg }`): MUST exclude `Canvas2DRenderer`, `WebGL2FigureRenderer`, `data:font/woff2;base64`, `TRACEKIT_INTER_EMBEDDED_FONT`, `createSpectrumEngineController`, Step 13 crosshair/broadcast markers (`createCrosshairController`, `createCrosshairOverlay`, `createBrowserBroadcastBridge`, `data-trace-kit-crosshair`, `hideDuringGesture`, `snapToSample`, `BroadcastChannel`), Step 13.3 range-selection markers (`createRangeSelectionController`, `createRangeSelectionOverlay`, `data-trace-kit-selection`, `data-trace-kit-selection-phase`, `lost-pointer-capture`, `sub-threshold`, `minBrushSizeCss`), AND all Step 13.5 core analysis + renderer measurement-marker markers.
6. `@trace-kit/renderers/webgl2` (`{ WebGL2FigureRenderer }`): MUST exclude `Canvas2DRenderer`, `exportToSvg`, `data:font/woff2;base64`, `TRACEKIT_INTER_EMBEDDED_FONT`, `createSpectrumEngineController`, Step 13 crosshair/broadcast markers (`createCrosshairController`, `createCrosshairOverlay`, `createBrowserBroadcastBridge`, `data-trace-kit-crosshair`, `hideDuringGesture`, `snapToSample`, `BroadcastChannel`), Step 13.3 range-selection markers (`createRangeSelectionController`, `createRangeSelectionOverlay`, `data-trace-kit-selection`, `data-trace-kit-selection-phase`, `lost-pointer-capture`, `sub-threshold`, `minBrushSizeCss`), AND all Step 13.5 core analysis + renderer measurement-marker markers.
7. `@trace-kit/renderers/controller` (`{ createSpectrumEngineController }`): MUST exclude `exportToSvg`, `data:font/woff2;base64`, `TRACEKIT_INTER_EMBEDDED_FONT`, `node:worker_threads`, Step 13 crosshair/broadcast markers (`createCrosshairController`, `createCrosshairOverlay`, `createBrowserBroadcastBridge`, `data-trace-kit-crosshair`, `hideDuringGesture`, `snapToSample`, `BroadcastChannel`), Step 13.3 range-selection markers (`createRangeSelectionController`, `createRangeSelectionOverlay`, `data-trace-kit-selection`, `data-trace-kit-selection-phase`, `lost-pointer-capture`, `sub-threshold`, `minBrushSizeCss`), AND all Step 13.5 core analysis + renderer measurement-marker markers, proving that consuming `createSpectrumEngineController` alone tree-shakes out the entire crosshair, broadcast, range-selection, and measurement-marker stack.
8. `@trace-kit/vue` (`{ snapshotDomain }`, external `vue`): MUST exclude `TraceSpectrumViewer`, `useSpectrumEngine`, `createSpectrumEngineController`, `WebGL2FigureRenderer`, `Canvas2DRenderer`, `exportToSvg`, `data:font/woff2;base64`, `react`, `d3-`, Step 13 crosshair/sync markers (`createCrosshairController`, `data-trace-kit-crosshair`, `publishCrosshair`), Step 13.3 markers (`createRangeSelectionController`, `data-trace-kit-selection`, `publishRange`), AND all Step 13.5 core analysis + renderer measurement-marker markers.
9. `@trace-kit/vue` (`{ useSpectrumEngine }`, external `vue`): MUST exclude `TraceSpectrumViewer`, `A11yRegion`, `projectA11yTable`, `exportToSvg`, `data:font/woff2;base64`, `react`, `d3-`, AND all Step 13.5 core analysis + renderer measurement-marker markers, proving zero-touch `+0 B` gz adapter isolation while remaining strictly within its unchanged `<= 40960` bytes gzipped ceiling.
10. `@trace-kit/react` (`{ snapshotDomain }`, external `react`): MUST exclude `TraceSpectrumViewer`, `useSpectrumEngine`, `createSpectrumEngineController`, `WebGL2FigureRenderer`, `Canvas2DRenderer`, `exportToSvg`, `data:font/woff2;base64`, `vue`, `d3-`, Step 13 crosshair/sync markers (`createCrosshairController`, `data-trace-kit-crosshair`, `publishCrosshair`), Step 13.3 markers (`createRangeSelectionController`, `data-trace-kit-selection`, `publishRange`), AND all Step 13.5 core analysis + renderer measurement-marker markers.
11. `@trace-kit/react` (`{ useSpectrumEngine }`, external `react`): MUST exclude `TraceSpectrumViewer`, `A11yHost`, `projectA11yTable`, `exportToSvg`, `data:font/woff2;base64`, `vue`, `d3-`, AND all Step 13.5 core analysis + renderer measurement-marker markers, proving zero-touch `+0 B` gz adapter isolation while remaining strictly within its unchanged `<= 40960` bytes gzipped ceiling.

All `11` gzipped byte ceilings from Step 12 MUST remain strictly unchanged (`<= 2560 B`, `1536 B`, `6144 B`, `12288 B`, `12288 B`, `18432 B`, `26624 B`, `1024 B`, `40960 B`, `1024 B`, `40960 B`; zero ceiling increases permitted), and every slice MUST continue to record `0` `esbuild` warnings.

#### Scenario: Core and worker slices eliminate all Step 13, Step 13.3, and Step 13.5 analytical modules
- **GIVEN**: bundled minified ESM outputs and metafiles for `@trace-kit/core` `{ lttb }`, `@trace-kit/core` `{ minMaxEnvelope }`, and `@trace-kit/core/worker` `{ handleDecimationMessage }`
- **WHEN**: `scripts/verify-treeshaking.mjs` evaluates forbidden Step 13, Step 13.3, and Step 13.5 core analysis symbols and minification-surviving literals (`SPEED_OF_LIGHT_M_S`, `299792458`, `interpolateSampleAtX`, `refineExtremumVertex`, `evaluateMarkerAnchor`, `computeMarkerDelta`, `detectPeaks`, `extractOpticalFwhm`, `extractOpticalQFactor`, `extractOpticalFsr`, `gap-before-crossing`, `left-crossing-not-found`, `half-prominence`)
- **THEN**: zero forbidden markers appear in any of the three bundles, and all three stay within their unchanged Step 12 gzipped ceilings (`<= 2560 B`, `<= 1536 B`, `<= 6144 B`)

#### Scenario: Renderer and controller slices eliminate all Step 13, Step 13.3, and Step 13.5 core analysis and measurement-marker modules
- **GIVEN**: bundled minified ESM outputs and metafiles for `@trace-kit/renderers` `{ Canvas2DRenderer }`, `./svg` `{ exportToSvg }`, `./webgl2` `{ WebGL2FigureRenderer }`, and `./controller` `{ createSpectrumEngineController }`
- **WHEN**: `scripts/verify-treeshaking.mjs` evaluates forbidden Step 13, Step 13.3, and Step 13.5 core analysis + renderer measurement-marker markers (`createMeasurementMarkerController`, `createMeasurementMarkerOverlay`, `DEFAULT_MEASUREMENT_MARKER_STYLE`, `data-trace-kit-marker`, `data-trace-kit-marker-id`, `fwhm-bar`, `delta-bar`, `mod-click`)
- **THEN**: zero forbidden markers appear in any of the four bundles — specifically including `renderers-controller` (`{ createSpectrumEngineController }`) — with `0` `esbuild` warnings and every slice within its unchanged Step 12 gzipped ceiling

#### Scenario: Vue and React `useSpectrumEngine` slices eliminate all Step 13.5 modules at `+0 B` gz delta within `40,960 B`
- **GIVEN**: bundled minified ESM outputs and metafiles for `@trace-kit/vue` and `@trace-kit/react` (`{ snapshotDomain }` and `{ useSpectrumEngine }`) with peer frameworks externalized
- **WHEN**: `node scripts/verify-treeshaking.mjs` runs across all `11` slices
- **THEN**: all four Vue/React slices exclude every Step 13.5 core analysis and measurement-marker marker (and `snapshotDomain` slices additionally exclude all Step 13 and Step 13.3 markers), `vue-use-spectrum-engine` and `react-use-spectrum-engine` stay strictly `<= 40960 B` gz with `+0 B` adapter code delta, and the gate reports `11/11` passing slices with `0` warnings

### Requirement: Calibrated Gzipped Byte-Size Ceilings Per Representative Slice
`scripts/verify-treeshaking.mjs` MUST measure minified raw bytes and `zlib.gzipSync(bundleBytes, { level: 9 }).byteLength` for every slice, print a deterministic tabular report showing slice name, raw bytes, gzipped bytes, ceiling bytes, and status, and MUST fail with a non-zero exit code if any slice's gzipped size exceeds its declared ceiling:
- `@trace-kit/core` `{ lttb }`: `<= 2560` bytes gzipped
- `@trace-kit/core` `{ minMaxEnvelope }`: `<= 1536` bytes gzipped
- `@trace-kit/core/worker` `{ handleDecimationMessage }`: `<= 6144` bytes gzipped
- `@trace-kit/renderers` `{ Canvas2DRenderer }`: `<= 12288` bytes gzipped
- `@trace-kit/renderers/svg` `{ exportToSvg }`: `<= 12288` bytes gzipped
- `@trace-kit/renderers/webgl2` `{ WebGL2FigureRenderer }`: `<= 18432` bytes gzipped
- `@trace-kit/renderers/controller` `{ createSpectrumEngineController }`: `<= 26624` bytes gzipped
- `@trace-kit/vue` `{ snapshotDomain }` (external `vue`): `<= 1024` bytes gzipped
- `@trace-kit/vue` `{ useSpectrumEngine }` (external `vue`): `<= 40960` bytes gzipped
- `@trace-kit/react` `{ snapshotDomain }` (external `react`): `<= 1024` bytes gzipped
- `@trace-kit/react` `{ useSpectrumEngine }` (external `react`): `<= 40960` bytes gzipped

#### Scenario: All 11 built consumer slices remain within their declared gzipped byte ceilings
- **GIVEN**: built artifacts for all four publishable `@trace-kit/*` packages
- **WHEN**: `node scripts/verify-treeshaking.mjs` runs
- **THEN**: every one of the `11` slices has `gzipBytes <= ceilingBytes`, the size report table is printed to stdout, and the command exits `0`

#### Scenario: A slice exceeding its gzipped byte ceiling fails the gate with actionable diagnostics
- **GIVEN**: a slice specification whose `maxGzipBytes` ceiling is set below the actual gzipped output size of the bundled slice
- **WHEN**: the tree-shaking evaluator in `scripts/verify-treeshaking.mjs` runs against that specification
- **THEN**: it fails and reports the slice identifier, actual gzipped byte count, and declared ceiling byte count

### Requirement: Negative-Fixture Anti-Vacuity Meta-Tests for `verify-treeshaking.mjs`
`packages/core/test/treeshaking-gate.test.ts` (executed within the existing `core` Vitest project, preserving root `vitest.config.ts`'s exact 12 projects) MUST import the bundling and evaluation helpers exported by `scripts/verify-treeshaking.mjs` and prove via deterministic negative fixtures that the gate actively fails on:
1. A top-level side effect in an imported module that prevents dead-code elimination and leaks a forbidden symbol into the output bundle.
2. A non-zero `esbuild` warning (including `[ignored-bare-import]`).
3. A bundle whose gzipped byte size exceeds its configured ceiling.
4. A vacuous empty bundle failing positive liveness.

#### Scenario: Negative fixtures prove the tree-shaking gate fails on DCE, warning, budget, and vacuity regressions
- **GIVEN**: `packages/core/test/treeshaking-gate.test.ts` importing helpers from `scripts/verify-treeshaking.mjs`
- **WHEN**: `pnpm --filter @trace-kit/core test` runs
- **THEN**: all negative-fixture test cases pass by asserting non-empty failure diagnostics for side-effect symbol leakage, esbuild warnings, blown gzipped byte ceilings, and vacuous empty bundles
