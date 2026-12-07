# Capability: allocation-free-hot-path

> Change: `core-decimation-math`. New capability. Later changes inherit this capability rather
> than restating it.
>
> **Not applied here**: `core-transport-contract/design.md`'s numbered "Required Changes to
> `SpectrumDataPayload`" item 7 asks this capability to be weakened to "`O(1)` per round trip
> instead of zero" for the transport path. Claim **C1b** refutes the premise (zero GC events
> across 3,600 transfer round trips and across a 64x range of payload size), and the design
> document's own narrative text already agrees the gate "stays strict" / "keeps zero". This spec
> therefore states the gate at **zero**, unchanged, and the contradiction between the design's
> narrative and its own numbered list item 7 is recorded here and in `spectrum-data-payload`'s
> spec rather than silently resolved by transcription.

## Requirements

### Requirement: Banned Constructs in Every Hot Path
Every hot path in the workspace (numeric decimation loops, and — unweakened — the transport
round trip) MUST NOT use any of the following inside the loop body:

- object literals and array literals
- tuple returns
- `for...of` over typed arrays
- spread, rest parameters, `arguments`
- `.map`, `.filter`, `.slice`, and `.subarray`
- per-call closures
- template strings
- `Error` objects constructed on the hot path
- generators and `async`

Validation of inputs against this contract happens at the function boundary, before the loop;
the loop body itself does not throw.

#### Scenario: A source-level check rejects a banned construct inside a hot path
- **GIVEN**: a fixture hot-path function containing `arr.subarray(0, n)` inside its loop body
- **WHEN**: a repository lint rule or grep-based CI check scans
  `packages/core/src/decimation/**` and `packages/core/src/transport/**` for the banned
  constructs
- **THEN**: the check fails and names the fixture file and the offending construct

#### Scenario: The real implementation passes the same check
- **GIVEN**: the committed `minMaxEnvelope` and `lttb` implementations
- **WHEN**: the same check runs over `packages/core/src/decimation/**`
- **THEN**: the check reports no violation

### Requirement: Zero-Allocation Gate Stays at Zero for the Transport Round Trip
The transport round trip's zero-allocation gate MUST remain **zero** GC events per round trip
(never relaxed to an `O(1)`-per-round-trip budget), asserted by `PerformanceObserver`
`entryTypes: ['gc']` over N round trips under `--expose-gc`, with an allocating control variant
in the same test proving the gate is live. The gate MUST apply to the synchronous in-thread port
delivered by this change (`createSyncDecimationPort`) as well as to the transfer-mode probe.

#### Scenario: The transfer-mode probe reports zero scavenges at every payload size
- **GIVEN**: the committed `transfer-roundtrip-probe.mjs` re-run at `deltaSamples` values of
  `4_096`, `16_384`, `65_536`, and `262_144`
- **WHEN**: each run measures GC events over its iterations under `--expose-gc`
- **THEN**: every run reports `0` GC events
- **AND**: this is recorded as the zero-allocation gate holding at each size independently, and
  is **not** recorded as evidence of invariance across payload size — four measurements of a
  quantity pinned at `0` cannot distinguish constant allocation from allocation that scales with
  `deltaSamples`; invariance is asserted separately against the deterministic work count below

#### Scenario: The synchronous port's round trip reports zero GC events
- **GIVEN**: `createSyncDecimationPort` driven through 10,000 `acquire`/`submit`/`poll`/`release`
  cycles under `--expose-gc`, after a warm-up phase
- **WHEN**: a `PerformanceObserver({ entryTypes: ['gc'] })` counts events during the measured
  window only
- **THEN**: the observed count is exactly `0`

#### Scenario: An allocating control variant proves the gate is live
- **GIVEN**: a deliberately allocating variant of the same round-trip logic in the same test run
  (for example, one that constructs a settlement object per call instead of reusing the
  caller-owned `SettlementSink`)
- **WHEN**: the same instrumentation measures it
- **THEN**: the observed GC event count is greater than `0`

### Requirement: View Re-Mint Count Is a Separate, Compatible Deterministic Assertion
The number of typed-array view objects re-created per settlement in transfer mode — an
unavoidable consequence of claim **C1**, since a transferred buffer returns as a new
`ArrayBuffer` object — MUST be asserted as a constant, deterministic work count. That assertion
MUST NOT be conflated with, or used to relax, the zero-GC-event gate above: the two are
independent measurements of different properties and both MUST hold simultaneously.

This work count is also the sole carrier of the **invariance-to-payload-size** claim (claim
**C1b**). Invariance MUST be asserted as exact equality of the per-settlement
view-construction count between `deltaSamples = 4_096` and `deltaSamples = 262_144`, **with no
tolerance applied**, in the identical terms used by requirement **P5** of the
`ownership-prototype-gate` capability. Invariance MUST NOT be asserted from, or inferred from,
agreement between scavenge counts: a scavenge count is a thresholded proxy saturated at `0` and
is structurally incapable of distinguishing constant allocation from allocation proportional to
`deltaSamples`.

