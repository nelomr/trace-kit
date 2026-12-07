# Capability: peak-detection

> Changes: `analytical-measurement-markers` (initial, Roadmap Step 13.5 — single-pass $O(N)$ streaming monotonic-stack peak and valley prominence detection with exact SciPy parity, `NaN` gap segment splitting, in-place iterative heapsort distance suppression, optional vertex refinement, and bounded capacity overflow safety in `@nmdevs/trace-kit-core`).

## Requirements

### Requirement: Single-Pass $O(N)$ Streaming Monotonic-Stack Topographic Prominence (Peaks & Valleys)
`@nmdevs/trace-kit-core` MUST export `createPeakDetectionScratch(maxCandidates?: number): PeakDetectionScratch`, `createPeakDetectionResult(maxPeaks?: number): PeakDetectionResult`, and `detectPeaks(payload: SpectrumDataPayload, scratch: PeakDetectionScratch, out: PeakDetectionResult, options?: PeakDetectionOptions): PeakDetectionResult` operating strictly on caller-owned typed-array scratch buffers and preallocated output slots (`0` heap allocations during `detectPeaks`).

1. **Polarity symmetry**: `options.polarity` (`"peak"` default, or `"valley"`) MUST use a scalar sign multiplier `sign = polarity === "valley" ? -1 : 1` over `val = sign * y[i]` with zero negated copy arrays, so both emission peaks and optical transmission notches run through the exact same single-pass $O(N)$ algorithm.
2. **Interior plateau detection**: Within every maximal finite contiguous segment `[segStart, segEnd)` of `[startIndex, endIndex)`, an interior flat plateau `[pLeft, pRight]` (`pLeft > segStart && pRight < segEnd - 1`) with `sign * y[pLeft - 1] < val` and `sign * y[pRight + 1] < val` MUST be detected with canonical `sampleIndex = Math.floor((pLeft + pRight) / 2)`.
3. **Exact SciPy `peak_prominences` parity**: The streaming monotonic decreasing stack MUST use the strict `<` pop rule with equal-height `leftMin` inheritance (so equal-height neighboring peaks search past each other to the nearest **strictly taller** peak on each side, or segment boundary), computing exact topographic prominence $P = \text{val} - \max(\text{leftMin}, \text{rightMin})$, exact `leftBaseIndex`, exact `rightBaseIndex`, and physical `baseLevelY = sign * Math.max(leftMin, rightMin)`.
4. **Streaming noise rejection**: Each popped or flushed extremum MUST be tested immediately against `minProminence` (default `0`), `minValue` (default `-Infinity`), and `maxValue` (default `+Infinity`), discarding sub-threshold ripples immediately without consuming filtered candidate capacity.
5. **Zero transcendental `Math.*` inside loops**: Every loop inside `peaks.ts` MUST use pure IEEE 754 arithmetic (`+`, `-`, `*`, `/`, `Math.abs`, `Math.floor`, `Math.min`, `Math.max`).

#### Scenario: $O(N)$ streaming prominence matches an independent $O(N^2)$ textbook SciPy oracle across random traces
- **GIVEN**: a `fast-check` property suite generating random finite arrays, flat plateaus, equal-height adjacent peaks, and arrays with interior `NaN` gaps for both `"peak"` and `"valley"` polarities
- **WHEN**: `detectPeaks` runs on each generated `SpectrumDataPayload` and its `(sampleIndex, prominence, baseLevelY)` tuples are compared against an independent $O(N^2)$ textbook SciPy-definition reference oracle
- **THEN**: `detectPeaks` matches the oracle on `100%` of generated cases (exact `sampleIndex` match and `prominence` / `baseLevelY` within `1e-5` Float32 precision)

#### Scenario: Transmission notches (`polarity: "valley"`) report positive prominence and correct passband `baseLevelY`
- **GIVEN**: a `SpectrumDataPayload` in `dBm` with a `0 dBm` passband and two transmission notches dropping to `-20 dBm` and `-12 dBm` separated by a `-2 dBm` saddle
- **WHEN**: `detectPeaks(payload, scratch, out, { polarity: "valley", minProminence: 5 })` is called
- **THEN**: `out.count === 2`, `out.polarity === "valley"`, the `-20 dBm` notch reports `prominence` near `20` and `baseLevelY` near `0`, and the `-12 dBm` notch reports `prominence` near `10` and `baseLevelY` near `-2`

#### Scenario: Flat plateau extremum reports midpoint `sampleIndex`
- **GIVEN**: a `SpectrumDataPayload` with `y = [0, 10, 10, 10, 10, 0]` (`pLeft = 1`, `pRight = 4`)
- **WHEN**: `detectPeaks(payload, scratch, out, { polarity: "peak" })` is called
- **THEN**: `out.count === 1` and `out.peaks[0].sampleIndex === 2` (`Math.floor((1 + 4) / 2)`)

