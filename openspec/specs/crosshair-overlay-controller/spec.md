# Capability: crosshair-overlay-controller

> Changes: `crosshair-sync-bus` (initial, Roadmap Step 13 — framework-agnostic compositor-layer `translate3d` crosshair overlay & pointer/bus controller with zero canvas repaints, multi-axis snap dots, reflow-free cached bounding rects, `hideDuringGesture` default, and lazy browser `BroadcastChannel` bridge in `@nmdevs/trace-kit-renderers/controller`).

## Requirements

### Requirement: Compositor-Layer Sibling `CrosshairOverlay` With Exact `data-trace-kit-*` DOM Contract and Zero Canvas Repaints
`@nmdevs/trace-kit-renderers/controller` MUST export `createCrosshairOverlay(options: CrosshairOverlayOptions): CrosshairOverlay` and `DEFAULT_CROSSHAIR_STYLE: Readonly<CrosshairStyle>` alongside the TypeScript types `CrosshairOverlay`, `CrosshairOverlayOptions`, and `CrosshairStyle`.

`CrosshairOverlay` MUST obey every DOM, compositor-layer, and repaint invariant:
1. Appends a single sibling `<div data-trace-kit-overlay="crosshair">` to `controller.container` styled with `position: absolute; inset: 0; pointer-events: none; overflow: hidden;` and configurable `zIndex` (defaulting to `DEFAULT_CROSSHAIR_STYLE.zIndex`).
2. Contains preallocated vertical and horizontal hairline elements (`<div data-trace-kit-crosshair="v">` and `<div data-trace-kit-crosshair="h">`) plus a lazily pooled set of snap-dot elements (`<div data-trace-kit-crosshair="dot" data-trace-kit-trace-id="...">`), each positioned strictly via `position: absolute; left: 0; top: 0; will-change: transform;` and `style.transform = "translate3d(...)"` (with visibility toggled via `display: "none"` / `"block"`).
3. Clips vertical and horizontal hairlines strictly to the active plot area (`plotLeft..plotRight`, `plotTop..plotBottom` mapped to CSS pixels) so guides NEVER bleed across left/right Y-axis or bottom X-axis tick gutters.
4. Renders **headless hairlines and optional snap dots ONLY** — MUST NOT render an opinionated floating text tooltip DOM element (consumer applications own tooltip typography via `onReadout` / `onCrosshairChange`).
5. Updating, hiding, or repositioning the overlay MUST invoke **`0` calls to `renderer.render()`** and **`0` `<canvas>` / WebGL2 context mutations**.
6. Because `<div data-trace-kit-overlay="crosshair">` is appended as a trailing sibling inside `controller.container`, it MUST render above both 1-canvas Canvas2D and 3-canvas WebGL2 stacks and MUST survive `"canvas2d" <-> "webgl2"` engine swaps untouched with identical DOM element reference (`===`).

#### Scenario: CrosshairOverlay appends canonical data-trace-kit-* nodes and updates exclusively via translate3d with zero canvas repaints
- **GIVEN**: a `SpectrumEngineController` paired with `createCrosshairController({ controller, bus })` and an instrumented renderer spy counting `render()` calls
- **WHEN**: `1_000` `pointermove` events sweep across the plot area across `4` synchronized charts
- **THEN**: each container holds exactly one trailing `<div data-trace-kit-overlay="crosshair">` containing `[data-trace-kit-crosshair="v"]`, `[data-trace-kit-crosshair="h"]`, and pooled `[data-trace-kit-crosshair="dot"]` nodes, every active guide updates its `style.transform` with `translate3d(...)` inside the plot area bounds, and `renderer.render()` call count is strictly `0` across all `4` charts

#### Scenario: Crosshair overlay survives Canvas2D to WebGL2 and back engine swaps without detaching
- **GIVEN**: a `SpectrumEngineController` in `"auto"` mode with an attached `CrosshairController`, where `overlayEl = container.querySelector('[data-trace-kit-overlay="crosshair"]')`
- **WHEN**: the controller swaps `"canvas2d" -> "webgl2"` (`1` canvas -> `3` canvases) and back `"webgl2" -> "canvas2d"` (`3` canvases -> `1` canvas)
- **THEN**: `container.querySelector('[data-trace-kit-overlay="crosshair"]') === overlayEl` remains strictly identical (`===`), stays last in DOM order after all managed `<canvas>` elements, and continues tracking synced crosshairs without re-creation

