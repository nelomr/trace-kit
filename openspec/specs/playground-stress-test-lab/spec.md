# Capability: playground-stress-test-lab

## Requirements

### Requirement: Allocation-Free Deterministic Optical Line-Shape Generators
The `/stress-test-lab` view MUST provide deterministic, allocation-free signal generators for four physical optical line shapes — **Lorentzian**, **Fano** (asymmetric interference resonance profile), **Fabry-Perot** (periodic Airy resonance comb), and **Gaussian** (multi-peak comb) — supporting configurable sample counts up to `1,000,000` points. Each generator MUST write directly into caller-owned, pre-allocated branded `Float32Array` buffers (`XAxisBuffer` / `YAxisBuffer`) with deterministic seeded PRNG noise (never `Math.random()`) so repeated invocations with identical parameters produce bit-identical buffers and trigger zero V8 garbage-collection events across steady-state regeneration runs.

#### Scenario: Identical preset and seed parameters produce bit-identical buffers for all four line shapes
- **GIVEN**: pre-allocated caller-owned `XAxisBuffer` and `YAxisBuffer` buffers of length `4096`
- **WHEN**: each of the four generators (`lorentzian`, `fano`, `fabry-perot`, `gaussian`) is invoked twice with the same parameters and seed into separate buffer pairs
- **THEN**: every sample `x[i]` and `y[i]` is bit-identical between runs, all generated values are finite (`Number.isFinite`), and each line shape exhibits its characteristic physical profile (symmetric peak for Lorentzian, asymmetric peak-dip resonance for Fano with `q !== 0`, periodic multi-fringe comb for Fabry-Perot, and multi-peak Gaussian envelope for Gaussian)

#### Scenario: Regenerating 1,000,000 points into reusable buffers triggers zero GC events
- **GIVEN**: pre-allocated `Float32Array` X and Y buffers sized for `1,000,000` samples running inside a Node `--expose-gc` test with a `PerformanceObserver` observing `entryTypes: ["gc"]`
- **WHEN**: after warm-up, each of the four optical generators populates the reusable buffers across repeated steady-state iterations
- **THEN**: zero GC events are observed during the measured window and buffer object identities remain unchanged

#### Scenario: Switching sample count up to 1,000,000 reuses pre-allocated capacity without reallocating buffers
- **GIVEN**: the stress-test buffer pool pre-allocated at maximum capacity (`1,000,000` samples)
- **WHEN**: the active sample count changes across `10_000`, `100_000`, `500_000`, and `1_000_000`
- **THEN**: the underlying `Float32Array` references (`payload.x`, `payload.y`) retain strict reference identity (`===`) while `payload.length` and `payload.revision` update to reflect the selected sample count

### Requirement: Pre-Allocated Ring Buffer for Real-Time `p50`, `p95`, and `p99` Frame Telemetry
The `/stress-test-lab` view MUST compute real-time frame-duration percentiles (`p50`, `p95`, `p99`) using a fixed-capacity, pre-allocated typed ring buffer (`Float64Array`) and a pre-allocated scratch sort buffer so recording frame samples and querying percentiles incur zero per-frame heap allocations.

#### Scenario: Ring buffer computes exact p50, p95, and p99 percentiles across wrap-around without allocating
- **GIVEN**: a pre-allocated frame-telemetry ring buffer of capacity `128`
- **WHEN**: `300` deterministic frame-duration samples are pushed (wrapping the ring buffer more than twice) and `p50`, `p95`, and `p99` are computed
- **THEN**: the reported `p50`, `p95`, and `p99` match the exact nearest-rank percentiles of the most recent `128` samples, satisfy `p50 <= p95 <= p99`, and a Node `--expose-gc` gate over steady-state push and snapshot calls records `0` GC events

#### Scenario: Empty or under-filled ring buffer handles queries safely without throwing or returning NaN
- **GIVEN**: a freshly constructed frame-telemetry ring buffer with `0` recorded samples and then `1` recorded sample (`4.25` ms)
- **WHEN**: telemetry percentiles are queried in both states
- **THEN**: at `0` samples it returns `{ count: 0, p50: 0, p95: 0, p99: 0 }`, and at `1` sample it returns `{ count: 1, p50: 4.25, p95: 4.25, p99: 4.25 }` with zero `NaN` values

