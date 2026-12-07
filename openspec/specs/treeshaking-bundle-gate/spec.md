# Capability: treeshaking-bundle-gate

> Changes: `package-exports-and-treeshaking-gates` (initial, Roadmap Step 12 — real `esbuild` ESM bundling, zero-warning gate, anti-vacuity positive liveness, strict DCE isolation, and gzipped byte ceilings across 11 consumer slices); `crosshair-sync-bus` (Roadmap Step 13 — extended negative DCE isolation markers including minification-surviving literals across unrelated slices with all 11 Step 12 gzipped byte ceilings preserved); `range-selection-events` (Roadmap Step 13.3 — extended negative DCE isolation markers including minification-surviving literals for Step 13.3 range-selection modules across unrelated consumer slices while keeping all 11 Step 12 gzipped byte ceilings strictly unchanged and 0 esbuild warnings); `analytical-measurement-markers` (Roadmap Step 13.5 — extended negative DCE isolation markers including minification-surviving literals for Step 13.5 core analysis and renderer measurement-marker modules across all 11 consumer slices while keeping all 11 Step 12 gzipped byte ceilings strictly unchanged and `+0 B` adapter code delta on `@nmdevs/trace-kit-vue` and `@nmdevs/trace-kit-react`).

## Requirements

### Requirement: Real ESM Production Bundling Across All Four Publishable Packages
`scripts/verify-treeshaking.mjs` (invoked via root `package.json` script `"verify:treeshaking"`) MUST execute real `esbuild` production ESM builds (`bundle: true`, `format: "esm"`, `treeShaking: true`, `minify: true`, `metafile: true`) across `13` representative consumer import slices spanning all four publishable packages (`@nmdevs/trace-kit-core`, `@nmdevs/trace-kit-renderers` including `./wafer` and `./heatmap`, `@nmdevs/trace-kit-vue`, and `@nmdevs/trace-kit-react`). Framework peer dependencies (`vue`, `react`) MUST be marked `external`, while all internal `@nmdevs/trace-kit-*` package code MUST be bundled from built artifacts.

#### Scenario: All 13 representative consumer slices bundle cleanly with `esbuild`
- **GIVEN**: built artifacts for `@nmdevs/trace-kit-core`, `@nmdevs/trace-kit-renderers`, `@nmdevs/trace-kit-vue`, and `@nmdevs/trace-kit-react`
- **WHEN**: `node scripts/verify-treeshaking.mjs` runs
- **THEN**: all `13` consumer slices compile cleanly via `esbuild`, printing a summary line reporting `13/13` passing slices and exiting `0`

### Requirement: Zero Bundler Warnings Including `[ignored-bare-import]` Elimination
Every `esbuild` build across all `13` representative consumer slices MUST emit zero warnings (`result.warnings.length === 0`).

#### Scenario: All 13 consumer slices emit zero esbuild warnings
- **GIVEN**: `@nmdevs/trace-kit-renderers` built with `splitting: false` across all `8` entries alongside built `@nmdevs/trace-kit-core`, `@nmdevs/trace-kit-vue`, and `@nmdevs/trace-kit-react`
- **WHEN**: `node scripts/verify-treeshaking.mjs` bundles all `13` slices (including `@nmdevs/trace-kit-renderers/heatmap`)
- **THEN**: every slice records `warnings.length === 0`, with zero `[ignored-bare-import]` diagnostics

### Requirement: Anti-Vacuity Positive Liveness Verification Per Slice
Every consumer slice fixture in `scripts/verify-treeshaking.mjs` (all `13` slices) MUST retain `rawBytes > 0`, `gzipBytes > 0`, and match its declared positive liveness markers before negative exclusion checks run — specifically `data-trace-kit-heatmap-host`, `data-trace-kit-heatmap-layer`, `u_hmDataTex`, `u_lutTex`, and metafile input `@nmdevs/trace-kit-renderers/dist/heatmap` for the 13th slice `renderers-heatmap`.

