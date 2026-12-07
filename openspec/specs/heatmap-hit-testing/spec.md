# Capability: heatmap-hit-testing

> Changes: `spectral-heatmap-engine` (Step 14.5). New capability (`@nmdevs/trace-kit-core`).

## Requirements

### Requirement: Zero-Allocation Physical-Coordinate Matrix Hit-Testing (`O(1)` Uniform, `O(log R + log C)` Monotonic)
`@nmdevs/trace-kit-core` MUST export `MATRIX_HIT_NONE = -1`, `createMatrixHitResult(): MatrixHitResult`, and `hitTestMatrixPoint(payload: MatrixDataPayload, xPhys: number, yPhys: number, out: MatrixHitResult): boolean` from `packages/core/src/heatmap/hit-test.ts` (re-exported from `packages/core/src/index.ts`).

`MatrixHitResult` MUST be a flat mutable plain object `{ found: boolean, row: number, col: number, flatIndex: number, xPhys: number, yPhys: number, value: number }`.
- When `(xPhys, yPhys)` is non-finite, `payload.rows === 0`, `payload.cols === 0`, or `(xPhys, yPhys)` lies outside the outer half-cell boundaries of either axis, `hitTestMatrixPoint` MUST write `{ found: false, row: MATRIX_HIT_NONE, col: MATRIX_HIT_NONE, flatIndex: MATRIX_HIT_NONE, xPhys: NaN, yPhys: NaN, value: NaN }` into `out` and return `false`.
- For a uniform axis (`axisKind === MATRIX_AXIS_UNIFORM`), cell resolution MUST execute in $O(1)$ arithmetic: `idx = Math.floor((phys - (origin + start)) / step + 0.5)` with bounds check `0 <= idx < count` (supporting both positive and negative `step`).
- For a monotonic axis (`axisKind === MATRIX_AXIS_MONOTONIC`), cell resolution MUST execute in $O(\log N)$ binary search over `axisValues` (supporting both strictly increasing and strictly decreasing axes) selecting the nearest cell center within half-cell outer boundaries (for `count === 1`, matching within a point tolerance or exact match).
- On a hit, `hitTestMatrixPoint` MUST write `found: true`, `row`, `col`, `flatIndex = payload.offset + row * payload.rowStride + col`, exact cell-center `xPhys = getMatrixXAt(payload, col)`, `yPhys = getMatrixYAt(payload, row)`, and `value = payload.valueOrigin + payload.values[flatIndex]` into `out` and return `true`, with zero heap allocations.

#### Scenario: Uniform-axis hit-testing resolves interior and boundary cells in `O(1)` and rejects out-of-bounds points
- **GIVEN**: a `4×5` uniform `MatrixDataPayload` with `xOrigin: 1550, xStart: 0, xStep: 1`, `yOrigin: 0, yStart: 10, yStep: -2`, and a preallocated `MatrixHitResult`
- **WHEN**: `hitTestMatrixPoint` is queried at `(1552.4, 8.1)` and at `(1555.0, 8.0)`
- **THEN**: `(1552.4, 8.1)` returns `true` with `col === 2`, `row === 1`, `xPhys === 1552`, `yPhys === 8`, and exact `flatIndex`/`value`; `(1555.0, 8.0)` (beyond outer half-cell `1554.5`) returns `false` with `row === -1`, `col === -1`, `flatIndex === -1`

#### Scenario: Monotonic non-uniform axis hit-testing resolves nearest cell in `O(log R + log C)` for increasing and decreasing axes
- **GIVEN**: a `3×3` `MatrixDataPayload` with monotonic increasing `xValues = [0, 1, 10]` and monotonic decreasing `yValues = [100, 20, 0]`
- **WHEN**: `hitTestMatrixPoint` is queried at `(0.4, 65)` (closer to `x=0` and `y=100`) and at `(6.0, 12)` (closer to `x=10` and `y=20`)
- **THEN**: `(0.4, 65)` resolves `(row: 0, col: 0)` and `(6.0, 12)` resolves `(row: 1, col: 2)` with exact cell-center coordinates

### Requirement: Zero-Allocation CSS-Pixel Hit-Testing via `ViewportTransform`
`@nmdevs/trace-kit-core` MUST export `hitTestMatrixCss(payload: MatrixDataPayload, transform: ViewportTransform, cssX: number, cssY: number, out: MatrixHitResult): boolean` from `packages/core/src/heatmap/hit-test.ts`.
- `hitTestMatrixCss` MUST reject `(cssX, cssY)` outside the transform's plot rectangle (`[plotLeft, plotLeft + plotWidth] × [plotTop, plotTop + plotHeight]`) by clearing `out` to `MATRIX_HIT_NONE` and returning `false`.
- Inside the plot rectangle, it MUST unproject `(cssX, cssY)` via `unprojectX(transform, cssX)` and `unprojectY(transform, cssY)` (supporting both linear and logarithmic viewport axes) and delegate to `hitTestMatrixPoint(payload, xPhys, yPhys, out)` with zero heap allocations.

#### Scenario: `hitTestMatrixCss` maps plot-area CSS pixels to the exact matrix cell and rejects gutter pixels
- **GIVEN**: a `10×10` `MatrixDataPayload` spanning `x ∈ [0, 9]`, `y ∈ [0, 9]` and a `ViewportTransform` with plot rect `[50, 20, 200, 100]` covering `[-0.5, 9.5] × [-0.5, 9.5]`
- **WHEN**: `hitTestMatrixCss` is called at `(50 + 200 * 0.55, 20 + 100 * 0.45)` (inside plot) and at `(10, 10)` (left/top gutter)
- **THEN**: the plot-interior query returns `true` with `col === 5` and `row === 5`, while the gutter query `(10, 10)` returns `false` with `out.found === false` and `out.row === -1`
