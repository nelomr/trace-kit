# Capability: heatmap-controller

> Changes: `spectral-heatmap-engine` (Step 14.5). New capability (`@nmdevs/trace-kit-renderers/heatmap`).

## Requirements

### Requirement: Framework-Agnostic `createHeatmapController` With Dual-Engine Hysteresis and Fallback Latch
`@nmdevs/trace-kit-renderers/heatmap` MUST export `createHeatmapController(options: HeatmapControllerOptions): HeatmapController`, `DEFAULT_HEATMAP_STYLE: HeatmapStyle`, and `DEFAULT_HEATMAP_HYSTERESIS: HeatmapHysteresisConfig` (`{ upThreshold: 65_536, downThreshold: 49_152 }`).
- In `mode: "auto"`, engine selection MUST apply cell-count (`rows * cols`) hysteresis: promoting from `"canvas2d"` to `"webgl2"` at `rows * cols >= hysteresis.upThreshold` and demoting back to `"canvas2d"` at `rows * cols < hysteresis.downThreshold`.
- Explicit `mode: "canvas2d"` or `mode: "webgl2"` MUST lock the requested engine (subject to fallback).
- If WebGL2 context acquisition or initialization fails, the controller MUST latch `webgl2Fallback = true`, fall back cleanly to `"canvas2d"`, emit `onWebGL2Fallback` (with `"heatmap-webgl2-fallback"` reason metadata), and allow recovery via `controller.retryWebGL2(): boolean`.
- The controller MUST manage host DOM layers with deterministic attributes: `data-trace-kit-heatmap-host` on the host container, `data-trace-kit-heatmap-layer` (`"underlay" | "plot" | "overlay"` for WebGL2; `"canvas2d"` for Canvas2D) on owned canvases, and a visually hidden `aria-live="polite"` status node carrying `data-trace-kit-heatmap-live`.
- The controller MUST observe container resizes via `ResizeObserver` (when available), coalesce asynchronous redraws via `requestAnimationFrame`, handle `webglcontextlost`/`webglcontextrestored` (emitting `onContextLost`/`onContextRestored` and calling `rehydrate()` in place), and support idempotent `dispose()` removing all owned listeners, observers, rAF callbacks, and canvases.

#### Scenario: `"auto"` mode applies hysteresis thresholds and WebGL2 failure latches Canvas2D fallback until `retryWebGL2()`
- **GIVEN**: a `createHeatmapController({ container, mode: "auto" })` mounted in a DOM container
- **WHEN**: payloads with `100×100` (`10_000` cells), `256×256` (`65_536` cells), `240×240` (`57_600` cells), and `200×200` (`40_000` cells) are set in order
- **THEN**: `activeKind` transitions `"canvas2d" -> "webgl2" -> "webgl2"` (held in hysteresis band) `-> "canvas2d"`; and when `getContext("webgl2")` returns `null`, `webgl2Fallback` latches `true`, `onWebGL2Fallback` fires once, and `activeKind` remains `"canvas2d"` until `retryWebGL2()` succeeds

### Requirement: Independent X/Y Pan/Zoom, Box-Zoom, Hover, and Cross-Section Slice Selection
`HeatmapController` MUST support independent X and Y axis navigation built on `@nmdevs/trace-kit-core`'s `computeZoomDomain`, `computePanDomain`, and `computeBoxZoomDomain`:
- Wheel zoom anchored at pointer CSS coordinates (supporting Shift-lock X-only and Alt-lock Y-only zoom),
- Pointer-captured drag pan and Shift-drag box-zoom,
- Double-click domain reset and programmatic `setDomain(domain: HeatmapDomain)`, `resetDomain()`, `getDomain(): HeatmapDomain`,
- Pointer hover firing `onCellHover(event: HeatmapCellEvent | null)` using `hitTestMatrixCss` (emitting `null` on pointer leave),
- Pointer click firing `onSliceSelect(event: HeatmapSliceEvent | null)` with configurable `sliceAxis: "row" | "col" | "both"` (default `"row"`) and updating the overlay slice guide line(s).

#### Scenario: Wheel zoom, drag pan, hover, and click slice selection update domain and fire typed callbacks
- **GIVEN**: a mounted `HeatmapController` with a `16×32` payload and `onCellHover` / `onSliceSelect` spies
- **WHEN**: a pointer moves over a valid cell, clicks the cell, performs a wheel zoom, and double-clicks
- **THEN**: `onCellHover` receives `{ row, col, flatIndex, xPhys, yPhys, value }`, `onSliceSelect` receives `{ row, col, xPhys, yPhys, value, sliceAxis }`, wheel zoom narrows `getDomain()` independently around the cursor, and double-click restores the full matrix domain

### Requirement: Optional `CrosshairSyncBus` X-Cursor Synchronization
`HeatmapControllerOptions` MUST accept optional `syncBus?: CrosshairSyncBus` and `syncSourceId?: string`.
- On local pointer move over a valid plot position, the controller MUST publish `(syncSourceId, xPhys, yPhys, true)` to `syncBus.publishCrosshair(...)`; on pointer leave, it MUST call `syncBus.clearCrosshair(syncSourceId)`.
- When another source publishes a crosshair X coordinate on `syncBus`, the controller MUST render a synchronized vertical cursor line on its `overlay` layer without re-publishing (zero feedback loop).
- `dispose()` MUST unsubscribe from `syncBus` and clear its own source cursor.

#### Scenario: `CrosshairSyncBus` synchronizes X cursor bidirectionally between `HeatmapController` and a peer subscriber without echo loops
- **GIVEN**: a `HeatmapController` and a peer subscriber attached to the same `CrosshairSyncBus`
- **WHEN**: the user hovers `(xPhys = 1552.5)` on the heatmap, and subsequently the peer publishes `(sourceId = "slice-1d", x = 1554.0, y = -12, active = true)`
- **THEN**: the peer receives `x === 1552.5` from the heatmap's `syncSourceId`, and the heatmap updates its remote cursor state to `1554.0` without re-broadcasting

### Requirement: Focus-Scoped Keyboard Navigation and Accessible ARIA Live Readout
The controller's host element MUST carry `tabindex="0"`, `role="img"`, and an `aria-label` (defaulting to a descriptive heatmap label).
- While focused, `ArrowLeft`/`ArrowRight`/`ArrowUp`/`ArrowDown` MUST step the active cell `(row, col)` clamped to `[0, rows - 1] × [0, cols - 1]`, fire `onCellHover`, and update the visually hidden `data-trace-kit-heatmap-live` `aria-live="polite"` text with the cell's `(row, col, xPhys, yPhys, value)`.
- `Enter` or `Space` MUST select the active cell's slice (`onSliceSelect`).
- `+`/`=` MUST zoom in, `-` MUST zoom out, and `0` MUST reset the domain.
- Keyboard shortcuts MUST NOT fire when the host element does not have focus.

#### Scenario: Focus-scoped keyboard arrows step cells, update `aria-live="polite"`, and `Enter` selects a slice
- **GIVEN**: a mounted `HeatmapController` with a `4×4` payload and an `onSliceSelect` spy
- **WHEN**: the host element receives focus, `ArrowRight` and `ArrowDown` are dispatched, and `Enter` is pressed
- **THEN**: the active cell advances by `(+1 col, +1 row)`, the `data-trace-kit-heatmap-live` node text updates with the active cell coordinates and value, and `onSliceSelect` fires for that cell
