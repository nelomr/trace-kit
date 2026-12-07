# Capability: vue-spectrum-component

> Canonical pure-TypeScript `<TraceSpectrumViewer>` component (`/*#__PURE__*/ defineComponent` + `h()`) featuring a strict two-layer VDOM/hydration-safe DOM host, sibling `#overlay` and `#default` scoped slots, non-colliding `figureStyle` prop, `v-model:domain`, typed `emits`, typed `expose` (`SpectrumEngineHandle`), and 1:1 symmetry with `@nmdevs/trace-kit-react`.

## Requirements

### Requirement: Pure-TypeScript `TraceSpectrumViewer` Component With `/*#__PURE__*/` Annotation
`@nmdevs/trace-kit-vue` MUST export `TraceSpectrumViewer` authored in 100% pure TypeScript using `/*#__PURE__*/ defineComponent(...)` and Vue's `h()` render function (zero `.vue` Single File Components). The component definition MUST provide full TypeScript and Volar template type safety via typed `props`, typed `emits`, Vue 3.3+ `SlotsType` (`overlay` and `default` scoped slots), and typed `expose` (`SpectrumEngineHandle`).

#### Scenario: TraceSpectrumViewer mounts cleanly with createApp and h() in Happy-DOM
- **GIVEN**: a Vue 3 application created with `createApp` rendering `h(TraceSpectrumViewer, { data, mode: "canvas2d", platform })` in `vue-dom`
- **WHEN**: the app mounts into a container element
- **THEN**: `TraceSpectrumViewer` renders without errors, attaches `SpectrumEngineController` onto its inner surface element, and paints the bound payload

### Requirement: Strict Two-Layer VDOM-Isolated DOM Topology and Sibling Slots (`#overlay`, `#default`)
`<TraceSpectrumViewer>` MUST render a strict two-layer host structure that isolates imperative controller DOM mutations from Vue VDOM reconciliation while exposing accessible semantics and isolated visually hidden assistive content:
1. **Outer root `<div data-trace-kit-viewer>`**: applies base `position: relative` styling, receives native fallthrough attributes (`$attrs`, `class`, `style`, and consumer ARIA/keyboard overrides), applies default ARIA semantics (`role="region"`, `aria-roledescription="interactive spectrum chart"`, `aria-label`, and optional prop-derived deterministic `aria-describedby`) when `a11y !== false`, applies `tabindex="0"` when interactive keyboard navigation is active (`interactive !== false && a11y !== false && interactionOptions?.keyboard !== false`), and serves as the `keyboardTarget` passed to `ViewportInteractionController` and opt-in `RangeSelectionController`.
2. **Inner imperative surface `<div data-trace-kit-surface aria-hidden="true">`**: styled with `position: absolute; inset: 0; width: 100%; height: 100%;`, explicitly marked `aria-hidden="true"` with no `tabindex`, and containing **zero Vue VNode children** on both server and client. It is owned exclusively by `SpectrumEngineController` (1 Canvas2D `<canvas>` or 3 stacked WebGL2 `<canvas>` elements), `ViewportInteractionController` (`<div data-trace-kit-overlay="box-zoom">`), opt-in `RangeSelectionController` (`<div data-trace-kit-overlay="selection">` at `zIndex: 15`), and opt-in `CrosshairController` (`<div data-trace-kit-overlay="crosshair">` at `zIndex: 20`).
3. **Optional sibling overlay wrapper `<div data-trace-kit-slot-overlay>`**: rendered **only** when `slots.overlay` is provided, styled with `position: absolute; inset: 0; pointer-events: none;`, placed as a DOM sibling **after** `data-trace-kit-surface` so consumer HUD readouts paint above all canvas layers and crosshair hairlines without blocking canvas pointer events (interactive children opt in via `pointer-events: auto`).
4. **Optional isolated visually hidden `<A11yRegion>` sibling**: rendered **only** when `a11y !== false`, placed as a sibling inside `<div data-trace-kit-viewer>` after `data-trace-kit-surface` (and after `data-trace-kit-slot-overlay` when present), housing `[data-trace-kit-a11y-live]` (`aria-live="polite"`, `aria-atomic="true"`) and `[data-trace-kit-a11y-table]` (frozen inline `sr-only` semantic `<table>`).
5. **Optional trailing `#default` scoped slot**: rendered as a trailing sibling inside `<div data-trace-kit-viewer>`.