### Requirement: `NaN` Gap Segment Splitting Without Cross-Gap Leakage
Any sample with `!Number.isFinite(y[i])` MUST immediately close and flush the active monotonic stack segment and begin a fresh independent segment after the gap:
1. Prominence base indices (`leftBaseIndex`, `rightBaseIndex`) MUST lie strictly within the same finite segment as the peak/valley.
2. Samples adjacent to a `NaN` gap act as finite-segment boundaries and MUST NOT be falsely emitted as interior local extrema.

#### Scenario: `NaN` gap splits finite segments cleanly and never bridges prominence across the gap
- **GIVEN**: a `SpectrumDataPayload` containing a peak on `[0..20]` (`y = -10` on `-40` floor), a `NaN` gap at `[21..25]`, and a taller peak on `[26..50]` (`y = 0` on `-30` floor)
- **WHEN**: `detectPeaks(payload, scratch, out, { polarity: "peak", minProminence: 10 })` is called
- **THEN**: `out.count === 2`, the first peak's `leftBaseIndex` and `rightBaseIndex` lie within `[0, 20]`, the second peak's `leftBaseIndex` and `rightBaseIndex` lie within `[26, 50]`, and no sample at index `20` or `26` is falsely reported as an interior peak

### Requirement: Minimum-Distance Suppression via In-Place Heapsort and Optional Vertex Refinement
1. When `minDistanceX > 0` (binary64 physical X distance) or `minDistanceSamples > 0`, `detectPeaks` MUST rank filtered candidates by descending `sign * y` (breaking ties by descending `prominence`, then ascending `sampleIndex`) using an **in-place iterative heapsort** over preallocated scratch index buffers (zero recursion, zero closures, zero allocations) and greedily suppress lower-ranked candidates within `minDistanceX` or `minDistanceSamples` of any accepted candidate.
2. Accepted peaks MUST be emitted into `out.peaks[0 .. out.count - 1]` sorted in ascending `sampleIndex` (ascending physical X) order, with `out.sourceRevision = payload.revision`.
3. When `options.refineVertices !== false` (default `true`), `detectPeaks` MUST populate `refinedX`, `refinedY`, and `refined` on each accepted `DetectedPeak` via `refineExtremumVertex`; when `refineVertices === false`, `refinedX = x`, `refinedY = y`, and `refined = false`.

#### Scenario: `minDistanceX` retains the taller peak and suppresses closer weaker shoulders in ascending X order
- **GIVEN**: a payload with a `-5 dBm` peak at `1550.00 nm`, a `-12 dBm` side-lobe at `1550.08 nm`, and a `-6 dBm` peak at `1550.50 nm`
- **WHEN**: `detectPeaks(payload, scratch, out, { polarity: "peak", minDistanceX: 0.2, minProminence: 2 })` is called
- **THEN**: `out.count === 2`, the side-lobe at `1550.08 nm` is suppressed, and `out.peaks[0].x < out.peaks[1].x` corresponding to `1550.00 nm` and `1550.50 nm`

#### Scenario: `options.startIndex` / `options.endIndex` composes with `resolveSampleWindow` for brushed-range peak detection
- **GIVEN**: a 10,000-sample comb payload with 10 peaks across `[1550, 1560]` and a `SampleSpan` from `resolveSampleWindow(payload, 1552.0, 1555.0, span)`
- **WHEN**: `detectPeaks(payload, scratch, out, { startIndex: span.start, endIndex: span.end, minProminence: 5 })` is called
- **THEN**: every returned peak has `span.start <= peak.sampleIndex < span.end` and physical X strictly inside `[1552.0, 1555.0]`

### Requirement: Bounded Scratch & Output Capacity Overflow Safety
`createPeakDetectionScratch(maxCandidates = 4096)` and `createPeakDetectionResult(maxPeaks = 256)` MUST validate positive integer capacities (throwing `RangeError` on invalid capacity). During `detectPeaks`, if candidate count exceeds scratch capacity or accepted peaks exceed `Math.min(out.capacity, options?.maxPeaks ?? out.capacity)`:
1. `detectPeaks` MUST NOT throw and MUST NOT allocate replacement buffers.
2. `detectPeaks` MUST set `out.truncated = true` and populate `out.count <= out.capacity` deterministically.

#### Scenario: Overflowing output capacity sets `truncated: true` without throwing or allocating
- **GIVEN**: a periodic comb payload with `20` distinct prominent peaks and a small `out = createPeakDetectionResult(5)`
- **WHEN**: `detectPeaks(payload, scratch, out, { minProminence: 1 })` is called
- **THEN**: `detectPeaks` completes without throwing, `out.count === 5`, `out.capacity === 5`, `out.truncated === true`, and `out.peaks[0..4]` are sorted in ascending X order
