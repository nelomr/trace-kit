# Spec: react-spectrum-component

## Requirements

### Requirement: Hydration-Safe Two-Layer Unmanaged DOM Structure
`TraceSpectrumViewer` MUST be implemented in pure TypeScript with `createElement` (no JSX runtime dependency) and MUST render a `[data-trace-kit-viewer]` outer `<div>` carrying default ARIA semantics (`role="region"`, `aria-roledescription="interactive spectrum chart"`, `aria-label`, optional prop-derived deterministic `aria-describedby`) when `a11y !== false`, carrying `tabIndex={0}` when interactive keyboard navigation is active (`interactive !== false && a11y !== false && interactionOptions?.keyboard !== false`), and wired as `keyboardTarget` into `ViewportInteractionController` and opt-in `RangeSelectionController`. Inside `[data-trace-kit-viewer]`, it MUST render:
1. A childless `[data-trace-kit-surface]` `<div>` (`position: absolute; inset: 0; width: 100%; height: 100%`) explicitly marked `aria-hidden="true"` with no `tabIndex`, dedicated exclusively to `SpectrumEngineController`'s managed canvases, `ViewportInteractionController`'s box-zoom overlay, opt-in `RangeSelectionController`'s `<div data-trace-kit-overlay="selection">` (`zIndex: 15`), and opt-in `CrosshairController`'s `<div data-trace-kit-overlay="crosshair">` (`zIndex: 20`).
2. An optional sibling `[data-trace-kit-slot-overlay]` `<div>` (`position: absolute; inset: 0; pointer-events: none`) rendered ONLY when `renderOverlay` is supplied.
3. An optional isolated sibling `<A11yHost>` rendered ONLY when `a11y !== false`, containing `[data-trace-kit-a11y-live]` (`aria-live="polite"`, `aria-atomic="true"`) and `[data-trace-kit-a11y-table]` (frozen inline `sr-only` semantic `<table>`).
4. Optional trailing `children`.

#### Scenario: Overlay, A11yHost, and children remain siblings of the aria-hidden surface housing both selection and crosshair overlays
- **GIVEN**: `TraceSpectrumViewer` rendered with `data`, `syncBus`, `rangeSelection={true}`, `renderOverlay`, `children`, and default `a11y`
- **WHEN**: `SpectrumEngineController` mounts and swaps 1-canvas Canvas2D <-> 3-canvas WebGL2 inside `[data-trace-kit-surface]`
- **THEN**: `[data-trace-kit-surface]` carries `aria-hidden="true"` and retains exact `===` DOM node identity for both `<div data-trace-kit-overlay="selection">` (`zIndex: 15`) and `<div data-trace-kit-overlay="crosshair">` (`zIndex: 20`) across swaps, while `[data-trace-kit-slot-overlay]`, `[data-trace-kit-a11y-live]`, `[data-trace-kit-a11y-table]`, and `children` remain untouched siblings

### Requirement: Non-Colliding figureStyle Prop and Standard HTML Attributes
`TraceSpectrumViewer` MUST accept `figureStyle?: Partial<FigureStyle>` for renderer styling while forwarding standard `className`, `style`, and `id` onto the outer `[data-trace-kit-viewer]` container with `position: "relative"` preserved by default.

#### Scenario: style and figureStyle coexist without collision
- **GIVEN**: `TraceSpectrumViewer` rendered with `className="osa-stage"`, `style={{ height: "400px" }}`, and `figureStyle={{ backgroundColor: "#090c10" }}`
- **WHEN**: Mounted in the DOM
- **THEN**: The outer `[data-trace-kit-viewer]` carries `class="osa-stage"` and `height: 400px`, while `createSpectrumEngineController` receives `style: { backgroundColor: "#090c10" }`

### Requirement: Forwarded Imperative Handle and Event Callbacks
`TraceSpectrumViewer` MUST wrap `forwardRef` and expose `SpectrumEngineHandle` via `useImperativeHandle`, supporting both React 18 `forwardRef` and React 19 `ref` prop usage, and MUST forward all controller/interaction/crosshair/range-selection lifecycle callbacks (`onReady`, `onDomainChange`, `onInvalidate`, `onBoxSelect`, `onGestureStateChange`, `onEngineChange`, `onWebGL2Fallback`, `onContextLost`, `onContextRestored`, `onCrosshairChange`, `onRangeChange`).

