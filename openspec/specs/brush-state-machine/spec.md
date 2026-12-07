# Capability: brush-state-machine

> Changes: `range-selection-events` (initial, Roadmap Step 13.3 — explicit 5-state range-selection brush controller in `@nmdevs/trace-kit-renderers/controller` with typed cancel reasons, axis-aware drag threshold, 4-quadrant/log-Y projection via `computeBoxZoomDomain`, disjoint arbitration with `ViewportInteractionController`, unified abnormal-termination teardown, reflow-free coordinate caching, and layout-change repositioning).

## Requirements

### Requirement: Explicit 5-State Brush State Machine With Typed `BrushCancelReason`
`@nmdevs/trace-kit-renderers/controller` MUST export `createRangeSelectionController(options: RangeSelectionControllerOptions): RangeSelectionController` together with the TypeScript types `BrushState`, `BrushMode`, `BrushTrigger`, `BrushCancelReason`, `BrushStateChangeEvent`, `RangeSelectionEvent`, `RangeSelectionControllerOptions`, and `RangeSelectionController`.

`RangeSelectionController` MUST implement an explicit 5-state finite state machine over `BrushState = "idle" | "armed" | "brushing" | "selected" | "cancelled"` with typed `BrushCancelReason = "escape" | "pointer-cancel" | "lost-pointer-capture" | "sub-threshold" | "zero-extent" | "blur" | "disabled" | "programmatic" | "dispose"`:
1. Initial state MUST be `"idle"` unless attached to a `CrosshairSyncBus` that already holds an active range (`bus.getRangeState().active === true`), in which case it MUST synchronize into `"selected"` (when `phase === "committed"`) or project the live remote preview without altering `sourceId` ownership.
2. A qualifying primary-button `pointerdown` inside `"plot"` MUST transition `"idle"` or `"selected"` -> `"armed"`, latching `controller.setGestureActive(true)` and recording start coordinates in a single preallocated scalar pointer slot (zero `Map`, `Set`, array, or per-event object allocations).
3. Moving the active pointer past the axis-aware drag threshold (`minBrushSizeCss`, default `DEFAULT_MIN_BOX_SIZE_CSS = 4`) MUST promote `"armed"` -> `"brushing"`.
4. Releasing the active pointer (`pointerup`) while in `"brushing"` with a valid non-degenerate physical domain MUST transition `"brushing"` -> `"selected"`, emit `RangeSelectionEvent` with `phase: "committed"` and `isLocal: true`, publish `(sourceId, xMin, xMax, yMin, yMax, hasY, "committed")` to `bus` (when attached), and release `controller.setGestureActive(false)`.
5. Every abnormal termination or invalid-release path MUST transition explicitly through the transient `"cancelled"` state carrying the exact `BrushCancelReason` (`onStateChange({ previousState, state: "cancelled", cancelReason })`) before immediately settling into `"idle"` (`onStateChange({ previousState: "cancelled", state: "idle", cancelReason: null })`).

#### Scenario: Complete qualifying drag transitions idle -> armed -> brushing -> selected and commits normalized physical bounds
- **GIVEN**: a `RangeSelectionController` mounted on a linear `SpectrumEngineController` (`xOrigin = 1550`, visible X `[1550, 1590]`, visible Y `[-60, 0]`) with `trigger: "primary"`, `mode: "x"`, and spies on `onStateChange` and `onRangeChange`
- **WHEN**: a primary-button `pointerdown` fires inside `"plot"`, `pointermove` drags `60` CSS pixels horizontally, and `pointerup` releases inside `"plot"`
- **THEN**: `onStateChange` records exact transitions `idle -> armed`, `armed -> brushing`, `brushing -> selected` (all with `cancelReason: null`), `rangeController.state === "selected"`, `onRangeChange` receives `phase: "brushing"` previews followed by `phase: "committed"` with normalized `xMin < xMax` in `[1550, 1590]` and `hasY === false`, and `controller.gestureActive` is `true` during `"armed"`/`"brushing"` and `false` after `pointerup`

#### Scenario: Sub-threshold click cancels with reason "sub-threshold" and dismisses any prior committed selection when clearOnClick is true
- **GIVEN**: a `RangeSelectionController` in `"selected"` state (with `clearOnClick: true`, default) and a shared `CrosshairSyncBus` holding an active range
- **WHEN**: a qualifying `pointerdown` fires inside `"plot"`, `pointermove` moves only `2` CSS pixels (`< minBrushSizeCss`), and `pointerup` fires
- **THEN**: `onStateChange` records `selected -> armed`, `armed -> cancelled` (`cancelReason: "sub-threshold"`), and `cancelled -> idle`, `bus.getRangeState().active === false`, the selection overlay is hidden, and `controller.gestureActive === false`

