# 2D Scientific Visualizations

TraceKit extends its zero-copy, dual-engine architecture to two dedicated 2D spatial visualization engines sharing a unified `256×1 RGBA8` WebGL2 colormap LUT (`color-scale-gl`) with `floatBitsToUint` NaN safety:

- **Wafer Die Map Engine** (`@nmdevs/trace-kit-renderers/wafer`) for semiconductor yield, bin classification, and parametric wafer analytics.
- **Spectral Heatmap Engine** (`@nmdevs/trace-kit-renderers/heatmap`) for 2D spectrograms, optical waterfall sweeps, and voltage-vs-wavelength response maps.

## Semiconductor Wafer Die Maps (`@nmdevs/trace-kit-renderers/wafer`)

### Live Interactive Wafer Die Map

Hover or click dies, scroll to zoom, or focus the wafer container and navigate with arrow keys.

<ClientOnly>
  <WaferLiveDemo :height="340" />
</ClientOnly>

### SEMI Geometry & Zero-Copy Payload (`@nmdevs/trace-kit-core`)

- **`createWaferGeometry(options)`**: Models standard SEMI wafer diameters (`SEMI_WAFER_DIAMETERS_MM`: `100`, `150`, `200`, `300`, `450` mm), edge exclusion rings, notch/flat fiducials (`WaferFiducialKind`), and die step pitch/offset.
- **`generateWaferGridPayload(geometry)`** / **`createWaferMapPayload(options)`**: Allocates SoA TypedArrays for die indices, parametric values, bin codes, and status flags (`WAFER_DIE_STATUS_VALID`, `WAFER_DIE_STATUS_FAIL`, `WAFER_DIE_STATUS_EDGE_EXCLUDED`, `WAFER_DIE_STATUS_MISSING`, `WAFER_DIE_STATUS_REFERENCE`), stamped via `commitWaferMapRevision`.
- **Spatial Hit-Testing**: `hitTestWaferGrid` resolves uniform rectangular grids in `O(1)` arithmetic; `hitTestWaferMm` resolves arbitrary physical `(xMm, yMm)` queries in `O(1)` (uniform) or `O(log N)` (non-uniform), returning `WAFER_HIT_NONE` (`-1`) outside valid dies.
- **Zero-GC Wafer Analytics**: `computeWaferYieldSummary`, `computeWaferHistogram`, `computeWaferBinSummary`, `computeWaferRadialProfile`, and `computeWaferDelta` (wafer-to-wafer differential statistics) write into reusable metadata structs with 0 GC events.

### Dual-Engine Wafer Rendering

`createWaferMapController` automatically switches between `Canvas2DWaferRenderer` and instanced `WebGL2WaferRenderer` (governed by `DEFAULT_WAFER_HYSTERESIS`):

- **`WebGL2WaferRenderer`**: Draws 50,000–100,000+ dies in a **single instanced WebGL2 draw call** with GPU-side `256×1 RGBA8` LUT lookup, status/NaN masking, and crisp die borders.
- **Viewport Transforms**: `createWaferViewportTransform`, `projectWaferMmToCss`, `unprojectWaferCssToMm`, `zoomWaferViewportAtCss`, and `panWaferViewportByCss` keep hit-testing and rendering bit-exact across zoom levels.

```ts
import {
  createWaferGeometry,
  generateWaferGridPayload,
  commitWaferMapRevision,
} from "@nmdevs/trace-kit-core";
import { createWaferMapController } from "@nmdevs/trace-kit-renderers/wafer";

const geometry = createWaferGeometry({
  diameterMm: 300,
  dieWidthMm: 5,
  dieHeightMm: 5,
  edgeExclusionMm: 3,
});
const waferPayload = generateWaferGridPayload(geometry);
// Populate waferPayload.values / waferPayload.status ...
commitWaferMapRevision(waferPayload);

const wafer = createWaferMapController({
  container: waferHost,
  mode: "auto",
  colorScale: { preset: "viridis", mode: "linear" },
  onDieClick: (event) => {
    console.log("Selected die:", event.dieIndex, event.value);
  },
});
wafer.setPayload(waferPayload);
```