#### Scenario: View re-mint count is constant while GC-event count stays zero
- **GIVEN**: a transfer-mode run of 3,600 round trips after warm-up
- **WHEN**: both the per-settlement view-construction count and the scavenge-event count are
  measured in the same run
- **THEN**: view-construction count is exactly `3` per settlement (X, Y, out — the run requests
  `DecimationKind.MinMaxEnvelope`, which emits no index buffer, so `viewIndices` never travels)
  and does not grow across the run, and scavenge-event count is `0`
- **AND**: an `DecimationKind.Lttb` segment in the same run reports exactly `4`, so the `3` above
  is read from a counter that tracks the transfer list actually built rather than a fixed
  constant

#### Scenario: The work count is exactly equal across a 64x payload range
- **GIVEN**: two transfer-mode runs of 3,600 round trips after warm-up, one at
  `deltaSamples = 4_096` and one at `deltaSamples = 262_144`
- **WHEN**: their per-settlement view-construction counts are compared
- **THEN**: the two counts are exactly equal with no tolerance applied, and the assertion fails
  on any difference including a difference of `1`

#### Scenario: A work count proportional to payload size fails while scavenges stay zero
- **GIVEN**: a fixture transfer-mode run in which per-settlement view construction is made
  proportional to `deltaSamples`, with both payload sizes still reporting `0` scavenge events
- **WHEN**: the invariance assertion is evaluated
- **THEN**: it fails on the view-construction comparison, and the two `0` scavenge counts neither
  waive nor soften that failure

#### Scenario: A rising view re-mint count does not relax the GC gate
- **GIVEN**: a fixture run in which view re-minting is deliberately made non-constant
- **WHEN**: the gate is evaluated
- **THEN**: the re-mint assertion fails on its own terms, and the zero-GC-event assertion is
  evaluated independently rather than being waived

### Requirement: `--trace-deopt` Freedom Across Hot Paths
Every function inside a hot path MUST maintain strict argument monomorphism, verified by a
`--trace-deopt` run reporting no deoptimization of the named functions.

#### Scenario: A trace-deopt run reports no deopt for the decimation hot paths
- **GIVEN**: a benchmark script invoking `minMaxEnvelope` and `lttb` repeatedly with
  monomorphic arguments
- **WHEN**: `node --trace-deopt` runs the script
- **THEN**: no deoptimization entry names either function

---

### Requirement: The Banned-Construct Scope Extends to the Renderer's Trace-Path Module
The banned-construct check (object/array literals, tuple returns, `for...of` over typed arrays,
spread/rest/`arguments`, `.map`/`.filter`/`.slice`/`.subarray`, per-call closures, template
strings, hot-path `Error` construction, generators, and `async`) MUST additionally scope over
`packages/renderers/src/path/**`. It MUST NOT scope over the rest of `packages/renderers/src/**`
(axis label formatting and other cold-path style/layout code MAY construct strings and objects
freely).

#### Scenario: A source-level check rejects a banned construct in the trace-path module
- **GIVEN**: a fixture variant of `packages/renderers/src/path/build-trace-path.ts` containing an
  array literal inside its loop body
- **WHEN**: the repository's hot-path ESLint rule block scans `packages/renderers/src/path/**`
- **THEN**: the check fails and names the fixture file and the offending construct

#### Scenario: The committed trace-path implementation passes the check
- **GIVEN**: the committed `buildTracePath` implementation
- **WHEN**: the same check runs over `packages/renderers/src/path/**`
- **THEN**: the check reports no violation

#### Scenario: Axis label formatting outside the trace-path module is exempt
- **GIVEN**: `packages/renderers/src/canvas2d/axes.ts`, which formats tick labels into strings
- **WHEN**: the hot-path ESLint rule block runs across the workspace
- **THEN**: it does not scope over `packages/renderers/src/canvas2d/**`, and a string-building
  call in that file produces no violation

### Requirement: Exactly One `Path2D` Per Frame Is Permitted; Per-Point Allocation Is Not
The zero-allocation rule for the renderer's hot path is stated per point, not per frame:
`render()` constructing exactly one `Path2D` instance per call is explicitly permitted and MUST
NOT be flagged as a violation of the allocation-free-hot-path capability. Allocation occurring
inside the loop body that populates that `Path2D` via `moveTo`/`lineTo` calls remains banned
without exception.

#### Scenario: One Path2D per render call is not a violation
- **GIVEN**: the committed `Canvas2DRenderer.render()` implementation constructing exactly one
  `new Path2D()` per call, outside the per-point loop
- **WHEN**: the zero-allocation GC-event gate measures a run of multiple `render()` calls with a
  fixed decimated point count
