# Capability: package-build-pipeline

## Requirements

### Requirement: Dual ESM/CJS Build via tsup
Every publishable package (`@trace-kit/core`, `@trace-kit/renderers`, `@trace-kit/vue`, `@trace-kit/react`) MUST build with `tsup` producing both an ESM (`.js`) and a CJS (`.cjs`) output for every declared entrypoint, MUST emit TypeScript declarations (`.d.ts` and `.d.cts`) with complete `.d.ts.map` declaration maps for **every** declared entrypoint (all `12/12` entrypoints across the four packages), and MUST emit JavaScript sourcemaps (`.js.map`, `.cjs.map`). Specifically:
- `packages/core/tsconfig.dts.json` MUST include `src/index.ts` alongside `src/worker.ts` and `src/node/index.ts` so `dist/index.d.ts.map`, `dist/worker.d.ts.map`, and `dist/node/index.d.ts.map` are all emitted.
- `packages/renderers/tsconfig.svg-dts.json` MUST retain its filename (avoiding rename churn) and expand its `include` list to all seven entrypoints (`src/index.ts`, `src/font/index.ts`, `src/svg/index.ts`, `src/webgl2/index.ts`, `src/controller/index.ts`, `src/fixtures/scenarios.ts`, `src/wafer/index.ts`) so `dist/index.d.ts.map`, `dist/font/index.d.ts.map`, `dist/svg/index.d.ts.map`, `dist/webgl2/index.d.ts.map`, `dist/controller/index.d.ts.map`, `dist/fixtures/scenarios.d.ts.map`, and `dist/wafer/index.d.ts.map` are all emitted.

#### Scenario: All 12 entrypoints across the four publishable packages emit complete ESM, CJS, declarations, declaration maps, and sourcemaps
- **GIVEN**: the workspace build scripts for `@trace-kit/core`, `@trace-kit/renderers`, `@trace-kit/vue`, and `@trace-kit/react`
- **WHEN**: `pnpm exec turbo run build` completes
- **THEN**: every one of the `12` entrypoints (`@trace-kit/core`: `.`, `./worker`, `./node`; `@trace-kit/renderers`: `.`, `./font`, `./svg`, `./webgl2`, `./controller`, `./fixtures`, `./wafer`; `@trace-kit/vue`: `.`; `@trace-kit/react`: `.`) has emitted `.js`, `.js.map`, `.cjs`, `.cjs.map`, `.d.ts`, `.d.cts`, and `.d.ts.map` files under its package `dist/` directory

### Requirement: Per-Package `exports` Map, No Root `exports` Map
Every publishable package MUST declare its own `package.json` `exports` map using the nested per-condition `types`-first format for every entrypoint:
```json
{
  "import": {
    "types": "./dist/<entry>.d.ts",
    "default": "./dist/<entry>.js"
  },
  "require": {
    "types": "./dist/<entry>.d.cts",
    "default": "./dist/<entry>.cjs"
  }
}
```
This nested shape eliminates `FalseESM` ("Masquerading as ESM") under TypeScript `moduleResolution: "node16"` / `"nodenext"` across all `12` entrypoints. Every publishable package MUST retain top-level legacy fallback fields (`"main": "./dist/index.cjs"`, `"module": "./dist/index.js"`, `"types": "./dist/index.d.ts"`). The root `package.json` MUST NOT declare an `exports` map, because the root is `private: true` and is never published.

#### Scenario: All 12 entrypoints across the four publishable packages declare nested per-condition `exports` maps
- **GIVEN**: `packages/core/package.json`, `packages/renderers/package.json`, `packages/vue/package.json`, and `packages/react/package.json`
- **WHEN**: every entry in each package's `exports` map is inspected and resolved under Node ESM `import()`, Node CJS `require()`, and TypeScript `moduleResolution: "node16"`
- **THEN**: all `12` entries match `{ import: { types: "...d.ts", default: "...js" }, require: { types: "...d.cts", default: "...cjs" } }` with `types` preceding `default` in both conditions, top-level `main`/`module`/`types` remain intact, and Node ESM/CJS resolution succeeds cleanly

#### Scenario: root package.json has no exports map
- **GIVEN**: the root `package.json` is `private: true`
- **WHEN**: `scripts/verify-no-root-exports.mjs` and `scripts/verify-package-exports.mjs` inspect the root `package.json`
- **THEN**: both steps verify that no `exports` field exists on root `package.json` and fail if one is added

### Requirement: Audited `sideEffects` Declaration
Every publishable package MUST declare `"sideEffects": false` in its `package.json`, and that declaration MUST be backed by a committed side-effects audit document (`packages/core/SIDE_EFFECTS_AUDIT.md`, `packages/renderers/SIDE-EFFECTS.md`, `packages/vue/SIDE-EFFECTS.md`, `packages/react/SIDE-EFFECTS.md`) enforced by an automated **bidirectional exact set-equality test** against every `.ts` file under that package's `src/**/*.ts`. Specifically:
- `packages/core/SIDE_EFFECTS_AUDIT.md` MUST cover all `62/62` `.ts` files under `packages/core/src/` (adding the `4` colormap modules under `src/colormap/`: `presets.ts`, `lut.ts`, `normalize.ts`, `index.ts` and the `6` wafer modules under `src/wafer/`: `geometry.ts`, `payload.ts`, `hit-test.ts`, `viewport.ts`, `analytics.ts`, `index.ts`, each marked `| Yes |` in the `Side-effect-free?` column).
- `packages/renderers/SIDE-EFFECTS.md` MUST cover all `71/71` `.ts` files under `packages/renderers/src/` (adding the `4` internal GPU LUT modules under `src/color-scale-gl/`: `gl-lut-context.ts`, `lut-texture.ts`, `color-scale-glsl.ts`, `index.ts` and the `7` wafer modules under `src/wafer/`: `types.ts`, `canvas2d-wafer-renderer.ts`, `webgl2-wafer-shaders.ts`, `webgl2-wafer-frame.ts`, `webgl2-wafer-renderer.ts`, `wafer-controller.ts`, `index.ts`, each with side-effect status `| none |`), enforced by `packages/renderers/test/node/side-effects-audit.test.ts` (`60 -> 71`).
- `packages/vue/SIDE-EFFECTS.md` (`6/6`) and `packages/react/SIDE-EFFECTS.md` (`6/6`) MUST remain 100% untouched and maintain exact bidirectional set equality with status `| none |`.

