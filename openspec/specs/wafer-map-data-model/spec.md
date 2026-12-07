# Capability: wafer-map-data-model

> Changes: `wafer-die-map` (initial, Roadmap Step 14 — pure ES2022 spatial geometry, flat SoA payload, $O(1)$ / $O(\log N)$ hit-testing, 1:1 mm isotropic viewport transform, and zero-allocation analytics capability in `@nmdevs/trace-kit-core` (`packages/core/src/wafer/`)).

## Requirements

### Requirement: SEMI Standard and Custom Wafer Geometry Validation (`WaferGeometry`)
`@nmdevs/trace-kit-core` (`packages/core/src/wafer/geometry.ts`) MUST export `SEMI_WAFER_DIAMETERS_MM` (`readonly [100, 150, 200, 300]`) and `createWaferGeometry(options: WaferGeometryOptions): WaferGeometry`:

1. **Diameter & Edge Exclusion**: `diameterMm` MUST be finite and `> 0` (accepting standard `100`, `150`, `200`, `300` mm or any custom positive wafer diameter). `edgeExclusionMm` defaults to `0`, MUST be finite and `>= 0`, and `usableRadiusMm = diameterMm / 2 - edgeExclusionMm` MUST be `>= 0`.
2. **Fiducial**: `fiducialKind` MUST be `"notch" | "flat" | "none"` (default `"notch"`); `orientation` MUST be `"bottom" | "top" | "left" | "right"` (default `"bottom"` per SEMI M1 / E142).
3. **Die Pitch & Scribe**: `dieWidthMm` and `dieHeightMm` MUST be finite and `> 0`; `scribeXMm` and `scribeYMm` default to `0` and MUST be finite and `>= 0`; `pitchXMm = dieWidthMm + scribeXMm`, `pitchYMm = dieHeightMm + scribeYMm`. `originOffsetXMm` and `originOffsetYMm` default to `0` (finite); `rowDirection` MUST be `1 | -1` (default `1`).
4. **Optional Non-Uniform Street Tables**: When `colEdgesMm` or `rowEdgesMm` (`Float64Array`) is provided, every edge MUST be finite and strictly ascending (`edges[i + 1] > edges[i]`, length `>= 2`).
5. Invalid options MUST throw a descriptive `RangeError` at construction time; the returned `WaferGeometry` object MUST be frozen/immutable.

#### Scenario: `createWaferGeometry` validates SEMI 300 mm and custom wafer descriptors
- **GIVEN**: valid options `{ diameterMm: 300, dieWidthMm: 2.0, dieHeightMm: 1.5, scribeXMm: 0.1, scribeYMm: 0.1, edgeExclusionMm: 3.0 }` and invalid options `{ diameterMm: 200, dieWidthMm: 2, dieHeightMm: 2, edgeExclusionMm: 120 }`
- **WHEN**: `createWaferGeometry` is called for both inputs
- **THEN**: the valid call returns a frozen `WaferGeometry` with `radiusMm = 150`, `usableRadiusMm = 147`, `pitchXMm = 2.1`, `pitchYMm = 1.6`, `fiducialKind = "notch"`, and `orientation = "bottom"`; the invalid call throws `RangeError` because `usableRadiusMm < 0`

#### Scenario: Non-uniform `colEdgesMm` and `rowEdgesMm` tables reject non-monotonic arrays
- **GIVEN**: options supplying `colEdgesMm = new Float64Array([-10, 0, 0, 10])` (duplicate edge)
- **WHEN**: `createWaferGeometry` validates the street table
- **THEN**: it throws `RangeError` requiring strictly ascending finite edge coordinates

---