- **THEN**: the per-frame `Path2D` construction does not, by itself, cause the gate to report a
  non-zero GC event count attributable to the point loop; the loop-scoped ESLint check (above)
  passes independently of this per-frame allocation

#### Scenario: An allocation inside the per-point loop is still banned
- **GIVEN**: a fixture variant of `buildTracePath` that constructs a new `Path2D` or object
  literal once per point inside the loop, rather than once per frame outside it
- **WHEN**: the hot-path ESLint check scans `packages/renderers/src/path/**`
- **THEN**: the check fails and names the offending construct, distinguishing this from the
  permitted once-per-frame construction above

### Requirement: The Zero-GC Guarantee Binds Decimation Selection Resolution, Not a New Walk Mode
The zero-GC allocation gate MUST cover `minMaxEnvelopeIndices` and `resolveDecimationParameter`
under `packages/core/src/decimation/**`, in addition to the existing `lttb` and `minMaxEnvelope`
coverage. `packages/renderers/src/path/build-trace-path.ts` MUST NOT be modified to add a
value-based, envelope-specific, or algorithm-conditional walk branch; the guarantee over that file
established by `canvas2d-trace-rendering` extends unchanged, over the identical committed function.

#### Scenario: minMaxEnvelopeIndices and resolveDecimationParameter pass the zero-GC gate
- **GIVEN**: `minMaxEnvelopeIndices` and `resolveDecimationParameter`, each driven over a warmed-up
  run under `--expose-gc`
- **WHEN**: a `PerformanceObserver({ entryTypes: ["gc"] })` measures each run
- **THEN**: zero GC events are reported for both

#### Scenario: build-trace-path.ts carries no new branch for the selected algorithm
- **GIVEN**: `packages/renderers/src/path/build-trace-path.ts` as committed under
  `canvas2d-trace-rendering`
- **WHEN**: the file is inspected after `selectable-decimation` lands
- **THEN**: it contains no conditional branch on `DecimationAlgorithm` and no second scratch-buffer
  type; both algorithms are consumed through the one existing `(Int32Array indices, count)` shape

### Requirement: Hot-Path Allocation Bans Extend to Streaming and Worker Transport Hot Paths
The repository's hot-path allocation ban rules (forbidding object/array literals, tuple returns,
`for...of` over typed arrays, spread/rest/`arguments`, `.map`/`.filter`/`.slice`/`.subarray`,
per-call closures, template strings, hot-path `Error` construction, generators, and `async` inside
hot loops) MUST extend across the Change 8 hot paths:
- `eslint.config.js`'s strict hot-path rule block MUST cover
  `packages/core/src/transport/streaming-contract.ts` and
  `packages/core/src/transport/materialize.ts`.
- `packages/core/test/transport/hot-path-gate.test.ts` MUST additionally scan the steady-state hot
  methods of `worker-port.ts` (`submit`, `poll`) and `sab-channel.ts` (`enqueueSabJob`,
  `drainSabResponses`, `drainSabRequests`) for banned constructs and assert zero `Atomics.wait`
  references in host-side modules.

#### Scenario: ESLint and hot-path gate reject banned constructs in streaming and transport hot paths
- **GIVEN**: a fixture matching the ESLint hot-path scope (`streaming-contract.ts` /
  `materialize.ts`) containing `.subarray(...)` or an object literal inside a loop, and a fixture
  for the transport hot-method gate containing a banned construct inside `submit` or `drainSabResponses`
- **WHEN**: ESLint and `packages/core/test/transport/hot-path-gate.test.ts` run
- **THEN**: both gates fail on their respective fixtures while the committed `streaming-contract.ts`,
  `materialize.ts`, `worker-port.ts`, and `sab-channel.ts` pass with zero violations

### Requirement: Zero-GC Gate Covers Streaming Kernels and `Shared`-Backing Worker Round Trips
Under `--expose-gc --no-concurrent-recompilation`, a `PerformanceObserver({ entryTypes: ['gc'] })`
gate — paired in the same test run with a deliberately allocating control variant that records
`> 0` GC events — MUST observe exactly `0` GC events across warmed-up steady-state runs of:
1. `ingestBatch` (`1_000` batches of `256` samples into `RawSampleRing` + `BucketAccumulator`).
2. `rebuildDomain` and Tier-1 `applyDomainChange` (`1_000` invocations into preallocated arrays).
3. `materializeBucketsToPayload` (`1_000` materializations into a preallocated `Retained`
   `SpectrumDataPayload`).
4. `createWorkerDecimationPort` operating in `BufferBacking.Shared` mode over real Node
   `worker_threads` (`1_000` round trips), together with an exact view re-mint count of `0`.

