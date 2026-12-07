# @trace-kit/vue

## 1.0.2

### Patch Changes

- [`64c9345`](https://github.com/nelomr/trace-kit/commit/64c934528a4b817589d95f84b71216ea3955416c) Thanks [@nelomr](https://github.com/nelomr)! - Include package-specific `README.md` documentation inside every published npm tarball (`files` array) and keep StackBlitz starter template versions automatically synchronized during automated releases.

- Updated dependencies [[`64c9345`](https://github.com/nelomr/trace-kit/commit/64c934528a4b817589d95f84b71216ea3955416c)]:
  - @nmdevs/trace-kit-core@1.1.1
  - @nmdevs/trace-kit-renderers@1.1.1

## 1.0.1

### Patch Changes

- Updated dependencies [[`535e16c`](https://github.com/nelomr/trace-kit/commit/535e16c79563df49f9c0404acf17e8799277ba1d)]:
  - @trace-kit/core@1.1.0
  - @trace-kit/renderers@1.1.0

## 1.0.0

### Major Changes

- [`88ddc4b`](https://github.com/nelomr/trace-kit/commit/88ddc4b6b1210189678cfbf7e33b124b005a351d) Thanks [@nelomr](https://github.com/nelomr)! - Release **TraceKit v1.0.0** — first stable release covering the complete Steps 1–14 scientific signal visualization, optical metrology, and semiconductor wafer-mapping platform:

  - **`@trace-kit/core`**: Zero-DOM ES2022 mathematical engine with branded SoA buffers, 0-GC LTTB & Min-Max decimation, zero-copy Web Worker / `SharedArrayBuffer` / `worker_threads` transport, multi-axis linear/log10 viewport projection, lossless CSV & NumPy `.npy` export, WCAG tabular projection, pre-decimation binary64 sub-sample interpolation, marker anchoring, log/dB-aware delta cursors, $O(N)$ streaming prominence peak/valley detection, optical FWHM / Q-factor / finesse / FSR extraction, scientific `ColorScale*` LUTs, and SEMI wafer geometry, $O(1)$ hit-testing, and 0-GC spatial yield analytics.
  - **`@trace-kit/renderers`**: Seven isolated, side-effect-free subpaths (`.`, `/webgl2`, `/controller`, `/wafer`, `/svg`, `/font`, `/fixtures`) delivering Canvas2D & dual-VBO WebGL2 spectrum rendering, hysteresis-stabilized engine switching with `WEBGL_lose_context` recovery, decoupled viewport interaction, multi-chart `CrosshairSyncBus`, compositor-layer range selection & analytical measurement marker overlays, shared `256x1 RGBA8` WebGL2 LUT shaders, and single-draw-call instanced WebGL2 + Canvas2D wafer die mapping.
  - **`@trace-kit/vue` & `@trace-kit/react`**: Zero-proxy Vue 3 and unmanaged-canvas React 18/19 adapters with 0 framework re-renders during 60 Hz Path A streaming, Dual Echo Guard controlled domain sync, pure Node SSR isomorphism, and built-in WCAG 2.1 AA / EN 301 549 accessibility.

### Patch Changes

- Updated dependencies [[`88ddc4b`](https://github.com/nelomr/trace-kit/commit/88ddc4b6b1210189678cfbf7e33b124b005a351d)]:
  - @trace-kit/core@1.0.0
  - @trace-kit/renderers@1.0.0

## 0.0.5

### Patch Changes

- Updated dependencies [[`59f0dd8`](https://github.com/nelomr/trace-kit/commit/59f0dd84430c8bac72ee7514a008ef64eaa71e4c)]:
  - @trace-kit/core@0.0.17
  - @trace-kit/renderers@0.0.15

## 0.0.4

### Patch Changes

- Updated dependencies [[`e850c93`](https://github.com/nelomr/trace-kit/commit/e850c938183fad3f3d7560554538fe8dbb0a63a3)]:
  - @trace-kit/core@0.0.16
  - @trace-kit/renderers@0.0.14

## 0.0.3

### Patch Changes

- [`139e61b`](https://github.com/nelomr/trace-kit/commit/139e61b5e83c1150f832ed5d7f1fa0779b8cfbc4) Thanks [@nelomr](https://github.com/nelomr)! - Implement zero-GC range selection events, 5-state brush controller, compositor selection overlay, and 1:1 Vue/React opt-in integration (Step 13.3: `range-selection-events`):

  - **`@trace-kit/core` additive zero-GC `"range"` channel and `RangeWireEnvelope`**: Extended `CrosshairSyncBus` with independent range-selection state (`rangeListenerCount`, `getRangeState`, `publishRange`, `clearRange`, `subscribeRange`, `snapshotRangeState`, and dual-channel `dispose()`) preserving positional-scalar zero-GC guarantees (`0` GC events across `200,000` steady-state calls) and automatic `xMin < xMax` / `yMin < yMax` normalization; extended `attachBroadcastSync` with `RangeWireEnvelope` (`kind: "range"`) and independent `crosshairDirty`/`rangeDirty` coalesced flush without channel starvation.
  - **`@trace-kit/renderers/controller` 5-state `BrushState` machine, gesture arbitration, and compositor selection overlay**: Added `InteractionDragMode = "brush"` and `yieldAltDrag` arbitration on `ViewportInteractionController`; added `createRangeSelectionOverlay`, `DEFAULT_RANGE_SELECTION_STYLE` (`zIndex: 15`, `translate3d` positioning, zero canvas repaints), and `createRangeSelectionController` implementing the explicit 5-state `BrushState` machine (`idle`, `armed`, `brushing`, `selected`, `cancelled`), all 9 `BrushCancelReason` codes, `computeBoxZoomDomain` linear/log10 unprojection, deep-zoom domain pre-clamping, and Canvas2D <-> WebGL2 engine-swap survival (`30` runtime exports / `51` public types).
  - **`@trace-kit/vue` and `@trace-kit/react` 1:1 opt-in integration**: Added opt-in `rangeSelection`, `onRangeChange` / `@rangeChange`, and `TraceRangeSelectionOptions` across `useSpectrumEngine` and `<TraceSpectrumViewer>` with zero `pointermove`/sync component re-renders, strict 4-stage `rangeSelection -> crosshair -> interaction -> controller` teardown order, React `<StrictMode>` idempotency, SSR/hydration safety, and unchanged 3-symbol runtime export surfaces (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`).

- Updated dependencies [[`139e61b`](https://github.com/nelomr/trace-kit/commit/139e61b5e83c1150f832ed5d7f1fa0779b8cfbc4)]:
  - @trace-kit/core@0.0.15
  - @trace-kit/renderers@0.0.13

## 0.0.2

### Patch Changes

- [`943f434`](https://github.com/nelomr/trace-kit/commit/943f434ce0e0071665b9bd5aadd21bc83c60d8a3) Thanks [@nelomr](https://github.com/nelomr)! - Implement zero-GC multi-chart crosshair synchronization, pre-decimation nearest-sample lookup, compositor overlay controller, and 1:1 Vue/React opt-in integration (Step 13: `crosshair-sync-bus`):

  - **`@trace-kit/core` zero-GC sync bus, BroadcastChannelLike bridge, and $O(\log N)$ f64 nearest-sample lookup**: Added `createCrosshairSyncBus`, `snapshotCrosshairState`, `allocateSourceId`, and `attachBroadcastSync` (pure structural `BroadcastChannelLike` with `originId` echo suppression and coalesced outbound flush) alongside `projectAbsoluteX`, `createSampleReadout`, `createTraceSampleReadout`, `resolveNearestSample`, and `resolveTraceCollectionReadout` (binary64 `xOrigin + x[i]` precision, deterministic lower-index tie-breaking, and `NaN` gap-sentinel preservation without cross-gap interpolation). Extended ESLint hot-path rules and `PerformanceObserver` zero-GC gates to cover `packages/core/src/sync/**/*.ts`.
  - **`@trace-kit/renderers/controller` compositor crosshair overlay, controller, and authoritative access seam**: Exposed readonly `data`, `traces`, `yAxes`, and `subscribeLayoutChange` on `SpectrumEngineController` (keeping `FigureRenderer` frozen at 11 members); added `createCrosshairOverlay`, `DEFAULT_CROSSHAIR_STYLE`, `createCrosshairController`, and lazy `createBrowserBroadcastBridge` driving plot-clipped `translate3d(...)` hairlines and pooled snap dots with zero canvas repaints, reflow-free cached `DOMRect`, `hideDuringGesture` suppression, and Canvas2D <-> WebGL2 engine-swap survival.
  - **`@trace-kit/vue` and `@trace-kit/react` 1:1 opt-in integration**: Added opt-in `syncBus`, `crosshair`, `syncId`, and `onCrosshairChange` / `@crosshairChange` across `useSpectrumEngine` and `<TraceSpectrumViewer>` with zero hover/sync component re-renders, strict `crosshair -> interaction -> controller` teardown order, React `<StrictMode>` idempotency, SSR/hydration safety, and unchanged 3-symbol runtime export surfaces (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`).

- [`732927e`](https://github.com/nelomr/trace-kit/commit/732927eb11ead1cc11446b3411ba085f24ed10c7) Thanks [@nelomr](https://github.com/nelomr)! - Implement Step 11.5 DOM Accessibility Layer (`dom-a11y-layer`):

  - `@trace-kit/core`: Add pure, zero-DOM `projectA11yTable` and `formatA11yDomainSummary` (`packages/core/src/a11y/`) with authoritative `f64` window resolution (`resolveSampleWindow`), single-pass point-pair envelope bucketing preserving narrow optical features and partial `NaN` gaps, bounded row cap (`default 32`, hard cap `256`), and deterministic locale-independent number formatting.
  - `@trace-kit/renderers`: Extend `ViewportInteractionController` with focus-scoped `keyboardTarget` navigation (`Arrow*` 10% pan, `Shift+Arrow*` 2% fine pan, `+`/`=`/`-`/`_` center-anchored zoom, `Home`/`0` reset, `Escape` gesture cancel), explicit `"keyboard"` `ViewportMutationReason`, modifier and interactive-descendant safety guards, and balanced listener teardown.
  - `@trace-kit/vue` & `@trace-kit/react`: Add 1:1 parity `a11y` prop (`SpectrumA11yOptions` type-only export, preserving the 3-symbol runtime export surface), outer `role="region"` ARIA semantics with WCAG 2.4.3 `tabIndex` gating, `aria-hidden="true"` unmanaged canvas surface shielding, debounced `aria-live="polite"` announcements, and isolated frozen inline `sr-only` semantic `<table>` subtrees (`<A11yRegion>` / `<A11yHost>`) with byte-identical SSR, zero-warning client hydration, and zero outer re-renders during 60 Hz Path A streaming.

- [`81c8eeb`](https://github.com/nelomr/trace-kit/commit/81c8eeb52c8d7a23b15ebcccab039e1292158d21) Thanks [@nelomr](https://github.com/nelomr)! - Harden npm packaging, Node16 `exports` resolution, tarball whitelists, and ESM tree-shaking verification gates (Step 12: `package-exports-and-treeshaking-gates`):

  - **Nested Node16 `exports` across all 11 entrypoints**: Upgraded `exports` in `@trace-kit/core` (`.`, `./worker`, `./node`), `@trace-kit/renderers` (`.`, `./font`, `./svg`, `./webgl2`, `./controller`, `./fixtures`), `@trace-kit/vue` (`.`), and `@trace-kit/react` (`.`) to nested `{ "import": { "types": "...d.ts", "default": "...js" }, "require": { "types": "...d.cts", "default": "...cjs" } }` conditions, eliminating `FalseESM` under TypeScript `moduleResolution: "node16"` / `"nodenext"` while retaining top-level `main`/`module`/`types` fallbacks.
  - **Lean `"files"` tarball whitelists, licenses, and public npm metadata**: Added uniform `"files": ["dist", "LICENSE"]`, per-package MIT `LICENSE` files, standardized `publishConfig.access: "public"` / `repository` / `homepage` / `bugs` / `author` / `keywords`, and `.changeset/config.json` `"access": "public"`. Configured `@trace-kit/renderers` `tsup` `onSuccess` to copy `src/font/LICENSE-Inter.txt` into `dist/font/LICENSE-Inter.txt` so SIL OFL 1.1 attribution ships with zero `src/` leakage.
  - **Complete `.d.ts.map` emission, React `"use client"`, and zero bare ESM chunk imports**: Expanded `packages/core/tsconfig.dts.json` and `packages/renderers/tsconfig.svg-dts.json` so all `11/11` entrypoints emit `.d.ts.map`; set `splitting: false` on `@trace-kit/renderers` to eliminate bare relative chunk imports and downstream `esbuild` `[ignored-bare-import]` warnings; added byte-0 `"use client";` banner to `@trace-kit/react` (`dist/index.js` and `dist/index.cjs`) while preserving `/*#__PURE__*/ forwardRef`; completed `50/50` bidirectional `packages/renderers/SIDE-EFFECTS.md` audit.
  - **Blocking `publint`, `attw`, consumer smoke, and `esbuild` tree-shaking CI gates**: Added `pnpm run verify:exports` (`publint --strict`, `@arethetypeswrong/core` `node16` profile, tarball hygiene, and isolated ESM/CJS/`tsc`/zero-DOM SSR smoke) and `pnpm run verify:treeshaking` (11 consumer slices, zero warnings, positive liveness, strict DCE isolation, and gzipped byte ceilings) to `.github/workflows/ci.yml` and the `DEP0169`-only deprecation scan.

- Updated dependencies [[`943f434`](https://github.com/nelomr/trace-kit/commit/943f434ce0e0071665b9bd5aadd21bc83c60d8a3), [`732927e`](https://github.com/nelomr/trace-kit/commit/732927eb11ead1cc11446b3411ba085f24ed10c7), [`81c8eeb`](https://github.com/nelomr/trace-kit/commit/81c8eeb52c8d7a23b15ebcccab039e1292158d21)]:
  - @trace-kit/core@0.0.14
  - @trace-kit/renderers@0.0.12

## 0.0.1

### Patch Changes

- [`dd9467f`](https://github.com/nelomr/trace-kit/commit/dd9467f42b447faee29e23593e197ac747063014) Thanks [@nelomr](https://github.com/nelomr)! - Implement `@trace-kit/vue` zero-proxy, SSR-safe Vue 3 adapter for TraceKit spectrum visualization:
  - Export canonical `useSpectrumEngine` composable and `TraceSpectrumViewer` component (`/*#__PURE__*/ defineComponent`) alongside `snapshotDomain` helper.
  - Enforce defense-in-depth reactivity isolation with `markRaw()` on `SpectrumEngineController` and `ViewportInteractionController`, `shallowRef()` / `shallowReadonly(shallowRef)` state, defensive `toRaw()` unwrapping at adapter boundaries, and zero deep watchers.
  - Support dual 60 Hz streaming seam via zero-VDOM imperative `requestRender()` hot path and declarative scalar `:revision` trigger for in-place `commitPayloadRevision()` mutations.
  - Implement bidirectional `v-model:domain` synchronization using plain `snapshotDomain` objects and dual echo guard (emitted-reference identity via `WeakSet<ViewportDomain>` / reference check and 4-scalar coordinate equality) to eliminate 60 FPS drag snap-back and cloned-object render loops.
  - Deliver two-layer DOM topology with outer `<div data-trace-kit-viewer>` receiving attributes, style, and class, inner childless `<div data-trace-kit-surface>` owned exclusively by engine and interaction controllers, optional `#overlay` slot with `pointer-events: none` container, and trailing `#default` slot.
  - Provide non-colliding `figureStyle` prop (`Partial<FigureStyle>`) avoiding collisions with native HTML `style` fallthrough.
  - Ensure strict SSR isomorphism with zero DOM access at module evaluation or setup time, deterministic `renderToString` markup, zero-warning client hydration, and deterministic teardown ordering (`interaction.dispose()` before `controller.dispose()`).
  - Declare `"peerDependencies": { "vue": "^3.4.0" }` with catalog discipline peer dependency exemption.
