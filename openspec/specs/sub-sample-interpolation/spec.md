# Capability: sub-sample-interpolation

> Changes: `analytical-measurement-markers` (initial, Roadmap Step 13.5 — pre-decimation $O(\log N)$ binary64 linear sub-sample interpolation, strict `clampToBounds: false` domain honesty, `NaN` gap-sentinel preservation, 3-point non-uniform Lagrange parabolic extremum vertex refinement, and zoom/decimation invariance in `@nmdevs/trace-kit-core`).

## Requirements

### Requirement: Pre-Decimation $O(\log N)$ Binary64 Sub-Sample Linear Interpolation
`@nmdevs/trace-kit-core` MUST export `createInterpolatedSample(): InterpolatedSample` and `interpolateSampleAtX(payload: SpectrumDataPayload, targetX: number, out: InterpolatedSample, options?: InterpolateSampleOptions): InterpolatedSample` operating strictly on the authoritative pre-decimation `SpectrumDataPayload` (never on screen-space points, `ViewportTransform`, or decimated vertex buffers).

1. Every binary-search probe MUST evaluate physical X in IEEE 754 binary64 as `payload.xOrigin + (payload.x[mid] as number)` using overflow-safe midpoint calculation `lo + Math.floor((hi - lo) / 2)` and MUST terminate in at most $\lceil \log_2(n + 1) \rceil$ probes over the searched half-open index span `[startIndex, endIndex)` (default `[0, payload.sampleCount)`, clamped cleanly to `[0, payload.sampleCount]`).
2. `InterpolatedSample` MUST expose the caller-owned mutable fields `found: boolean`, `inBounds: boolean`, `isGap: boolean`, `interpolated: boolean`, `x: number`, `y: number`, `leftIndex: number`, `rightIndex: number`, and `fraction: number`, and `interpolateSampleAtX` MUST mutate and return `out` with `0` heap allocations on steady-state calls.
3. On an exact sample hit (`payload.xOrigin + payload.x[i] === targetX`, including repeated-X plateaus), `interpolateSampleAtX` MUST set `found = true`, `inBounds = true`, `leftIndex = rightIndex = i`, `fraction = 0`, `interpolated = false`, `x = targetX`, `isGap = !Number.isFinite(y[i])`, and `y = Number.isFinite(y[i]) ? y[i] : Number.NaN`.
4. When `targetX` lies strictly between two adjacent finite samples `(i0, i1)` with `x0 < targetX < x1`, `interpolateSampleAtX` MUST compute `fraction = (targetX - x0) / (x1 - x0)` and `y = y0 + (y1 - y0) * fraction` in binary64, setting `found = true`, `inBounds = true`, `isGap = false`, `interpolated = true`, `leftIndex = i0`, `rightIndex = i1`, and `x = targetX`.

#### Scenario: Linear sub-sample interpolation at large binary64 `xOrigin` preserves exact analytical value
- **GIVEN**: a `SpectrumDataPayload` with `xOrigin = 1550.0`, `x = [0, 0.001, 0.002]` (`Float32Array`), and `y = [-20, -10, -30]` (`Float32Array`), plus a preallocated `out = createInterpolatedSample()`
- **WHEN**: `interpolateSampleAtX(payload, 1550.00025, out)` is called
- **THEN**: `out.found === true`, `out.inBounds === true`, `out.isGap === false`, `out.interpolated === true`, `out.leftIndex === 0`, `out.rightIndex === 1`, `out.fraction` is within `1e-12` of `0.25`, `out.x === 1550.00025`, and `out.y` is within `1e-6` of `-17.5`

#### Scenario: Exact sample hit reports `interpolated: false` and `fraction: 0`
- **GIVEN**: a `SpectrumDataPayload` with `xOrigin = 1550.0`, `x = [0, 0.5, 1.0]`, and `y = [-12.5, -5.0, -18.0]`
- **WHEN**: `interpolateSampleAtX(payload, 1550.5, out)` is called
- **THEN**: `out.found === true`, `out.inBounds === true`, `out.isGap === false`, `out.interpolated === false`, `out.leftIndex === 1`, `out.rightIndex === 1`, `out.fraction === 0`, and `out.y === -5.0`

#### Scenario: Empty payload, empty index range, or non-finite `targetX` reports `found: false` safely
- **GIVEN**: a payload with `sampleCount === 0`, or a valid payload queried with `targetX = Number.NaN`, `Number.POSITIVE_INFINITY`, or `options = { startIndex: 5, endIndex: 5 }`
- **WHEN**: `interpolateSampleAtX` is called
- **THEN**: it does not throw, sets `out.found === false`, `out.inBounds === false`, `out.isGap === false`, `out.interpolated === false`, `out.leftIndex === -1`, `out.rightIndex === -1`, `out.fraction` is `NaN`, and `out.y` is `NaN`

