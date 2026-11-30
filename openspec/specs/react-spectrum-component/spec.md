# Spec: react-spectrum-component

## Requirements

### Requirement: Hydration-Safe Two-Layer Unmanaged DOM Structure
`TraceSpectrumViewer` MUST be implemented in pure TypeScript with `createElement` (no JSX runtime dependency) and MUST render a `[data-trace-kit-viewer]` outer `<div>` carrying default ARIA semantics (`role="region"`, `aria-roledescription="interactive spectrum chart"`, `aria-label`, optional prop-derived deterministic `aria-describedby`) when `a11y !== false`, carrying `tabIndex={0}` when interactive keyboard navigation is active (`interactive !== false && a11y !== false && interactionOptions?.keyboard !== false`), and wired as `keyboardTarget` into `ViewportInteractionController`. Inside `[data-trace-kit-viewer]`, it MUST render:
1. A childless `[data-trace-kit-surface]` `<div>` (`position: absolute; inset: 0; width: 100%; height: 100%`) explicitly marked `aria-hidden="true"` with no `tabIndex`, dedicated exclusively to `SpectrumEngineController`'s managed canvases.
2. An optional sibling `[data-trace-kit-slot-overlay]` `<div>` (`position: absolute; inset: 0; pointer-events: none`) rendered ONLY when `renderOverlay` is supplied.
3. An optional isolated sibling `<A11yHost>` rendered ONLY when `a11y !== false`, containing `[data-trace-kit-a11y-live]` (`aria-live="polite"`, `aria-atomic="true"`) and `[data-trace-kit-a11y-table]` (frozen inline `sr-only` semantic `<table>`).
4. Optional trailing `children`.

#### Scenario: Overlay, A11yHost, and children remain siblings of the aria-hidden unmanaged canvas surface
- **GIVEN**: `TraceSpectrumViewer` rendered with `data`, `renderOverlay`, `children`, and default `a11y`
- **WHEN**: `SpectrumEngineController` mounts and swaps 1-canvas Canvas2D <-> 3-canvas WebGL2 inside `[data-trace-kit-surface]`
- **THEN**: `[data-trace-kit-viewer]` has `role="region"`, `aria-roledescription="interactive spectrum chart"`, `aria-label`, and `tabIndex={0}`; `[data-trace-kit-surface]` has `aria-hidden="true"` and no `tabIndex`; and `[data-trace-kit-slot-overlay]`, `[data-trace-kit-a11y-live]`, `[data-trace-kit-a11y-table]`, and `children` remain untouched siblings of `[data-trace-kit-surface]`

### Requirement: Non-Colliding figureStyle Prop and Standard HTML Attributes
`TraceSpectrumViewer` MUST accept `figureStyle?: Partial<FigureStyle>` for renderer styling while forwarding standard `className`, `style`, and `id` onto the outer `[data-trace-kit-viewer]` container with `position: "relative"` preserved by default.

#### Scenario: style and figureStyle coexist without collision
- **GIVEN**: `TraceSpectrumViewer` rendered with `className="osa-stage"`, `style={{ height: "400px" }}`, and `figureStyle={{ backgroundColor: "#090c10" }}`
- **WHEN**: Mounted in the DOM
- **THEN**: The outer `[data-trace-kit-viewer]` carries `class="osa-stage"` and `height: 400px`, while `createSpectrumEngineController` receives `style: { backgroundColor: "#090c10" }`

### Requirement: Forwarded Imperative Handle and Event Callbacks
`TraceSpectrumViewer` MUST wrap `forwardRef` and expose `SpectrumEngineHandle` via `useImperativeHandle`, supporting both React 18 `forwardRef` and React 19 `ref` prop usage, and MUST forward all controller/interaction lifecycle callbacks (`onReady`, `onDomainChange`, `onInvalidate`, `onBoxSelect`, `onGestureStateChange`, `onEngineChange`, `onWebGL2Fallback`, `onContextLost`, `onContextRestored`).

