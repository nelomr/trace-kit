# Capability: treeshaking-bundle-gate

> Changes: `package-exports-and-treeshaking-gates` (initial, Roadmap Step 12 — real `esbuild` ESM bundling, zero-warning gate, anti-vacuity positive liveness, strict DCE isolation, and gzipped byte ceilings across 11 consumer slices); `crosshair-sync-bus` (Roadmap Step 13 — extended negative DCE isolation markers including minification-surviving literals across unrelated slices with all 11 Step 12 gzipped byte ceilings preserved); `range-selection-events` (Roadmap Step 13.3 — extended negative DCE isolation markers including minification-surviving literals for Step 13.3 range-selection modules across unrelated consumer slices while keeping all 11 Step 12 gzipped byte ceilings strictly unchanged and 0 esbuild warnings); `analytical-measurement-markers` (Roadmap Step 13.5 — extended negative DCE isolation markers including minification-surviving literals for Step 13.5 core analysis and renderer measurement-marker modules across all 11 consumer slices while keeping all 11 Step 12 gzipped byte ceilings strictly unchanged and `+0 B` adapter code delta on `@trace-kit/vue` and `@trace-kit/react`).

## Requirements

### Requirement: Real ESM Production Bundling Across All Four Publishable Packages
`scripts/verify-treeshaking.mjs` (invoked via root `package.json` script `"verify:treeshaking"`) MUST execute real `esbuild` production ESM builds (`bundle: true`, `format: "esm"`, `treeShaking: true`, `minify: true`, `metafile: true`) across `12` representative consumer import slices spanning all four publishable packages (`@trace-kit/core`, `@trace-kit/renderers` including `./wafer`, `@trace-kit/vue`, and `@trace-kit/react`). Framework peer dependencies (`vue` for `@trace-kit/vue` slices; `react` for `@trace-kit/react` slices) MUST be marked `external`, while all internal `@trace-kit/*` package code MUST be bundled from the built/packed workspace artifacts so transitive dead-code elimination is measured end-to-end. If zero slices execute or any slice fails to bundle, the script MUST exit non-zero.

#### Scenario: All 12 representative consumer slices bundle cleanly with `esbuild`
- **GIVEN**: built artifacts for `@trace-kit/core`, `@trace-kit/renderers`, `@trace-kit/vue`, and `@trace-kit/react`
- **WHEN**: `node scripts/verify-treeshaking.mjs` runs
- **THEN**: all `12` consumer slices across all four packages compile cleanly via `esbuild` with `bundle: true`, `format: "esm"`, `treeShaking: true`, `minify: true`, and `metafile: true`, printing a summary line reporting `12/12` passing slices and exiting `0`

#### Scenario: Zero executed slices or an unresolved entrypoint fails the gate
- **GIVEN**: a slice list fixture that is empty (`[]`) or imports a non-existent `@trace-kit/*` subpath
- **WHEN**: the slice runner exported by `scripts/verify-treeshaking.mjs` evaluates the fixture
- **THEN**: it rejects with a non-zero failure status rather than passing vacuously

### Requirement: Zero Bundler Warnings Including `[ignored-bare-import]` Elimination
Every `esbuild` build across all `12` representative consumer slices MUST emit zero warnings (`result.warnings.length === 0`). Any bundler warning — specifically including `[ignored-bare-import]` caused by bare side-effect-only chunk imports under `"sideEffects": false` — MUST fail the gate with a non-zero exit code and print the offending slice name and warning text.

#### Scenario: All 12 consumer slices emit zero esbuild warnings
- **GIVEN**: `@trace-kit/renderers` built with `splitting: false` (zero bare ESM chunk imports) alongside built `@trace-kit/core`, `@trace-kit/vue`, and `@trace-kit/react`
- **WHEN**: `node scripts/verify-treeshaking.mjs` bundles all `12` slices (including `@trace-kit/renderers/wafer`)
- **THEN**: every slice records `warnings.length === 0`, with zero `[ignored-bare-import]` diagnostics

#### Scenario: A package emitting a bare chunk import under `sideEffects: false` fails the zero-warning gate
- **GIVEN**: a temporary negative fixture package declaring `"sideEffects": false` whose ESM entry contains a bare side-effect-only relative import (`import "./unused-chunk.js";`)
- **WHEN**: the tree-shaking evaluator exported by `scripts/verify-treeshaking.mjs` bundles a consumer slice importing that fixture
- **THEN**: `esbuild` emits an `[ignored-bare-import]` warning and the evaluator fails the slice citing the non-zero warning count