### Requirement: `createCrosshairController(options)` Standalone and Multi-Chart Sync Orchestration
`@nmdevs/trace-kit-renderers/controller` MUST export `createCrosshairController(options: CrosshairControllerOptions): CrosshairController` along with the TypeScript types `CrosshairController`, `CrosshairControllerOptions`, `CrosshairSyncMode`, `CrosshairReadoutEntry`, and `CrosshairReadoutEvent`.

`CrosshairController` MUST expose:
- Readonly properties: `sourceId: string`, `bus: CrosshairSyncBus | null`, `enabled: boolean`, `syncMode: CrosshairSyncMode` (`"x" | "xy"`, default `"x"`), `active: boolean`, `disposed: boolean`.
- Methods: `setEnabled(enabled: boolean): void`, `setBus(bus: CrosshairSyncBus | null): void`, `setSyncMode(mode: CrosshairSyncMode): void`, `setOptions(patch): void`, `reposition(): void`, `clear(): void`, `dispose(): void`.

`CrosshairController` MUST satisfy all synchronization and standalone behavioral rules:
1. **Standalone or multi-chart operation**: When `bus` is omitted or `null`, the controller MUST operate cleanly in standalone single-chart mode (rendering local hairlines, snap dots, and firing `onReadout`). When `bus` is supplied, local plot hovers MUST publish `bus.publishCrosshair(sourceId, xAbs, yVal, hasY)` and local exits (`pointerleave`, `pointercancel`, or moving outside the plot area) MUST call `bus.clearCrosshair(sourceId)`.
2. **Sync mode (`"x"` vs `"xy"`)**:
   - In `"x"` mode (default): peer charts receiving a remote cursor project `state.x` via `projectAbsoluteX(transform, state.x)`, render the vertical hairline (when inside the peer's visible X domain `[xDomainMin, xDomainMax]`), resolve per-trace nearest-sample snap dots on each trace's bound Y axis, and hide the peer's horizontal hairline unless `showHorizontal: true` with a snapped primary sample.
   - In `"xy"` mode: peer charts additionally project `state.y` onto their primary Y scale when `state.hasY === true` and `Number.isFinite(projectedY)` lies within the plot area, showing the horizontal hairline at that projected Y coordinate.
3. **Out-of-bounds peer hiding**: When a remote `state.x` falls outside a peer chart's visible X domain (`state.x < transform.xDomainMin || state.x > transform.xDomainMax`), the peer chart MUST hide its hairlines and snap dots cleanly (never clamping hairlines onto the axis border), while still invoking `onReadout` with `active: true` and `inBounds: false` on resolved entries.
4. **Dynamic rebinding (`setBus`, `setEnabled`, `setSyncMode`, `setOptions`)**:
   - Calling `setBus(nextBus)` MUST clear active ownership on the previous bus (if owned by `sourceId`), unsubscribe from the previous bus, subscribe to `nextBus` (if non-null), and immediately synchronize with `nextBus.getCrosshairState()` without tearing down `SpectrumEngineController` or recreating `<canvas>` elements.
   - Calling `setEnabled(false)` MUST clear active cursor ownership on the bus, hide the overlay, and suppress local pointer emission until `setEnabled(true)`.
5. **Pre-decimation multi-axis snap dots and `onReadout`**:
   - Reads authoritative data directly from `controller.data`, `controller.traces`, and `controller.yAxes`.
   - Resolves nearest sample(s) using `resolveNearestSample` / `resolveTraceCollectionReadout` in binary64 physical X (`xOrigin + x[i]`) into preallocated scratch buffers.
   - Projects each trace's snap dot against its bound `YAxisRegistration` (handling both `Y_SCALE_KIND_LINEAR` and `Y_SCALE_KIND_LOG`). Any trace whose nearest sample is a `NaN` gap (`isGap === true`), non-positive (`y <= 0`) on a log10 Y axis, or projects outside the visible plot Y bounds MUST have its snap dot hidden (`display: "none"`).
   - Delivers structured readout data via `onReadout(event: CrosshairReadoutEvent)` exposing `{ active, sourceId, isLocal, x, y, hasY, entries, entryCount }`.

#### Scenario: Four heterogeneous charts synchronize in physical X across independent zoom windows and mixed linear/log Y axes
- **GIVEN**: `4` `SpectrumEngineController` instances sharing one `CrosshairSyncBus` — Chart 1 (Canvas2D, linear dBm, X `[1540, 1560]`), Chart 2 (WebGL2, log10 mW, X `[1540, 1560]`), Chart 3 (Canvas2D, multi-trace with a `NaN` gap at `1550.0`, X `[1545, 1555]`), and Chart 4 (Canvas2D, zoomed X `[1552, 1558]`)
- **WHEN**: a pointer hovers Chart 1 at physical `x = 1550.0`
- **THEN**: Charts 1, 2, and 3 display aligned vertical hairlines at `projectAbsoluteX(transform, 1550.0)`; Chart 2 projects its snap dot on its log10 Y scale (hiding the dot if `y <= 0`); Chart 3 hides the snap dot for the gapped trace while reporting `isGap: true` in `onReadout`; and Chart 4 hides its hairlines because `1550.0 < 1552` is outside its visible X window

#### Scenario: Dynamic setBus swap migrates synchronization cleanly without detaching canvases
- **GIVEN**: a `CrosshairController` bound to `busA` with active canvas reference `c0 = controller.canvases[0]`
- **WHEN**: `crosshair.setBus(busB)` is called and a peer on `busB` publishes `x = 1555.0`
- **THEN**: `busA` releases any ownership held by `crosshair.sourceId`, `crosshair` renders the `busB` cursor at `1555.0`, and `controller.canvases[0] === c0`

### Requirement: Reflow-Free Cached Bounding Rect, Layout-Change Repositioning, and `hideDuringGesture: true` Default
`CrosshairController` MUST eliminate forced layout reflows in the `pointermove` hot path, keep overlays aligned across domain/resize mutations, and respect active viewport gestures:
1. **Reflow-free pointer path**: `CrosshairController` MUST cache `controller.container.getBoundingClientRect()` scalars (`left`, `top`, `width`, `height`) on `pointerenter` (or first lazy pointer event when dirty) and mark a boolean `rectDirty = true` flag on `controller` layout changes (`resize`) and passive `scroll` events on `scrollTarget` (default `window` when defined). During steady-state `pointermove` bursts when `rectDirty === false`, `getBoundingClientRect()` MUST be called **`0` times**.
2. **Automatic layout-change and gesture-edge repositioning**: `CrosshairController` MUST subscribe to `controller.subscribeLayoutChange(...)` so that whenever `setDomain`, `resize`, `setData`, `setTraces`, an engine swap, or a `setGestureActive` edge transition mutates a chart's transform or gesture state while a crosshair is active, `CrosshairController` automatically hides immediately on gesture start (when `hideDuringGesture === true`) or runs `reposition()` to recompute pixel transforms and snap dots with **zero canvas repaints**.
3. **Gesture suppression (`hideDuringGesture: true` default)**:
   - `hideDuringGesture` MUST default to `true`.
   - While `hideDuringGesture === true` and `controller.gestureActive === true`, local `pointermove` events MUST NOT publish to `bus`, and the local overlay MUST hide cleanly (clearing this chart's bus ownership if it was active) so hairlines never collide with `data-trace-kit-overlay="box-zoom"` or pan drags.
   - When `hideDuringGesture === false`, pointer sweeps during gestures remain allowed.

#### Scenario: Steady-state pointermove burst triggers zero getBoundingClientRect calls until scroll or resize invalidates the cache
- **GIVEN**: a `CrosshairController` mounted on a `container` whose `getBoundingClientRect` is spied on
- **WHEN**: `pointerenter` fires once, followed by `500` `pointermove` events inside the plot area, then a passive `scroll` event fires, followed by `1` `pointermove`
- **THEN**: `getBoundingClientRect` is called `1` time on `pointerenter`, `0` times across all `500` steady-state `pointermove` events, and `1` additional time on the post-scroll `pointermove`

#### Scenario: Peer chart domain zoom automatically repositions an active synced crosshair with zero canvas repaints
- **GIVEN**: Chart A holding an active synced crosshair at `x = 1550.0` while Chart B displays `[1540, 1560]` with its hairline centered
- **WHEN**: Chart B calls `controllerB.setDomain(1545, 1555, -80, 0)` (shifting `1550.0` and changing scale)
- **THEN**: Chart B's `CrosshairController` receives the layout-change notification, automatically updates `[data-trace-kit-crosshair="v"]`'s `translate3d` to match `projectAbsoluteX(controllerB.transform, 1550.0)`, and invokes `0` extra `renderer.render()` calls

#### Scenario: Default hideDuringGesture suppresses hairlines and bus emission while gestureActive is true
- **GIVEN**: a `CrosshairController` created with default `hideDuringGesture` (`true`) and a `SpectrumEngineController`
- **WHEN**: `controller.setGestureActive(true)` is set and `pointermove` events dispatch over the plot area
- **THEN**: the crosshair overlay stays hidden (`display: "none"`), `bus.publishCrosshair` is called `0` times during the gesture, and after `controller.setGestureActive(false)` subsequent `pointermove` events resume normal crosshair rendering and sync

### Requirement: Lazy Browser `BroadcastChannel` Bridge and Idempotent `dispose()`
`@nmdevs/trace-kit-renderers/controller` MUST export `createBrowserBroadcastBridge(bus: CrosshairSyncBus, channelName: string, options?: BroadcastSyncOptions): BroadcastSyncBridge | null` from `packages/renderers/src/controller/broadcast-bridge.ts`:
1. **Zero import-time global access**: Checking `typeof BroadcastChannel !== "undefined"` and constructing `new BroadcastChannel(channelName)` MUST happen strictly inside `createBrowserBroadcastBridge(...)` at call time — NEVER at module top level.
2. **Graceful unsupported fallback**: In environments without `BroadcastChannel` (e.g., Node SSR or restricted webviews), `createBrowserBroadcastBridge` MUST return `null` without throwing.
3. **Default rAF coalescing & channel cleanup**: When `BroadcastChannel` is available, `createBrowserBroadcastBridge` MUST wire `attachBroadcastSync` with `closeOnDispose: true` and default `requestAnimationFrame` / `cancelAnimationFrame` coalescing (when available or provided in `options`).

`CrosshairController.dispose()` MUST be strictly idempotent:
- Clears active ownership on `bus` (if owned by `sourceId`) and unsubscribes from `bus`.
- Unsubscribes from `controller.subscribeLayoutChange`.
- Removes all attached DOM event listeners (`pointerenter`, `pointermove`, `pointerleave`, `pointercancel`, passive `scroll`).
- Cancels any pending animation frame via `cancelAnimationFrame`.
- Removes `<div data-trace-kit-overlay="crosshair">` from `controller.container`.
- Sets `disposed = true`, after which every method (`setEnabled`, `setBus`, `setSyncMode`, `setOptions`, `reposition`, `clear`, `dispose`) MUST be a safe no-op.

#### Scenario: createBrowserBroadcastBridge returns null safely when BroadcastChannel is undefined and closes channel on dispose when available
- **GIVEN**: (1) a Node environment with `globalThis.BroadcastChannel === undefined`, and (2) a browser/Happy-DOM environment with an instrumented `BroadcastChannel` constructor
- **WHEN**: `createBrowserBroadcastBridge(bus, "trace-kit-sync")` is called in both environments and `bridge.dispose()` is called in environment (2)
- **THEN**: environment (1) returns `null` without throwing; environment (2) creates one channel named `"trace-kit-sync"`, returns a live `BroadcastSyncBridge`, and `bridge.dispose()` detaches listeners and invokes `channel.close()` exactly once

#### Scenario: CrosshairController.dispose() is idempotent and leaves zero listeners, timers, bus subscriptions, or overlay DOM nodes
- **GIVEN**: a mounted `CrosshairController` attached to a shared `CrosshairSyncBus` with an active local hover
- **WHEN**: `crosshair.dispose()` is called twice, followed by `setEnabled`, `setBus`, `setSyncMode`, `reposition`, and `clear`
- **THEN**: the bus receives one `clearCrosshair(sourceId)`, `bus.listenerCount` drops by `1`, `[data-trace-kit-overlay="crosshair"]` is removed from `container`, all registered DOM listeners are removed (`net 0`), `crosshair.disposed === true`, and subsequent calls neither throw nor re-insert DOM nodes