Both `#overlay` and `#default` scoped slots MUST receive a typed `TraceSpectrumViewerSlotProps` object exposing readonly reactive snapshot values (`isReady`, `activeKind`, `mode`, `domain`, `sampleCount`, `contextLost`, `webgl2Fallback`, `gestureState`). Updating reactive state inside `#overlay`, `#default`, or `<A11yRegion>` MUST NOT remove, detach, or disturb imperative `<canvas>`, `[data-trace-kit-overlay="selection"]`, or `[data-trace-kit-overlay="crosshair"]` children inside `data-trace-kit-surface`.

#### Scenario: Surface isolates selection and crosshair overlays across slot updates and engine swaps
- **GIVEN**: `<TraceSpectrumViewer :data="payload" :syncBus="bus" :rangeSelection="true" :platform="platform">` mounted in `vue-dom` with `#overlay` slot
- **WHEN**: `#overlay` reactive state increments and the engine swaps `"canvas2d" -> "webgl2"`
- **THEN**: `[data-trace-kit-surface]` carries `aria-hidden="true"`, houses `<div data-trace-kit-overlay="selection">` (`zIndex: 15`) and `<div data-trace-kit-overlay="crosshair">` (`zIndex: 20`), and both overlay DOM references remain strictly identical (`===`)

#### Scenario: Two-layer DOM structure shields surface with aria-hidden and isolates crosshair overlay inside surface
- **GIVEN**: `<TraceSpectrumViewer :data="payload" :syncBus="bus" :platform="platform" />` mounted in `vue-dom` with no `#overlay` or `#default` slots and default `a11y`
- **WHEN**: the rendered DOM tree under `[data-trace-kit-viewer]` is inspected
- **THEN**: `[data-trace-kit-viewer]` carries `role="region"`, `aria-roledescription="interactive spectrum chart"`, `aria-label`, and `tabindex="0"`; `[data-trace-kit-surface]` carries `aria-hidden="true"` and houses the `<canvas>` node(s) followed by `<div data-trace-kit-overlay="crosshair">`; and `[data-trace-kit-a11y-live]` + `[data-trace-kit-a11y-table]` appear as siblings after `[data-trace-kit-surface]`

#### Scenario: Opting out via a11y false omits A11yRegion while preserving aria-hidden surface isolation
- **GIVEN**: `<TraceSpectrumViewer :data="payload" :a11y="false" :platform="platform" />` mounted in `vue-dom` with no slots
- **WHEN**: the rendered DOM tree under `[data-trace-kit-viewer]` is inspected
- **THEN**: `[data-trace-kit-surface]` is the sole Vue-rendered child carrying `aria-hidden="true"`, zero `[data-trace-kit-a11y-live]` or `[data-trace-kit-a11y-table]` nodes exist, and `[data-trace-kit-viewer]` omits `tabindex`

#### Scenario: Sibling ordering places surface, slot-overlay, A11yRegion, and default slot cleanly without disturbing canvases or crosshair overlay
- **GIVEN**: `<TraceSpectrumViewer :data="payload" :syncBus="bus" :platform="platform">` mounted in `vue-dom` with both `#overlay` and `#default` scoped slots
- **WHEN**: `#overlay` reactive state increments and keyboard pan settles an `<A11yRegion>` update
- **THEN**: child order inside `[data-trace-kit-viewer]` is `[data-trace-kit-surface]`, `[data-trace-kit-slot-overlay]`, `[data-trace-kit-a11y-live]` / `[data-trace-kit-a11y-table]`, and `#default` slot nodes, and both the `<canvas>` and `[data-trace-kit-overlay="crosshair"]` DOM references inside `[data-trace-kit-surface]` remain strictly identical (`===`)

### Requirement: Non-Colliding `figureStyle` Prop, `$attrs` Fallthrough, and Grouped `platform` Seam
`<TraceSpectrumViewer>` MUST name its renderer styling prop `figureStyle?: Partial<FigureStyle>` rather than `style` so native HTML `style` and `class` attributes (plus `role`, `aria-label`, `tabindex`, and DOM event listeners) fall through cleanly onto the outer `<div data-trace-kit-viewer>` in full symmetry with Change `11` (`@nmdevs/trace-kit-react`). Low-level injectable engine seams (`createCanvas2DRenderer`, `createWebGL2Renderer`, `createCanvas`, `resizeObserverFactory`, `getDevicePixelRatio`, `requestAnimationFrame`, `cancelAnimationFrame`) MUST be grouped under a single optional `platform?: SpectrumEnginePlatformOptions` prop rather than cluttering top-level component props.

