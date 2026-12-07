# Capability: wafer-map-controller

> Changes: `wafer-die-map` (initial, Roadmap Step 14 — framework-agnostic interactive controller capability shipped on `@nmdevs/trace-kit-renderers/wafer` (`packages/renderers/src/wafer/wafer-controller.ts`), providing dual-engine hysteresis switching, deterministic Canvas2D fallback, isotropic zoom/pan, $O(1)$ hover, single/multi-die selection, keyboard grid navigation, ARIA live announcements, and die-to-spectrum cross-link hooks while keeping `@nmdevs/trace-kit-vue` and `@nmdevs/trace-kit-react` runtime `src/` 100% untouched).

## Requirements

### Requirement: Dual-Engine Hysteresis Policy, Deterministic Canvas2D Fallback Latch, and Context-Loss Lifecycle
`createWaferMapController(options: WaferMapControllerOptions): WaferMapController` (`packages/renderers/src/wafer/wafer-controller.ts`) MUST manage engine selection and surface lifecycle inside the caller-supplied host container:

1. **Host DOM Attributes**: Mount the interactive host with `data-trace-kit-wafer-host="true"`, `data-trace-kit-wafer-engine="<activeKind>"` (`"canvas2d"` | `"webgl2"`), and child `<canvas>` layers carrying `data-trace-kit-wafer-layer="canvas2d"` (in Canvas2D mode) or `data-trace-kit-wafer-layer="underlay" | "plot" | "overlay"` (in WebGL2 mode, with `overlay` set to `pointer-events: none`).
2. **Engine Mode & Hysteresis (`DEFAULT_WAFER_HYSTERESIS`)**: Support `mode: "auto" | "canvas2d" | "webgl2"` (default `"auto"`). Under `"auto"`, use hysteresis `{ upThreshold: 4000, downThreshold: 3000 }` (`DEFAULT_WAFER_HYSTERESIS`): upgrade from Canvas2D to WebGL2 when `payload.dieCount >= upThreshold`, and downgrade from WebGL2 to Canvas2D only when `payload.dieCount <= downThreshold`, preventing thrashing on datasets inside `(3000, 4000)`. Fire `onEngineChange(event: WaferEngineChangeEvent)` on every active engine transition.
3. **Deterministic Canvas2D Fallback Latch**: If WebGL2 context creation returns `null` or throws during WebGL2 initialization (in either `"auto"` or `"webgl2"` mode), deterministically fall back to `Canvas2DWaferRenderer`, latch `controller.webgl2Fallback === true`, invoke `onWebGL2Fallback(event: WaferWebGL2FallbackEvent)`, and stay on Canvas2D until the caller explicitly invokes `controller.retryWebGL2(): boolean` (which clears the latch and attempts WebGL2 re-initialization).
4. **WebGL2 Context Loss & Restore**: Attach `webglcontextlost` (calling `event.preventDefault()`, setting `controller.contextLost === true`, invoking `onContextLost(event: WaferContextLostEvent)`, and suspending renders) and `webglcontextrestored` (invoking the internal recovery handle's `rehydrate()`, resetting `controller.contextLost === false`, incrementing `restoreCount`, invoking `onContextRestored(event: WaferContextRestoredEvent)`, and scheduling an immediate re-render) on the `plot` canvas. Switching to `setMode("canvas2d")` while `contextLost === true` MUST exit suspended state (`contextLost === false`, `activeKind === "canvas2d"`).

#### Scenario: Auto mode respects `{ upThreshold: 4000, downThreshold: 3000 }` hysteresis without thrashing
- **GIVEN**: a `WaferMapController` in `mode: "auto"` with WebGL2 available, initialized with a `1,200`-die payload
- **WHEN**: `setPayload` updates die counts sequentially through `3,500 -> 4,500 -> 3,500 -> 2,500`
- **THEN**: `activeKind` starts `"canvas2d"`, stays `"canvas2d"` at `3,500`, upgrades to `"webgl2"` at `4,500`, stays `"webgl2"` at `3,500` (inside hysteresis band), and downgrades to `"canvas2d"` at `2,500`, updating `data-trace-kit-wafer-engine` and firing `onEngineChange` only on the two actual transitions

#### Scenario: Unavailable WebGL2 latches `webgl2Fallback` to Canvas2D and recovers only via `retryWebGL2()`
- **GIVEN**: a host environment where `HTMLCanvasElement.prototype.getContext("webgl2")` returns `null`
- **WHEN**: `createWaferMapController({ container, mode: "webgl2", onWebGL2Fallback })` runs, subsequent `setPayload` calls run, and later `getContext("webgl2")` becomes available and `controller.retryWebGL2()` is called
- **THEN**: initialization falls back cleanly to `activeKind === "canvas2d"` with `webgl2Fallback === true` and `onWebGL2Fallback` fired once; subsequent `setPayload` calls do not re-attempt WebGL2 while latched; and `retryWebGL2()` clears the latch and transitions to `activeKind === "webgl2"` returning `true`

---

### Requirement: `ResizeObserver`, `rAF`-Coalesced Rendering, Isotropic Pan/Zoom, $O(1)$ Hover, and Single/Multi-Die Selection
`WaferMapController` MUST deliver smooth interactive inspection and typed die-to-spectrum cross-linking:

1. **Sizing & Coalesced Frame Scheduling**: Observe container dimension changes via `ResizeObserver` (when present in the environment) and coalesce multiple `requestRender()`, `setPayload()`, `setColorScale()`, or viewport mutations within a frame into a single `requestAnimationFrame` paint. Expose synchronous `renderNow()` and `resetViewport()`.
2. **Isotropic Pointer Controls**:
   - Wheel zoom: cursor-anchored 1:1 mm zoom via `zoomWaferViewportAtCss` (`preventDefault()`), clamped to configured `[minZoom, maxZoom]`.
   - Drag pan: primary-button pointer drag using `setPointerCapture` / `releasePointerCapture` and `panWaferViewportByCss`, distinguishing drag (`>= 4` CSS px movement) from click so dragging never accidentally toggles die selection.
   - Double-click: resets viewport to fit-to-wafer (`zoom = 1`, `centerXMm = 0`, `centerYMm = 0`).
3. **$O(1)$ Hover & Typed Selection Cross-Link Events**:
   - Pointer hover executes `hitTestWaferMm` and fires `onDieHover(event: WaferDieEvent | null)` only when the hovered `dieIndex` changes (and `null` on `pointerleave` or empty space), carrying `{ dieIndex, row, col, xMm, yMm, value, bin, status }` where `value = payload.valueOrigin + payload.values[dieIndex]`.
   - Click on a die selects that single die (replacing previous selection); `Shift+Click` or `Ctrl/Meta+Click` toggles/adds multi-die selection; clicking empty background clears selection (unless modifier held). Every selection mutation fires `onDieSelect(event: WaferSelectionEvent)` with `{ selectedIndices, primaryDie, trigger }` so host applications can directly drive a linked `SpectrumEngineController` / `<TraceSpectrumViewer>`.
   - Programmatic APIs `getSelectedIndices()`, `setSelectedIndices(indices)`, and `clearSelection()` MUST keep overlay highlights and events synchronized.

#### Scenario: Click, Shift/Ctrl+Click, hover, drag-pan, wheel-zoom, and double-click behave deterministically
- **GIVEN**: a mounted `WaferMapController` over a populated wafer payload with `onDieHover` and `onDieSelect` spies
- **WHEN**: a pointer hovers die `A`, clicks die `A`, `Shift+Click`s die `B`, drags `40` CSS px across the wafer, zooms via `wheel`, and double-clicks
- **THEN**: `onDieHover` receives die `A`'s exact physical `(row, col, xMm, yMm, value, bin, status)`; clicking `A` selects `[A]`; `Shift+Click` on `B` yields `[A, B]`; dragging pans `viewportState` without altering selection; wheel zoom keeps the physical millimeter point under the cursor stationary; and double-click resets `zoom === 1, centerXMm === 0, centerYMm === 0`

---

### Requirement: Focus-Scoped Keyboard Grid Navigation and Accessible ARIA Live Region
`WaferMapController` MUST be fully operable by keyboard and screen readers:

1. **ARIA Semantics**: Configure the host container with `tabindex="0"`, `role="application"`, and `aria-label` (configurable via `options.ariaLabel`, defaulting to `"Wafer die map"`). Mount a visually-hidden live region `<div data-trace-kit-wafer-live="true" role="status" aria-live="polite" aria-atomic="true">`.
2. **Focus-Scoped Keyboard Bindings** (active only when the wafer host has focus):
   - `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`: step `focusedDieIndex` to the nearest populated die along the requested grid direction, skipping empty cells / wafer notches / holes (`occupancyGrid[cell] === -1`).
   - `Home`: jump focus to the populated die closest to wafer center `(0, 0)`.
   - `Enter` or `Space`: toggle selection of `focusedDieIndex` (firing `onDieSelect` with `trigger: "keyboard"`).
   - `+` / `=` and `-` / `_`: zoom in / out isotropically around the viewport center; `0`: reset viewport to fit-to-wafer.
   - `Escape`: clear current die selection.
3. **ARIA Live Announcements**: Moving keyboard focus or updating die selection MUST update the `data-trace-kit-wafer-live` text content with human-readable die coordinates (`row`, `col`), metric value + unit (or `"missing"` / `"excluded"`), bin, and selection count.

#### Scenario: Arrow keys skip empty wafer holes and `Enter` / `Escape` update selection and ARIA live text
- **GIVEN**: a focused `WaferMapController` on a wafer payload containing a deliberate empty hole between `(row=0, col=0)` and `(row=0, col=2)`
- **WHEN**: `Home`, `ArrowRight`, `Enter`, and `Escape` `KeyboardEvent`s dispatch on the host container
- **THEN**: `ArrowRight` steps across the empty hole directly onto `(row=0, col=2)` without landing on `-1`, `Enter` selects that die and fires `onDieSelect`, `[data-trace-kit-wafer-live="true"]` announces the die coordinates, value, and selection status, and `Escape` clears selection

---

### Requirement: Idempotent Teardown and Zero-Touch Vue 3 / React 19 Interop Composition
`controller.dispose()` MUST cancel any pending `requestAnimationFrame`, disconnect `ResizeObserver`, remove every DOM/window/canvas event listener (`pointerdown`, `pointermove`, `pointerup`, `pointercancel`, `pointerleave`, `wheel`, `dblclick`, `keydown`, `webglcontextlost`, `webglcontextrestored`), dispose the active `WaferRenderer`, remove controller-created canvas and `data-trace-kit-wafer-live` nodes, set `controller.disposed === true`, and be idempotent on repeated calls.

Furthermore, composing `createWaferMapController` alongside `<TraceSpectrumViewer>` in **Vue 3** (`packages/vue/test/dom/wafer-die-map-interop.test.ts`) and **React 19** including `<StrictMode>` double-effect mount/unmount/remount (`packages/react/test/dom/wafer-die-map-interop.test.ts`) MUST work seamlessly with **zero modifications** to `packages/vue/src/**` or `packages/react/src/**`.

#### Scenario: `dispose()` leaves net-zero listeners, observers, animation frames, and controller DOM nodes
- **GIVEN**: a mounted `WaferMapController` with instrumented `addEventListener`/`removeEventListener`, `ResizeObserver.observe`/`disconnect`, and `requestAnimationFrame`/`cancelAnimationFrame`
- **WHEN**: `controller.dispose()` is invoked twice
- **THEN**: every registered listener is removed cleanly, `ResizeObserver.disconnect()` is called, pending rAF callbacks are cancelled, controller canvases and `[data-trace-kit-wafer-live]` are removed, `controller.disposed === true`, and the second `dispose()` call is a safe no-op

#### Scenario: Vue 3 and React 19 `<StrictMode>` interop suites compose `createWaferMapController` with `<TraceSpectrumViewer>` cleanly
- **GIVEN**: a Vue 3 component and a React 19 `<StrictMode>` component each mounting `createWaferMapController` beside `<TraceSpectrumViewer>` wired through `onDieSelect`
- **WHEN**: a die is clicked on the wafer map and then the host component unmounts
- **THEN**: `onDieSelect` triggers a live spectrum payload update on `<TraceSpectrumViewer>`, React `<StrictMode>` double-mount leaves exactly one active wafer host with zero leaked listeners or errors, and unmount disposes both controllers cleanly with zero modifications to `packages/vue/src/**` or `packages/react/src/**`
