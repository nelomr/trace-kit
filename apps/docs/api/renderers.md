# `@nmdevs/trace-kit-renderers` API Reference

`@nmdevs/trace-kit-renderers` exposes **8 isolated subpaths** so applications pay bundle bytes only for the rendering backends and export utilities they import.

## `@nmdevs/trace-kit-renderers`

Headless Canvas2D renderer, `FigureRenderer` contract, path builder, and default figure styling.

### Runtime Exports

| Symbol | Description |
|---|---|
| `Canvas2DRenderer` | Headless Canvas2D implementation of `FigureRenderer` |
| `acquire2dContext` | Acquires a `TraceDrawingContext` from an `HTMLCanvasElement` or `OffscreenCanvas` |
| `buildTracePath` | Zero-allocation polyline path builder honoring `BREAK_INDEX` gap sentinels |
| `DEFAULT_FIGURE_STYLE` | Default figure colors, gridlines, font family, and stroke widths |
| `DEFAULT_AXIS_LAYOUT` | Default plot margins and axis padding layout |
| `TRACE_PALETTE` | Scientific high-contrast multi-trace color palette |
| `TRACEKIT_INTER_FAMILY` | Default font family name string (without bundling WOFF2 bytes) |

---

## `@nmdevs/trace-kit-renderers/webgl2`

High-throughput dual-VBO GPU spectrum renderer with `WEBGL_lose_context` recovery.

### Runtime Exports

| Symbol | Description |
|---|---|
| `WebGL2FigureRenderer` | Dual-VBO instanced WebGL2 implementation of `FigureRenderer` |

---

## `@nmdevs/trace-kit-renderers/controller`

Automatic dual-engine controller with `64k <-> 80k` hysteresis, viewport gesture handling, multi-chart crosshair sync, range brushing, and analytical measurement markers.

### Runtime Exports

| Symbol | Description |
|---|---|
| `createSpectrumEngineController` | Creates a dual-engine Canvas2D/WebGL2 `SpectrumEngineController` |
| `DEFAULT_HYSTERESIS_CONFIG` | Default `64k <-> 80k` engine-switch hysteresis thresholds |
| `classifyHysteresisBand` | Classifies sample count as below, inside, or above the hysteresis band |
| `computePayloadSampleCount` | Returns active sample count for a `SpectrumDataPayload` |
| `computeTracesSampleCount` | Returns total active sample count across a `TraceCollection` |
| `evaluateHysteresisTarget` | Evaluates target engine (`canvas2d` vs. `webgl2`) under hysteresis |
| `resolveHysteresisConfig` | Normalizes partial hysteresis configuration options |
| `createViewportInteractionController` | Binds wheel zoom, drag pan, box zoom, double-click reset, and keyboard nav |
| `classifyPointerRegion` | Classifies pointer coordinates as plot area, X axis, Y axis, or outside |
| `isInteractiveKeyboardTarget` | Guards keyboard shortcuts against focused `<input>` / `<textarea>` elements |
| `normalizeWheelDeltaPx` | Normalizes pixel, line, and page wheel deltas to clamped CSS pixels |
| `resolveKeyboardViewportAction` | Maps keyboard events to pan, zoom, reset, or cancel actions |
| `resolveWheelAxisMask` | Maps wheel modifier keys to `AXIS_MASK_X`, `AXIS_MASK_Y`, or `AXIS_MASK_XY` |
| `DEFAULT_KEYBOARD_FINE_PAN_FRACTION` | Fine keyboard pan fraction (`Shift + Arrow`) |
| `DEFAULT_KEYBOARD_PAN_FRACTION` | Standard keyboard pan fraction |
| `DEFAULT_KEYBOARD_ZOOM_IN_FACTOR` | Keyboard zoom-in scale factor |
| `DEFAULT_KEYBOARD_ZOOM_OUT_FACTOR` | Keyboard zoom-out scale factor |
| `DEFAULT_MIN_BOX_SIZE_CSS` | Minimum CSS pixel box size to commit a box zoom |
| `DEFAULT_SETTLE_DEBOUNCE_MS` | Interaction settle debounce interval in milliseconds |
| `DEFAULT_WHEEL_LINE_HEIGHT_PX` | Line-mode wheel delta conversion factor |
| `DEFAULT_WHEEL_PAGE_FALLBACK_PX` | Page-mode wheel delta fallback height |
| `DEFAULT_WHEEL_SENSITIVITY` | Wheel zoom sensitivity constant |
| `MAX_WHEEL_DELTA_PX` | Maximum clamped wheel delta per event |
| `createCrosshairController` | Binds pointer crosshair + synchronized readouts to a `CrosshairSyncBus` |
| `createCrosshairOverlay` | Renders crosshair hairlines and readout tooltips on a compositor layer |
| `DEFAULT_CROSSHAIR_STYLE` | Default crosshair line and tooltip styling |
| `createBrowserBroadcastBridge` | Browser `BroadcastChannel` bridge for cross-tab `attachBroadcastSync` |
| `createRangeSelectionController` | Binds X-axis interval brushing synchronized through `CrosshairSyncBus` |
| `createRangeSelectionOverlay` | Renders translucent range selection highlight overlay |
| `DEFAULT_RANGE_SELECTION_STYLE` | Default range selection fill and border styling |
| `createMeasurementMarkerController` | Manages domain-anchored markers, peak detection, delta, FWHM, Q-factor, and FSR |
| `createMeasurementMarkerOverlay` | Renders marker stems, delta bars, and FWHM brackets |
| `DEFAULT_MEASUREMENT_MARKER_STYLE` | Default measurement marker visual styling |