#### Scenario: HTML style, class, and ARIA attributes fall through to outer viewer while figureStyle configures the renderer
- **GIVEN**: `<TraceSpectrumViewer class="my-viewer" style="height: 320px; width: 640px" role="region" aria-label="Optical Spectrum" :figureStyle="{ backgroundColor: '#111111' }" :platform="platform" />` mounted in `vue-dom`
- **WHEN**: the rendered DOM root and renderer factory call options are inspected
- **THEN**: `[data-trace-kit-viewer]` has class `"my-viewer"`, preserves `position: relative` alongside `height: 320px` and `width: 640px`, carries `role="region"` and `aria-label="Optical Spectrum"`, does NOT leak `figureStyle` as a DOM attribute, and the renderer factory receives `style: { backgroundColor: "#111111" }`

### Requirement: `v-model:domain`, Full Typed `emits`, and Typed `expose` Handle (`SpectrumEngineHandle`)
`<TraceSpectrumViewer>` MUST declare and emit the complete 12-event contract aligned 1:1 with `@nmdevs/trace-kit-renderers/controller` and `@nmdevs/trace-kit-react`:
- `ready`: `(event: SpectrumEngineReadyEvent)` (`{ controller, interaction, crosshair, rangeSelection }`, all `markRaw`)
- `update:domain`: `(domain: ViewportDomain)` (plain `snapshotDomain()` for `v-model:domain`)
- `domainChange`: `(domain: ViewportDomain, reason: ViewportMutationReason)`
- `invalidate`: `(event: ViewportInvalidationEvent)`
- `boxSelect`: `(event: BoxSelectEvent)`
- `gestureStateChange`: `(event: GestureStateChangeEvent)`
- `engineChange`: `(event: EngineChangeEvent)`
- `webgl2Fallback`: `(event: WebGL2FallbackEvent)`
- `contextLost`: `(event: WebGL2ContextLostEvent)`
- `contextRestored`: `(event: WebGL2ContextRestoredEvent)`
- `crosshairChange`: `(event: CrosshairReadoutEvent)`
- `rangeChange`: `(event: RangeSelectionEvent)`

`<TraceSpectrumViewer>` MUST expose the full `SpectrumEngineHandle` via Vue's `expose(...)` (matching `UseSpectrumEngineReturn`: raw `controller`, `interaction`, `crosshair`, and `rangeSelection` refs, readonly shallow state refs, and all 11 no-op-guarded imperative methods including zero-VDOM `requestRender()`).

#### Scenario: All 12 typed events including rangeChange emit accurately and expose rangeSelection on handle
- **GIVEN**: `<TraceSpectrumViewer :data="payload" :syncBus="bus" :rangeSelection="true" dragMode="brush" :platform="platform" />` mounted in `vue-dom` with a template ref and listeners for `ready` and `rangeChange`
- **WHEN**: a brush drag commits on `[data-trace-kit-surface]`
- **THEN**: `ready` delivers `{ controller, interaction, crosshair, rangeSelection }` with `isProxy === false` for all four, `viewerRef.value.rangeSelection.value` matches the live `RangeSelectionController`, and `rangeChange` emits `"brushing"` previews followed by `"committed"` `RangeSelectionEvent`

#### Scenario: v-model:domain and all 11 typed events including crosshairChange emit accurately
- **GIVEN**: `<TraceSpectrumViewer>` mounted in `vue-dom` with `syncBus` and listeners attached for all 11 declared events (`ready`, `update:domain`, `domainChange`, `invalidate`, `boxSelect`, `gestureStateChange`, `engineChange`, `webgl2Fallback`, `contextLost`, `contextRestored`, `crosshairChange`)
- **WHEN**: mount, pointer hover, box-zoom selection, pan gesture, WebGL2 fallback, and context loss/restoration are exercised via injectable seams
- **THEN**: every event emits its exact typed payload, `crosshairChange` emits the `CrosshairReadoutEvent`, and the `ready` event's `controller`, `interaction`, and `crosshair` all satisfy `isProxy === false` and `isReactive === false`