#### Scenario: Parent ref accesses imperative methods and live controller handle
- **GIVEN**: A parent rendering `<TraceSpectrumViewer ref={viewerRef} onReady={onReady} />`
- **WHEN**: The component mounts
- **THEN**: `viewerRef.current` exposes `controller`, `interaction`, and all 11 imperative methods, and `onReady` receives `{ controller, interaction }`

### Requirement: Optional `a11y` Prop, `keyboardTarget` Wiring, and Preserved 3-Symbol Runtime Export Surface
`TraceSpectrumViewer` MUST accept `a11y?: boolean | SpectrumA11yOptions` (default `true`) with 1:1 parity to `@trace-kit/vue`, forwarding the outer `[data-trace-kit-viewer]` ref as `keyboardTarget` into `ViewportInteractionController` so focus-scoped keyboard navigation works while `[data-trace-kit-surface]` remains `aria-hidden="true"`.
`SpectrumA11yOptions` MUST be exported as a TypeScript type only, preserving the exact 3-symbol runtime export surface (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`) asserted by `packages/react/test/node/react-build.test.ts`.

#### Scenario: Runtime exports remain locked to 3 symbols and keyboardTarget works on outer viewer focus
- **GIVEN**: the built `@trace-kit/react` bundle and a mounted `<TraceSpectrumViewer>` in `react-dom`
- **WHEN**: `Object.keys(await import("@trace-kit/react")).sort()` is checked AND `KeyboardEvent("keydown", { key: "ArrowRight", cancelable: true })` is dispatched on `[data-trace-kit-viewer]`
- **THEN**: runtime exports equal `["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`, and the viewport pans right by `10%` with `reason: "keyboard"`

### Requirement: Zero-`useState` Isolated `<A11yHost>`, 60 Hz Isolation, Hydration Determinism, and `SIDE-EFFECTS.md` Parity
The React accessibility host MUST be implemented flat in `packages/react/src/a11y-host.ts` and MUST satisfy every `@trace-kit/react` architectural and static build gate:
1. Subscribes to a ref-owned debounced external store via `useSyncExternalStore` — **zero `\buseState\b`** calls across all `packages/react/src/*.ts` (`packages/react/test/node/react-build.test.ts`).
2. Outer `<TraceSpectrumViewer>` MUST remain on `subscribeState: false`, rendering **1 time** on mount and **0 additional times** during 60 Hz Path A streaming or debounced a11y table/live refreshes.
3. Documented in `packages/react/SIDE-EFFECTS.md` with side-effect status `none`, with zero imports of `@trace-kit/renderers/svg` or `@trace-kit/renderers/font`, preserving `"sideEffects": false` and `/*#__PURE__*/` tree-shaking.
4. Renders deterministic initial `<table>` markup during Node `renderToString` and hydrates via React 18/19 `hydrateRoot` with zero hydration mismatch warnings.

#### Scenario: react-build.test.ts gates, 1-render mount, 0-streaming-re-render, and zero-warning hydration all pass
- **GIVEN**: `packages/react/src/a11y-host.ts`, updated `packages/react/SIDE-EFFECTS.md`, and a mounted `<TraceSpectrumViewer>` with render-count instrumentation
- **WHEN**: (1) `packages/react/test/node/react-build.test.ts` runs, (2) `60` Path A frames stream in place, (3) a keyboard pan settles an `<A11yHost>` refresh, and (4) Node `renderToString` output is hydrated with `hydrateRoot`
- **THEN**: (1) zero `useState` calls exist in `packages/react/src/*.ts` and `SIDE-EFFECTS.md` parity passes, (2) outer `<TraceSpectrumViewer>` stays at `1` mount render + `0` streaming/a11y re-renders, (3) only `<A11yHost>` updates `[data-trace-kit-a11y-table]` and `[data-trace-kit-a11y-live]`, and (4) `hydrateRoot` logs `0` hydration mismatch errors