### Requirement: Flat Structure-of-Arrays `WaferMapPayload` With Binary64 `valueOrigin`, Dense `occupancyGrid`, and Revision Tracking
`@nmdevs/trace-kit-core` (`packages/core/src/wafer/payload.ts`) MUST export die-status constants (`WAFER_DIE_STATUS_VALID = 0`, `WAFER_DIE_STATUS_FAIL = 1`, `WAFER_DIE_STATUS_EDGE_EXCLUDED = 2`, `WAFER_DIE_STATUS_MISSING = 3`, `WAFER_DIE_STATUS_REFERENCE = 4`) and payload builders `createWaferMapPayload`, `generateWaferGridPayload`, and `commitWaferMapRevision`:

1. **Flat SoA Storage (Zero Object-Per-Die Overhead)**: `WaferMapPayload` MUST store per-die columns strictly in preallocated typed arrays of length `>= capacity`:
   - `rows: Int32Array`, `cols: Int32Array`
   - `xMm: Float32Array`, `yMm: Float32Array` (physical die center in mm relative to wafer center `(0, 0)`)
   - `values: Float32Array` (continuous metrology offset relative to binary64 `valueOrigin`; `NaN` indicates missing/unmeasured)
   - `bins: Uint16Array` (categorical bin code `0..65535`)
   - `status: Uint8Array` (`WaferDieStatus` `0..4`)
2. **Binary64 Precision Anchor**: `valueOrigin: number` (default `0`, finite binary64) preserves sub-picometer precision for absolute wavelengths (e.g. `1550.0` nm + `Float32` offsets in `values`) while allowing zero-copy GPU VBO uploads of `values`.
3. **Dense `occupancyGrid`**: `occupancyGrid: Int32Array` of length `gridRows * gridCols`, initialized to `-1` (`WAFER_HIT_NONE`) for empty cells and populated with `dieIndex` at `(row - minRow) * gridCols + (col - minCol)` for every active die `[0, dieCount)`.
4. **Full-Wafer Grid Generation**: `generateWaferGridPayload(geometry, options?)` MUST enumerate every die whose footprint (or center, per geometry inclusion rule) lies within the wafer radius `diameterMm / 2`, mark dies outside `usableRadiusMm` with `WAFER_DIE_STATUS_EDGE_EXCLUDED`, populate `rows`, `cols`, `xMm`, `yMm`, and `occupancyGrid`, and support `100,000+` dies cleanly without creating per-die heap objects.
5. **Monotonic Revision & Finite Extents**: `commitWaferMapRevision(payload, dieCount?)` MUST validate `0 <= dieCount <= payload.capacity`, rebuild `occupancyGrid` entries for `[0, dieCount)` when coordinates changed or on initial commit, recompute finite `valueMin` and `valueMax` across non-excluded (`VALID`, `FAIL`, `REFERENCE`) dies with finite `values[i]` (`NaN` if none), and strictly increment `payload.revision` by `1`.

#### Scenario: `generateWaferGridPayload` constructs a 300 mm high-density wafer with exact edge-exclusion classification and dense occupancy lookup
- **GIVEN**: a 300 mm `WaferGeometry` with `dieWidthMm = 0.8`, `dieHeightMm = 0.8`, `scribeXMm = 0.05`, `scribeYMm = 0.05`, and `edgeExclusionMm = 3.0`
- **WHEN**: `generateWaferGridPayload(geometry)` runs
- **THEN**: `payload.dieCount` exceeds `90,000`, every die center satisfies `xMm^2 + yMm^2 <= radiusMm^2`, dies beyond `usableRadiusMm` carry `status[i] === WAFER_DIE_STATUS_EDGE_EXCLUDED`, `payload.occupancyGrid[(rows[i] - minRow) * gridCols + (cols[i] - minCol)] === i` for every die `i`, and `payload.revision === 1`

#### Scenario: `commitWaferMapRevision` updates finite extents excluding `EDGE_EXCLUDED` and `NaN` dies and increments `revision`
- **GIVEN**: a `WaferMapPayload` containing `VALID` dies with offsets `-0.5` and `+1.25`, a `MISSING` die with `NaN`, and an `EDGE_EXCLUDED` die with outlier value `+999.0`
- **WHEN**: `commitWaferMapRevision(payload)` runs
- **THEN**: `payload.valueMin === -0.5`, `payload.valueMax === 1.25`, and `payload.revision` increments strictly by `1`