#### Scenario: Every slice including `renderers-heatmap` retains non-empty bundled code and positive liveness evidence
- **GIVEN**: all `13` representative slices evaluated by `scripts/verify-treeshaking.mjs`
- **WHEN**: the evaluator inspects each bundled output and `esbuild` metafile
- **THEN**: every slice has `rawBytes > 0`, `gzipBytes > 0`, and matches its declared positive liveness markers including `data-trace-kit-heatmap-host`, `data-trace-kit-heatmap-layer`, `u_hmDataTex`, `u_lutTex`, and `@nmdevs/trace-kit-renderers/dist/heatmap` on `renderers-heatmap`

### Requirement: Strict Negative Symbol and Cross-Subpath Dead-Code Isolation
For each of the `13` representative consumer slices, `scripts/verify-treeshaking.mjs` MUST inspect both bundled minified ESM output text and `esbuild` `metafile.inputs` to prove that unreachable subsystems — including Step 14.5 core heatmap and renderer heatmap modules — are 100% eliminated:

Let `STEP_14_5_CORE_HEATMAP_FORBIDDEN_MARKERS` be:
`createMatrixDataPayload`, `appendMatrixRow`, `hitTestMatrixPoint`, `extractMatrixRowToPayload`, `computeMatrixStats`, `downsampleMatrix`.

Let `STEP_14_5_RENDERER_HEATMAP_FORBIDDEN_MARKERS` be:
`Canvas2DHeatmapRenderer`, `WebGL2HeatmapRenderer`, `createHeatmapController`, `data-trace-kit-heatmap-host`, `data-trace-kit-heatmap-layer`, `data-trace-kit-heatmap-live`, `heatmap-webgl2-fallback`, `u_hmDataTex`, `u_hmTextureMode`, plus forbidden metafile input `@nmdevs/trace-kit-renderers/dist/heatmap`.

1. **All `12` pre-existing consumer slices** (`core-lttb`, `core-min-max`, `core-worker`, `renderers-canvas2d`, `renderers-svg`, `renderers-webgl2`, `renderers-controller`, `vue-snapshot-domain`, `vue-use-spectrum-engine`, `react-snapshot-domain`, `react-use-spectrum-engine`, `renderers-wafer`):
   - MUST preserve every existing Step 12, Step 13, Step 13.3, Step 13.5, and Step 14 forbidden output/input marker.
   - Core/worker slices (`core-lttb`, `core-min-max`, `core-worker`) MUST additionally exclude all `STEP_14_5_CORE_HEATMAP_FORBIDDEN_MARKERS`.
   - All renderer, controller, Vue, React, and wafer slices (`4..12`) MUST additionally exclude ALL `STEP_14_5_CORE_HEATMAP_FORBIDDEN_MARKERS` AND `STEP_14_5_RENDERER_HEATMAP_FORBIDDEN_MARKERS` (including metafile input `@nmdevs/trace-kit-renderers/dist/heatmap`), proving **exact `+0 B` gz impact** on all `12` existing slices.
2. **13th slice `renderers-heatmap`** (`import { createHeatmapController } from "@nmdevs/trace-kit-renderers/heatmap"`):
   - MUST exclude `Canvas2DRenderer`, `WebGL2FigureRenderer`, `exportToSvg`, `data:font/woff2;base64`, `TRACEKIT_INTER_EMBEDDED_FONT`, `createSpectrumEngineController`, `Canvas2DWaferRenderer`, `WebGL2WaferRenderer`, `createWaferMapController`, `exportToCsv`, `exportToNpy`, `detectPeaks`, `node:worker_threads`, and `d3-`, and MUST exclude metafile inputs `@nmdevs/trace-kit-renderers/dist/svg`, `@nmdevs/trace-kit-renderers/dist/font`, `@nmdevs/trace-kit-renderers/dist/webgl2`, `@nmdevs/trace-kit-renderers/dist/controller`, `@nmdevs/trace-kit-renderers/dist/wafer`, `@nmdevs/trace-kit-core/dist/worker`, `@nmdevs/trace-kit-core/dist/node`, `@nmdevs/trace-kit-vue`, `@nmdevs/trace-kit-react`, and `d3-`.