#### Scenario: Streaming kernels and Shared worker round trips record zero GC events against a live control
- **GIVEN**: warmed-up runs of `ingestBatch`, `rebuildDomain`, `materializeBucketsToPayload`, and
  `Shared`-backing `createWorkerDecimationPort` under `--expose-gc --no-concurrent-recompilation`,
  plus an allocating control in the same test run
- **WHEN**: `PerformanceObserver({ entryTypes: ['gc'] })` counts GC events over each measured window
- **THEN**: every one of the four real paths records exactly `0` GC events, the `Shared` worker
  path records exactly `0` view re-mints, and the allocating control records `> 0` GC events

### Requirement: Payload-Size View Re-Mint Invariance Applies to Worker `Transfer`-Mode Round Trips
For `createWorkerDecimationPort` operating in `BufferBacking.Transfer` mode over real worker
threads, the deterministic per-settlement view re-mint count MUST equal:
- exactly `3` for `DecimationKind.MinMaxEnvelope` (`x`, `y`, `out`),
- exactly `3` for `DecimationKind.MinMaxEnvelopeIndices` (`x`, `y`, `indices`),
- exactly `4` for `DecimationKind.Lttb` (`x`, `y`, `out`, `indices`).

Per-settlement view re-mint counts MUST be strictly equal (zero tolerance) between
`deltaSamples = 4_096` and `deltaSamples = 262_144` (64x payload range, P5 invariance).

#### Scenario: Worker Transfer round trips preserve exact 3-or-4 view re-mints across a 64x payload range
- **GIVEN**: `createWorkerDecimationPort` in `BufferBacking.Transfer` mode over real Node
  `worker_threads` driven at `deltaSamples = 4_096` and `deltaSamples = 262_144`
- **WHEN**: per-settlement view re-mint counts are measured for `MinMaxEnvelope`,
  `MinMaxEnvelopeIndices`, and `Lttb` at both payload sizes
- **THEN**: the counts are exactly `3`, `3`, and `4` at `4_096` and exactly `3`, `3`, and `4` at
  `262_144`, matching with zero tolerance

### Requirement: Hot-Path Allocation Bans Extend to Pure Viewport Interaction Math and Windowed Invalidation
`eslint.config.js`'s strict hot-path `no-restricted-syntax` block for `@nmdevs/trace-kit-core` MUST additionally cover:
- `packages/core/src/viewport/interaction.ts`
- `packages/core/src/transport/window-invalidation.ts`

Forbidding inside loops all object/array literals, template literals, `new`, per-call closures, spread elements, allocating typed-array/array methods (`.map`/`.filter`/`.slice`/`.subarray` etc.), and transcendental `Math.*` calls inside loops, as well as module-wide `for...of`, rest parameters, `arguments`, generators, and `async`/`await`.

In addition, steady-state `pointermove` and `wheel` hot paths inside `packages/renderers/src/controller/` MUST preallocate working domain records (`#scratchDomain`), gesture snapshots, 2-slot scalar pointer state, and bound event handler fields at construction time so zero objects, arrays, `Map`/`Set` entries, or closures are allocated per pointer or wheel event.

#### Scenario: ESLint hot-path block rejects a banned construct in viewport interaction math
- **GIVEN**: an inline fixture source linted against the `packages/core/src/viewport/interaction.ts` or `packages/core/src/transport/window-invalidation.ts` rule block containing an object literal or `.subarray(...)` inside a loop, or a `for...of` statement
- **WHEN**: ESLint evaluates the fixture and the committed modules
- **THEN**: ESLint fails on the fixture naming the offending construct, and reports zero violations on the committed `packages/core/src/viewport/interaction.ts` and `packages/core/src/transport/window-invalidation.ts`

### Requirement: Zero-GC Gate Covers Viewport Interaction Math and Steady-State Invalidation Cycles
Under `--expose-gc --no-concurrent-recompilation`, a `PerformanceObserver({ entryTypes: ["gc"] })` gate — paired in the same test run with a deliberately allocating control variant that records `> 0` GC events — MUST observe exactly `0` GC events across warmed-up steady-state runs of:
1. `computeZoomDomain` (both `Y_SCALE_KIND_LINEAR` and `Y_SCALE_KIND_LOG`), `computePanDomain`, `computeBoxZoomDomain`, and `clampViewportDomain` driven across `100_000` invocations writing into a caller-owned `MutableViewportDomain`.
2. `createStreamingInvalidationAdapter` driven across `1_000` `"gesture"` (`projectTier3` + `materializeTier3ToPayload`) and `"settled"` (`applyDomainChange` + `materializeBucketsToPayload`) cycles.
3. `createWindowDecimationAdapter` backed by `createSyncDecimationPort` driven across `1_000` windowed `request`/`poll` cycles.