#### Scenario: Component template ref exposes SpectrumEngineHandle including crosshair ref
- **GIVEN**: a parent component holding a template `ref<SpectrumEngineHandle | null>(null)` attached to `<TraceSpectrumViewer :syncBus="bus" />` in `vue-dom`
- **WHEN**: after mount the parent accesses `viewerRef.value`
- **THEN**: `viewerRef.value` exposes `controller`, `interaction`, `crosshair`, `isReady`, `activeKind`, `mode`, `domain`, `sampleCount`, `contextLost`, `webgl2Fallback`, `gestureState`, and all 11 imperative methods (`render`, `requestRender`, `clear`, `setDomain`, `resize`, `retryWebGL2`, `resetDomain`, `zoomByFactor`, `panByFraction`, `cancelGesture`, `dispose`)

### Requirement: Opt-In Crosshair Props (`syncBus`, `crosshair`, `syncId`), Type-Only `TraceCrosshairOptions`, SSR Safety, and Preserved 3-Symbol Runtime Exports
`<TraceSpectrumViewer>` MUST accept the optional props `syncBus?: CrosshairSyncBus | null`, `crosshair?: boolean | TraceCrosshairOptions`, and `syncId?: string` with 1:1 parity to `@nmdevs/trace-kit-react`:
1. `TraceCrosshairOptions` (`Omit<CrosshairControllerOptions, "controller" | "bus" | "sourceId" | "enabled" | "onReadout">`) MUST be exported as a TypeScript type only (`export type`), preserving the exact 3-symbol runtime export surface of `@nmdevs/trace-kit-vue` (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`).
2. During Node SSR (`renderToString`), passing `syncBus` and/or `crosshair` MUST NOT access DOM globals, MUST NOT throw, and MUST emit zero `[data-trace-kit-overlay="crosshair"]` markup inside `[data-trace-kit-surface]`.
3. Sweeping the pointer or receiving remote `syncBus` broadcasts MUST produce strictly **`0` outer `<TraceSpectrumViewer>` re-renders**.
4. `@nmdevs/trace-kit-vue` MUST continue to enforce zero `{ deep: true }` watchers and zero Vue 3.5-only `useId()` imports across `packages/vue/src/**/*.ts`.

#### Scenario: Node SSR with syncBus and crosshair renders zero crosshair DOM and runtime exports remain locked to 3 symbols
- **GIVEN**: `<TraceSpectrumViewer :data="payload" :syncBus="bus" :crosshair="true" syncId="ssr-chart" />` rendered via Vue `renderToString` in Node (`vue` project) AND the built `@nmdevs/trace-kit-vue` ESM bundle
- **WHEN**: `renderToString` completes AND `Object.keys(await import("@nmdevs/trace-kit-vue")).sort()` is inspected
- **THEN**: `renderToString` succeeds without touching DOM globals, emits zero `data-trace-kit-overlay="crosshair"` markup inside `[data-trace-kit-surface]`, and runtime exports equal `["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`

#### Scenario: Two Vue TraceSpectrumViewer instances sharing one syncBus synchronize with zero outer re-renders
- **GIVEN**: two `<TraceSpectrumViewer :data="payload" :syncBus="bus" :platform="platform" />` components mounted in `vue-dom` with render-count instrumentation on both viewers
- **WHEN**: `100` `pointermove` events sweep across Viewer 1
- **THEN**: Viewer 2's `[data-trace-kit-crosshair="v"]` updates via `translate3d` aligned to Viewer 1's physical X, both viewers record `0` additional renders, and `vue-build.test.ts` confirms zero `{ deep: true }` and zero `useId` usage

### Requirement: Optional `a11y` Prop, `keyboardTarget` Wiring, and Preserved 3-Symbol Runtime Export Surface
`<TraceSpectrumViewer>` MUST accept an optional `a11y?: boolean | SpectrumA11yOptions` prop (default `true`), wiring the outer `[data-trace-kit-viewer]` element as `keyboardTarget` in `ViewportInteractionController` so keyboard viewport navigation functions when the viewer is focused.
`SpectrumA11yOptions` MUST be exported as a TypeScript type only (`export type { SpectrumA11yOptions }`), preserving the exact 3-symbol runtime export gate of `@nmdevs/trace-kit-vue` (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`).

#### Scenario: Runtime export surface stays locked to 3 symbols while keyboard navigation works on outer viewer focus
- **GIVEN**: the built `@nmdevs/trace-kit-vue` ESM bundle and a mounted `<TraceSpectrumViewer>` in `vue-dom`
- **WHEN**: `Object.keys(await import("@nmdevs/trace-kit-vue")).sort()` is inspected AND a `keydown` (`ArrowRight`) event is dispatched on `[data-trace-kit-viewer]`
- **THEN**: runtime exports equal `["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`, and `ArrowRight` pans `controller.domain` right by `10%` with `reason: "keyboard"`

### Requirement: Vue Build-Gate, Tree-Shaking, and Vue 3.4 Compatibility for `A11yRegion`
The internal `<A11yRegion>` component MUST live in `packages/vue/src/a11y-region.ts` and MUST satisfy all `@nmdevs/trace-kit-vue` static quality and peer-compatibility gates:
1. Annotated with `/*#__PURE__*/ defineComponent(...)` so `useSpectrumEngine`-only consumers tree-shake out the entire a11y region and its `@nmdevs/trace-kit-core` projection imports.
2. Uses `shallowRef` and shallow watchers ONLY — zero `{ deep: true }` watchers across `packages/vue/src/**/*.ts`.
3. Zero imports of Vue 3.5-only `useId()` (preserving declared `"peerDependencies": { "vue": "^3.4.0" }`).
4. Zero imports of `@nmdevs/trace-kit-renderers/svg` or `@nmdevs/trace-kit-renderers/font`.
5. Documented in `packages/vue/SIDE-EFFECTS.md` with side-effect status `none`.
6. Outer `<TraceSpectrumViewer>` retains `0` tracked reactive dependencies on continuous 60 Hz Path A streaming (`0` outer re-renders).

#### Scenario: vue-build.test.ts static gates pass with packages/vue/src/a11y-region.ts present
- **GIVEN**: `packages/vue/src/a11y-region.ts` and updated `packages/vue/SIDE-EFFECTS.md`
- **WHEN**: `packages/vue/test/node/vue-build.test.ts` runs
- **THEN**: zero `{ deep: true }` watchers are found, `SIDE-EFFECTS.md` bidirectional parity passes with status `none`, zero `useId` imports appear in `packages/vue/src/**`, zero SVG/font renderer imports exist, and `useSpectrumEngine`-only bundles tree-shake out `A11yRegion`

### Requirement: Opt-In `rangeSelection` Prop, Type-Only `TraceRangeSelectionOptions`, SSR Safety, and Preserved 3-Symbol Runtime Exports
`<TraceSpectrumViewer>` MUST accept `rangeSelection?: boolean | TraceRangeSelectionOptions` and emit `rangeChange` (`@rangeChange`) with 1:1 parity to `@nmdevs/trace-kit-react`:
1. `TraceRangeSelectionOptions` (`Omit<RangeSelectionControllerOptions, "controller" | "bus" | "sourceId" | "enabled" | "keyboardTarget" | "onRangeChange">`) MUST be exported as a TypeScript type only (`export type`), preserving the exact 3-symbol runtime export surface of `@nmdevs/trace-kit-vue` (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`).
2. During Node SSR (`renderToString`), rendering `<TraceSpectrumViewer :data="payload" :syncBus="bus" :rangeSelection="true" dragMode="brush" />` MUST NOT access DOM globals, MUST NOT throw, and MUST emit zero `[data-trace-kit-overlay="selection"]` markup inside `[data-trace-kit-surface]`.
3. Brushing locally or receiving remote `syncBus` range updates MUST produce strictly **`0` outer `<TraceSpectrumViewer>` re-renders**.
4. `@nmdevs/trace-kit-vue` MUST continue enforcing zero `{ deep: true }` watchers and zero Vue 3.5-only `useId()` imports across `packages/vue/src/**/*.ts`.

#### Scenario: Node SSR with rangeSelection emits zero selection DOM and two Vue viewers sync brushed ranges with zero outer re-renders
- **GIVEN**: `<TraceSpectrumViewer :data="payload" :syncBus="bus" :rangeSelection="true" dragMode="brush" />` rendered via Node `renderToString` (`vue` project), plus two mounted `<TraceSpectrumViewer :data="payload" :syncBus="bus" :rangeSelection="true" dragMode="brush" :platform="platform" />` instances instrumented with render counters in `vue-dom`
- **WHEN**: (1) `renderToString` runs, (2) Viewer 1 drags a 50-move brush and commits on `pointerup`, and (3) `Object.keys(await import("@nmdevs/trace-kit-vue")).sort()` is checked
- **THEN**: (1) SSR succeeds emitting zero `data-trace-kit-overlay="selection"` markup, (2) Viewer 2's `[data-trace-kit-selection="band"]` syncs via `translate3d` with `data-trace-kit-selection-phase="committed"` while both viewers record `0` additional renders, and (3) runtime exports equal `["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`