---

### Requirement: $O(1)$ Uniform and $O(\log C + \log R)$ Non-Uniform Spatial Hit-Testing
`@nmdevs/trace-kit-core` (`packages/core/src/wafer/hit-test.ts`) MUST export `WAFER_HIT_NONE = -1`, `hitTestWaferGrid(payload, row, col): number`, and `hitTestWaferMm(payload, xMm, yMm, includeScribe?): number`:

1. `hitTestWaferGrid(payload, row, col)` MUST run in $O(1)$ time with zero allocations: return `WAFER_HIT_NONE` (`-1`) if `row` or `col` is outside `[minRow, minRow + gridRows)` / `[minCol, minCol + gridCols)` or non-integer, otherwise return `payload.occupancyGrid[(row - minRow) * gridCols + (col - minCol)]`.
2. `hitTestWaferMm(payload, xMm, yMm, includeScribe = false)` MUST return `WAFER_HIT_NONE` for non-finite coordinates.
   - For uniform geometry (no `colEdgesMm`/`rowEdgesMm`), it MUST map `(xMm, yMm)` directly to candidate `(row, col)` in $O(1)$ arithmetic operations and look up `occupancyGrid`.
   - For non-uniform geometry (`colEdgesMm` and/or `rowEdgesMm`), it MUST locate the enclosing street interval via binary search in $O(\log C + \log R)$ time and look up `occupancyGrid`.
   - When `includeScribe === false`, if a die index `idx >= 0` is found, it MUST verify `|xMm - payload.xMm[idx]| <= halfDieWidthMm` and `|yMm - payload.yMm[idx]| <= halfDieHeightMm`, returning `WAFER_HIT_NONE` when the pointer lands inside the scribe street gap.

#### Scenario: Uniform $O(1)$ hit-testing returns the exact die inside its footprint and `WAFER_HIT_NONE` inside the scribe gap
- **GIVEN**: a `WaferMapPayload` with `dieWidthMm = 4.0`, `dieHeightMm = 4.0`, `scribeXMm = 1.0`, `scribeYMm = 1.0` and populated die `idx` centered at `(cx, cy)`
- **WHEN**: `hitTestWaferMm(payload, cx + 1.5, cy - 1.5, false)`, `hitTestWaferMm(payload, cx + 2.3, cy, false)`, and `hitTestWaferMm(payload, cx + 2.3, cy, true)` execute
- **THEN**: the interior query returns `idx`, the scribe-street query with `includeScribe = false` returns `WAFER_HIT_NONE` (`-1`), and the scribe-street query with `includeScribe = true` returns `idx`

#### Scenario: Non-uniform street tables resolve exact dies via $O(\log C + \log R)$ binary search
- **GIVEN**: a `WaferMapPayload` whose `geometry` specifies non-uniform `colEdgesMm` and `rowEdgesMm` street intervals
- **WHEN**: `hitTestWaferMm` queries points inside narrow and wide die columns as well as outside the table bounds
- **THEN**: every interior point resolves to its exact `dieIndex` matching `hitTestWaferGrid(payload, row, col)`, and points outside the street bounds return `WAFER_HIT_NONE`

---

### Requirement: 1:1 Millimeter Isotropic Wafer Viewport Transform (`WaferViewportTransform`)
`@nmdevs/trace-kit-core` (`packages/core/src/wafer/viewport.ts`) MUST export `createWaferViewportTransform`, `projectWaferMmToCss`, `unprojectWaferCssToMm`, `createMutableWaferViewportState`, `zoomWaferViewportAtCss`, and `panWaferViewportByCss`:

1. **Strict 1:1 Isotropic Aspect Ratio**: `pxPerMm` MUST be identical along both X and Y axes regardless of container aspect ratio (`cssWidth !== cssHeight`) or `devicePixelRatio`. At `zoom = 1` and `centerXMm = 0, centerYMm = 0`, the full wafer diameter (`geometry.diameterMm`) plus padding MUST fit inside `Math.min(cssWidth, cssHeight)`.
2. **Exact Projection Round-Trip**: `projectWaferMmToCss(transform, xMm, yMm, outPoint)` and `unprojectWaferCssToMm(transform, cssX, cssY, outPoint)` MUST write into caller-owned `WaferPoint2D` (`{ x, y }`) with zero allocations and round-trip within `<= 1e-9` mm (respecting `y` upward-mm vs downward-CSS sign convention).
3. **Cursor-Anchored Zoom & Pan**: `zoomWaferViewportAtCss(transform, state, cssX, cssY, zoomFactor, minZoom, maxZoom)` MUST update `state` in place such that the physical wafer millimeter point directly under `(cssX, cssY)` remains fixed at `(cssX, cssY)` after zooming (clamped to `[minZoom, maxZoom]`), and `panWaferViewportByCss(transform, state, deltaCssX, deltaCssY)` MUST translate `centerXMm` / `centerYMm` proportionally to `1 / pxPerMm` with zero allocations.

#### Scenario: Wide and tall containers preserve identical X/Y `pxPerMm` and exact projection round-trip
- **GIVEN**: a 300 mm wafer rendered in a `1200 × 400` CSS px container (`3:1` aspect)
- **WHEN**: `createWaferViewportTransform` builds the transform at `zoom = 1` and projects `(100, 0)` and `(0, 100)` via `projectWaferMmToCss`, then inverts both via `unprojectWaferCssToMm`
- **THEN**: horizontal pixel distance from wafer center to `(100, 0)` equals vertical pixel distance from wafer center to `(0, 100)` within `1e-12` CSS px, and unprojecting both recovers `(100, 0)` and `(0, 100)` within `1e-9` mm

#### Scenario: Cursor-anchored zoom keeps the hovered physical millimeter coordinate stationary under the cursor
- **GIVEN**: a `MutableWaferViewportState` at `zoom = 1` and an off-center cursor position `(cssX, cssY)` corresponding to physical `(targetXMm, targetYMm)`
- **WHEN**: `zoomWaferViewportAtCss` zooms in by `2.5x`, a new transform is built from the updated state, and `projectWaferMmToCss` projects `(targetXMm, targetYMm)`
- **THEN**: the projected CSS coordinates equal `(cssX, cssY)` within `1e-6` CSS px

---

### Requirement: Zero-Allocation Wafer Yield, Welford Statistics, Histogram, Bin Summary, Radial Profile, and Wafer-to-Wafer Delta Analytics
`@nmdevs/trace-kit-core` (`packages/core/src/wafer/analytics.ts`) MUST export caller-owned factory + zero-allocation compute pairs for all five spatial analytics kernels:

1. **Yield & Welford Single-Pass Stats** (`createWaferYieldSummary`, `computeWaferYieldSummary(payload, out)`):
   - Counts `total`, `valid`, `pass`, `fail`, `missing`, `edgeExcluded`, `reference`, and `tested` (`pass + fail`).
   - Computes `yieldPercent = tested > 0 ? (pass / tested) * 100 : NaN`.
   - Computes Welford single-pass `min`, `max`, `mean`, `variance`, and `stdDev` in binary64 (`valueOrigin + values[i]`) over finite non-excluded (`VALID`, `FAIL`, `REFERENCE`) dies without catastrophic cancellation.
2. **Histogram** (`createWaferHistogramMeta`, `computeWaferHistogram(payload, domainMin, domainMax, outCounts, outMeta)`):
   - Clears and populates caller-owned `outCounts: Uint32Array` (`length >= 1`), recording `binCount`, `inRangeCount`, `underflowCount`, `overflowCount`, `nanCount`, `excludedCount`, and `maxBinCount` into `outMeta`. Values equal to `domainMax` map into the final bin `binCount - 1`.