#### Scenario: 100k viewport interaction math ticks and 1k invalidation cycles record zero GC events against a live control
- **GIVEN**: warmed-up steady-state runs of `computeZoomDomain`, `computePanDomain`, `computeBoxZoomDomain`, `createStreamingInvalidationAdapter`, and `createWindowDecimationAdapter` under `--expose-gc --no-concurrent-recompilation`, plus an allocating control variant in the same test run (e.g. allocating a fresh `{ xMin, xMax, yMin, yMax }` object per iteration)
- **WHEN**: `PerformanceObserver({ entryTypes: ["gc"] })` measures GC events during each measured window only
- **THEN**: every real hot-path run records exactly `0` GC events, and the allocating control records `> 0` GC events proving the gate is live

### Requirement: Hot-Path Allocation Bans Extend to Core Sync Bus and Nearest-Sample Lookup Modules
`eslint.config.js`'s strict hot-path `no-restricted-syntax` block for `@nmdevs/trace-kit-core` MUST continue covering:
- `packages/core/src/sync/sync-bus.ts` (including the additive `publishRange` and `clearRange` hot paths)
- `packages/core/src/sync/nearest-sample.ts`

Forbidding inside loops all object/array literals, template literals, `new`, per-call closures, spread elements, allocating typed-array/array methods (`.map`/`.filter`/`.slice`/`.subarray`), and transcendental `Math.*` calls inside loops, as well as module-wide `for...of`, rest parameters, `arguments`, generators, and `async`/`await`.

In addition, steady-state `pointermove` and bus-dispatch handlers inside `packages/renderers/src/controller/crosshair-controller.ts`, `packages/renderers/src/controller/crosshair-overlay.ts`, `packages/renderers/src/controller/range-selection-controller.ts`, and `packages/renderers/src/controller/range-selection-overlay.ts` MUST reuse preallocated scratch slots (`#scratchDomain`, `#rangeEvent`, single scalar pointer slot, cached rect scalars, and bound event handler references created at construction time) so zero per-event scratch objects, arrays, `Map`/`Set` entries, or closures are allocated during pointer sweeps or brushing drags.

#### Scenario: ESLint hot-path block rejects banned constructs in range-extended sync-bus while committed modules pass cleanly
- **GIVEN**: an inline fixture linted against the `packages/core/src/sync/sync-bus.ts` rule block containing an object literal or `.slice(...)` inside a loop, or a `for...of` statement inside `publishRange`
- **WHEN**: ESLint evaluates both the fixture and the committed `packages/core/src/sync/sync-bus.ts` and `packages/core/src/sync/nearest-sample.ts`
- **THEN**: ESLint fails on the fixture naming the offending construct and reports `0` violations on both committed modules

### Requirement: Zero-GC Gate Covers `CrosshairSyncBus` Dispatch and Pre-Decimation Nearest-Sample Lookup
Under `--expose-gc --no-concurrent-recompilation`, a `PerformanceObserver({ entryTypes: ["gc"] })` gate (never `performance.memory`) — paired in the same test run with a deliberately allocating control variant that records `> 0` GC events — MUST observe exactly `0` GC events across warmed-up steady-state runs of:
1. `bus.publishCrosshair(sourceId, x, y, true)` dispatched to `4` active subscribers across `10_000` iterations.
2. `bus.publishRange(sourceId, xMin, xMax, yMin, yMax, true, "brushing")` dispatched to `4` active range subscribers across `10_000` iterations.
3. `resolveNearestSample(payload, targetX, out)` over a `100_000`-sample `SpectrumDataPayload` writing into a preallocated `SampleReadout` across `10_000` iterations.
4. `resolveTraceCollectionReadout(collection, targetX, out)` over a `4`-trace `TraceCollection` writing into a pre-warmed `TraceSampleReadout[]` across `10_000` iterations.

#### Scenario: 10k crosshair and range bus broadcasts plus nearest-sample lookups record zero GC events against a live allocating control
- **GIVEN**: warmed-up steady-state runs of `bus.publishCrosshair`, `bus.publishRange`, `resolveNearestSample`, and `resolveTraceCollectionReadout` (`10_000` iterations each) in `packages/core/test/sync/sync-allocation-gate.test.ts` under `--expose-gc --no-concurrent-recompilation`, plus an allocating control in the same test run (constructing a fresh `{ active, phase, sourceId, xMin, xMax, yMin, yMax }` object per iteration)
- **WHEN**: `PerformanceObserver({ entryTypes: ["gc"] })` counts GC events over each measured window only
- **THEN**: all four real hot paths record exactly `0` GC events, and the allocating control records `> 0` GC events proving the gate is live

### Requirement: Hot-Path Allocation and Transcendental-in-Loop Bans Extend to Core Analysis Modules
`eslint.config.js`'s strict hot-path `no-restricted-syntax` block for `@nmdevs/trace-kit-core` MUST additionally cover:
- `packages/core/src/analysis/**/*.ts` (`units.ts`, `interpolation.ts`, `markers.ts`, `delta.ts`, `peaks.ts`, `optical.ts`, `index.ts`)

