# Capability: measurement-marker-overlay

> Changes: `analytical-measurement-markers` (initial, Roadmap Step 13.5 — compositor-layer `MeasurementMarkerOverlay` at `zIndex: 25` with pooled `translate3d` parts, independent peer `MeasurementMarkerController` with pin-drag arbitration, safe default `"manual"` placement, peak/notch stepping, brushed-range scoping, and zero-touch `+0 B` Vue/React external composition interop in `@nmdevs/trace-kit-renderers/controller`).

## Requirements

### Requirement: Compositor-Layer `MeasurementMarkerOverlay` at `zIndex: 25` With Zero Canvas Repaints
`@nmdevs/trace-kit-renderers/controller` MUST export `DEFAULT_MEASUREMENT_MARKER_STYLE` and `createMeasurementMarkerOverlay(options: MeasurementMarkerOverlayOptions): MeasurementMarkerOverlay` (plus public types `MeasurementMarkerStyle`, `MarkerOverlayEntry`, `MeasurementOverlayDeltaBar`, `MeasurementOverlayFwhmBar`, `MeasurementMarkerOverlayOptions`, `MeasurementMarkerOverlay`).

1. **DOM topology & z-order**: `createMeasurementMarkerOverlay` MUST append `<div data-trace-kit-overlay="markers">` as a trailing sibling inside `options.container` with `position: absolute; inset: 0; pointer-events: none; z-index: 25` (strictly above `CrosshairOverlay` at `20` and `RangeSelectionOverlay` at `15`, configurable via `style.zIndex`), containing a plot-clipped inner element `<div data-trace-kit-marker="clip">` (`position: absolute; overflow: hidden; pointer-events: none`).
2. **Pooled DOM nodes with interactive pin handles**: Marker visual nodes MUST be pooled (grown lazily up to `maxMarkers` and hidden via `display: none` when unused — zero DOM creation or destruction during pan, zoom, drag, or re-evaluation):
   - Vertical hairline: `data-trace-kit-marker="line"` (`pointer-events: none`)
   - Interactive pin handle: `data-trace-kit-marker="pin"` (`pointer-events: auto; cursor: ew-resize`)
   - Interactive label badge: `data-trace-kit-marker="badge"` (`pointer-events: auto; cursor: ew-resize`)
   - Every per-marker node MUST carry `data-trace-kit-marker-id="<id>"`, `data-trace-kit-marker-kind="<kind>"`, and `data-trace-kit-marker-selected="true" | "false"`.
   - Delta connector bar: `data-trace-kit-marker="delta-bar"` (`pointer-events: none`), displayed spanning `[x1Css, x2Css]` when an active delta pair is projected.
   - FWHM span bar: `data-trace-kit-marker="fwhm-bar"` (`pointer-events: none`), displayed spanning `[leftXCss, rightXCss]` at `halfLevelYCss` when an active FWHM overlay bar is projected.
3. **Compositor-only updates**: All coordinate updates (`setPlotRect`, `syncMarkers`, `setDeltaBar`, `setFwhmBar`) MUST position elements exclusively via `transform: translate3d(xCss, yCss, 0)` (plus dirty-tracked `width`/`height`/`textContent`/`display`) with `0` `getBoundingClientRect()` layout reads and `0` canvas `render()` / `requestRender()` invocations.
4. **Canvas2D↔WebGL2 swap survival**: Because `SpectrumEngineController.#commitDomAndSwap` inserts replacement canvases before the outgoing anchor, `overlay.element` MUST remain the exact same `HTMLDivElement` (`===`) mounted after all managed `<canvas>` elements across every Canvas2D↔WebGL2 round-trip swap.
5. **Idempotent teardown**: `overlay.dispose()` MUST remove `overlay.element` from `container`, set `overlay.disposed = true`, and make all subsequent method calls safe no-ops.

#### Scenario: Overlay mounts at `zIndex: 25` with pooled `translate3d` parts and survives Canvas2D↔WebGL2 swaps with `0` repaints
- **GIVEN**: a `SpectrumEngineController` paired with `createRangeSelectionOverlay`, `createCrosshairOverlay`, and `createMeasurementMarkerOverlay`
- **WHEN**: `syncMarkers`, `setDeltaBar`, and `setFwhmBar` position two markers, and the controller subsequently swaps `"canvas2d" -> "webgl2" -> "canvas2d"`
- **THEN**: `overlay.element.getAttribute("data-trace-kit-overlay") === "markers"`, `overlay.element.style.zIndex === "25"`, pin and badge nodes carry `data-trace-kit-marker-id` and `pointer-events: auto`, all marker lines/pins/badges/bars use `translate3d`, `overlay.element` remains the exact same DOM node (`===`) positioned after all `<canvas>` elements across both swaps, and marker updates trigger `0` canvas `render()` calls

