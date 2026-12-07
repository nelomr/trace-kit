# Capability: nearest-sample-lookup

> Changes: `crosshair-sync-bus` (initial, Roadmap Step 13 — authoritative pre-decimation $O(\log N)$ binary64 physical-X nearest-sample lookup with `NaN` gap-sentinel preservation and `projectAbsoluteX` in `@nmdevs/trace-kit-core`).

## Requirements

### Requirement: Pre-Decimation $O(\log N)$ Binary64 Physical-X Nearest-Sample Lookup
`@nmdevs/trace-kit-core` MUST export `createSampleReadout(): SampleReadout` and `resolveNearestSample(payload: SpectrumDataPayload, targetX: number, out: SampleReadout, options?: NearestSampleOptions): SampleReadout` along with the TypeScript types `SampleReadout` and `NearestSampleOptions`.

`resolveNearestSample` MUST resolve the nearest sample directly against the authoritative pre-decimation `payload.x` / `payload.y` typed arrays in binary64 physical X (`payload.xOrigin + payload.x[i]`) — NEVER against decimated renderer vertices — and MUST satisfy every contract rule:
1. **Binary64 physical-X arithmetic**: Every sample's physical X coordinate MUST be computed in IEEE 754 binary64 as `payload.xOrigin + (payload.x[i] as number)` (mirroring `resolveSampleWindow` in `packages/core/src/viewport/window.ts`), preserving full precision for large origins (e.g., `xOrigin = 1.9e14` Hz or `1550` nm with sub-picometer offsets).
2. **Logarithmic complexity**: Binary search over the effective index range `[startIndex, endIndex)` (default `[0, payload.sampleCount)`) MUST use overflow-safe midpoint arithmetic (`lo + Math.floor((hi - lo) / 2)`) and execute at most `Math.ceil(Math.log2(n + 1))` index probes (`n = endIndex - startIndex`).
3. **Zero heap allocations**: `resolveNearestSample` MUST write all fields into the caller-owned `out: SampleReadout` scratch object and return `out`, performing **zero** heap allocations per call.
4. **Empty / non-finite / out-of-range handling**:
   - When `payload.sampleCount === 0`, `startIndex >= endIndex`, or `!Number.isFinite(targetX)`, `resolveNearestSample` MUST write `{ found: false, sampleIndex: -1, x: Number.NaN, y: Number.NaN, dx: Number.NaN, isGap: false, inBounds: false }` into `out`.
   - When `targetX` lies strictly below the first sample's physical X (`xFirst`), it MUST clamp to `startIndex` with `found: true`, `inBounds: false`, and `dx = xFirst - targetX`.
   - When `targetX` lies strictly above the last sample's physical X (`xLast`), it MUST clamp to `endIndex - 1` with `found: true`, `inBounds: false`, and `dx = xLast - targetX`.
   - When `xFirst <= targetX <= xLast`, it MUST set `found: true`, `inBounds: true`, select the index minimizing `Math.abs((xOrigin + x[i]) - targetX)`, and set `dx = sampleX - targetX`.
5. **Deterministic tie-breaking**: When `targetX` is strictly equidistant between adjacent samples `i - 1` and `i` (`Math.abs(targetX - xLeft) === Math.abs(xRight - targetX)`), `resolveNearestSample` MUST select the lower index `i - 1`.

#### Scenario: Randomized fast-check property verification confirms exact closest sample, lower-index tie-breaking, and O(log N) probe bound
- **GIVEN**: `fast-check` generated non-decreasing `Float32Array` offset arrays (`n` from `1` to `4_096`) with arbitrary finite binary64 `xOrigin` values (including `1e9` and `1.9e14`), arbitrary finite/non-finite `Float32Array` Y arrays, and arbitrary finite query `targetX` values
- **WHEN**: `resolveNearestSample(payload, targetX, out)` is compared against an exhaustive $O(N)$ linear reference oracle in binary64
- **THEN**: for every generated case, `out.sampleIndex`, `out.x`, `out.y`, `out.dx`, `out.inBounds`, and `out.isGap` match the linear oracle bit-for-bit, ties always pick the lower index, and the binary search terminates in `<= Math.ceil(Math.log2(n + 1))` probes

#### Scenario: Exact midpoint tie selects the lower sample index deterministically
- **GIVEN**: a `SpectrumDataPayload` with `xOrigin = 1550`, `x = Float32Array.of(0, 2, 4)`, `y = Float32Array.of(-10, -20, -30)`
- **WHEN**: `resolveNearestSample(payload, 1551.0, out)` is called
- **THEN**: `out` equals `{ found: true, sampleIndex: 0, x: 1550, y: -10, dx: -1, isGap: false, inBounds: true }`

#### Scenario: Empty payload and non-finite targetX produce clean not-found readout
- **GIVEN**: a `SpectrumDataPayload` with `sampleCount = 0` and a populated payload queried with `targetX = Number.NaN`
- **WHEN**: `resolveNearestSample` is called for both cases
- **THEN**: both write `found: false, sampleIndex: -1, isGap: false, inBounds: false` and `Number.isNaN(out.x) && Number.isNaN(out.y) && Number.isNaN(out.dx)`