Forbidding inside loops (`ForStatement`, `WhileStatement`, `DoWhileStatement`) all object/array literals, template literals, `new`, per-call closures, spread elements, allocating typed-array/array methods (`.map`/`.filter`/`.slice`/`.subarray`/etc.), and transcendental `Math.*` calls (`sin`/`cos`/`exp`/`log`/`log10`/`pow`/etc.), as well as module-wide `for...of`, rest parameters, `arguments`, generators, and `async`/`await`. Any scalar `Math.log10` or `10 ** x` (e.g. in `computeMarkerDelta` or FWHM threshold setup) and `Math.sqrt` (in `extractOpticalFsr`) MUST execute strictly outside loops.

In addition, steady-state `pointermove` dragging and layout-reposition paths inside `packages/renderers/src/controller/measurement-marker-overlay.ts` and `packages/renderers/src/controller/measurement-marker-controller.ts` MUST reuse preallocated scratch records (`EvaluatedMarker`, `MarkerDeltaResult`, `OpticalFwhmResult`, `PeakDetectionScratch`, pooled DOM nodes, and bound event handlers created at construction time) so zero per-event objects, closures, or DOM nodes are allocated during dragging, panning, or zooming.

#### Scenario: ESLint hot-path block rejects banned constructs and transcendental-in-loop calls in `packages/core/src/analysis/**`
- **GIVEN**: inline fixture sources linted against the `packages/core/src/analysis/**/*.ts` ESLint rule block containing (a) an object literal inside a `for` loop, (b) `.slice(...)` inside a `while` loop, (c) `Math.log10(...)` inside a `for` loop, and (d) a `for...of` statement
- **WHEN**: ESLint evaluates each fixture and all `7` committed modules under `packages/core/src/analysis/**/*.ts`
- **THEN**: ESLint fails on every negative fixture naming the offending construct, and reports `0` violations across all committed `packages/core/src/analysis/**/*.ts` files

### Requirement: Zero-GC Gate Covers All Five Analytical Measurement Modules
Under `--expose-gc --no-concurrent-recompilation`, a `PerformanceObserver({ entryTypes: ["gc"] })` gate (never `performance.memory`) — paired in the same test run with a deliberately allocating control variant that records `> 0` GC events — MUST observe exactly `0` GC events across warmed-up steady-state runs of all five analytical core capabilities:
1. `interpolateSampleAtX` and `refineExtremumVertex` (`10_000` invocations over a `100_000`-sample payload writing into caller-owned `InterpolatedSample` / `RefinedExtremum`).
2. `evaluateMarkerAnchor` and `evaluateMarkerAnchorOnCollection` (`10_000` invocations writing into a caller-owned `EvaluatedMarker`).
3. `computeMarkerDelta` (`10_000` invocations across `"log-db"` and `"linear-power"` modes with spectral conversion writing into a caller-owned `MarkerDeltaResult`).
4. `detectPeaks` (`1_000` invocations over a realistic `10_000`-sample multi-peak spectrum reusing caller-owned `PeakDetectionScratch` and `PeakDetectionResult`).
5. `extractOpticalFwhm`, `extractOpticalQFactor`, and `extractOpticalFsr` (`10_000` invocations reusing caller-owned `OpticalFwhmResult`, `OpticalQFactorResult`, and `OpticalFsrResult`).

#### Scenario: Steady-state analytical hot paths record zero GC events against a live allocating control
- **GIVEN**: warmed-up steady-state runs of `interpolateSampleAtX`, `refineExtremumVertex`, `evaluateMarkerAnchor`, `evaluateMarkerAnchorOnCollection`, `computeMarkerDelta`, `detectPeaks`, `extractOpticalFwhm`, `extractOpticalQFactor`, and `extractOpticalFsr` in `packages/core/test/analysis/analysis-allocation-gate.test.ts` under `--expose-gc --no-concurrent-recompilation`, paired with an allocating control allocating a fresh result object per iteration
- **WHEN**: `PerformanceObserver({ entryTypes: ["gc"] })` counts GC events over each measured window only
- **THEN**: every analytical hot-path run records exactly `0` GC events, and the allocating control records `> 0` GC events proving the gate is live