### Requirement: Axis-Aware Drag Threshold, 4-Quadrant Sorting, Plot Clamping, and Linear/Log10 Y Modes via `computeBoxZoomDomain`
`RangeSelectionController` MUST support `mode: BrushMode = "x" | "xy"` (default `"x"`):
1. **Axis-aware threshold promotion**:
   - In `"x"` mode, `"armed"` -> `"brushing"` MUST require `Math.abs(cssX - startCssX) >= minBrushSizeCss`; pure vertical movement with horizontal delta `< minBrushSizeCss` MUST NOT promote to `"brushing"`.
   - In `"xy"` mode, `"armed"` -> `"brushing"` MUST require `Math.max(Math.abs(cssX - startCssX), Math.abs(cssY - startCssY)) >= minBrushSizeCss`.
2. **Coordinate math delegation**:
   - Domain computation MUST delegate directly to `@nmdevs/trace-kit-core`'s `computeBoxZoomDomain(transform, startDevX, startDevY, curDevX, curDevY, mode === "xy" ? AXIS_MASK_XY : AXIS_MASK_X, undefined, scratchDomain)` writing into a preallocated `MutableViewportDomain` scratch slot.
   - Dragging in all 4 quadrants (left-to-right, right-to-left, top-to-bottom, bottom-to-top) MUST always yield strictly normalized binary64 physical coordinates `xMin < xMax` (and `yMin < yMax` with `hasY === true` in `"xy"` mode), directly compatible with `resolveSampleWindow`, `exportCsv`, and `exportNpy`.
   - Drag endpoints extending outside the plot rectangle MUST clamp cleanly to the plot area bounds rather than producing out-of-plot coordinates.
   - On `Y_SCALE_KIND_LOG` charts in `"xy"` mode, Y coordinates MUST unproject logarithmically (`10 ** (...)`) producing strictly positive `0 < yMin < yMax`.
   - If `computeBoxZoomDomain` rejects the final region as zero-extent or non-finite on `pointerup`, the controller MUST abort with `cancelReason: "zero-extent"` and settle to `"idle"`.

#### Scenario: Vertical-only jitter in "x" mode never creates a degenerate X band
- **GIVEN**: a `RangeSelectionController` configured with `mode: "x"`, `minBrushSizeCss: 4`, and `trigger: "primary"`
- **WHEN**: `pointerdown` fires at `(200, 150)`, `pointermove` moves to `(201, 220)` (`|dx| = 1`, `|dy| = 70`), and `pointerup` fires at `(201, 220)`
- **THEN**: state never enters `"brushing"`, `pointerup` cancels with `cancelReason: "sub-threshold"`, and zero `"committed"` range event is emitted

#### Scenario: Right-to-left and bottom-to-top drag in "xy" mode on a log10 Y chart normalizes physical bounds and clamps outside endpoints
- **GIVEN**: a `RangeSelectionController` configured with `mode: "xy"` and `trigger: "primary"` on a `Y_SCALE_KIND_LOG` chart (`xOrigin = 1550`, visible X `[1550, 1590]`, visible Y `[1e-6, 1]`)
- **WHEN**: `pointerdown` starts in the bottom-right quadrant of `"plot"` and drags beyond the top-left edge outside `"plot"` before `pointerup`
- **THEN**: the committed `RangeSelectionEvent` satisfies `1550 <= xMin < xMax <= 1590`, `1e-6 <= yMin < yMax <= 1`, `hasY === true`, and `phase === "committed"`

### Requirement: Unified Abnormal-Termination Teardown (`Escape`, `pointercancel`, `lostpointercapture`, `blur`, `cancel()`, `setEnabled(false)`, `dispose()`)
Every mid-drag abort trigger MUST execute a single unified teardown path:
1. Active-drag `Escape` (`keydown` attached to `container.ownerDocument ?? container` strictly during `"armed"` | `"brushing"`, calling `event.preventDefault()` and detaching immediately on gesture end) -> `cancelReason: "escape"`.
2. `pointercancel` on `controller.container` matching the active pointer -> `cancelReason: "pointer-cancel"`.
3. `lostpointercapture` on `controller.container` matching the active pointer -> `cancelReason: "lost-pointer-capture"`.
4. `blur` on `options.windowTarget ?? container.ownerDocument?.defaultView` while `"armed"` or `"brushing"` -> `cancelReason: "blur"`.
5. Imperative `cancel()` while `"armed"` or `"brushing"` -> `cancelReason: "programmatic"`.
6. `setEnabled(false)` while `"armed"` or `"brushing"` -> `cancelReason: "disabled"`.
7. `dispose()` while `"armed"` or `"brushing"` -> `cancelReason: "dispose"`.

