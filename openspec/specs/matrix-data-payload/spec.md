# Capability: matrix-data-payload

> Changes: `spectral-heatmap-engine` (Step 14.5). New capability (`@nmdevs/trace-kit-core`).

## Requirements

### Requirement: Flat Row-Major `MatrixDataPayload` Structure and Boundary Validation
`@nmdevs/trace-kit-core` MUST export `MATRIX_AXIS_UNIFORM = 0`, `MATRIX_AXIS_MONOTONIC = 1`, `createMatrixDataPayload(options: MatrixDataPayloadOptions): MatrixDataPayload`, `getMatrixXAt(payload, col): number`, and `getMatrixYAt(payload, row): number` from `packages/core/src/heatmap/payload.ts` (re-exported from `packages/core/src/index.ts`).

`MatrixDataPayload` MUST be a flat, V8-monomorphic plain object (no classes, getters, or nested mutable object graphs) storing:
- `rows: number`, `cols: number`, `rowStride: number`, `offset: number`, `values: MatrixValuesBacking` (`MatrixBuffer | Float64Array`), `valueOrigin: number` (binary64 scalar added to every sample: `valueOrigin + values[offset + r * rowStride + c]`),
- X axis fields: `xAxisKind: MatrixAxisKind` (`0 | 1`), `xOrigin: number`, `xStart: number`, `xStep: number`, `xValues: MatrixAxisValues | null` (`Float32Array | Float64Array | null`),
- Y axis fields: `yAxisKind: MatrixAxisKind` (`0 | 1`), `yOrigin: number`, `yStart: number`, `yStep: number`, `yValues: MatrixAxisValues | null`,
- units: `xUnit: string`, `yUnit: string`, `zUnit: string`,
- revision & streaming dirty-row tracking: `revision: number` (initialized to `0`), `dirtyRowStart: number`, `dirtyRowCount: number`, `rowHead: number`,
- cached finite extents: `zMin: number`, `zMax: number` (`NaN` when zero finite samples exist).

`createMatrixDataPayload` MUST validate at construction time and throw `RangeError` if:
- `rows` or `cols` or `offset` is a negative or non-integer number,
- `rowStride` is a non-integer or `rowStride < cols`,
- `rows > 0 && cols > 0` and `offset + (rows - 1) * rowStride + cols > values.length`,
- `values` is backed by a detached `ArrayBuffer` (`byteLength === 0 && length > 0`),
- `valueOrigin`, `xOrigin`, or `yOrigin` is non-finite,
- for a uniform axis (`axisKind === 0`), `xStart`/`yStart` is non-finite or `xStep`/`yStep` is non-finite or `=== 0`,
- for a monotonic axis (`axisKind === 1`), `xValues`/`yValues` is missing, shorter than `cols`/`rows`, contains non-finite values, or is not strictly monotonic (strictly increasing or strictly decreasing).

`getMatrixXAt(payload, col)` MUST return `xOrigin + xStart + col * xStep` when `xAxisKind === 0`, or `xOrigin + xValues[col]` when `xAxisKind === 1`. `getMatrixYAt(payload, row)` MUST follow the identical rule for the Y axis.

#### Scenario: Valid uniform and monotonic `MatrixDataPayload` construction computes exact physical coordinates and finite extents
- **GIVEN**: a `Float32Array` branded via `asMatrixBuffer` holding a `4×5` matrix with `rowStride: 6`, `offset: 2`, `valueOrigin: 100`, one `NaN` cell, uniform X (`xOrigin: 1550, xStart: 0, xStep: 0.1`), and strictly monotonic Y (`Float64Array([0, 0.5, 2.0, 5.0])`)
- **WHEN**: `createMatrixDataPayload` is called and `getMatrixXAt(payload, 3)` and `getMatrixYAt(payload, 2)` are evaluated
- **THEN**: construction succeeds with `revision === 0`, `zMin` and `zMax` equal the exact finite min/max including `valueOrigin`, `getMatrixXAt(payload, 3)` equals `1550.3` within float64 precision, and `getMatrixYAt(payload, 2)` equals `2.0`

#### Scenario: Invalid dimensions, stride overflow, detached backing, or non-monotonic axis throws `RangeError`
- **GIVEN**: construction options violating (a) `rowStride < cols`, (b) `offset + (rows - 1) * rowStride + cols > values.length`, (c) `xStep === 0` on a uniform axis, or (d) non-strictly-monotonic `yValues = Float32Array([0, 1, 1, 2])`
- **WHEN**: `createMatrixDataPayload` is invoked for each invalid case
- **THEN**: each call throws `RangeError` before returning a payload

### Requirement: Monotonic Revision Commit and Incremental Waterfall Row Append
`@nmdevs/trace-kit-core` MUST export `commitMatrixRevision(payload, dirtyRowStart?, dirtyRowCount?): number` and `appendMatrixRow(payload, rowValues, yValue?): number`.
- `commitMatrixRevision` MUST increment `payload.revision` monotonically by `1`, record the dirty row window (`dirtyRowStart`, `dirtyRowCount`, defaulting to `0` and `payload.rows` for a full dirty range), recompute `zMin`/`zMax` when scanning finite extents, and return the new `revision`.
- `appendMatrixRow` MUST write `payload.cols` samples from `rowValues` into the current `payload.rowHead` row at `payload.offset + rowHead * payload.rowStride`, optionally update `yValues[rowHead]` when `yAxisKind === 1` and `yValue` is finite, advance `payload.rowHead = (rowHead + 1) % payload.rows`, record `dirtyRowStart` and `dirtyRowCount` (expanding or coalescing unconsumed dirty rows up to `payload.rows`), increment `payload.revision`, and return the new `revision` with zero heap allocations.