### Requirement: `MeasurementMarkerController` Lifecycle, Pointer Arbitration, Placement, and Keyboard Stepping
`@nmdevs/trace-kit-renderers/controller` MUST export `createMeasurementMarkerController(options: MeasurementMarkerControllerOptions): MeasurementMarkerController` (plus public types `MarkerPlacementTrigger`, `MarkerDragEvent`, `MeasurementMarkerChangeEvent`, `MeasurementMarkerControllerOptions`, `MeasurementMarkerController`) as an independent peer module — NEVER imported by `engine-controller.ts`, `ViewportInteractionController`, `RangeSelectionController`, or `@nmdevs/trace-kit-vue`/`@nmdevs/trace-kit-react` runtime `src/`.

1. **Authoritative layout & streaming synchronization**: `createMeasurementMarkerController` MUST subscribe to `controller.subscribeLayoutChange` so every `setDomain`, `resize`, `setData`, `setTraces`, `clear`, Canvas2D↔WebGL2 swap, and discrete `commitPayloadRevision` + `render()` automatically re-evaluates all anchored markers against the authoritative pre-decimation `controller.data` / `controller.traces` and re-projects overlay coordinates via `projectAbsoluteX` / `projectY` (using the trace's registered Y axis when `controller.yAxes` is present) with `0` extra canvas repaints.
2. **Pin-handle dragging with clean pointer arbitration**:
   - Listening on `overlay.element` for `pointerdown` on `[data-trace-kit-marker="pin"]` or `[data-trace-kit-marker="badge"]`:
     - MUST call `event.stopPropagation()` so the gesture NEVER reaches `ViewportInteractionController` or `RangeSelectionController` (requiring zero edits to either controller).
     - MUST capture the pointer (`setPointerCapture` when supported), latch `controller.setGestureActive(true)`, emit `onDrag`, convert `pointermove` CSS coordinates to binary64 physical X via `unprojectX(controller.transform, devX)`, update the marker's `MarkerAnchor.x`, re-evaluate via `evaluateMarkerAnchor` / `evaluateMarkerAnchorOnCollection`, and update the overlay via `translate3d` (`0` canvas repaints).
     - MUST release pointer capture and call `controller.setGestureActive(false)` on `pointerup`, `pointercancel`, `lostpointercapture`, `Escape`, or `dispose()`.
3. **Safe default placement trigger (`"manual"`, Option A locked)**:
   - `placementTrigger` MUST default to `"manual"`, so merely attaching `MeasurementMarkerController` NEVER intercepts canvas clicks or interferes with pan/box-zoom/range-brushing.
   - Opt-in `"mod-click"` MUST place or move the active marker only on primary click inside `"plot"` with `Ctrl` or `Meta` pressed (and without `Shift`/`Alt`).
   - Opt-in `"click"` MUST place or move the active marker on a sub-threshold primary click (`<= 4 px` movement) inside `"plot"` with no modifier keys pressed.
4. **Peak/notch stepping & disjoint keyboard bindings**:
   - `stepMarker(id, direction: 1 | -1, options?)` MUST run `detectPeaks` over the authoritative payload (supporting both `"peak"` and `"valley"` polarities) and move the marker to the next (`+1`) or previous (`-1`) peak/notch refined vertex relative to its current `anchorX`, returning the updated `EvaluatedMarker` or `null` if none exists in that direction.
   - Focus-scoped `keyboardTarget` (default `controller.container`, `null` to skip) MUST handle `[` (step selected marker to previous peak/notch), `]` (step selected marker to next peak/notch), and `Delete` / `Backspace` (remove selected marker), ignoring events from interactive form targets (`isInteractiveKeyboardTarget`) and remaining `100%` disjoint from `ViewportInteractionController` (`Arrow*`, `+`/`-`, `0`) and `RangeSelectionController` (`Escape`).
5. **Analytical queries & optional Step 13.3 brushed-range integration**:
   - Controller MUST expose `addMarker`, `updateMarker`, `removeMarker`, `clearMarkers`, `selectMarker`, `setDeltaPair`, `getMarkers`, `getMarker`, `getDelta`, `detectPeaks`, `detectPeaksInRange` (using `resolveSampleWindow` against either an explicit `[xMin, xMax]` or the active range observed from an optional `bus?: CrosshairSyncBus`), `extractFwhm(markerId, options?)`, `extractQFactor(markerId, options?)`, `extractFsr(options?)`, `reposition()`, and idempotent `dispose()`.
   - When `controller.disposed === true`, mutating and drag operations MUST safely no-op without throwing.

#### Scenario: Dragging a marker pin updates domain X smoothly without triggering pan, range brush, or canvas repaints
- **GIVEN**: a `SpectrumEngineController` wired simultaneously with `ViewportInteractionController`, `RangeSelectionController`, and `MeasurementMarkerController` with marker `"M1"` at `1550.2 nm`, and a spy on canvas `render()` calls
- **WHEN**: `pointerdown` fires on `[data-trace-kit-marker="pin"][data-trace-kit-marker-id="M1"]`, followed by `pointermove` across `+40 px` and `pointerup`
- **THEN**: `event.stopPropagation()` prevents pan and range brushing (`controller.domain` is unchanged), `controller.gestureActive` is `true` during drag and `false` after `pointerup`, `"M1"`'s `anchorX` and `EvaluatedMarker.y` update to the new physical wavelength, the overlay updates via `translate3d`, and canvas `render()` count increases by `0`

#### Scenario: Default `"manual"` placement never hijacks plot clicks; `"mod-click"` places markers on `Ctrl/Meta+Click`
- **GIVEN**: two controllers: one with default options (`placementTrigger: "manual"`) and one with `placementTrigger: "mod-click"`
- **WHEN**: a plain primary click and a `Ctrl+Click` are dispatched inside the plot region on each controller
- **THEN**: the default `"manual"` controller adds `0` markers on both clicks; the `"mod-click"` controller ignores the plain click and places a domain-anchored marker on `Ctrl+Click`

#### Scenario: `[` / `]` keyboard stepping moves the selected marker across adjacent peaks and `Delete` removes it
- **GIVEN**: a `MeasurementMarkerController` on a 3-peak comb payload with marker `"M1"` selected at peak 2 and focus on `controller.container`
- **WHEN**: `keydown` events with `key: "]"`, `key: "["`, and `key: "Delete"` are dispatched on `controller.container`
- **THEN**: `]` moves `"M1"` to peak 3's refined vertex, `[` moves `"M1"` back to peak 2's refined vertex, and `Delete` removes `"M1"` and hides its overlay nodes

#### Scenario: In-place `commitPayloadRevision` + `render()` automatically re-evaluates pinned markers
- **GIVEN**: a `MeasurementMarkerController` with `"M1"` pinned at `1550.5 nm` (`y = -15 dBm`, `sourceRevision = 1`)
- **WHEN**: `payload.y` is mutated in place, `commitPayloadRevision(payload, sampleCount)` bumps `payload.revision` to `2`, and `controller.render()` runs
- **THEN**: `subscribeLayoutChange` notifies `MeasurementMarkerController`, `"M1"` re-evaluates automatically to the updated `y` with `sourceRevision === 2`, and the overlay badge/pin updates to the new Y position

#### Scenario: Brushed range on `CrosshairSyncBus` scopes `detectPeaksInRange()` via `resolveSampleWindow`
- **GIVEN**: a `CrosshairSyncBus` with a committed range `[1552.0, 1555.0]` passed into `createMeasurementMarkerController({ controller, bus })` on a 10-peak comb payload `[1550, 1560]`
- **WHEN**: `markerController.detectPeaksInRange({ minProminence: 5 })` is called
- **THEN**: every detected peak falls strictly within `[1552.0, 1555.0]`

### Requirement: Zero-Touch `+0 B` Vue & React External Composition Interop
`@nmdevs/trace-kit-vue` and `@nmdevs/trace-kit-react` runtime `src/` MUST remain completely untouched (`+0 B` gz delta, preserving exact `3` runtime exports `["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`). Consumers in both frameworks MUST be able to compose `createMeasurementMarkerController({ controller })` cleanly via `<TraceSpectrumViewer>`'s `@ready` / `onReady` callback or exposed `handle.controller` / `handle.controllerRef`, verified by dedicated DOM integration tests in `packages/vue/test/dom/` and `packages/react/test/dom/`.

#### Scenario: `<TraceSpectrumViewer>` in Vue and React composes `createMeasurementMarkerController` across pan/zoom, WebGL2 swap, and unmount
- **GIVEN**: Vue (`packages/vue/test/dom/`) and React (`packages/react/test/dom/`) DOM integration tests mounting `<TraceSpectrumViewer>` and attaching `createMeasurementMarkerController({ controller })` in `@ready` / `onReady`
- **WHEN**: markers are added, the viewport domain zooms/pans, the engine swaps Canvas2D↔WebGL2, and the component unmounts (calling `markerController.dispose()`)
- **THEN**: markers stay domain-aligned and bit-identical across zoom and engine swap, `<div data-trace-kit-overlay="markers">` remains mounted above canvases throughout, and unmount cleanly detaches the overlay and all listeners with zero thrown errors