### Requirement: Hot-Path Allocation and Transcendental-in-Loop Bans Extend to Core Colormap, Wafer, and WebGL2 Wafer Frame Modules
`eslint.config.js`'s strict hot-path `no-restricted-syntax` blocks MUST additionally cover:
1. **Core hot-path block** (`packages/core/src/colormap/**/*.ts` and `packages/core/src/wafer/**/*.ts`):
   - Forbidding inside loops (`ForStatement`, `WhileStatement`, `DoWhileStatement`) all object/array literals, template literals, `new`, per-call closures, spread elements, allocating typed-array/array methods (`.map`/`.filter`/`.slice`/`.subarray`/etc.), and transcendental `Math.*` calls (`sin`/`cos`/`exp`/`log`/`log10`/`pow`/`hypot`/etc.), as well as module-wide `for...of`, rest parameters, `arguments`, generators, and `async`/`await`.
   - Any scalar `Math.log10` (e.g., inside `prepareColorScaleDomain` or loop-free `normalizeColorScaleValue`) MUST execute strictly outside loops, and `computeWaferRadialProfile` MUST bin dies by squared radius `rSq = x * x + y * y` against pre-squared ring thresholds rather than calling `Math.hypot` inside the per-die loop.
2. **Renderer per-frame hot-path block** (`packages/renderers/src/wafer/webgl2-wafer-frame.ts`):
   - Enforcing the identical loop-scoped allocation bans and module-wide `for...of`/rest/`arguments`/generator/`async` bans on the per-frame WebGL2 instanced die draw hot path, reusing caller-owned/preallocated `Float32Array` scratch buffers (`scratchFloat4`) and zero per-frame object or array allocations.

#### Scenario: ESLint hot-path blocks reject banned constructs in core colormap/wafer and renderer wafer-frame modules while committed modules pass cleanly
- **GIVEN**: inline fixture sources linted against `packages/core/src/colormap/**/*.ts`, `packages/core/src/wafer/**/*.ts`, and `packages/renderers/src/wafer/webgl2-wafer-frame.ts` containing (a) an object literal inside a `for` loop, (b) `.subarray(...)` inside a `while` loop, (c) `Math.hypot(...)` inside a core `for` loop, and (d) a `for...of` statement
- **WHEN**: ESLint evaluates each negative fixture and all committed files matching those three globs
- **THEN**: ESLint fails on every negative fixture naming the offending construct, and reports `0` violations across all committed files under `packages/core/src/colormap/**/*.ts`, `packages/core/src/wafer/**/*.ts`, and `packages/renderers/src/wafer/webgl2-wafer-frame.ts`

### Requirement: Zero-GC Gate Covers Color-Scale LUT, Wafer Hit-Testing, Isotropic Viewport, and All Five Wafer Analytics Modules
Under `--expose-gc --no-concurrent-recompilation`, a `PerformanceObserver({ entryTypes: ["gc"] })` gate (never `performance.memory`) — paired in the same test run with a deliberately allocating control variant that records `> 0` GC events — MUST observe exactly `0` GC events across warmed-up steady-state runs of:
1. `fillColorScaleLut`, `fillCategoricalBinLut`, `normalizeColorScaleValue`, and `sampleColorScaleLutRgba` (`10_000` invocations writing into caller-owned `Uint8Array(1024)`, `ColorScaleSampleResult`, and 4-byte `Uint8Array`).
2. `hitTestWaferGrid` and `hitTestWaferMm` (uniform and non-uniform street tables, `50_000` queries over a `10_000+`-die `WaferMapPayload`).
3. `projectWaferMmToCss`, `unprojectWaferCssToMm`, `zoomWaferViewportAtCss`, and `panWaferViewportByCss` (`50_000` invocations writing into caller-owned `WaferPoint2D` and `MutableWaferViewportState`).
4. All five wafer analytics kernels (`computeWaferYieldSummary`, `computeWaferHistogram`, `computeWaferBinSummary`, `computeWaferRadialProfile`, and `computeWaferDelta`) executed repeatedly over a `10_000+`-die `WaferMapPayload` writing into caller-owned result structures and preallocated typed arrays.

#### Scenario: Steady-state colormap and wafer hot paths record zero GC events against a live allocating control
- **GIVEN**: warmed-up steady-state runs of `fillColorScaleLut`, `normalizeColorScaleValue`, `sampleColorScaleLutRgba`, `hitTestWaferGrid`, `hitTestWaferMm`, `projectWaferMmToCss`, `unprojectWaferCssToMm`, `zoomWaferViewportAtCss`, `panWaferViewportByCss`, `computeWaferYieldSummary`, `computeWaferHistogram`, `computeWaferBinSummary`, `computeWaferRadialProfile`, and `computeWaferDelta` in `packages/core/test/wafer/wafer-allocation-gate.test.ts` under `--expose-gc --no-concurrent-recompilation`, paired with an allocating control constructing a fresh result object per iteration
- **WHEN**: `PerformanceObserver({ entryTypes: ["gc"] })` counts GC events over each measured window only
- **THEN**: every real hot-path run records exactly `0` GC events, and the allocating control records `> 0` GC events proving the gate is live

## Contradiction Resolution (closed upstream)