Every abort path MUST release pointer capture (guarded with `try/catch`), clear the active scalar pointer slot, detach the active-drag `Escape` listener, hide the selection overlay, clear any active range owned by `sourceId` on `bus` (`bus.clearRange(sourceId)` — ensuring zero phantom highlights on synced peers when `liveSync: true`), emit `"cancelled"` -> `"idle"`, emit an inactive `RangeSelectionEvent`, and release `controller.setGestureActive(false)` (only if latched by this controller).

While in `"selected"` state, pressing `Escape` on `options.keyboardTarget ?? controller.container` (when `clearOnEscape !== false`, `!event.defaultPrevented`, and `!isInteractiveKeyboardTarget(event.target)`) MUST dismiss the committed selection (`"selected"` -> `"idle"`), hide the overlay, and clear the bus range (`bus.clearRange()`).

#### Scenario: Escape, pointercancel, lostpointercapture, and window blur each abort mid-drag with their exact BrushCancelReason and clear peer previews
- **GIVEN**: two charts sharing a `CrosshairSyncBus` with `liveSync: true` where Chart 1 enters `"brushing"` (Chart 2 displays the live `"brushing"` preview)
- **WHEN**: mid-drag is interrupted in separate runs by (a) document `Escape` `keydown`, (b) `pointercancel`, (c) `lostpointercapture`, and (d) window `blur`
- **THEN**: in every run, Chart 1 emits `"cancelled"` with the exact matching `BrushCancelReason` (`"escape"`, `"pointer-cancel"`, `"lost-pointer-capture"`, `"blur"`) followed by `"idle"`, releases `controller.gestureActive` to `false`, removes the temporary document `Escape` listener, and clears `bus` so Chart 2 immediately hides its preview highlight

#### Scenario: Escape on keyboardTarget in "selected" state dismisses selection unless target is an interactive input
- **GIVEN**: a `RangeSelectionController` in `"selected"` state with `clearOnEscape: true` and `keyboardTarget` set to an outer viewer element containing a nested `<input>`
- **WHEN**: `Escape` fires on the nested `<input>`, and subsequently `Escape` fires directly on `keyboardTarget`
- **THEN**: `Escape` on `<input>` is ignored (`state` stays `"selected"`), whereas `Escape` on `keyboardTarget` transitions `selected -> idle`, hides the overlay, and clears the bus range

### Requirement: Disjoint Gesture Arbitration, Single-Pointer Discipline, and Reflow-Free Coordinate Caching
`RangeSelectionController` MUST attach pointer listeners exclusively to `controller.container` (surviving 1-canvas <-> 3-canvas engine swaps without re-registration) and MUST enforce:
1. **Disjoint `pointerdown` trigger predicate**:
   - Ignore events when `!enabled`, `disposed`, `event.button !== 0` (non-primary mouse button), `event.shiftKey === true` (reserved for `ViewportInteractionController` box-zoom), or `region !== "plot"`.
   - When `trigger === "alt"` (default), qualify iff `event.altKey === true && !event.shiftKey`.
   - When `trigger === "primary"`, qualify iff `!event.shiftKey` (regardless of `altKey`).
   - Ignore any additional simultaneous pointer whose `pointerId !== activePointerId` while `"armed"` or `"brushing"`.
2. **Automatic crosshair deferral**: Latching `controller.setGestureActive(true)` during `"armed"`/`"brushing"` defers engine hysteresis swaps and allows `CrosshairController` (`hideDuringGesture: true`) to hide hairlines automatically without direct coupling.
3. **Reflow-free coordinate caching**: `container.getBoundingClientRect()` MUST be cached lazily (marked dirty on `controller.subscribeLayoutChange` and passive `scroll` on `scrollTarget ?? container.ownerDocument?.defaultView`, refreshed on `pointerdown`), performing **`0` `getBoundingClientRect()` calls during `pointermove` bursts**.
4. **Live sync vs. commit-only bus publishing**: When `liveSync` is `true` (default), `"brushing"` `pointermove` updates MUST call `bus.publishRange(sourceId, xMin, xMax, yMin, yMax, hasY, "brushing")`; when `liveSync` is `false`, `"brushing"` updates MUST render locally only and publish to `bus` only on commit (`phase: "committed"`).