## 2D Spectral Heatmap Engine (`@nmdevs/trace-kit-renderers/heatmap`)

### Live Interactive Spectral Heatmap

Hover over cells to inspect coordinates, scroll to zoom, or click to extract synchronized row/column 1D cross-sections.

<ClientOnly>
  <HeatmapLiveDemo :height="340" />
</ClientOnly>

### Row-Major Matrix Model & Slicing (`@nmdevs/trace-kit-core`)

- **`createMatrixDataPayload(options)`**: Wraps a `MatrixBuffer` (`allocateMatrixBuffer(rows * cols)`) with uniform (`MATRIX_AXIS_UNIFORM`) or monotonic (`MATRIX_AXIS_MONOTONIC`) X and Y axes (`getMatrixXAt`, `getMatrixYAt`) and `commitMatrixRevision`.
- **Streaming Row Append**: `appendMatrixRow(payload, rowValues)` appends live waterfall sweeps into the ring/matrix without reallocating the backing buffer.
- **Hit-Testing & 1D Cross-Section Slicing**: `hitTestMatrixPoint` and `hitTestMatrixCss` resolve cell indices into `createMatrixHitResult()` (`MATRIX_HIT_NONE` when out of bounds). `extractMatrixRowSlice`, `extractMatrixColSlice`, `extractMatrixRowToPayload`, and `extractMatrixColToPayload` project any row or column directly into a 1D `SpectrumDataPayload` for linked spectrum inspection.
- **Statistics & Downsampling**: `computeMatrixStats` (`createMatrixStats`) and `downsampleMatrix` run with zero per-frame allocations.

### `R32F` / 4-State `RG8` WebGL2 Pipeline & `texSubImage2D` Streaming

`createHeatmapController` switches between `Canvas2DHeatmapRenderer` (`< 49k` cells) and `WebGL2HeatmapRenderer` (`>= 65k` cells, `DEFAULT_HEATMAP_HYSTERESIS`):

| Texture Precision | WebGL2 Format | Capabilities |
|---|---|---|
| `r32f` (Primary) | `gl.R32F` single-channel float32 texture | Full 32-bit float range; 4-tap NaN-safe shader bilinear interpolation (`interpolation: "bilinear"`) |
| `rg8` (Automatic Fallback) | `gl.RG8` 2-channel 8-bit texture | Quantized normalized value in `R` + 4-state status tag (`valid`, `NaN`, `underflow`, `overflow`) in `G` for GPUs without `OES_texture_float_linear` |

When streaming waterfall rows via `appendMatrixRow`, `WebGL2HeatmapRenderer` uploads only the dirty row band using partial `gl.texSubImage2D(...)` rather than re-uploading the entire 2D texture.

```ts
import {
  allocateMatrixBuffer,
  createMatrixDataPayload,
  commitMatrixRevision,
} from "@nmdevs/trace-kit-core";
import { createHeatmapController } from "@nmdevs/trace-kit-renderers/heatmap";

const rows = 256;
const cols = 512;
const values = allocateMatrixBuffer(rows * cols);
const matrix = createMatrixDataPayload({
  rows,
  cols,
  values,
  xAxisKind: 0,
  xStart: 1545,
  xStep: 10 / (cols - 1),
  xUnit: "nm",
  yAxisKind: 0,
  yStart: 0,
  yStep: 5 / (rows - 1),
  yUnit: "V",
  zUnit: "dBm",
});
commitMatrixRevision(matrix);

const heatmap = createHeatmapController({
  container: heatmapHost,
  mode: "auto",
  texturePrecision: "auto",
  interpolation: "bilinear",
  colorScale: { preset: "viridis", mode: "linear" },
  onSliceSelect: ({ row, col, value }) => {
    console.log({ row, col, value });
  },
});
heatmap.setPayload(matrix);
```