#### Scenario: All 12 pre-existing slices eliminate all Step 14.5 heatmap markers with exact `+0 B` gz delta
- **GIVEN**: bundled minified ESM outputs and metafiles for all `12` pre-existing consumer slices
- **WHEN**: `node scripts/verify-treeshaking.mjs` evaluates all Step 14.5 forbidden markers and metafile input `@nmdevs/trace-kit-renderers/dist/heatmap`
- **THEN**: zero Step 14.5 markers appear in any of the `12` bundles, all `12` slices remain strictly within their unchanged gzipped ceilings (`+0 B` gz impact), and `0` `esbuild` warnings are emitted

#### Scenario: The 13th slice `renderers-heatmap` bundles `createHeatmapController` within `<= 24,576 B` gz while eliminating spectrum/wafer/SVG/font/analysis modules
- **GIVEN**: bundled minified ESM output and metafile for the 13th slice `renderers-heatmap` (`{ createHeatmapController }` from `@nmdevs/trace-kit-renderers/heatmap`)
- **WHEN**: `node scripts/verify-treeshaking.mjs` runs across all `13` slices
- **THEN**: `renderers-heatmap` passes positive liveness, excludes all forbidden spectrum/wafer/SVG/font/analysis markers and metafile inputs, stays `<= 24576` bytes gzipped with `0` warnings, and the gate reports `13/13` passing slices

### Requirement: Calibrated Gzipped Byte-Size Ceilings Per Representative Slice
`scripts/verify-treeshaking.mjs` MUST enforce exact unchanged gzipped byte ceilings on all `12` pre-existing slices and enforce `<= 24576` bytes gzipped on the new 13th slice:
- `@nmdevs/trace-kit-renderers/heatmap` `{ createHeatmapController }`: `<= 24576` bytes gzipped (new 13th slice).
All `12` existing ceilings (`2560`, `1536`, `6144`, `12288`, `12288`, `18432`, `26624`, `1024`, `40960`, `1024`, `40960`, `24576`) MUST remain strictly unchanged.

#### Scenario: All 13 built consumer slices remain within their declared gzipped byte ceilings
- **GIVEN**: built artifacts for all four publishable `@nmdevs/trace-kit-*` packages
- **WHEN**: `node scripts/verify-treeshaking.mjs` runs
- **THEN**: every one of the `13` slices has `gzipBytes <= ceilingBytes`, the size report table is printed to stdout, and the command exits `0`

### Requirement: Negative-Fixture Anti-Vacuity Meta-Tests for `verify-treeshaking.mjs`
`packages/core/test/treeshaking-gate.test.ts` (executed within the existing `core` Vitest project, preserving root `vitest.config.ts`'s exact 12 projects) MUST import the bundling and evaluation helpers exported by `scripts/verify-treeshaking.mjs` and prove via deterministic negative fixtures that the gate actively fails on:
1. A top-level side effect in an imported module that prevents dead-code elimination and leaks a forbidden symbol into the output bundle.
2. A non-zero `esbuild` warning (including `[ignored-bare-import]`).
3. A bundle whose gzipped byte size exceeds its configured ceiling.
4. A vacuous empty bundle failing positive liveness.

#### Scenario: Negative fixtures prove the tree-shaking gate fails on DCE, warning, budget, and vacuity regressions
- **GIVEN**: `packages/core/test/treeshaking-gate.test.ts` importing helpers from `scripts/verify-treeshaking.mjs`
- **WHEN**: `pnpm --filter @nmdevs/trace-kit-core test` runs
- **THEN**: all negative-fixture test cases pass by asserting non-empty failure diagnostics for side-effect symbol leakage, esbuild warnings, blown gzipped byte ceilings, and vacuous empty bundles