#### Scenario: `appendMatrixRow` advances `rowHead`, tracks dirty rows, and wraps modulo `rows`
- **GIVEN**: a `4×3` `MatrixDataPayload` initialized with `rowHead = 0` and `revision = 0`
- **WHEN**: `appendMatrixRow` is called `5` times in sequence with distinct `Float32Array(3)` rows
- **THEN**: after call 1, row `0` holds the written samples, `rowHead === 1`, `dirtyRowStart === 0`, `dirtyRowCount === 1`, and `revision === 1`; after call 5, row `0` is overwritten with the 5th row, `rowHead === 1`, and `revision === 5`

### Requirement: Zero-Allocation Cross-Section Slice Extraction Into Raw Arrays and `SpectrumDataPayload`
`@nmdevs/trace-kit-core` MUST export `extractMatrixRowSlice`, `extractMatrixColSlice`, `extractMatrixRowToPayload`, and `extractMatrixColToPayload` from `packages/core/src/heatmap/slice.ts`:
- `extractMatrixRowSlice(payload, row, outX: Float32Array, outY: Float32Array): number` MUST validate `row` is an integer in `[0, payload.rows - 1]` and `outX.length >= payload.cols && outY.length >= payload.cols`, write physical X coordinates into `outX` and `valueOrigin + values[offset + row * rowStride + c]` into `outY` for `0 <= c < cols`, and return `cols`.
- `extractMatrixColSlice(payload, col, outX: Float32Array, outY: Float32Array): number` MUST validate `col` is an integer in `[0, payload.cols - 1]` and `outX.length >= payload.rows && outY.length >= payload.rows`, write physical Y coordinates into `outX` and `valueOrigin + values[offset + r * rowStride + col]` into `outY` for `0 <= r < rows`, and return `rows`.
- `extractMatrixRowToPayload(payload, row, target: SpectrumDataPayload): number` and `extractMatrixColToPayload(payload, col, target: SpectrumDataPayload): number` MUST write directly into `target.x` (subtracting `target.xOrigin` in binary64 before narrowing to `Float32Array`) and `target.y`, call `commitPayloadRevision(target, count)`, and return `count` with zero heap allocations so a 1D `SpectrumEngineController` renders the extracted cross-section immediately.

#### Scenario: Row and column slice extraction writes exact values into a `SpectrumDataPayload` and commits its revision
- **GIVEN**: a `3×4` `MatrixDataPayload` with `valueOrigin: -40`, `xOrigin: 1550`, `xStart: 0`, `xStep: 0.5`, and a preallocated `SpectrumDataPayload` with `xOrigin: 1550` and `revision: 0`
- **WHEN**: `extractMatrixRowToPayload(payload, 1, target)` is called
- **THEN**: it returns `4`, `target.length === 4`, `target.revision === 1`, `target.x[0..3]` equals `[0, 0.5, 1.0, 1.5]`, and `target.y[0..3]` equals row `1`'s `valueOrigin + rawValue` entries (preserving `NaN` cells verbatim)

### Requirement: Single-Pass Welford Matrix Statistics and Deterministic Block Downsampling
`@nmdevs/trace-kit-core` MUST export `createMatrixStats(): MatrixStats`, `computeMatrixStats(payload, out: MatrixStats): MatrixStats`, and `downsampleMatrix(payload, targetRows, targetCols, outValues: Float32Array, mode?: MatrixDownsampleMode): number` (`MatrixDownsampleMode = "mean" | "max" | "min" | "nearest"`).
- `computeMatrixStats` MUST perform a single pass over all `rows * cols` samples using Welford's online variance algorithm, ignoring non-finite samples for `min`, `max`, `mean`, and `stdDev`, counting `finiteCount` and `nanCount` (all non-finite samples), setting `min`/`max`/`mean`/`stdDev` to `NaN` when `finiteCount === 0`, and writing exclusively into `out` with zero heap allocations.
- `downsampleMatrix` MUST deterministically reduce a `rows × cols` matrix into `targetRows × targetCols` contiguous entries in `outValues` (`outValues.length >= targetRows * targetCols`) according to `mode` (default `"mean"`):
  - `"mean"`: arithmetic mean of finite samples in each source block (`NaN` if block has zero finite samples),
  - `"max"` / `"min"`: maximum / minimum finite sample in each source block (`NaN` if none),
  - `"nearest"`: center source cell of each block (preserving `NaN` verbatim),
  returning `targetRows * targetCols`.

#### Scenario: `computeMatrixStats` computes Welford statistics accurately in the presence of `NaN` and `valueOrigin`
- **GIVEN**: a `2×3` `MatrixDataPayload` with `valueOrigin: 1000` and raw values `[2, 4, 4, 4, NaN, 6]` (effective finite values `[1002, 1004, 1004, 1004, 1006]`)
- **WHEN**: `computeMatrixStats(payload, out)` executes
- **THEN**: `out.finiteCount === 5`, `out.nanCount === 1`, `out.min === 1002`, `out.max === 1006`, `out.mean === 1004`, and `out.stdDev` matches the population standard deviation `Math.sqrt(1.6)` within `1e-9`

#### Scenario: `downsampleMatrix` preserves deterministic block reduction across all four modes
- **GIVEN**: a `4×4` `MatrixDataPayload` partitioned into four `2×2` blocks where one block contains `[1, 3, NaN, 5]` and another contains four `NaN` values
- **WHEN**: `downsampleMatrix(payload, 2, 2, outValues, mode)` runs for `"mean"`, `"max"`, `"min"`, and `"nearest"`
- **THEN**: the `[1, 3, NaN, 5]` block reduces to `3` (`"mean"`), `5` (`"max"`), `1` (`"min"`), and its center cell (`"nearest"`), while the all-`NaN` block reduces to `NaN` in every mode