### Requirement: `NaN` Gap-Sentinel Preservation Without Cross-Gap Interpolation
`resolveNearestSample` MUST honor TraceKit's `gap-sentinel-semantics` capability:
- If the nearest sample at `sampleIndex` has `!Number.isFinite(payload.y[sampleIndex])` (e.g., `NaN`, `+Infinity`, `-Infinity`), `resolveNearestSample` MUST set `out.y = Number.NaN` and `out.isGap = true`, while preserving `out.found = true`, `out.sampleIndex`, `out.x`, `out.dx`, and `out.inBounds`.
- `resolveNearestSample` MUST NOT interpolate across a `NaN` gap sentinel and MUST NOT skip to a farther non-gap sample when the gap sentinel itself is the closest sample in physical X.

#### Scenario: Querying nearest to a NaN gap sentinel reports isGap true and y NaN without interpolating
- **GIVEN**: a `SpectrumDataPayload` with `xOrigin = 1500`, `x = Float32Array.of(0, 1, 2)`, and `y = Float32Array.of(-10, Number.NaN, -30)`
- **WHEN**: `resolveNearestSample(payload, 1501.1, out)` is called
- **THEN**: `out.found === true`, `out.sampleIndex === 1`, `out.x === 1501`, `Number.isNaN(out.y) === true`, `out.isGap === true`, and `out.inBounds === true`

### Requirement: Allocation-Free Multi-Trace `TraceCollection` Lookup Across Heterogeneous Grids
`@nmdevs/trace-kit-core` MUST export `createTraceSampleReadout(): TraceSampleReadout` and `resolveTraceCollectionReadout(collection: TraceCollection, targetX: number, out: TraceSampleReadout[]): number` along with the TypeScript type `TraceSampleReadout`.

For each `TraceEntry` in `collection.entries`:
1. `resolveTraceCollectionReadout` MUST run an independent binary64 physical-X nearest-sample search against that entry's own `entry.payload` (`entry.payload.xOrigin + entry.payload.x[i]`) — NEVER assuming identical `xOrigin`, sample count, or sampling grid across traces.
2. `resolveTraceCollectionReadout` MUST write results into `out[k]` (`traceId`, `yAxisId`, `found`, `sampleIndex`, `x`, `y`, `dx`, `isGap`, `inBounds`) and return `collection.entries.length`.
3. `resolveTraceCollectionReadout` MUST lazily grow `out` ONLY when `out.length < collection.entries.length` by calling `createTraceSampleReadout()` (avoiding inline object literals inside loops to satisfy ESLint hot-path rules); in steady state (`out.length >= collection.entries.length`), repeated invocations MUST perform **zero heap allocations**.

#### Scenario: Heterogeneous multi-trace collection resolves each trace on its own xOrigin and sampling grid with zero steady-state allocations
- **GIVEN**: a `TraceCollection` containing Trace A (`id: "tx"`, `yAxisId: "dbm"`, `xOrigin: 1550`, `1_000` samples spaced `0.01 nm`) and Trace B (`id: "phase"`, `yAxisId: "rad"`, `xOrigin: 1545`, `500` samples spaced `0.02 nm`, containing a `NaN` gap at `1555.0`), plus a pre-warmed `out: TraceSampleReadout[]` array of length `2`
- **WHEN**: `resolveTraceCollectionReadout(collection, 1555.0, out)` is called
- **THEN**: it returns `2`, `out[0]` resolves Trace A's sample at `1555.0` (`traceId: "tx"`, `yAxisId: "dbm"`, `isGap: false`), `out[1]` resolves Trace B's gapped sample at `1555.0` (`traceId: "phase"`, `yAxisId: "rad"`, `isGap: true`, `Number.isNaN(out[1].y) === true`), and `out[0]`/`out[1]` retain their exact preallocated object references

### Requirement: Absolute Physical-X Projection Helper (`projectAbsoluteX`)
`@nmdevs/trace-kit-core` MUST export `projectAbsoluteX(transform: ViewportTransform, xAbs: number): number` from `packages/core/src/viewport/transform.ts` (re-exported via `packages/core/src/index.ts`).

`projectAbsoluteX(transform, xAbs)` MUST compute `transform.plotLeft + (xAbs - transform.xDomainMin) * transform.xScale` directly in binary64 physical X so synced crosshairs align identically across charts with differing `payload.xOrigin` values and multi-trace `TraceCollection` charts whose `transform.xOrigin === 0`.

#### Scenario: projectAbsoluteX aligns identical physical X across two charts with different xOrigin values
- **GIVEN**: `transformA` (`xDomainMin: 1550, xDomainMax: 1560, xOrigin: 1550, plotLeft: 60, plotWidth: 500`) and `transformB` (`xDomainMin: 1550, xDomainMax: 1560, xOrigin: 0, plotLeft: 60, plotWidth: 500`)
- **WHEN**: `projectAbsoluteX(transformA, 1555.0)` and `projectAbsoluteX(transformB, 1555.0)` are evaluated
- **THEN**: both return `310` (`60 + 5 * 50`), matching `projectX(transformA, 5.0)` identically