### Requirement: Anti-Vacuity Positive Liveness Verification Per Slice
Every consumer slice fixture in `scripts/verify-treeshaking.mjs` (all `12` slices) MUST actively reference/export its requested symbol so `esbuild` cannot dead-code-eliminate the slice entry itself. Before evaluating negative symbol exclusions, the gate MUST assert for every slice that:
1. Minified raw output bytes and gzipped output bytes are both strictly greater than `0`.
2. At least one declared positive liveness marker (expected execution symbol, output pattern, or `esbuild` `metafile.inputs` path belonging to the target package — e.g., `data-trace-kit-wafer-host`, `data-trace-kit-wafer-layer`, `u_lutTex`, and `@trace-kit/renderers/dist/wafer` for the 12th slice `renderers-wafer`) is present in the bundled result.

#### Scenario: Every slice including `renderers-wafer` retains non-empty bundled code and positive liveness evidence
- **GIVEN**: all `12` representative slices evaluated by `scripts/verify-treeshaking.mjs`
- **WHEN**: the evaluator inspects each bundled output and `esbuild` metafile
- **THEN**: every slice has `rawBytes > 0`, `gzipBytes > 0`, and matches its declared positive liveness markers before negative exclusion checks run

#### Scenario: A vacuous empty bundle fails positive liveness verification
- **GIVEN**: a slice fixture whose entry imports a symbol without using or re-exporting it (producing a `0`-byte or empty minified output)
- **WHEN**: the slice evaluator in `scripts/verify-treeshaking.mjs` validates that bundle result
- **THEN**: it fails the slice on the anti-vacuity positive liveness check even though all negative symbol assertions would trivially hold

### Requirement: Strict Negative Symbol and Cross-Subpath Dead-Code Isolation
For each of the `12` representative consumer slices, `scripts/verify-treeshaking.mjs` MUST inspect both the bundled minified ESM output text (checking both identifier names and minification-surviving property/string/numeric literals) and the `esbuild` `metafile.inputs` map to prove that unreachable subsystems — including Step 13 sync/crosshair modules, Step 13.3 range-selection modules, Step 13.5 core analysis and measurement-marker modules, AND Step 14 core colormap/wafer and renderer wafer/GL-LUT modules — are 100% eliminated:

Let the Step 14 core colormap/wafer forbidden markers be:
`createColorScaleLut`, `fillColorScaleLut`, `normalizeColorScaleValue`, `viridis`, `cividis`, `coolwarm`, `createWaferGeometry`, `generateWaferGridPayload`, `hitTestWaferMm`, `computeWaferYieldSummary`, `computeWaferRadialProfile`, `computeWaferDelta`.

Let the Step 14 renderer wafer & `color-scale-gl` forbidden markers be:
`Canvas2DWaferRenderer`, `WebGL2WaferRenderer`, `createWaferMapController`, `data-trace-kit-wafer-host`, `data-trace-kit-wafer-layer`, `data-trace-kit-wafer-live`, `u_lutTex`, `isColorScaleNanBits`, `sampleColorScaleLut`, `wafer-webgl2-fallback`, plus forbidden metafile input `@trace-kit/renderers/dist/wafer`.

1. **All `11` pre-existing consumer slices** (`core-lttb`, `core-min-max`, `core-worker`, `renderers-canvas2d`, `renderers-svg`, `renderers-webgl2`, `renderers-controller`, `vue-snapshot-domain`, `vue-use-spectrum-engine`, `react-snapshot-domain`, `react-use-spectrum-engine`):
   - MUST preserve every existing Step 12, Step 13, Step 13.3, and Step 13.5 forbidden output/input marker.
   - Core/worker slices (`core-lttb`, `core-min-max`, `core-worker`) MUST additionally exclude all Step 14 core colormap/wafer forbidden markers.
   - All renderer, controller, Vue, and React slices (`4..11`) MUST additionally exclude ALL Step 14 core colormap/wafer AND renderer wafer/`color-scale-gl` forbidden markers (including metafile input `@trace-kit/renderers/dist/wafer`), proving **exact `+0 B` gz impact** on all `11` existing slices.
2. **12th slice `renderers-wafer`** (`import { createWaferMapController } from "@trace-kit/renderers/wafer"`):
   - MUST exclude `Canvas2DRenderer`, `WebGL2FigureRenderer`, `exportToSvg`, `data:font/woff2;base64`, `TRACEKIT_INTER_EMBEDDED_FONT`, `createSpectrumEngineController`, `exportToCsv`, `exportToNpy`, `detectPeaks`, `node:worker_threads`, and `d3-`, and MUST exclude metafile inputs `@trace-kit/renderers/dist/svg`, `@trace-kit/renderers/dist/font`, `@trace-kit/renderers/dist/webgl2`, `@trace-kit/renderers/dist/controller`, `@trace-kit/core/dist/worker`, `@trace-kit/core/dist/node`, `@trace-kit/vue`, `@trace-kit/react`, and `d3-`.