#### Scenario: All four publishable packages pass bidirectional exact set-equality side-effects audits
- **GIVEN**: `packages/core/SIDE_EFFECTS_AUDIT.md` (`62/62`), `packages/renderers/SIDE-EFFECTS.md` (`71/71`), `packages/vue/SIDE-EFFECTS.md` (`6/6`), and `packages/react/SIDE-EFFECTS.md` (`6/6`)
- **WHEN**: `packages/core/test/side-effects-audit.test.ts`, `packages/renderers/test/node/side-effects-audit.test.ts`, `packages/vue/test/node/vue-build.test.ts`, and `packages/react/test/node/react-build.test.ts` run
- **THEN**: every audit table's listed file set equals the exact set of `.ts` files under its package's `src/` directory in both directions (zero missing, zero extraneous) and records side-effect-free status (`Yes` in core; `none` in renderers/vue/react) for every file

### Requirement: `@trace-kit/renderers` Exposes a `./svg` Subpath Built by tsup
`packages/renderers/package.json` `exports` MUST declare a `./svg` entry using nested per-condition resolution:
```json
{
  "import": { "types": "./dist/svg/index.d.ts", "default": "./dist/svg/index.js" },
  "require": { "types": "./dist/svg/index.d.cts", "default": "./dist/svg/index.cjs" }
}
```
alongside the existing `.`, `./font`, `./webgl2`, `./controller`, and `./fixtures` entries. `tsup` MUST build `src/svg/index.ts` as a separate bundle emitting ESM, CJS, declarations (`.d.ts`, `.d.cts`), sourcemaps, and `.d.ts.map`. The root `.` entry MUST NOT include the svg module. `packages/renderers/test/node/svg-build.test.ts` MUST assert the nested per-condition `exports["./svg"]` shape.

#### Scenario: The `./svg` subpath declares nested per-condition exports and resolves under ESM and CJS
- **GIVEN**: `packages/renderers/package.json` and the built `@trace-kit/renderers` package
- **WHEN**: `packages/renderers/test/node/svg-build.test.ts` inspects `exports["./svg"]`, lists `dist/svg/`, and evaluates `import('@trace-kit/renderers/svg')` and `require('@trace-kit/renderers/svg')`
- **THEN**: `exports["./svg"]` equals `{ import: { types: "./dist/svg/index.d.ts", default: "./dist/svg/index.js" }, require: { types: "./dist/svg/index.d.cts", default: "./dist/svg/index.cjs" } }`, `dist/svg/` contains `index.js`, `index.cjs`, `index.d.ts`, `index.d.cts`, and `index.d.ts.map`, both module formats expose `exportToSvg`, and the root bundle excludes `exportToSvg`

### Requirement: The `./svg` Subpath Is Included in the `sideEffects` Audit
The `sideEffects` audit for `@trace-kit/renderers` MUST list every file under `src/svg/` and the new
layout and shared-rules modules and state that none performs a top-level side effect. The svg and
layout modules MUST be tree-shakeable (no import-time registration or mutation).

#### Scenario: The audit names the new modules
- **GIVEN**: the committed audit note
- **WHEN**: it is inspected
- **THEN**: it names every file under `src/svg/`, the layout module and the shared-rules module
  with a no-side-effect statement

### Requirement: `@trace-kit/renderers` Exposes a `./webgl2` Subpath Built by tsup
`packages/renderers/package.json` `exports` MUST declare a `./webgl2` entry using nested per-condition resolution:
```json
{
  "import": { "types": "./dist/webgl2/index.d.ts", "default": "./dist/webgl2/index.js" },
  "require": { "types": "./dist/webgl2/index.d.cts", "default": "./dist/webgl2/index.cjs" }
}
```
alongside `.`, `./font`, `./svg`, `./controller`, and `./fixtures`. `tsup.config.ts` MUST build `src/webgl2/index.ts` as a separate entry emitting ESM, CJS, declarations (`.d.ts`, `.d.cts`), sourcemaps, and `.d.ts.map`. The subpath MUST expose the exact single concrete runtime export `["WebGL2FigureRenderer"]` and MUST NOT leak package-internal recovery helpers or include WebGL2/shader code in the root `.` entry. `packages/renderers/test/node/webgl2-build.test.ts` MUST assert the nested per-condition `exports["./webgl2"]` shape.

#### Scenario: The `./webgl2` subpath declares nested per-condition exports and preserves single runtime export isolation
- **GIVEN**: `packages/renderers/package.json` and the built `@trace-kit/renderers` package
- **WHEN**: `packages/renderers/test/node/webgl2-build.test.ts` inspects `exports["./webgl2"]`, lists `dist/webgl2/`, and evaluates `import('@trace-kit/renderers/webgl2')` and `require('@trace-kit/renderers/webgl2')`
- **THEN**: `exports["./webgl2"]` equals `{ import: { types: "./dist/webgl2/index.d.ts", default: "./dist/webgl2/index.js" }, require: { types: "./dist/webgl2/index.d.cts", default: "./dist/webgl2/index.cjs" } }`, `dist/webgl2/` contains `index.js`, `index.cjs`, `index.d.ts`, `index.d.cts`, and `index.d.ts.map`, both module systems expose exact sorted keys `["WebGL2FigureRenderer"]`, and the root bundle excludes WebGL2 and GLSL code

