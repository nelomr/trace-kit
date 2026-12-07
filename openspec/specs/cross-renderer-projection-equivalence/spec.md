# Capability: cross-renderer-projection-equivalence

## Requirements

### Requirement: Deterministic Sub-Pixel Cross-Renderer Projection Equivalence in Node
`packages/renderers/test/node/` MUST contain a deterministic, GPU-free Node unit test suite comparing projected device coordinates across all three rendering backends — **Canvas2D** (`Canvas2DRenderer` via recording `TraceDrawingContext`), **SVG** (`exportToSvg` parsed `<path d="...">` coordinates scaled by `dpr`), and **WebGL2** (`WebGL2FigureRenderer` vertex-shader projection math evaluated directly from the uploaded `u_xOffsetMin` hi/lo uniform, `u_xScale`, `u_yScale`, `u_yOffset`, and plot-rect clip-to-device transform) — without modifying any file under `packages/{core,renderers,vue,react}/src/**`.

For every finite in-domain sample across all required scenarios, the maximum absolute device-pixel difference (`max(|x_a - x_b|, |y_a - y_b|)`) across Canvas2D, SVG, and WebGL2 MUST be `<= 0.01` device pixels (`1e-2` px).

The suite MUST cover all five required projection scenarios:
1. **Linear single-axis** (standard linear X and linear Y).
2. **Logarithmic (`log10`) Y-axis** (positive decade range, e.g. `1e-6` to `1e0`).
3. **Dual-axis overlay** (two traces bound to independent left/right Y axes with distinct domains sharing one X domain).
4. **Gapped trace (`NaN` sentinel)** (verifying identical segment-break partitioning and projected coordinates of every valid sample around gaps).
5. **High-precision `xOrigin` offset** (e.g. `xOrigin = 1550.123456` nm with narrow sub-nanometer window verifying Float64 `xDomainMin - xOrigin` hi/lo split equivalence).

#### Scenario: Linear, logarithmic, dual-axis, and xOrigin-offset coordinates agree within 0.01 device px across Canvas2D, SVG, and WebGL2
- **GIVEN**: deterministic `SpectrumDataPayload` / `TraceCollectionPayload` fixtures for linear, `log10` Y, dual-axis, and `xOrigin = 1550.123456` scenarios rendered at `cssWidth = 800`, `cssHeight = 400`, `dpr = 2` with identical layout insets and no decimation loss
- **WHEN**: each scenario is rendered through `Canvas2DRenderer` (recording context), `exportToSvg` (path parser scaled by `dpr`), and `WebGL2FigureRenderer` (recording fake GL context capturing uploaded uniforms and VBOs, evaluated through the exact shader projection formula)
- **THEN**: every projected `(x, y)` device coordinate matches pairwise across Canvas2D, SVG, and WebGL2 within `<= 0.01` device pixels

#### Scenario: Gapped NaN traces produce identical valid segment splits and projected coordinates across all three engines
- **GIVEN**: a trace containing interior `NaN` gap samples and an isolated finite sample flanked by `NaN`
- **WHEN**: rendered through Canvas2D, SVG (`exportToSvg`), and WebGL2 (recording fake GL context)
- **THEN**: none of the three engines emits a connecting segment across the `NaN` gap, and every valid finite vertex projects to the same device coordinate within `<= 0.01` device pixels across all three backends

### Requirement: Sample-Count-Invariant Pan and Zoom Work-Count Regression Assertions
`packages/renderers/test/node/` MUST assert deterministic, hardware-independent work-count invariants during continuous pan and zoom operations (per `exploration.md` §1.5 and §7 decision 3), without any wall-clock millisecond or FPS assertions:
1. **WebGL2 pan/zoom upload invariance**: Once a payload revision is uploaded, panning or zooming across `N` frames with an unchanged `payload.revision` MUST perform `0` `bufferData` / `bufferSubData` VBO re-uploads per frame and a bounded, constant draw-call count per trace (`<= 1` trace draw call per trace per frame) regardless of whether the dataset has `1,000` or `200,000` samples.
2. **Canvas2D pan/zoom draw-call invariance**: Rendering a pan/zoom sequence across datasets of `10,000` and `200,000` samples MUST execute a bounded number of `stroke()` calls per trace (`1` per trace per frame) and pre-decimate vertex emission to at most `2 * viewportDeviceWidth` segments per trace.

#### Scenario: WebGL2 pan and zoom across 1,000 vs 200,000 samples executes zero VBO re-uploads and constant draw calls
- **GIVEN**: a `WebGL2FigureRenderer` backed by a recording fake GL context loaded with `1,000` samples and then `200,000` samples
- **WHEN**: after the initial upload frame, `20` consecutive `setDomain(...)` + `render()` pan/zoom frames execute with the payload revision unchanged
- **THEN**: across all `20` pan/zoom frames, `bufferData` and `bufferSubData` call counts are `0`, and `drawArrays` + `drawArraysInstanced` call count per frame is identical and constant (`1` per trace) for both `1,000` and `200,000` samples

#### Scenario: Canvas2D pan and zoom bounds stroke calls and pre-decimated segment count independently of raw sample count
- **GIVEN**: a `Canvas2DRenderer` backed by a recording `TraceDrawingContext` at `cssWidth = 800`, `dpr = 1` loaded with `10,000` samples and then `200,000` samples
- **WHEN**: `10` consecutive `setDomain(...)` + `render()` pan/zoom frames execute
- **THEN**: each frame issues a constant bounded `stroke()` count for the trace and emits no more than `2 * 800 + 2` path vertices per frame for both `10,000` and `200,000` raw samples