The contradiction recorded above has been **resolved at the source**, after this spec was
written. `core-transport-contract/design.md` item 7 no longer asks for the weakening: it now
reads that the gate stays at zero, states explicitly that the earlier "`O(1)` per round trip
instead of zero" wording is **withdrawn and must not be applied**, and notes that it contradicted
the same document's §Context item 2. The `§D8` line that framed the gate as "not about scavenges"
was corrected in the same pass.

The design and this spec are therefore now in agreement, and the position this spec took —
following claim **C1b** and holding the gate at zero — is the design's own position. The note is
retained as an audit record of how the discrepancy was found and settled, not as an open issue.
No requirement or scenario in this file changes as a result.

### Requirement: Hot-Path Allocation and Transcendental-in-Loop Bans Extend to Core Heatmap and WebGL2 Heatmap Frame Modules
`eslint.config.js`'s strict hot-path `no-restricted-syntax` blocks MUST additionally cover:
1. **Core hot-path block** (`packages/core/src/heatmap/**/*.ts`):
   - Forbidding inside loops (`ForStatement`, `WhileStatement`, `DoWhileStatement`) all object/array literals, template literals, `new`, per-call closures, spread elements, allocating typed-array/array methods (`.map`/`.filter`/`.slice`/`.subarray`/etc.), and transcendental `Math.*` calls (`sin`/`cos`/`exp`/`log`/`log10`/`pow`/`hypot`/etc.), as well as module-wide `for...of`, rest parameters, `arguments`, generators, and `async`/`await`.
   - Any scalar `Math.sqrt` (e.g. final standard deviation in `computeMatrixStats`) MUST execute strictly outside loops.
2. **Renderer per-frame hot-path block** (`packages/renderers/src/heatmap/webgl2-heatmap-frame.ts`):
   - Enforcing the identical loop-scoped allocation bans and module-wide `for...of`/rest/`arguments`/generator/`async` bans on the per-frame WebGL2 heatmap draw hot path, reusing preallocated scratch uniforms/buffers with zero per-frame object or array allocations.

#### Scenario: ESLint hot-path blocks reject banned constructs in core heatmap and renderer heatmap-frame modules while committed modules pass cleanly
- **GIVEN**: inline fixture sources linted against `packages/core/src/heatmap/**/*.ts` and `packages/renderers/src/heatmap/webgl2-heatmap-frame.ts` containing (a) an object literal inside a `for` loop, (b) `.subarray(...)` inside a `while` loop, (c) `Math.log10(...)` inside a core `for` loop, and (d) a `for...of` statement
- **WHEN**: ESLint evaluates each negative fixture and all committed files matching those two globs
- **THEN**: ESLint fails on every negative fixture naming the offending construct, and reports `0` violations across all committed files under `packages/core/src/heatmap/**/*.ts` and `packages/renderers/src/heatmap/webgl2-heatmap-frame.ts`

### Requirement: Zero-GC Gate Covers Matrix Hit-Testing, Cross-Section Slice Extraction, Welford Stats, and Downsampling
Under `--expose-gc --no-concurrent-recompilation`, a `PerformanceObserver({ entryTypes: ["gc"] })` gate (never `performance.memory`) — paired in the same test run with a deliberately allocating control variant that records `> 0` GC events — MUST observe exactly `0` GC events across warmed-up steady-state runs of:
1. `hitTestMatrixPoint` (uniform and monotonic axes) and `hitTestMatrixCss` (`50_000` queries writing into a caller-owned `MatrixHitResult`).
2. `extractMatrixRowSlice`, `extractMatrixColSlice`, `extractMatrixRowToPayload`, and `extractMatrixColToPayload` (`10_000` invocations writing into caller-owned typed arrays / `SpectrumDataPayload`).
3. `computeMatrixStats` (`5_000` invocations over a `64×64` matrix writing into a caller-owned `MatrixStats`).
4. `appendMatrixRow` (`10_000` row appends into a preallocated `MatrixDataPayload`) and `downsampleMatrix` (`2_000` block reductions writing into a preallocated `Float32Array`).

#### Scenario: Steady-state heatmap core hot paths record zero GC events against a live allocating control
- **GIVEN**: warmed-up steady-state runs of `hitTestMatrixPoint`, `hitTestMatrixCss`, `extractMatrixRowSlice`, `extractMatrixColSlice`, `extractMatrixRowToPayload`, `extractMatrixColToPayload`, `computeMatrixStats`, `appendMatrixRow`, and `downsampleMatrix` in `packages/core/test/heatmap/heatmap-allocation-gate.test.ts` under `--expose-gc --no-concurrent-recompilation`, paired with an allocating control constructing a fresh result object per iteration
- **WHEN**: `PerformanceObserver({ entryTypes: ["gc"] })` counts GC events over each measured window only
- **THEN**: every real hot-path run records exactly `0` GC events, and the allocating control records `> 0` GC events proving the gate is live