#### Scenario: Parent ref accesses imperative methods and live controller, interaction, crosshair, and rangeSelection handles
- **GIVEN**: A parent rendering `<TraceSpectrumViewer ref={viewerRef} syncBus={bus} rangeSelection={true} dragMode="brush" onReady={onReady} onRangeChange={onRangeChange} />`
- **WHEN**: The component mounts and receives a qualifying brush drag inside the plot area
- **THEN**: `viewerRef.current` exposes `controller`, `interaction`, `crosshair`, `rangeSelection`, and all 11 imperative methods, `onReady` receives `{ controller, interaction, crosshair, rangeSelection }`, and `onRangeChange` receives typed `RangeSelectionEvent` previews and commit

### Requirement: Optional `a11y` Prop, `keyboardTarget` Wiring, and Preserved 3-Symbol Runtime Export Surface
`TraceSpectrumViewer` MUST accept `a11y?: boolean | SpectrumA11yOptions` (default `true`) with 1:1 parity to `@nmdevs/trace-kit-vue`, forwarding the outer `[data-trace-kit-viewer]` ref as `keyboardTarget` into `ViewportInteractionController` so focus-scoped keyboard navigation works while `[data-trace-kit-surface]` remains `aria-hidden="true"`.
`SpectrumA11yOptions` MUST be exported as a TypeScript type only, preserving the exact 3-symbol runtime export surface (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`) asserted by `packages/react/test/node/react-build.test.ts`.

#### Scenario: Runtime exports remain locked to 3 symbols and keyboardTarget works on outer viewer focus
- **GIVEN**: the built `@nmdevs/trace-kit-react` bundle and a mounted `<TraceSpectrumViewer>` in `react-dom`
- **WHEN**: `Object.keys(await import("@nmdevs/trace-kit-react")).sort()` is checked AND `KeyboardEvent("keydown", { key: "ArrowRight", cancelable: true })` is dispatched on `[data-trace-kit-viewer]`
- **THEN**: runtime exports equal `["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`, and the viewport pans right by `10%` with `reason: "keyboard"`

### Requirement: Zero-`useState` Isolated `<A11yHost>`, 60 Hz Isolation, Hydration Determinism, and `SIDE-EFFECTS.md` Parity
The React accessibility host MUST be implemented flat in `packages/react/src/a11y-host.ts` and MUST satisfy every `@nmdevs/trace-kit-react` architectural and static build gate:
1. Subscribes to a ref-owned debounced external store via `useSyncExternalStore` — **zero `\buseState\b`** calls across all `packages/react/src/*.ts` (`packages/react/test/node/react-build.test.ts`).
2. Outer `<TraceSpectrumViewer>` MUST remain on `subscribeState: false`, rendering **1 time** on mount and **0 additional times** during 60 Hz Path A streaming or debounced a11y table/live refreshes.
3. Documented in `packages/react/SIDE-EFFECTS.md` with side-effect status `none`, with zero imports of `@nmdevs/trace-kit-renderers/svg` or `@nmdevs/trace-kit-renderers/font`, preserving `"sideEffects": false` and `/*#__PURE__*/` tree-shaking.
4. Renders deterministic initial `<table>` markup during Node `renderToString` and hydrates via React 18/19 `hydrateRoot` with zero hydration mismatch warnings.

#### Scenario: react-build.test.ts gates, 1-render mount, 0-streaming-re-render, and zero-warning hydration all pass
- **GIVEN**: `packages/react/src/a11y-host.ts`, updated `packages/react/SIDE-EFFECTS.md`, and a mounted `<TraceSpectrumViewer>` with render-count instrumentation
- **WHEN**: (1) `packages/react/test/node/react-build.test.ts` runs, (2) `60` Path A frames stream in place, (3) a keyboard pan settles an `<A11yHost>` refresh, and (4) Node `renderToString` output is hydrated with `hydrateRoot`
- **THEN**: (1) zero `useState` calls exist in `packages/react/src/*.ts` and `SIDE-EFFECTS.md` parity passes, (2) outer `<TraceSpectrumViewer>` stays at `1` mount render + `0` streaming/a11y re-renders, (3) only `<A11yHost>` updates `[data-trace-kit-a11y-table]` and `[data-trace-kit-a11y-live]`, and (4) `hydrateRoot` logs `0` hydration mismatch errors

### Requirement: Opt-In Crosshair Props (`syncBus`, `crosshair`, `syncId`, `onCrosshairChange`), Type-Only `TraceCrosshairOptions`, SSR/Hydration Safety, Zero `useState`, and Preserved 3-Symbol Runtime Exports
`TraceSpectrumViewer` MUST accept `syncBus?: CrosshairSyncBus | null`, `crosshair?: boolean | TraceCrosshairOptions`, `syncId?: string`, and `onCrosshairChange?: (event: CrosshairReadoutEvent) => void` with 1:1 parity to `@nmdevs/trace-kit-vue`:
1. `TraceCrosshairOptions` (`Omit<CrosshairControllerOptions, "controller" | "bus" | "sourceId" | "enabled" | "onReadout">`) MUST be exported as a TypeScript type only (`export type`), preserving the exact 3-symbol runtime export surface of `@nmdevs/trace-kit-react` (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`) and zero `\buseState\b` calls across `packages/react/src/**/*.ts`.
2. During Node SSR (`renderToString`), rendering `<TraceSpectrumViewer syncBus={bus} crosshair={true} />` MUST NOT access DOM globals, MUST emit zero `[data-trace-kit-overlay="crosshair"]` markup inside `[data-trace-kit-surface]`, and MUST hydrate cleanly via `hydrateRoot` with `0` hydration mismatch warnings.
3. Outer `<TraceSpectrumViewer>` MUST remain on `subscribeState: false` and record strictly **`0` additional renders** across `100` pointer sweeps or remote `syncBus` broadcasts.

#### Scenario: Node SSR + hydrateRoot with syncBus/crosshair emits zero mismatch warnings and two React viewers sync with zero outer re-renders
- **GIVEN**: `<TraceSpectrumViewer data={payload} syncBus={bus} crosshair={true} syncId="r1" />` rendered via Node `renderToString` and hydrated with `hydrateRoot`, plus two mounted `<TraceSpectrumViewer syncBus={bus} />` instances instrumented with render counters
- **WHEN**: (1) `renderToString` + `hydrateRoot` completes, (2) `100` `pointermove` events sweep across Viewer 1, and (3) `packages/react/test/node/react-build.test.ts` runs
- **THEN**: (1) SSR emits zero `data-trace-kit-overlay="crosshair"` markup and `hydrateRoot` logs `0` mismatch warnings, (2) Viewer 2's `[data-trace-kit-crosshair="v"]` aligns via `translate3d` while both outer viewers record `0` additional renders, and (3) runtime exports equal `["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]` with `0` `useState` occurrences in `packages/react/src/**/*.ts`

### Requirement: Opt-In `rangeSelection` & `onRangeChange` Props, Type-Only `TraceRangeSelectionOptions`, SSR/Hydration Safety, Zero `useState`, and Preserved 3-Symbol Runtime Exports
`TraceSpectrumViewer` MUST accept `rangeSelection?: boolean | TraceRangeSelectionOptions` and `onRangeChange?: (event: RangeSelectionEvent) => void` with 1:1 parity to `@nmdevs/trace-kit-vue`:
1. `TraceRangeSelectionOptions` (`Omit<RangeSelectionControllerOptions, "controller" | "bus" | "sourceId" | "enabled" | "keyboardTarget" | "onRangeChange">`) MUST be exported as a TypeScript type only (`export type`), preserving the exact 3-symbol runtime export surface of `@nmdevs/trace-kit-react` (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`) and zero `\buseState\b` calls across `packages/react/src/**/*.ts`.
2. During Node SSR (`renderToString`), rendering `<TraceSpectrumViewer syncBus={bus} rangeSelection={true} dragMode="brush" />` MUST NOT access DOM globals, MUST emit zero `[data-trace-kit-overlay="selection"]` markup inside `[data-trace-kit-surface]`, and MUST hydrate cleanly via `hydrateRoot` with `0` hydration mismatch warnings.
3. Outer `<TraceSpectrumViewer>` MUST remain on `subscribeState: false` and record strictly **`0` additional renders** across `100` brush `pointermove` sweeps or remote `syncBus` range broadcasts.

#### Scenario: Node SSR + hydrateRoot with rangeSelection emits zero mismatch warnings and two React viewers sync brushed ranges with zero outer re-renders
- **GIVEN**: `<TraceSpectrumViewer data={payload} syncBus={bus} rangeSelection={true} dragMode="brush" syncId="r1" />` rendered via Node `renderToString` and hydrated with `hydrateRoot`, plus two mounted `<TraceSpectrumViewer data={payload} syncBus={bus} rangeSelection={true} dragMode="brush" />` instances instrumented with render counters
- **WHEN**: (1) `renderToString` + `hydrateRoot` completes, (2) Viewer 1 drags a 50-move brush and commits on `pointerup`, and (3) `packages/react/test/node/react-build.test.ts` runs
- **THEN**: (1) SSR emits zero `data-trace-kit-overlay="selection"` markup and `hydrateRoot` logs `0` mismatch warnings, (2) Viewer 2's `[data-trace-kit-selection="band"]` syncs via `translate3d` with `data-trace-kit-selection-phase="committed"` while both outer viewers record `0` additional renders, and (3) runtime exports equal `["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]` with `0` `useState` occurrences in `packages/react/src/**/*.ts`
