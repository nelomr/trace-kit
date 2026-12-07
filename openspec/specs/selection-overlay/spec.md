# Capability: selection-overlay

> Changes: `range-selection-events` (initial, Roadmap Step 13.3 — compositor-layer sibling `<div data-trace-kit-overlay="selection">` in `@nmdevs/trace-kit-renderers/controller` at `zIndex: 15`, dirty-tracked `translate3d` positioning, zero canvas repaints, Canvas2D↔WebGL2 swap survival, and deep-zoom domain clamping across linear and log10 Y axes).

## Requirements

### Requirement: Compositor-Layer Sibling `<div data-trace-kit-overlay="selection">` Below Crosshair Layer
`@nmdevs/trace-kit-renderers/controller` MUST export `createRangeSelectionOverlay(options: RangeSelectionOverlayOptions): RangeSelectionOverlay` and `DEFAULT_RANGE_SELECTION_STYLE: Readonly<RangeSelectionStyle>` from `packages/renderers/src/controller/range-selection-overlay.ts` (re-exported via `packages/renderers/src/controller/index.ts`).

The mounted DOM structure MUST consist of:
1. Root `<div data-trace-kit-overlay="selection">` appended as a trailing sibling inside `options.container` with `position: absolute; inset: 0; pointer-events: none; overflow: hidden; display: none;` and default `zIndex: 15` (strictly below `CrosshairOverlay`'s default `zIndex: 20` so hairlines and snap dots always paint cleanly above the translucent selection band).
2. Plot-clipped inner container `<div data-trace-kit-selection="clip">` with `position: absolute; pointer-events: none; overflow: hidden;` sized to the plot rectangle via `setPlotRect(leftCss, topCss, widthCss, heightCss)`.
3. Selection band `<div data-trace-kit-selection="band">` inside the clip container with `position: absolute; left: 0; top: 0; pointer-events: none; will-change: transform; box-sizing: border-box; display: none;`, carrying `data-trace-kit-selection-phase="brushing" | "committed"` updated on phase changes.

Positioning via `setBand(relXCss, relYCss, widthCss, heightCss, phase)` MUST use GPU-composited `transform: translate3d(${relXCss}px, ${relYCss}px, 0)` with explicit `width` and `height` (preserving crisp 1px borders without `scaleX`/`scaleY` border distortion) and MUST dirty-track all geometry and phase attributes so identical frames perform zero redundant DOM style writes.

#### Scenario: Overlay mounts with canonical data attributes, zIndex 15 < 20, and dirty-tracked translate3d updates
- **GIVEN**: a host container containing both a `CrosshairOverlay` and a `RangeSelectionOverlay` created via `createRangeSelectionOverlay({ container })`
- **WHEN**: `setPlotRect(60, 20, 600, 300)` and `setBand(100, 0, 150, 300, "brushing")` are called twice identically, followed by `setBand(100, 0, 150, 300, "committed")`
- **THEN**: root carries `data-trace-kit-overlay="selection"` with `zIndex === "15"` (`< 20`), clip carries `data-trace-kit-selection="clip"`, band carries `data-trace-kit-selection="band"`, `style.transform` uses `translate3d(100px, 0px, 0)`, `data-trace-kit-selection-phase` updates `"brushing" -> "committed"`, and the duplicate identical `setBand` call performs `0` redundant DOM style writes

### Requirement: Zero Canvas Repaints and Canvas2D↔WebGL2 Engine-Swap DOM Survival
Updating, animating, showing, hiding, or repositioning `<div data-trace-kit-overlay="selection">` MUST execute strictly on the CSS compositor layer:
1. Brushing locally, receiving remote `RangeSyncState` previews/commits on peer charts, calling `setRange()`, `clear()`, `hide()`, or `reposition()` MUST trigger **`0` calls to `renderer.render()`** and **`0` `<canvas>` 2D/WebGL2 draw calls**.
2. Because `SpectrumEngineController.#commitDomAndSwap` inserts managed 1-canvas (`Canvas2DRenderer`) and 3-canvas (`WebGL2FigureRenderer`) stacks before existing sibling overlays, the `<div data-trace-kit-overlay="selection">` root DOM node MUST survive live `"canvas2d" <-> "webgl2"` engine swaps with strict object identity (`overlayBefore === overlayAfter`) and remain painted above all canvas layers.

#### Scenario: 100 brushing updates and peer sync broadcasts invoke zero canvas repaints
- **GIVEN**: two `SpectrumEngineController` instances (Chart 1 and Chart 2) with spied `renderer.render()` counters, paired with `RangeSelectionController` instances sharing a `CrosshairSyncBus`
- **WHEN**: Chart 1 performs `100` `pointermove` brush updates (`liveSync: true`) followed by `pointerup` and `clear()`
- **THEN**: both Chart 1 and Chart 2 record `0` additional `renderer.render()` calls while both overlays animate via `translate3d` and hide cleanly on `clear()`

#### Scenario: Selection overlay survives live Canvas2D <-> WebGL2 engine swap with identical DOM node identity
- **GIVEN**: a mounted `SpectrumEngineController` initially on `"canvas2d"` (`1` canvas) with an active `RangeSelectionController` showing committed range `[1560, 1570]`
- **WHEN**: `controller.setMode("webgl2")` and `controller.render()` swap the container to `3` stacked WebGL2 canvases, and then swap back to `"canvas2d"`
- **THEN**: `container.querySelector('[data-trace-kit-overlay="selection"]')` retains strict `===` DOM node identity across both swaps, remains visible above all `<canvas>` elements, and stays aligned to `[1560, 1570]`

### Requirement: Pre-Projection Domain Clamping for Deep-Zoom Partial Overlaps and Linear/Log10 Y Axes
When projecting a physical range `[rangeXMin, rangeXMax]` (and optional `[rangeYMin, rangeYMax]` when `hasY === true`) onto a chart's `ViewportTransform` (`t`):
1. **Disjoint X**: if `rangeXMax <= xDomLo || rangeXMin >= xDomHi` (where `xDomLo = Math.min(t.xMin, t.xMax)` and `xDomHi = Math.max(t.xMin, t.xMax)`), the overlay MUST call `hide()` cleanly.
2. **Deep-zoom domain pre-clamping**: before calling `projectAbsoluteX(t, ...)`, the controller MUST clamp the range in domain space: `visXMin = Math.max(rangeXMin, xDomLo)` and `visXMax = Math.min(rangeXMax, xDomHi)`. The resulting band's CSS width MUST NEVER exceed the plot width (`<= plotWidthCss`), preventing floating-point overflow or multi-million-pixel offscreen DOM boxes on deeply zoomed peer charts.
3. **Y-axis projection (`"x"` vs. `"xy"` sync and log10 guard)**:
   - When `!state.hasY`, or when `!isLocal && syncMode === "x"`, the band MUST span the full plot height (`relYCss = 0`, `heightCss = plotHeightCss`).
   - When `state.hasY` and (`isLocal || syncMode === "xy"`):
     - If `t.yScaleKind === Y_SCALE_KIND_LOG`: if `rangeYMax <= 0` or `yDomHi <= 0`, the overlay MUST hide; otherwise clamp `visYMin = Math.max(rangeYMin, Math.max(yDomLo, Number.MIN_VALUE))` and `visYMax = Math.min(rangeYMax, yDomHi)` before projecting via `projectY(t, ...)`.
     - If `t.yScaleKind === Y_SCALE_KIND_LINEAR`: if `rangeYMax <= yDomLo || rangeYMin >= yDomHi`, hide; otherwise clamp `visYMin = Math.max(rangeYMin, yDomLo)` and `visYMax = Math.min(rangeYMax, yDomHi)` before projecting via `projectY(t, ...)`.
   - If any projected coordinate is non-finite or produces width `<= 0` or height `<= 0`, the overlay MUST hide cleanly.

#### Scenario: Wide range projected onto a 40,000x zoomed peer chart clamps in domain space without DOM width explosion
- **GIVEN**: a peer chart zoomed to visible X domain `[1560.000, 1560.001]` (`plotWidthCss = 600`) receiving a synced range `[1550, 1590]`
- **WHEN**: the peer's `RangeSelectionController` projects the synced range onto its overlay
- **THEN**: `visXMin` and `visXMax` clamp to `[1560.000, 1560.001]` prior to `projectAbsoluteX`, the rendered band occupies `[0, 600]` CSS pixels (`width <= 600px`, never `24,000,000px`), and panning the peer to `[1600, 1610]` hides the overlay (`display: none`)

#### Scenario: Partial overlap on a zoomed peer chart clips accurately on left, right, and log10 Y boundaries
- **GIVEN**: a peer chart viewing X `[1555, 1565]` and log10 Y `[1e-4, 1e0]` with `syncMode: "xy"`
- **WHEN**: a synced 2D range `[1550, 1560] × [-10, 1e-2]` arrives (partially overlapping X on the left and partially negative on log10 Y)
- **THEN**: X clamps to `[1555, 1560]` (left half of plot width), Y clamps to `[1e-4, 1e-2]` (`log10` lower half of plot height) without producing `NaN`, and a subsequent range `[1550, 1560] × [-10, -1]` (entirely `<= 0` on log10 Y) hides the overlay cleanly
