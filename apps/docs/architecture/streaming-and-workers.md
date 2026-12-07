# Streaming & Worker Transport

High-frequency instrumentation sweeps ($10^5$–$10^6$ samples at 30–60 Hz) can saturate the browser main thread if decimation runs synchronously on the UI thread. TraceKit provides a deterministic, zero-copy worker transport pipeline across `@nmdevs/trace-kit-core`, `@nmdevs/trace-kit-core/worker`, and `@nmdevs/trace-kit-core/node`.

## Transport Architecture

```text
Main Thread (UI / Controller)                    Worker Thread (@nmdevs/trace-kit-core/worker)
─────────────────────────────                    ──────────────────────────────────────
1. acquireLease() from bounded slot pool
   ├─ Available -> Lease (SlotState.OWNED)
   └─ Full      -> SATURATED (backpressure)
2. Write raw X/Y into leased TypedArrays
3. submit(lease) ─── Transferable ArrayBuffers ──> 4. handleDecimationMessage()
   (collectTransferList, 0 copies)                    ├─ lttb / minMaxEnvelopeIndices
                                                      └─ writes into leased IndexBuffer
6. SettlementSink receives settled lease  <──────── 5. postMessage(result, transfer)
   + TransportStatsView counters updated              (ownership returns to pool)
```

## Pooled Single-Ownership Transfer & Backpressure

Structured-cloning megabytes of `Float32Array` data on every frame causes immediate memory spikes and GC pauses. Instead, `createWorkerDecimationPort` manages a fixed-size pool of pre-allocated slots tracked by `SlotState`:

- **Single-Ownership Leases**: Callers request a `Lease` from the port. While a slot is in transit across `postMessage`, its backing `ArrayBuffer` is transferred via `collectTransferList(...)` so transfer cost is `O(1)` (~microseconds) regardless of sample count.
- **Explicit Backpressure (`SATURATED`)**: If every slot in the pool is currently in flight in the worker, acquiring a lease returns the sentinel `SATURATED` instead of queueing unbounded frames in memory. The producer can drop or coalesce the frame cleanly.
- **Lock-Free Telemetry (`TransportStatsView`)**: `createTransportStatsView` exposes typed `Int32Array` counters (`StatCounter`, `TRANSPORT_STAT_COUNT_I32`) and `Float64Array` gauges (`StatGauge`, `TRANSPORT_STAT_COUNT_F64`) plus `TransportHealth` status without allocating stats objects per frame.

## Worker Entrypoint (`@nmdevs/trace-kit-core/worker`)

The dedicated `@nmdevs/trace-kit-core/worker` subpath contains **only** the decimation worker handler, wire-protocol types, `DecimationKind`, and the three decimation kernels (`lttb`, `minMaxEnvelope`, `minMaxEnvelopeIndices`). Importing from `@nmdevs/trace-kit-core/worker` keeps worker bundles under `3 KB` gzipped by excluding viewport, export, wafer, and heatmap code.

```ts
// decimation.worker.ts (Browser Web Worker)
import { attachCurrentDecimationWorker } from "@nmdevs/trace-kit-core/worker";

attachCurrentDecimationWorker();
```

On the main thread, pass an explicit `workerFactory` to `createWorkerDecimationPort` so bundlers (Vite, Rollup, esbuild) statically resolve the worker URL without TraceKit hardcoding bundler-specific `new URL(...)` idioms:

```ts
import {
  DecimationKind,
  SATURATED,
  createWorkerDecimationPort,
} from "@nmdevs/trace-kit-core";

const port = createWorkerDecimationPort({
  workerFactory: () =>
    new Worker(new URL("./decimation.worker.ts", import.meta.url), {
      type: "module",
    }),
  poolSize: 3,
  maxSamples: 200_000,
  maxOutputIndices: 4_096,
});
```

For headless tests or single-threaded fallback environments, `createSyncDecimationPort` implements the exact same `DecimationPort` interface synchronously.

## Incremental Ring Buffer & Tiered Streaming

For append-only live telemetry streams (oscilloscopes, continuous monitors), TraceKit provides an incremental streaming pipeline in `@nmdevs/trace-kit-core`:

- **`createRawSampleRing(capacity)`**: Fixed-capacity circular buffer holding raw `(x, y)` samples with zero allocation on wrap-around.
- **`createBucketAccumulator(options)`**: Maintains `O(1)` incremental min/max buckets (bounded by `MAX_BUCKETS` and `BUCKET_OVERSAMPLE_DEFAULT`, sized via `computeBucketCount`).
- **`ingestSample` / `ingestBatch`**: Appends incoming samples into both the ring and bucket accumulator in `O(1)` amortized time; `rotateBucketOrigin` shifts the accumulator window cleanly during scrolling sweeps.
- **Tier Selection (`selectTier`)**: Automatically chooses between raw direct projection (`Tier1Result`), bucketed envelope (`Tier2Result`, `materializeBucketsToPayload`), and windowed re-decimation (`Tier3Result`, `projectTier3`, `materializeTier3ToPayload`) when the user zooms into historical data (`applyDomainChange`, `rebuildDomain`).
- **Controller Bridges**: `createStreamingInvalidationAdapter` and `createWindowDecimationAdapter` coordinate streaming invalidation phases with `SpectrumEngineController`.

## Optional `SharedArrayBuffer` SPSC Path

At runtime, call `detectTransportCapabilities()` to inspect whether the current execution context is `crossOriginIsolated` and supports `SharedArrayBuffer` + `Atomics`:

- When `SharedArrayBuffer` is unavailable (default on static hosts such as GitHub Pages without COOP/COEP headers), `createWorkerDecimationPort` operates in `PortMode` Transferable mode with zero configuration changes.
- When `SharedArrayBuffer` is available and enabled, the port initializes a single-producer/single-consumer (`WorkerInitSabMessage`) ring channel to eliminate even transfer-list detachment overhead.

## Node.js `worker_threads` Adapter (`@nmdevs/trace-kit-core/node`)

`@nmdevs/trace-kit-core/node` is the only module in `@nmdevs/trace-kit-core` that imports `node:worker_threads`. It adapts Node `Worker` and `parentPort` (`MessagePort`) instances to the DOM-free `WorkerLike` and `WorkerMessageEndpoint` contracts while reusing a single mutable event shell per adapter (zero per-message wrapper allocations):

```ts
// Main Node process
import { createWorkerDecimationPort } from "@nmdevs/trace-kit-core";
import { createNodeWorkerFactory } from "@nmdevs/trace-kit-core/node";

const port = createWorkerDecimationPort({
  workerFactory: createNodeWorkerFactory(new URL("./node-worker.mjs", import.meta.url)),
  poolSize: 2,
  maxSamples: 100_000,
  maxOutputIndices: 2_048,
});

// Inside node-worker.mjs
import { parentPort } from "node:worker_threads";
import { attachNodeDecimationWorker } from "@nmdevs/trace-kit-core/node";

if (parentPort !== null) {
  attachNodeDecimationWorker(parentPort);
}
```

Lower-level helpers `adaptNodeWorker` and `createNodeParentPortEndpoint` are also exported for custom worker pool orchestration.