### Requirement: The `./webgl2` Subpath Is Included in the `sideEffects` Audit and Reaches No Cold Entry
The `sideEffects` audit (`packages/renderers/SIDE-EFFECTS.md`) for `@trace-kit/renderers` MUST list
every file under `src/webgl2/` — including the package-internal `webgl2/rehydrate.ts` module (`| none |`,
which evaluates `Symbol.for("trace-kit.webgl2.recovery")` lazily inside helper functions) — and
state that none performs a top-level side effect (no import-time context creation, shader
compilation, listener registration or global mutation: shader sources are plain string constants).
The `./webgl2` bundle MUST NOT import the `./font` entry or the `./svg` entry. `packages/core` and
`apps/playground` MUST remain completely untouched by `engine-context-recovery` (`packages/core`
remains 100% DOM-free and GL-free).

#### Scenario: The audit names every webgl2 module including webgl2/rehydrate.ts
- **GIVEN**: `packages/renderers/SIDE-EFFECTS.md` and `packages/renderers/src/webgl2/*.ts`
- **WHEN**: `packages/renderers/test/node/webgl2-build.test.ts` inspects the committed audit note
- **THEN**: it names every file under `src/webgl2/`, including `webgl2/rehydrate.ts`, with a `none`
  side-effect statement

#### Scenario: Importing the subpath has no side effect
- **GIVEN**: a Node process with no DOM globals
- **WHEN**: `import('@trace-kit/renderers/webgl2')` is evaluated
- **THEN**: it resolves without throwing, without touching `document`/`window`/`OffscreenCanvas`
  and without creating a context

#### Scenario: The WebGL2 bundle does not pull the font or the exporter
- **GIVEN**: the built `./webgl2` ESM and CJS outputs and their chunks
- **WHEN**: they are searched for the embedded font data URL and `exportToSvg`
- **THEN**: neither appears

### Requirement: `@trace-kit/core` Exposes `./worker` and `./node` Subpaths Built by tsup
`packages/core/tsup.config.ts` MUST build three separate entry points — `src/index.ts`, `src/worker.ts`, and `src/node/index.ts` — each emitting ESM (`.js`), CJS (`.cjs`), TypeScript declarations (`.d.ts`, `.d.cts`), declaration maps (`.d.ts.map`, including `dist/index.d.ts.map` via `packages/core/tsconfig.dts.json`), and sourcemaps. `packages/core/package.json` `exports` MUST declare `"."`, `"./worker"`, and `"./node"`, each using the nested per-condition `{ import: { types, default }, require: { types, default } }` shape pointing at its built artifacts under `./dist/`. `packages/core/package.json` MUST retain `"sideEffects": false`.

#### Scenario: Core root and subpaths resolve under ESM and CJS with nested exports and complete `.d.ts.map` files
- **GIVEN**: the built `@trace-kit/core` package (`pnpm exec turbo run build --filter=@trace-kit/core`)
- **WHEN**: Node evaluates both `import(...)` and `require(...)` for `@trace-kit/core`, `@trace-kit/core/worker`, and `@trace-kit/core/node`, and `packages/core/dist/` and `packages/core/package.json` are inspected
- **THEN**: all three `exports` entries use the nested `{ import: { types, default }, require: { types, default } }` shape, all three subpaths resolve in both module formats exposing their documented exports, and `dist/` contains `.js`, `.cjs`, `.d.ts`, `.d.cts`, and `.d.ts.map` for every entry including `dist/index.d.ts.map`

### Requirement: `node:worker_threads` Is Isolated to `@trace-kit/core/node`
`packages/core/tsup.config.ts` MUST mark `node:worker_threads` as external. Neither the built root
`.` artifacts nor the built `./worker` artifacts (and their shared chunks, if any) may import or
reference `node:worker_threads` or any other `node:*` builtin. The `./worker` bundle MUST NOT pull
unrelated viewport, CSV export, or SVG modules.

#### Scenario: Root and worker build outputs contain zero Node builtin references
- **GIVEN**: the built ESM and CJS outputs for `.` and `./worker` under `packages/core/dist/`
- **WHEN**: a build-output inspection test scans `.` and `./worker` outputs for `node:worker_threads`
  and `node:` specifiers, and scans `./worker` for viewport/export symbols (`exportToCsv`)
- **THEN**: zero matches appear in `.` and `./worker` for `node:worker_threads` or `node:`, and
  zero matches appear in `./worker` for `exportToCsv`