### Requirement: Strict Domain Honesty (`clampToBounds: false` Default) Without Extrapolation
`InterpolateSampleOptions.clampToBounds` MUST default to `false` (Option A locked policy). `interpolateSampleAtX` MUST NEVER linearly extrapolate beyond `[xFirst, xLast]` of the searched span:
1. When `clampToBounds !== true` and `targetX < xFirst` or `targetX > xLast`, `interpolateSampleAtX` MUST set `found = false`, `inBounds = false`, `isGap = false`, `interpolated = false`, `leftIndex = -1`, `rightIndex = -1`, `fraction = Number.NaN`, `x = targetX`, and `y = Number.NaN`.
2. When `clampToBounds === true` and `targetX < xFirst`, `interpolateSampleAtX` MUST clamp strictly to boundary sample `startIndex` (`found = true`, `inBounds = false`, `interpolated = false`, `leftIndex = rightIndex = startIndex`, `fraction = 0`, `x = xFirst`, `isGap = !Number.isFinite(y[startIndex])`, `y = Number.isFinite(y[startIndex]) ? y[startIndex] : Number.NaN`). Symmetrically, `targetX > xLast` MUST clamp to `endIndex - 1`.

#### Scenario: Out-of-bounds query returns `found: false` and `y: NaN` by default without extrapolating
- **GIVEN**: a `SpectrumDataPayload` spanning `[1550.0, 1551.0]` with steep skirt values `y = [-60, -10]`
- **WHEN**: `interpolateSampleAtX(payload, 1549.5, out)` and `interpolateSampleAtX(payload, 1551.5, out)` are called with default options
- **THEN**: both calls return `out.found === false`, `out.inBounds === false`, `out.interpolated === false`, `out.leftIndex === -1`, `out.rightIndex === -1`, and `Number.isNaN(out.y) === true`

#### Scenario: Explicit `clampToBounds: true` clamps to boundary sample with `inBounds: false`
- **GIVEN**: a `SpectrumDataPayload` with `xOrigin = 1550.0`, `x = [0, 0.5, 1.0]`, and `y = [-40, -10, -50]`
- **WHEN**: `interpolateSampleAtX(payload, 1549.0, out, { clampToBounds: true })` and `interpolateSampleAtX(payload, 1552.0, out, { clampToBounds: true })` are called
- **THEN**: the below-range call produces `found: true`, `inBounds: false`, `leftIndex: 0`, `rightIndex: 0`, `x: 1550.0`, `y: -40`, `interpolated: false`; the above-range call produces `found: true`, `inBounds: false`, `leftIndex: 2`, `rightIndex: 2`, `x: 1551.0`, `y: -50`, `interpolated: false`

### Requirement: `NaN` Gap-Sentinel Preservation Without Cross-Gap Bridging
`interpolateSampleAtX` MUST preserve `NaN` and non-finite (`±Infinity`) gap sentinels and MUST NEVER interpolate across a gap:
1. If `targetX` falls between `(i0, i1)` and `!Number.isFinite(y[i0]) || !Number.isFinite(y[i1])`, `interpolateSampleAtX` MUST set `found = true`, `inBounds = true`, `isGap = true`, `interpolated = false`, `leftIndex = i0`, `rightIndex = i1`, `x = targetX`, and `y = Number.NaN`.
2. If `targetX` hits a sample `i` directly where `!Number.isFinite(y[i])`, it MUST set `found = true`, `inBounds = true`, `isGap = true`, `interpolated = false`, `leftIndex = rightIndex = i`, `fraction = 0`, and `y = Number.NaN`.

#### Scenario: Query bracketing a `NaN` sample reports `isGap: true` and `y: NaN`
- **GIVEN**: a `SpectrumDataPayload` with `x = [0, 1, 2, 3]` and `y = [-10, Number.NaN, Number.NaN, -20]`
- **WHEN**: `interpolateSampleAtX(payload, 0.5, out)`, `interpolateSampleAtX(payload, 1.0, out)`, and `interpolateSampleAtX(payload, 2.5, out)` are called
- **THEN**: all three calls set `out.found === true`, `out.inBounds === true`, `out.isGap === true`, `out.interpolated === false`, and `Number.isNaN(out.y) === true`

