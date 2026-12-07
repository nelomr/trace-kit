# Spec: react-spectrum-hook

## Requirements

### Requirement: Hook Signature and Exact Imperative Handle Surface
`@nmdevs/trace-kit-react` MUST export `useSpectrumEngine(containerRef, options?)` accepting optional crosshair and range-selection options (`syncBus`, `crosshair`, `rangeSelection`, `syncId`, `onCrosshairChange`, `onRangeChange`) and returning stable ref handles (`controllerRef`, `interactionRef`, `crosshairRef`, `rangeSelectionRef`) plus live getters (`controller`, `interaction`, `crosshair`, `rangeSelection`), current reactive metadata (`isReady`, `activeKind`, `mode`, `domain`, `sampleCount`, `contextLost`, `webgl2Fallback`, `gestureState`), external-store subscription accessors (`subscribe`, `getSnapshot`, `getServerSnapshot`), and 11 no-op-guarded imperative methods (`render`, `requestRender`, `clear`, `setDomain`, `resize`, `retryWebGL2`, `resetDomain`, `zoomByFactor`, `panByFraction`, `cancelGesture`, `dispose`).

`SpectrumEngineSnapshot` (delivered via `useSyncExternalStore`) MUST NOT contain high-frequency crosshair coordinates, readout arrays, or live brush range coordinates so pointer hovers, brush drags, and remote bus broadcasts NEVER trigger store notifications or React re-renders.

#### Scenario: Pre-mount and post-dispose imperative calls are safe no-ops and rangeSelectionRef is null
- **GIVEN**: A `useSpectrumEngine` handle before attachment or after `dispose()`
- **WHEN**: Every imperative method (`render`, `requestRender`, `clear`, `setDomain`, `resize`, `retryWebGL2`, `resetDomain`, `zoomByFactor`, `panByFraction`, `cancelGesture`, `dispose`) is invoked
- **THEN**: No method throws, `crosshair === null`, `crosshairRef.current === null`, `rangeSelection === null`, `rangeSelectionRef.current === null`, `retryWebGL2()`/`zoomByFactor()`/`panByFraction()` return `false`, and `dispose()` is idempotent

### Requirement: Fail-Fast Data and Traces Mutual Exclusivity
`useSpectrumEngine` MUST throw a synchronous `TypeError` if both `data` and `traces` are provided as non-nullish values simultaneously, before mutating the underlying controller.

#### Scenario: Simultaneous data and traces throws TypeError
- **GIVEN**: A `useSpectrumEngine` call or update passing both a `SpectrumDataPayload` in `data` and a `TraceCollection` in `traces`
- **WHEN**: The hook mounts or synchronizes options
- **THEN**: A `TypeError` is thrown synchronously and neither `setData` nor `setTraces` is called with conflicting state

### Requirement: Ordered Imperative Synchronization and Callback Stability
On mount and option updates, `useSpectrumEngine` MUST apply `data`/`traces` strictly before `domain`, coalesce multiple prop changes in a single commit into at most one `requestRender()`, and MUST keep event callbacks fresh via ref indirection so changing inline callback props NEVER tears down or recreates `SpectrumEngineController`.

#### Scenario: Data and domain update together in one React commit
- **GIVEN**: A mounted `useSpectrumEngine` instance
- **WHEN**: A React re-render simultaneously updates `data`, `domain`, `mode`, `decimation`, and passes fresh inline callback closures
- **THEN**: `setData` runs strictly before `setDomain`, `requestRender()` is invoked at most once, the controller instance identity is preserved, and subsequent events invoke the newest callback closure