### Requirement: `packages/core/SIDE_EFFECTS_AUDIT.md` Covers Every New Core Module
`packages/core/SIDE_EFFECTS_AUDIT.md` MUST maintain exact bidirectional set equality with all `62` source files matching `packages/core/src/**/*.ts` (adding `src/colormap/{presets,lut,normalize,index}.ts` and `src/wafer/{geometry,payload,hit-test,viewport,analytics,index}.ts`), documenting that none performs an import-time side effect (with zero top-level `new TypedArray` calls and frozen plain literal `DEFAULT_*_RGBA` tuples) and keeping `@trace-kit/core` 100% DOM-free (`"lib": ["ES2022"], "types": []`) with `"sideEffects": false` and zero new package subpaths (`"."`, `"./worker"`, `"./node"` unchanged).
`packages/core/test/export-surface.test.ts` MUST explicitly assert all `56` new Step 14 root runtime exports (`27` colormap: `COLOR_SCALE_LUT_ENTRIES`, `COLOR_SCALE_LUT_BYTES`, `COLOR_SCALE_PRESET_IDS`, `COLOR_SCALE_NORM_LINEAR`, `COLOR_SCALE_NORM_LOG`, `COLOR_SCALE_NORM_SYMMETRIC`, `COLOR_SCALE_NORM_CATEGORICAL`, `COLOR_SCALE_OVERFLOW_CLAMP`, `COLOR_SCALE_OVERFLOW_CLIP`, `COLOR_SCALE_STATUS_VALID`, `COLOR_SCALE_STATUS_NAN`, `COLOR_SCALE_STATUS_UNDERFLOW`, `COLOR_SCALE_STATUS_OVERFLOW`, `COLOR_SCALE_STATUS_EXCLUDED`, `DEFAULT_NAN_RGBA`, `DEFAULT_EXCLUDED_RGBA`, `DEFAULT_UNDERFLOW_RGBA`, `DEFAULT_OVERFLOW_RGBA`, `isColorScalePresetId`, `getColorScalePresetStops`, `createColorScaleLut`, `fillColorScaleLut`, `fillCategoricalBinLut`, `createColorScaleSampleResult`, `prepareColorScaleDomain`, `normalizeColorScaleValue`, `sampleColorScaleLutRgba`; and `29` wafer: `SEMI_WAFER_DIAMETERS_MM`, `WAFER_DIE_STATUS_VALID`, `WAFER_DIE_STATUS_FAIL`, `WAFER_DIE_STATUS_EDGE_EXCLUDED`, `WAFER_DIE_STATUS_MISSING`, `WAFER_DIE_STATUS_REFERENCE`, `WAFER_HIT_NONE`, `createWaferGeometry`, `createWaferMapPayload`, `generateWaferGridPayload`, `commitWaferMapRevision`, `hitTestWaferGrid`, `hitTestWaferMm`, `createWaferViewportTransform`, `projectWaferMmToCss`, `unprojectWaferCssToMm`, `createMutableWaferViewportState`, `zoomWaferViewportAtCss`, `panWaferViewportByCss`, `createWaferYieldSummary`, `computeWaferYieldSummary`, `createWaferHistogramMeta`, `computeWaferHistogram`, `createWaferBinSummaryMeta`, `computeWaferBinSummary`, `createWaferRadialProfile`, `computeWaferRadialProfile`, `createWaferDeltaStats`, `computeWaferDelta`) and their public TypeScript types alongside all existing core exports, while preserving the explicit ban on `*PALETTE` exports (`TRACE_PALETTE`, `DEFAULT_PALETTE`, `COLOR_PALETTE`, `PALETTE`).

#### Scenario: Bidirectional side-effects audit and export-surface tests pass with colormap and wafer core additions
- **GIVEN**: `packages/core/src/**/*.ts`, `packages/core/SIDE_EFFECTS_AUDIT.md`, and `packages/core/test/export-surface.test.ts`
- **WHEN**: `packages/core/test/side-effects-audit.test.ts`, `packages/core/test/export-surface.test.ts`, and `scripts/verify-package-exports.mjs` run
- **THEN**: `SIDE_EFFECTS_AUDIT.md` matches all `62/62` files under `packages/core/src/**/*.ts`, `export-surface.test.ts` confirms all `56` Step 14 runtime exports and zero `*PALETTE` exports on `@trace-kit/core`, and `scripts/verify-package-exports.mjs` confirms exact `12` entrypoints and isolated ES2022 zero-DOM compilation

### Requirement: `@trace-kit/renderers` Exposes a `./controller` Subpath Built by tsup
`packages/renderers/package.json` `exports` MUST declare a `"./controller"` entry using nested per-condition resolution:
```json
{
  "import": { "types": "./dist/controller/index.d.ts", "default": "./dist/controller/index.js" },
  "require": { "types": "./dist/controller/index.d.cts", "default": "./dist/controller/index.cjs" }
}
```
alongside `"."`, `"./font"`, `"./svg"`, `"./webgl2"`, and `"./fixtures"` (preserving the exact `11` total entrypoints across all four publishable packages and `splitting: false` for zero bare ESM chunk imports). `packages/renderers/tsup.config.ts` MUST build `src/controller/index.ts` as a separate entry emitting ESM (`.js`), CJS (`.cjs`), declarations (`.d.ts`, `.d.cts`), sourcemaps, and `.d.ts.map`. The `./controller` subpath MUST expose the exact sorted set of `33` concrete runtime exports (adding `DEFAULT_MEASUREMENT_MARKER_STYLE`, `createMeasurementMarkerController`, and `createMeasurementMarkerOverlay` to the existing `30`) and its declared public TypeScript types (adding `MarkerDragEvent`, `MarkerOverlayEntry`, `MarkerPlacementTrigger`, `MeasurementMarkerChangeEvent`, `MeasurementMarkerController`, `MeasurementMarkerControllerOptions`, `MeasurementMarkerOverlay`, `MeasurementMarkerOverlayOptions`, `MeasurementMarkerStyle`, `MeasurementOverlayDeltaBar`, and `MeasurementOverlayFwhmBar` to the existing `51`, totaling `62` public types). The root `"."` entry MUST NOT include controller, crosshair, range-selection, measurement-marker, WebGL2, shader, or SVG code.