### Requirement: 3-Point Non-Uniform Lagrange Parabolic Extremum Vertex Refinement
`@nmdevs/trace-kit-core` MUST export `createRefinedExtremum(): RefinedExtremum` and `refineExtremumVertex(payload: SpectrumDataPayload, centerIndex: number, polarity: PeakPolarity, out: RefinedExtremum, options?: IndexRangeOptions): RefinedExtremum` to recover sub-sample peak and valley vertices on both uniform and non-uniform X grids without binary64 cancellation:
1. `RefinedExtremum` MUST expose caller-owned mutable fields `valid: boolean`, `refined: boolean`, `centerIndex: number`, `x: number`, `y: number`, and `curvature: number`, mutated in place with `0` heap allocations.
2. For an interior index `centerIndex` (`startIndex < centerIndex < endIndex - 1`) with finite `y0, y1, y2` and strictly increasing binary64 physical coordinates `x0 < x1 < x2`, the quadratic fit MUST be formulated in local offsets centered at `x1` (`d10 = x1 - x0`, `d21 = x2 - x1`, `d20 = x2 - x0`) so large `xOrigin` values (such as `1550 nm` or `1.93e14 Hz`) suffer zero catastrophic cancellation:
   $$s_1 = \frac{y_1 - y_0}{d_{10}}, \quad s_2 = \frac{y_2 - y_1}{d_{21}}, \quad a = \frac{s_2 - s_1}{d_{20}}, \quad b = \frac{s_1 d_{21} + s_2 d_{10}}{d_{20}}$$
   $$u^* = -\frac{b}{2a}, \quad x^* = x_1 + u^*, \quad y^* = y_1 - \frac{b^2}{4a}$$
3. Refinement MUST be accepted (`valid = true`, `refined = true`, `x = x*`, `y = y*`, `curvature = a`) if and only if curvature sign matches polarity (`a < 0` for `"peak"`, `a > 0` for `"valley"`), `x*` and `y*` are finite, and `x0 < x* < x2`.
4. For boundary indices (`centerIndex === startIndex` or `centerIndex === endIndex - 1`), flat plateaus (`a === 0`), wrong curvature sign, non-strict X spacing, or adjacent `NaN` gaps while `y[centerIndex]` itself is finite, `refineExtremumVertex` MUST fall back cleanly to the discrete sample (`valid = true`, `refined = false`, `centerIndex`, `x = x1`, `y = y1`, `curvature = 0`).
5. For out-of-range `centerIndex` or non-finite `y[centerIndex]`, `refineExtremumVertex` MUST set `valid = false`, `refined = false`, `centerIndex = -1`, `x = Number.NaN`, `y = Number.NaN`, and `curvature = Number.NaN`.

#### Scenario: Non-uniform quadratic peak and valley at `xOrigin = 1.93e14` Hz recover exact sub-sample vertex
- **GIVEN**: a `SpectrumDataPayload` with `xOrigin = 1.93e14`, non-uniform offsets `x = [0, 3.0, 8.0]`, and `y` sampled exactly from $y(x) = -2.5 \cdot (x - (x_{\text{origin}} + 3.7))^2 + 12.0$ (and a second inverted payload for `"valley"` polarity)
- **WHEN**: `refineExtremumVertex(payload, 1, "peak", out)` and `refineExtremumVertex(valleyPayload, 1, "valley", out)` are called
- **THEN**: both report `out.valid === true`, `out.refined === true`, `out.x` within `1e-4` of `1.93e14 + 3.7`, `out.y` within `1e-5` of `12.0` (resp. `-12.0`), and `out.curvature < 0` for `"peak"` / `out.curvature > 0` for `"valley"`

#### Scenario: Boundary index, flat plateau, and adjacent `NaN` gap fall back cleanly to discrete sample
- **GIVEN**: payloads where `centerIndex` is at `0`, on a flat plateau `y = [0, 5, 5, 5, 0]`, or adjacent to a `NaN` gap `y = [Number.NaN, 10, 4]`
- **WHEN**: `refineExtremumVertex` is called with polarity `"peak"`
- **THEN**: every call sets `out.valid === true`, `out.refined === false`, `out.x === payload.xOrigin + payload.x[centerIndex]`, `out.y === payload.y[centerIndex]`, and `out.curvature === 0`

### Requirement: Zoom and Decimation Invariance of Interpolated Values
Because `interpolateSampleAtX` and `refineExtremumVertex` read exclusively from authoritative pre-decimation `SpectrumDataPayload` buffers, evaluating at the same physical `targetX` across arbitrary viewport zoom states or decimation settings MUST yield bit-identical (`Object.is`) results.

#### Scenario: Interpolated value is bit-identical regardless of decimation or viewport domain
- **GIVEN**: a `200_000`-sample `SpectrumDataPayload` and two different `ViewportTransform` instances (full-span zoomed out vs 1000x zoomed in)
- **WHEN**: `interpolateSampleAtX(payload, 1550.314159, outA)` and `interpolateSampleAtX(payload, 1550.314159, outB)` are evaluated alongside decimated buffers of the same payload
- **THEN**: `Object.is(outA.y, outB.y)`, `Object.is(outA.fraction, outB.fraction)`, `outA.leftIndex === outB.leftIndex`, and `outA.rightIndex === outB.rightIndex` all hold