### Requirement: Opt-In `CrosshairController` Integration, Zero-Re-Render `useRef` Isolation, Zero `useState`, and StrictMode-Safe Teardown Order
`useSpectrumEngine` in `@nmdevs/trace-kit-react` MUST integrate `createCrosshairController` with 1:1 parity to `@nmdevs/trace-kit-vue`:
1. **Opt-in activation**:
   - When `crosshair` is omitted/`undefined` and `syncBus` is omitted/`null`/`undefined`, `useSpectrumEngine` MUST instantiate **zero** `CrosshairController` (`crosshairRef.current === null`) and insert **zero** `[data-trace-kit-overlay="crosshair"]` DOM nodes.
   - When `syncBus` is non-nullish and `crosshair !== false`, OR when `crosshair` is `true` or a `TraceCrosshairOptions` object, `useSpectrumEngine` MUST attach `createCrosshairController`, store it exclusively in `crosshairRef = useRef<CrosshairController | null>(null)` (**zero `useState`** across all `packages/react/src/**/*.ts`), wire `onCrosshairChange` through the latest-callback ref (so inline callback prop changes NEVER tear down `CrosshairController` or `SpectrumEngineController`), and expose `{ controller, interaction, crosshair }` in `onReady`.
2. **Dynamic rebinding without controller teardown**:
   - Changing `syncBus`, `crosshair` (`boolean | TraceCrosshairOptions`), `syncMode`, or crosshair options across React renders MUST update the attached `CrosshairController` in place (or lazily attach it on first enable) without tearing down `SpectrumEngineController` or WebGL2 canvases.
3. **Zero React re-renders and zero `useSyncExternalStore` notifications on `pointermove` / remote bus broadcasts**:
   - Hover sweeps and remote `CrosshairSyncBus` broadcasts MUST trigger `0` `subscribe` store notifications and `0` React component re-renders.
4. **StrictMode-safe deterministic teardown order**:
   - Effect cleanup and `dispose()` MUST tear down in exact order: **`crosshair.dispose()` -> `interaction.dispose()` -> `controller.dispose()`**, and MUST remain idempotent across React 18/19 `<StrictMode>` mount -> unmount -> remount cycles with zero leaked bus listeners or duplicate overlay nodes.

#### Scenario: 100 pointermove and remote bus broadcasts cause 0 React re-renders and 0 useSyncExternalStore notifications
- **GIVEN**: a React component calling `useSpectrumEngine(containerRef, { data, syncBus, onCrosshairChange, platform })` in `react-dom` with a render counter and a `handle.subscribe(storeSpy)` listener
- **WHEN**: `50` local `pointermove` events and `50` remote `syncBus.publishCrosshair("peer", ...)` broadcasts run
- **THEN**: `onCrosshairChange` receives all `100` readouts, `storeSpy` fires `0` times, and the component render count increases by strictly `0`

#### Scenario: React StrictMode double-mount and dynamic syncBus swap leave zero leaked overlays or bus listeners and enforce teardown order
- **GIVEN**: a component calling `useSpectrumEngine` with `syncBus` wrapped in `<React.StrictMode>` in `react-dom`
- **WHEN**: StrictMode runs mount -> unmount -> remount, then `syncBus` prop swaps from `busA` to `busB`, and finally the component unmounts
- **THEN**: after StrictMode remount, `busA.listenerCount === 1` and `container.querySelectorAll('[data-trace-kit-overlay="crosshair"]').length === 1`; after swapping to `busB`, `busA.listenerCount === 0`, `busB.listenerCount === 1`, and `controllerRef.current` identity is unchanged; and on final unmount, teardown runs `crosshair -> interaction -> controller` leaving `busB.listenerCount === 0`