#### Scenario: 50 consecutive pointermove events during brushing incur zero getBoundingClientRect calls and ignore extra pointers
- **GIVEN**: a `RangeSelectionController` (`trigger: "primary"`) with `container.getBoundingClientRect` spied upon
- **WHEN**: primary pointer `1` fires `pointerdown` inside `"plot"`, secondary pointer `2` fires `pointerdown`/`pointermove`/`pointerup`, primary pointer `1` fires `50` `pointermove` events, and primary pointer `1` fires `pointerup`
- **THEN**: `getBoundingClientRect` is called at most once (on `pointerdown`) and `0` times across all `50` `pointermove` events, pointer `2` does not corrupt or terminate pointer `1`'s brush, and the brush commits cleanly on pointer `1`'s `pointerup`

#### Scenario: liveSync false keeps brushing previews local and syncs peers only on pointerup commit
- **GIVEN**: Chart 1 (`liveSync: false`) and Chart 2 sharing a `CrosshairSyncBus`
- **WHEN**: Chart 1 drags across `"plot"` (`pointerdown` + `10` `pointermove` events) and then releases (`pointerup`)
- **THEN**: during the `10` `pointermove` events, Chart 1's local overlay animates with `data-trace-kit-selection-phase="brushing"` while `bus.getRangeState().active === false` and Chart 2's overlay stays hidden; on `pointerup`, `bus.publishRange` fires once with `phase: "committed"` and Chart 2 shows the committed highlight

### Requirement: Programmatic Control (`setRange`, `clear`, `cancel`, `reposition`, `setBus`), Layout-Change Repositioning, and Idempotent `dispose()`
`RangeSelectionController` MUST expose imperative methods and lifecycle guarantees:
1. `setRange(xMin, xMax, yMin?, yMax?, hasY?)`: validates finite `xMin !== xMax` (auto-normalizing `xMin < xMax` and optional finite `yMin < yMax`), aborts any active drag first, transitions into `"selected"`, publishes `phase: "committed"` to `bus` (when attached), repositions the overlay, emits `onRangeChange`, and returns `true`; returns `false` without mutating state for invalid inputs or after `dispose()`.
2. `clear()`: cancels any active drag or dismisses any active `"selected"` range, transitions to `"idle"`, hides the overlay, and clears the bus range unconditionally (`bus.clearRange()`).
3. `setBus(nextBus)`: unsubscribes from the previous bus (clearing only if `sourceId` owned the previous bus's range), subscribes to `nextBus`, and immediately projects any active range already present on `nextBus`.
4. `controller.subscribeLayoutChange`: whenever the chart pans, zooms, resizes, swaps engines, or changes data while a range is active, the controller MUST call `reposition()` to keep the overlay pixel-locked to `[xMin, xMax]` (and `[yMin, yMax]` when `hasY`) with **`0` extra canvas repaints**.
5. `dispose()`: idempotently aborts any active drag (`cancelReason: "dispose"`), clears owned bus range (`bus.clearRange(sourceId)`), unsubscribes from `bus` and `controller.subscribeLayoutChange`, removes all container/document/window/keyboard listeners (`removeCount === addCount`), disposes the `RangeSelectionOverlay`, and marks `disposed === true`.

#### Scenario: Committed selection stays pixel-locked across pan, zoom, resize, and engine swap via subscribeLayoutChange
- **GIVEN**: a `RangeSelectionController` with a committed range `[1560, 1570]` on a chart initially viewing `[1550, 1590]`
- **WHEN**: `controller.setDomain(1555, 1575, -60, 0)` executes (panning and zooming the chart)
- **THEN**: `subscribeLayoutChange` triggers `reposition()`, the selection band's CSS `translate3d` x-offset and width recompute to match `[1560, 1570]` inside `[1555, 1575]`, and `reposition()` triggers `0` additional `renderer.render()` calls

#### Scenario: Balanced listener removal and idempotent dispose leave zero leaked listeners or bus subscriptions
- **GIVEN**: a `RangeSelectionController` attached to instrumented `container`, `keyboardTarget`, `scrollTarget`, `windowTarget`, and a `CrosshairSyncBus`
- **WHEN**: `rangeController.dispose()` is called twice (once while mid-brush and once again afterward)
- **THEN**: the first `dispose()` emits `cancelReason: "dispose"`, releases `controller.gestureActive`, removes every listener on every target (`removeCount === addCount`), sets `bus.rangeListenerCount === 0`, removes `<div data-trace-kit-overlay="selection">` from `container`, and the second `dispose()` is a safe no-op