---

## `@nmdevs/trace-kit-renderers/wafer`

Dual-engine Canvas2D and instanced WebGL2 SEMI semiconductor wafer die map renderer and accessible controller.

### Runtime Exports

| Symbol | Description |
|---|---|
| `Canvas2DWaferRenderer` | Canvas2D wafer die map renderer |
| `WebGL2WaferRenderer` | Single-draw-call instanced WebGL2 wafer renderer using shared `256×1 RGBA8` LUT |
| `createWaferMapController` | Accessible dual-engine wafer map controller with hover, click, pan/zoom, and keyboard nav |
| `DEFAULT_WAFER_HYSTERESIS` | Default die-count hysteresis thresholds for Canvas2D <-> WebGL2 switching |
| `DEFAULT_WAFER_STYLE` | Default wafer outline, fiducial, die border, and background styling |

---

## `@nmdevs/trace-kit-renderers/heatmap`

Dual-engine Canvas2D and `R32F` / 4-state `RG8` WebGL2 2D spectral heatmap engine with 4-tap NaN-safe bilinear interpolation and `texSubImage2D` streaming.

### Runtime Exports

| Symbol | Description |
|---|---|
| `Canvas2DHeatmapRenderer` | Canvas2D `ImageData` spectral heatmap renderer |
| `WebGL2HeatmapRenderer` | `R32F` / 4-state `RG8` WebGL2 heatmap renderer with `texSubImage2D` row streaming |
| `createHeatmapController` | Accessible dual-engine heatmap controller with zoom/pan, slicing, and keyboard nav |
| `DEFAULT_HEATMAP_HYSTERESIS` | Default cell-count hysteresis thresholds (`49k <-> 65k`) |
| `DEFAULT_HEATMAP_STYLE` | Default heatmap axes, grid, colorbar, and background styling |

---

## `@nmdevs/trace-kit-renderers/svg`

Isomorphic lossless SVG vector exporter (zero DOM dependencies).

### Runtime Exports

| Symbol | Description |
|---|---|
| `exportToSvg` | Exports a `SpectrumDataPayload` or `TraceCollection` scene to deterministic SVG markup |
| `formatSvgNumber` | Fixed-precision numeric formatter for byte-stable SVG paths |
| `SVG_COORDINATE_DECIMALS` | Number of fractional digits retained in SVG coordinates |

---

## `@nmdevs/trace-kit-renderers/font`

Opt-in embedded WOFF2 font subset kept strictly isolated from the default renderer bundle.

### Runtime Exports

| Symbol | Description |
|---|---|
| `TRACEKIT_INTER_FAMILY` | Font family name matching `DEFAULT_FIGURE_STYLE` |
| `TRACEKIT_INTER_EMBEDDED_FONT` | Ready-to-pass `{ dataUrl, format: "woff2" }` option for `exportToSvg` |
| `ensureDefaultFont` | Registers the embedded WOFF2 face with `document.fonts` (safe no-op off-DOM) |

---

## `@nmdevs/trace-kit-renderers/fixtures`

Deterministic optical and stress render scenarios used for visual parity and golden regression testing.

### Runtime Exports

| Symbol | Description |
|---|---|
| `PARITY_SCENARIO_FIXTURES` | Five core parity fixtures shared between Canvas2D and WebGL2 visual tests |
| `SVG_EXTENDED_SCENARIO_FIXTURES` | Four extended fixtures (log axis, dual axis, gapped trace, two-trace overlay) |
| `SCENARIO_FIXTURES` | Complete nine-fixture corpus (`PARITY_SCENARIO_FIXTURES` + `SVG_EXTENDED_SCENARIO_FIXTURES`) |