### Requirement: Rigorously Defined Time-To-First-Paint (TTFP) and Work-Count Telemetry
The `/stress-test-lab` view MUST measure Time-To-First-Paint (**TTFP**) strictly according to the exploration §1.5 contract:
1. Record `t0` at `SpectrumEngineController` construction.
2. Invoke the initial `render()` synchronously.
3. Measure `t1` at the start of the **second** `requestAnimationFrame` callback after that first `render()` returns, computing `ttfpMs = t1 - t0`.
4. Explicitly state in both the UI and exported JSON metadata that TTFP measures main-thread-to-second-rAF readiness and excludes compositor/GPU presentation latency.

The view MUST also expose live deterministic work-count counters (total rendered frames, active engine kind, decimated/rendered point count, and engine swap count) without calling `gl.finish()` or relying on `performance.memory` as a correctness gate.

#### Scenario: TTFP marks construction and resolves only on the second rAF after first render returns
- **GIVEN**: a deterministic mock clock and controllable `requestAnimationFrame` queue in a DOM unit test
- **WHEN**: the TTFP tracker starts at `t = 100.0`, `render()` finishes at `t = 104.0`, the first `rAF` fires at `t = 116.0`, and the second `rAF` fires at `t = 132.5`
- **THEN**: TTFP remains unresolved (`null`) after `render()` and after the first `rAF`, and resolves immediately on the second `rAF` to exactly `32.5` ms (`132.5 - 100.0`)

#### Scenario: Unmounting before the second rAF cancels pending frames and prevents stale TTFP writes
- **GIVEN**: a mounted `/stress-test-lab` view whose TTFP tracker has scheduled its first or second `rAF`
- **WHEN**: the view unmounts before the second `rAF` fires
- **THEN**: all scheduled `requestAnimationFrame` callbacks are cancelled (`cancelAnimationFrame` count equals `requestAnimationFrame` count), leaving zero outstanding callbacks or listeners

### Requirement: Structured Downloadable JSON Telemetry Export
The `/stress-test-lab` view MUST provide a JSON export action that serializes a deterministic, schema-versioned telemetry snapshot (`schemaVersion: "trace-kit.stress-telemetry/v1"`) containing:
- `schemaVersion`
- `capturedAt` (ISO-8601 timestamp)
- `preset` (`"lorentzian" | "fano" | "fabry-perot" | "gaussian"`)
- `sampleCount` (integer `<= 1_000_000`)
- `engine` (`{ requestedMode, activeKind, decimationAlgorithm }`)
- `ttfp` (`{ ms: number | null, methodology: string }` explicitly noting exclusion of compositor presentation latency)
- `frameTiming` (`{ unit: "ms", windowSize: number, sampleCount: number, p50: number, p95: number, p99: number }`)
- `workCounts` (`{ framesRendered: number, engineSwaps: number, activeSamples: number }`)
- `environment` (`{ viewportWidth: number, viewportHeight: number, dpr: number, crossOriginIsolated: boolean }`)

#### Scenario: JSON telemetry export produces a valid schema-versioned payload matching live state
- **GIVEN**: a stress-test telemetry state with preset `"fano"`, `sampleCount: 250_000`, `activeKind: "webgl2"`, resolved `ttfpMs: 24.8`, and `64` recorded frame durations
- **WHEN**: the JSON telemetry serializer builds the export payload
- **THEN**: the output parses as valid JSON with `schemaVersion === "trace-kit.stress-telemetry/v1"`, exact preset and sample count, non-negative ordered `p50 <= p95 <= p99`, work-count integers, viewport/environment metadata, and `ttfp.methodology` explicitly stating exclusion of compositor presentation latency

#### Scenario: Stress-Test Lab mount and unmount lifecycle is strictly balanced
- **GIVEN**: the `/stress-test-lab` view mounted into a DOM container under `happy-dom`
- **WHEN**: the view is mounted and then unmounted with `addEventListener`/`removeEventListener` and `requestAnimationFrame`/`cancelAnimationFrame` instrumented
- **THEN**: every registered listener and animation-frame callback is cleaned up and the underlying `SpectrumEngineController` is disposed with zero leaked handles