#### Scenario: The `./controller` subpath declares nested per-condition exports and exposes exact 33 runtime exports and 62 public types
- **GIVEN**: `packages/renderers/package.json` and the built `@trace-kit/renderers` package
- **WHEN**: `packages/renderers/test/node/engine-controller-build.test.ts` inspects `exports["./controller"]`, `dist/controller/`, and resolves `@trace-kit/renderers/controller` under ESM and CJS
- **THEN**: `exports["./controller"]` equals `{ import: { types: "./dist/controller/index.d.ts", default: "./dist/controller/index.js" }, require: { types: "./dist/controller/index.d.cts", default: "./dist/controller/index.cjs" } }`, `dist/controller/` contains `index.js`, `index.cjs`, `index.d.ts`, `index.d.cts`, and `index.d.ts.map`, all `33` concrete runtime exports and `62` public types match exactly, and the root entry excludes controller/crosshair/range-selection/measurement-marker/WebGL2/SVG code

### Requirement: The `./controller` Subpath Is Included in the `sideEffects` Audit and Reaches Neither the SVG Exporter Nor the Embedded Font Entry
`packages/renderers/SIDE-EFFECTS.md` MUST list all `19` files under `packages/renderers/src/controller/` (`controller/index.ts`, `controller/types.ts`, `controller/hysteresis.ts`, `controller/engine-controller.ts`, `controller/interaction-types.ts`, `controller/input-normalizer.ts`, `controller/box-zoom-overlay.ts`, `controller/invalidation-scheduler.ts`, `controller/viewport-interaction-controller.ts`, `controller/crosshair-types.ts`, `controller/crosshair-overlay.ts`, `controller/crosshair-controller.ts`, `controller/broadcast-bridge.ts`, `controller/range-selection-types.ts`, `controller/range-selection-overlay.ts`, `controller/range-selection-controller.ts`, `controller/measurement-marker-types.ts`, `controller/measurement-marker-overlay.ts`, `controller/measurement-marker-controller.ts`) and state that none performs a top-level side effect (`| none |`: no import-time DOM creation, `BroadcastChannel` access, context acquisition, listener/observer registration, or global mutation). The built `./controller` ESM/CJS outputs (`dist/controller/index.js`, `dist/controller/index.cjs`) MUST NOT import or inline the `./svg` exporter (`exportToSvg` or `svg/index`) or the `./font` entry (`data:font/woff2;base64` / `TRACEKIT_INTER_EMBEDDED_FONT`), root `vitest.config.ts` MUST preserve its exact `12` projects, `apps/playground/package.json` MUST retain zero `vue` or `react` dependencies, and `@trace-kit/vue` and `@trace-kit/react` MUST remain untouched in runtime `src/` with exact `3` runtime exports (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`).

#### Scenario: The side-effects audit names all 19 controller modules and Node import triggers zero global access
- **GIVEN**: `packages/renderers/SIDE-EFFECTS.md`, `packages/renderers/src/controller/*.ts`, and a Node process with `document`, `window`, `ResizeObserver`, `OffscreenCanvas`, and `BroadcastChannel` all `undefined`
- **WHEN**: `packages/renderers/test/node/engine-controller-build.test.ts` runs and `import('@trace-kit/renderers/controller')` is evaluated
- **THEN**: `SIDE-EFFECTS.md` lists all `19` `.ts` files under `src/controller/` with `none`, Node import resolves without throwing or accessing any browser global, zero SVG/font strings appear in `dist/controller/*`, root `vitest.config.ts` preserves exact `12` projects, and `@trace-kit/vue` and `@trace-kit/react` each continue exporting exact sorted keys `["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`

### Requirement: `@trace-kit/vue` Dual ESM/CJS Build, Declarations, and `exports` Map
`packages/vue/package.json` MUST declare `"name": "@trace-kit/vue"`, `"type": "module"`, `"sideEffects": false`, `"peerDependencies": { "vue": "^3.4.0" }`, `"build": "tsup && tsc -p tsconfig.dts.json"`, and nested per-condition `exports["."]`:
```json
{
  "import": { "types": "./dist/index.d.ts", "default": "./dist/index.js" },
  "require": { "types": "./dist/index.d.cts", "default": "./dist/index.cjs" }
}
```
while retaining top-level `main`, `module`, and `types`. `packages/vue/tsup.config.ts` MUST build `src/index.ts` emitting dual ESM (`dist/index.js`), CJS (`dist/index.cjs`), TypeScript declarations (`dist/index.d.ts`, `dist/index.d.cts`), sourcemaps, and post-build declaration maps (`dist/index.d.ts.map`) without declaring a `target` override. `@trace-kit/vue` MUST resolve cleanly under ESM and CJS exposing exact sorted runtime keys `["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`. `packages/vue/test/node/vue-build.test.ts` MUST assert the nested per-condition `exports["."]` shape.

#### Scenario: `@trace-kit/vue` declares nested per-condition exports and passes build surface checks
- **GIVEN**: `packages/vue/dist/` and `packages/vue/package.json` after building `@trace-kit/vue`
- **WHEN**: `packages/vue/test/node/vue-build.test.ts` runs
- **THEN**: `exports["."]` equals `{ import: { types: "./dist/index.d.ts", default: "./dist/index.js" }, require: { types: "./dist/index.d.cts", default: "./dist/index.cjs" } }`, all `dist/` artifacts exist, both ESM and CJS expose `["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`, and `tsup.config.ts` declares no `target` override

### Requirement: `@trace-kit/vue` Externalizes Vue and Workspace Packages With Zero SVG/Font Reachability
`packages/vue/tsup.config.ts` MUST externalize `vue`, `@trace-kit/core`, `@trace-kit/renderers`, and `@trace-kit/renderers/controller` so neither Vue's runtime nor TraceKit renderer implementations are bundled into `packages/vue/dist/`. `@trace-kit/vue` MUST consume `@trace-kit/renderers/controller` for runtime controller factories and type-only imports from `@trace-kit/core` and `@trace-kit/renderers`, and MUST NEVER import or pull `@trace-kit/renderers/svg` or `@trace-kit/renderers/font` (`0` bytes of SVG exporter or embedded base64 WOFF2 font reachable).

#### Scenario: Built outputs externalize vue and @trace-kit/renderers/controller
- **GIVEN**: the built `packages/vue/dist/index.js` and `packages/vue/dist/index.cjs` files
- **WHEN**: `packages/vue/test/node/vue-build.test.ts` inspects their import/require statements and file contents
- **THEN**: both files keep `"vue"` and `"@trace-kit/renderers/controller"` as external module imports/requires and do NOT inline Vue runtime internals (`createBaseVNode`, `reactiveEffect`) or `Canvas2DRenderer`/`WebGL2FigureRenderer` implementations

#### Scenario: Built outputs reach zero SVG exporter or embedded font payloads
- **GIVEN**: `packages/vue/dist/index.js`, `packages/vue/dist/index.cjs`, and any emitted chunks under `packages/vue/dist/`
- **WHEN**: `packages/vue/test/node/vue-build.test.ts` searches all emitted files for `@trace-kit/renderers/svg`, `exportToSvg`, `@trace-kit/renderers/font`, `data:font/woff2;base64`, and `TRACEKIT_INTER_EMBEDDED_FONT`
- **THEN**: zero matches appear in any emitted file

### Requirement: `@trace-kit/vue` Pure Component Annotation and Bidirectional `SIDE-EFFECTS.md` Audit
`TraceSpectrumViewer` MUST be annotated with `/*#__PURE__*/` directly on its `defineComponent(...)` invocation in `packages/vue/src/trace-spectrum-viewer.ts`, and that `/*#__PURE__*/` annotation MUST survive bundling into `packages/vue/dist/index.js` and `packages/vue/dist/index.cjs` so downstream bundlers cleanly tree-shake `<TraceSpectrumViewer>` when a consumer imports only `useSpectrumEngine`. `packages/vue/SIDE-EFFECTS.md` MUST maintain exact bidirectional set equality with all `.ts` files matching `packages/vue/src/**/*.ts` and document `| none |` for every module.

#### Scenario: `/*#__PURE__*/` annotation is preserved on defineComponent in source and built outputs
- **GIVEN**: `packages/vue/src/trace-spectrum-viewer.ts`, `packages/vue/dist/index.js`, and `packages/vue/dist/index.cjs`
- **WHEN**: `packages/vue/test/node/vue-build.test.ts` inspects the `defineComponent(` call in source and built ESM/CJS outputs
- **THEN**: `/*#__PURE__*/` (or `/* @__PURE__ */`) immediately precedes `defineComponent(` in source and in both built outputs

#### Scenario: `packages/vue/SIDE-EFFECTS.md` matches `packages/vue/src/**/*.ts` bidirectionally with none side effects
- **GIVEN**: all `.ts` files under `packages/vue/src/` and the committed `packages/vue/SIDE-EFFECTS.md` audit table
- **WHEN**: `packages/vue/test/node/vue-build.test.ts` parses every table row from `packages/vue/SIDE-EFFECTS.md` and compares the listed file set against `packages/vue/src/**/*.ts`
- **THEN**: both sets are equal with zero missing and zero extraneous entries, and every listed row records `none` in its side-effect column

### Requirement: Upstream Packages and Playground Remain Untouched by `vue-adapter`
Implementing `vue-adapter` MUST NOT modify `packages/core/src/**`, `packages/core/package.json`, `packages/core/SIDE_EFFECTS_AUDIT.md`, any file under `packages/renderers/**`, or any file under `apps/playground/**`. `@trace-kit/core` MUST remain 100% DOM-free and GL-free, and `apps/playground` MUST remain pure vanilla TypeScript with zero Vue runtime dependency.

#### Scenario: `packages/core/src`, `packages/renderers`, and `apps/playground` remain untouched and Vue-free
- **GIVEN**: `packages/core/package.json`, `packages/renderers/package.json`, and `apps/playground/package.json` after `vue-adapter` lands
- **WHEN**: `packages/vue/test/node/vue-build.test.ts` (and `git diff --name-only` verification) inspects dependencies and touched paths
- **THEN**: none of `packages/core/package.json`, `packages/renderers/package.json`, or `apps/playground/package.json` lists `vue` in any dependency field, and zero files under `packages/core/src/**`, `packages/renderers/**`, or `apps/playground/**` are modified

### Requirement: @trace-kit/react Dual ESM/CJS Build and Declaration Surface
`packages/react` (`@trace-kit/react`) MUST build dual ESM (`dist/index.js`), CJS (`dist/index.cjs`), `.d.ts` (`dist/index.d.ts`), `.d.cts` (`dist/index.d.cts`), `.d.ts.map` (`dist/index.d.ts.map`), and sourcemaps via `tsup && tsc -p tsconfig.dts.json`, declare `"sideEffects": false`, declare nested per-condition `exports["."]`:
```json
{
  "import": { "types": "./dist/index.d.ts", "default": "./dist/index.js" },
  "require": { "types": "./dist/index.d.cts", "default": "./dist/index.cjs" }
}
```
emit the React Server Components `"use client";` directive at byte `0` of both `packages/react/dist/index.js` and `packages/react/dist/index.cjs` (via `banner: { js: '"use client";' }` in `packages/react/tsup.config.ts`, before any `import`, `"use strict"`, or CommonJS helper prologue) while preserving `/*#__PURE__*/ forwardRef` tree-shakeability, externalize `react` and all `@trace-kit/*` workspace packages, and export the exact sorted 3-symbol runtime set `["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`. `packages/react/test/node/react-build.test.ts` MUST assert both the nested per-condition `exports["."]` shape and the leading `"use client"` directive in `dist/index.js` and `dist/index.cjs`.

#### Scenario: `@trace-kit/react` emits leading `"use client"`, nested exports, preserved `/*#__PURE__*/`, and exact 3-symbol export set
- **GIVEN**: built `packages/react/dist/` artifacts and `packages/react/package.json`
- **WHEN**: `packages/react/test/node/react-build.test.ts` inspects `package.json`, `dist/index.js`, `dist/index.cjs`, and imports both via Node ESM and CJS
- **THEN**: `exports["."]` equals `{ import: { types: "./dist/index.d.ts", default: "./dist/index.js" }, require: { types: "./dist/index.d.cts", default: "./dist/index.cjs" } }`, both `dist/index.js` and `dist/index.cjs` start with `"use client"` before any import or CJS helper, `/*#__PURE__*/` remains attached to `forwardRef`, React runtime internals remain externalized, and both ESM and CJS expose exact sorted keys `["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`

### Requirement: Strict Tarball `files` Whitelists, Package Licenses, and SIL OFL 1.1 Preservation
Every publishable package (`packages/core`, `packages/renderers`, `packages/vue`, `packages/react`) MUST commit an MIT `LICENSE` file in its package root (`packages/*/LICENSE`) and declare the uniform `"files": ["dist", "LICENSE"]` whitelist in its `package.json`. In `@trace-kit/renderers`, `packages/renderers/tsup.config.ts` MUST copy `src/font/LICENSE-Inter.txt` to `dist/font/LICENSE-Inter.txt` (via `onSuccess`) so the packed tarball preserves SIL OFL 1.1 attribution for the embedded Inter font subset while shipping zero `src/` files.
Packing any of the four packages via `pnpm pack` MUST exclude `src/**`, `test/`, `bench/`, `__screenshots__/`, `tsconfig*.json`, and `tsup.config.ts`.

#### Scenario: Packing all four publishable packages yields lean, license-compliant tarballs
- **GIVEN**: `packages/{core,renderers,vue,react}/package.json` with uniform `"files": ["dist", "LICENSE"]` whitelists, committed `packages/*/LICENSE` files, and `@trace-kit/renderers` copying `src/font/LICENSE-Inter.txt` to `dist/font/LICENSE-Inter.txt`
- **WHEN**: `pnpm pack` runs on each package
- **THEN**: every tarball includes `package/package.json`, `package/LICENSE`, and `package/dist/**`; `@trace-kit/renderers` includes `package/dist/font/LICENSE-Inter.txt`; and zero `src/**`, `test/`, `bench/`, `__screenshots__/`, `tsconfig*.json`, or `tsup.config.ts` files are packed

### Requirement: Standardized Public npm Publish Metadata and Changesets Public Access
All four publishable `packages/*/package.json` files MUST declare standardized public npm registry metadata:
- `"publishConfig": { "access": "public" }`
- `"license": "MIT"`
- `"author": "Nelo Martinez"`
- `"repository": { "type": "git", "url": "git+https://github.com/nelomr/trace-kit.git", "directory": "packages/<pkg>" }`
- `"homepage"` and `"bugs"` pointing to `https://github.com/nelomr/trace-kit`
- non-empty package-relevant `"keywords"`
Published `packages/*/package.json` files MUST NOT copy root `"engines": { "node": ">=24" }`, because emitted package artifacts target `ES2022` for Node >= 20 and modern browsers. `.changeset/config.json` MUST set `"access": "public"` so scoped `@trace-kit/*` releases publish publicly.

#### Scenario: All four packages and Changesets config declare public npm metadata without over-restricting consumer Node engines
- **GIVEN**: `.changeset/config.json` and `packages/{core,renderers,vue,react}/package.json`
- **WHEN**: `scripts/verify-package-exports.mjs` inspects all five JSON manifests
- **THEN**: `.changeset/config.json` has `"access": "public"`, all four package manifests declare `publishConfig.access === "public"`, `repository.directory`, `homepage`, `bugs`, `author`, `keywords`, and `license: "MIT"`, and none declares `engines.node` matching `>=24`

### Requirement: Zero Bare ESM Chunk Imports in `@trace-kit/renderers` Build Outputs
`packages/renderers/tsup.config.ts` MUST set `splitting: false` across all seven entries (including `src/wafer/index.ts`) so that built ESM files under `packages/renderers/dist/` contain zero bare side-effect-only relative chunk imports (`import "../chunk-*.js";` or `import "./chunk-*.js";`) and produce zero `[ignored-bare-import]` warnings when consumed by `esbuild` under `"sideEffects": false`.

#### Scenario: Built `@trace-kit/renderers` ESM outputs emit zero bare chunk imports and zero downstream esbuild warnings
- **GIVEN**: `packages/renderers/dist/` after running `pnpm --filter @trace-kit/renderers build`
- **WHEN**: all built `.js` files under `packages/renderers/dist/` (including `dist/wafer/index.js`) are scanned for bare relative chunk import statements (`/^import\s+["']\.{1,2}\/chunk-[^"']+["'];?/m`) AND `scripts/verify-treeshaking.mjs` bundles `@trace-kit/renderers/webgl2`, `@trace-kit/renderers/controller`, `@trace-kit/renderers/wafer`, `@trace-kit/vue`, and `@trace-kit/react`
- **THEN**: zero bare chunk imports appear in `packages/renderers/dist/**/*.js` and `esbuild` emits `0` warnings across every consumer bundle

### Requirement: `@trace-kit/renderers` Exposes a Dedicated `./wafer` 7th Subpath Built by tsup
`packages/renderers/package.json` `exports` MUST declare a `"./wafer"` entry using nested per-condition resolution:
```json
{
  "import": { "types": "./dist/wafer/index.d.ts", "default": "./dist/wafer/index.js" },
  "require": { "types": "./dist/wafer/index.d.cts", "default": "./dist/wafer/index.cjs" }
}
```
alongside `"."`, `"./font"`, `"./svg"`, `"./webgl2"`, `"./controller"`, and `"./fixtures"` (expanding total publishable entrypoints across all four workspace packages from `11` to `12` while keeping `splitting: false`). `packages/renderers/tsup.config.ts` MUST build `src/wafer/index.ts` as a separate self-contained entry emitting ESM (`.js`), CJS (`.cjs`), declarations (`.d.ts`, `.d.cts`), sourcemaps, and `.d.ts.map`.

The `./wafer` subpath MUST expose:
- Exact sorted set of `5` concrete runtime exports: `["Canvas2DWaferRenderer", "DEFAULT_WAFER_HYSTERESIS", "DEFAULT_WAFER_STYLE", "WebGL2WaferRenderer", "createWaferMapController"]`.
- Exact set of `21` public TypeScript types: `WaferEngineMode`, `WaferActiveEngineKind`, `WaferDisplayMode`, `WaferColorScaleConfig`, `WaferColorBarOptions`, `WaferStyle`, `WaferHysteresisConfig`, `WaferViewportState`, `WaferRenderState`, `WaferRenderer`, `Canvas2DWaferRendererOptions`, `WebGL2WaferSurfaces`, `WebGL2WaferRendererOptions`, `WaferDieEvent`, `WaferSelectionEvent`, `WaferEngineChangeEvent`, `WaferWebGL2FallbackEvent`, `WaferContextLostEvent`, `WaferContextRestoredEvent`, `WaferMapControllerOptions`, and `WaferMapController`.

Existing `@trace-kit/renderers` subpaths (`.`, `./font`, `./svg`, `./webgl2`, `./controller`, `./fixtures`), frozen `FigureRenderer` (`11` members), `@trace-kit/vue` runtime `src/` (`6/6`, exact `3` runtime exports), `@trace-kit/react` runtime `src/` (`6/6`, exact `3` runtime exports), and root `vitest.config.ts` (`12` projects) MUST remain 100% untouched.

#### Scenario: The `./wafer` subpath declares nested per-condition exports and exposes exact 5 runtime exports and 21 public types
- **GIVEN**: `packages/renderers/package.json` and the built `@trace-kit/renderers` package
- **WHEN**: `packages/renderers/test/node/wafer-build.test.ts` inspects `exports["./wafer"]`, `dist/wafer/`, and resolves `@trace-kit/renderers/wafer` under ESM and CJS
- **THEN**: `exports["./wafer"]` equals `{ import: { types: "./dist/wafer/index.d.ts", default: "./dist/wafer/index.js" }, require: { types: "./dist/wafer/index.d.cts", default: "./dist/wafer/index.cjs" } }`, `dist/wafer/` contains `index.js`, `index.cjs`, `index.d.ts`, `index.d.cts`, and `index.d.ts.map`, both ESM and CJS expose exact sorted runtime keys `["Canvas2DWaferRenderer", "DEFAULT_WAFER_HYSTERESIS", "DEFAULT_WAFER_STYLE", "WebGL2WaferRenderer", "createWaferMapController"]`, and the `./wafer` `.d.ts` surface declares all `21` public TypeScript types

### Requirement: The `./wafer` Subpath and Internal `color-scale-gl/` Seam Are Audited Side-Effect-Free With Zero Cross-Subpath Leakage
`packages/renderers/SIDE-EFFECTS.md` MUST list all `4` files under `src/color-scale-gl/` and all `7` files under `src/wafer/` with side-effect status `| none |` (`71/71` total audited files). Importing `@trace-kit/renderers/wafer` in a pure Node process with `document`, `window`, `ResizeObserver`, and `OffscreenCanvas` all `undefined` MUST succeed without throwing or accessing browser globals.

The built `./wafer` ESM/CJS outputs (`dist/wafer/index.js`, `dist/wafer/index.cjs`) MUST NOT import or inline `Canvas2DRenderer`, `WebGL2FigureRenderer`, `exportToSvg`, `data:font/woff2;base64`, `TRACEKIT_INTER_EMBEDDED_FONT`, or `createSpectrumEngineController`; conversely, the built `.`, `./svg`, `./webgl2`, `./controller`, `./font`, and `./fixtures` outputs MUST contain zero wafer renderer, wafer controller, or `color-scale-gl` code.

#### Scenario: Importing `@trace-kit/renderers/wafer` in Node triggers zero DOM access and built outputs preserve strict bidirectional isolation
- **GIVEN**: built artifacts under `packages/renderers/dist/` and a Node process with `document`, `window`, `ResizeObserver`, and `OffscreenCanvas` undefined
- **WHEN**: `packages/renderers/test/node/wafer-build.test.ts` evaluates `import("@trace-kit/renderers/wafer")` and scans `dist/wafer/*` and all six pre-existing `dist/` subpaths
- **THEN**: Node import succeeds without error, `dist/wafer/*` contains zero SVG/font/spectrum-renderer/controller symbols, zero pre-existing subpaths contain wafer or `color-scale-gl` symbols, and root `vitest.config.ts` preserves exact `12` projects