All `11` gzipped byte ceilings from Step 12 MUST remain strictly unchanged (`<= 2560 B`, `1536 B`, `6144 B`, `12288 B`, `12288 B`, `18432 B`, `26624 B`, `1024 B`, `40960 B`, `1024 B`, `40960 B`; zero ceiling increases permitted), and every one of the `12` slices MUST record `0` `esbuild` warnings.

#### Scenario: All 11 pre-existing slices eliminate all Step 14 colormap, wafer, and GL-LUT markers with exact `+0 B` gz delta
- **GIVEN**: bundled minified ESM outputs and metafiles for all `11` pre-existing consumer slices across `@trace-kit/core`, `@trace-kit/renderers`, `@trace-kit/vue`, and `@trace-kit/react`
- **WHEN**: `node scripts/verify-treeshaking.mjs` evaluates all Step 14 forbidden markers and metafile inputs (`@trace-kit/renderers/dist/wafer`)
- **THEN**: zero Step 14 markers appear in any of the `11` bundles, all `11` slices remain strictly within their unchanged Step 12 gzipped ceilings (`+0 B` gz impact), and `0` `esbuild` warnings are emitted

#### Scenario: The 12th slice `renderers-wafer` bundles `createWaferMapController` within `<= 24,576 B` gz while eliminating spectrum/SVG/font/analysis modules
- **GIVEN**: bundled minified ESM output and metafile for the 12th slice `renderers-wafer` (`{ createWaferMapController }` from `@trace-kit/renderers/wafer`)
- **WHEN**: `node scripts/verify-treeshaking.mjs` runs across all `12` slices
- **THEN**: `renderers-wafer` passes positive liveness (`data-trace-kit-wafer-host`, `data-trace-kit-wafer-layer`, `u_lutTex`, `@trace-kit/renderers/dist/wafer`), excludes `Canvas2DRenderer`, `WebGL2FigureRenderer`, `exportToSvg`, `TRACEKIT_INTER_EMBEDDED_FONT`, `createSpectrumEngineController`, `exportToCsv`, `exportToNpy`, `detectPeaks`, `node:worker_threads`, and `d3-`, stays `<= 24576` bytes gzipped with `0` warnings, and the gate reports `12/12` passing slices

### Requirement: Calibrated Gzipped Byte-Size Ceilings Per Representative Slice
`scripts/verify-treeshaking.mjs` MUST measure minified raw bytes and `zlib.gzipSync(bundleBytes, { level: 9 }).byteLength` for every slice, print a deterministic tabular report showing slice name, raw bytes, gzipped bytes, ceiling bytes, and status, and MUST fail with a non-zero exit code if any slice's gzipped size exceeds its declared ceiling:
- `@trace-kit/core` `{ lttb }`: `<= 2560` bytes gzipped (unchanged)
- `@trace-kit/core` `{ minMaxEnvelope }`: `<= 1536` bytes gzipped (unchanged)
- `@trace-kit/core/worker` `{ handleDecimationMessage }`: `<= 6144` bytes gzipped (unchanged)
- `@trace-kit/renderers` `{ Canvas2DRenderer }`: `<= 12288` bytes gzipped (unchanged)
- `@trace-kit/renderers/svg` `{ exportToSvg }`: `<= 12288` bytes gzipped (unchanged)
- `@trace-kit/renderers/webgl2` `{ WebGL2FigureRenderer }`: `<= 18432` bytes gzipped (unchanged)
- `@trace-kit/renderers/controller` `{ createSpectrumEngineController }`: `<= 26624` bytes gzipped (unchanged)
- `@trace-kit/vue` `{ snapshotDomain }` (external `vue`): `<= 1024` bytes gzipped (unchanged)
- `@trace-kit/vue` `{ useSpectrumEngine }` (external `vue`): `<= 40960` bytes gzipped (unchanged)
- `@trace-kit/react` `{ snapshotDomain }` (external `react`): `<= 1024` bytes gzipped (unchanged)
- `@trace-kit/react` `{ useSpectrumEngine }` (external `react`): `<= 40960` bytes gzipped (unchanged)
- `@trace-kit/renderers/wafer` `{ createWaferMapController }`: `<= 24576` bytes gzipped (new 12th slice)

#### Scenario: All 12 built consumer slices remain within their declared gzipped byte ceilings
- **GIVEN**: built artifacts for all four publishable `@trace-kit/*` packages
- **WHEN**: `node scripts/verify-treeshaking.mjs` runs
- **THEN**: every one of the `12` slices has `gzipBytes <= ceilingBytes`, the size report table is printed to stdout, and the command exits `0`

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