### Requirement: Opt-In `RangeSelectionController` Integration, `useRef` Isolation, Zero `useState`, and StrictMode-Safe 4-Stage Teardown Order
`useSpectrumEngine` in `@nmdevs/trace-kit-react` MUST integrate `createRangeSelectionController` with 1:1 parity to `@nmdevs/trace-kit-vue`:
1. **Opt-in activation (never auto-enabled from `syncBus` alone)**:
   - Range selection MUST be active iff `rangeSelection !== false && (Boolean(rangeSelection) || dragMode === "brush")`.
   - When `rangeSelection` is omitted/`undefined`/`false` and `dragMode !== "brush"` (even when `syncBus` is provided), `useSpectrumEngine` MUST instantiate **zero** `RangeSelectionController` (`rangeSelectionRef.current === null`) and insert **zero** `<div data-trace-kit-overlay="selection">` DOM nodes.
   - When active, `useSpectrumEngine` MUST attach `createRangeSelectionController`, store it exclusively in `rangeSelectionRef = useRef<RangeSelectionController | null>(null)` (**zero `\buseState\b`** across all `packages/react/src/**/*.ts`), wire `onRangeChange` through the latest-callback ref (so inline callback prop changes NEVER tear down `RangeSelectionController` or `SpectrumEngineController`), forward `keyboardTargetRef?.current`, and expose `{ controller, interaction, crosshair, rangeSelection }` in `onReady`.
2. **Dynamic rebinding & `dragMode: "brush"` coordination without controller teardown**:
   - Unless the caller pinned an explicit `trigger` inside `TraceRangeSelectionOptions`, `useSpectrumEngine` MUST coordinate `trigger` automatically: `"primary"` when `dragMode === "brush"` or `interactive === false`, and `"alt"` otherwise.
   - Changing `dragMode`, `syncBus`, or `rangeSelection` (`boolean | TraceRangeSelectionOptions`) across React renders MUST lazily attach on first activation or update the attached `RangeSelectionController` in place without tearing down `SpectrumEngineController` or WebGL2 canvases.
3. **Zero React re-renders and zero `useSyncExternalStore` notifications on brush `pointermove` / remote range broadcasts**:
   - Local brush sweeps and remote `CrosshairSyncBus` range previews/commits MUST trigger `0` `subscribe` store notifications and `0` React component re-renders.
4. **StrictMode-safe deterministic 4-stage teardown order**:
   - Effect cleanup and `dispose()` MUST tear down in exact order: **`rangeSelection.dispose()` -> `crosshair.dispose()` -> `interaction.dispose()` -> `controller.dispose()`**, and MUST remain idempotent across React 18/19 `<StrictMode>` mount -> unmount -> remount cycles with zero leaked bus listeners (`bus.rangeListenerCount === 1` after remount, `0` after unmount) and zero duplicate overlay nodes.

#### Scenario: 100 brush pointermove and remote range broadcasts cause 0 React re-renders and 0 useSyncExternalStore notifications
- **GIVEN**: a React component calling `useSpectrumEngine(containerRef, { data, syncBus, rangeSelection: true, dragMode: "brush", onRangeChange, platform })` in `react-dom` with a render counter and a `handle.subscribe(storeSpy)` listener
- **WHEN**: `50` local brush `pointermove` events, `pointerup`, and `50` remote `syncBus.publishRange("peer", ...)` broadcasts run
- **THEN**: `onRangeChange` receives all local and remote range updates, `storeSpy` fires `0` times, and the component render count increases by strictly `0`

#### Scenario: React StrictMode double-mount and dynamic syncBus/dragMode swaps leave zero leaked overlays or listeners and enforce 4-stage teardown order
- **GIVEN**: a component calling `useSpectrumEngine` with `syncBus` and `rangeSelection: true` wrapped in `<React.StrictMode>` in `react-dom`
- **WHEN**: StrictMode runs mount -> unmount -> remount, then `syncBus` swaps from `busA` to `busB` and `dragMode` switches `"pan" -> "brush"`, and finally the component unmounts
- **THEN**: after StrictMode remount, `busA.rangeListenerCount === 1` and `container.querySelectorAll('[data-trace-kit-overlay="selection"]').length === 1`; after swapping to `busB` and `"brush"`, `busA.rangeListenerCount === 0`, `busB.rangeListenerCount === 1`, `rangeSelectionRef.current?.trigger === "primary"`, and `controllerRef.current` identity is unchanged (`===`); and on final unmount, teardown runs `rangeSelection -> crosshair -> interaction -> controller` leaving `busB.rangeListenerCount === 0`