3. **Categorical Bin Summary** (`createWaferBinSummaryMeta`, `computeWaferBinSummary(payload, outBinCounts, outMeta)`):
   - Clears and populates caller-owned `outBinCounts: Uint32Array`, recording `distinctBins`, `outOfRangeBinCount`, `excludedCount`, and `dominantBin` into `outMeta`.
4. **Concentric Radial Ring Profile** (`createWaferRadialProfile(ringCount)`, `computeWaferRadialProfile(payload, outProfile)`):
   - Partitions `[0, usableRadiusMm]` into `ringCount` equal-width concentric rings using **squared radius** `rSq = xMm * xMm + yMm * yMm` against pre-squared ring edges (zero `Math.hypot`/`Math.sqrt` inside per-die loops, satisfying ESLint core hot-path rules), computing per-ring `counts: Uint32Array`, `means: Float64Array`, `stdDevs: Float64Array`, `mins: Float64Array`, and `maxs: Float64Array` in binary64.
5. **Wafer-to-Wafer Delta** (`createWaferDeltaStats`, `computeWaferDelta(payloadA, payloadB, outDeltaValues, outStats)`):
   - Aligns each die `i` of `payloadA` by `(payloadA.rows[i], payloadA.cols[i])` against `payloadB` via $O(1)$ `hitTestWaferGrid(payloadB, row, col)`.
   - Computes `(payloadA.valueOrigin - payloadB.valueOrigin) + (payloadA.values[i] - payloadB.values[j])` in binary64 and stores the delta in `outDeltaValues[i]` (`NaN` when missing/excluded or unmatched in `payloadB`), populating `matchedCount`, `unmatchedCount`, `finiteCount`, `minDelta`, `maxDelta`, `meanDelta`, and `rmsDelta` in `outStats`.

#### Scenario: Welford yield summary preserves binary64 accuracy on large `valueOrigin` offsets
- **GIVEN**: a `WaferMapPayload` with `valueOrigin = 1550.0` (nm) and `VALID` dies having offsets `[-0.002, -0.001, 0.0, 0.001, 0.002]` plus `2` `FAIL` dies, `1` `MISSING` (`NaN`) die, and `1` `EDGE_EXCLUDED` die
- **WHEN**: `computeWaferYieldSummary(payload, out)` runs
- **THEN**: `out.total === 9`, `out.pass === 5`, `out.fail === 2`, `out.missing === 1`, `out.edgeExcluded === 1`, `out.yieldPercent` equals `(5 / 7) * 100` within `1e-12`, and `out.mean` equals `1550.0` with finite Welford `stdDev` showing zero catastrophic cancellation

#### Scenario: Radial ring profile detects monotonic CMP/etch edge roll-off without `Math.hypot` in the loop
- **GIVEN**: a 300 mm `WaferMapPayload` whose die values follow `v(r) = 10.0 - 0.0002 * r^2` across `5` concentric rings
- **WHEN**: `computeWaferRadialProfile(payload, profile)` runs
- **THEN**: every ring has `counts[k] > 0`, `means[0] > means[1] > means[2] > means[3] > means[4]` monotonically reflecting edge roll-off, and `mins[k] <= means[k] <= maxs[k]` holds for every ring

#### Scenario: Wafer-to-wafer delta aligns shuffled die orderings by `(row, col)` and computes exact binary64 shifts
- **GIVEN**: two payloads `payloadA` (`valueOrigin = 1550.1`) and `payloadB` (`valueOrigin = 1550.0`) containing the same `(row, col)` coordinates stored in reversed die array order plus one unmatched die in `payloadA`
- **WHEN**: `computeWaferDelta(payloadA, payloadB, outDeltaValues, outStats)` runs
- **THEN**: every matched die receives the exact `(A - B)` shift including `valueOrigin` difference, the unmatched die writes `NaN`, and `outStats.matchedCount`, `outStats.unmatchedCount`, and `outStats.rmsDelta` match analytical values
