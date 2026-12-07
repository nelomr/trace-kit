import type { FigureRendererKind } from "@nmdevs/trace-kit-renderers";
import type { EngineSelectionMode } from "@nmdevs/trace-kit-renderers/controller";
import type { OpticalPresetId } from "./generators.js";

/** Schema identifier for exported `/stress-test-lab` telemetry snapshots. */
export const STRESS_TELEMETRY_SCHEMA_VERSION = "trace-kit.stress-telemetry/v1" as const;

/** Default fixed capacity of the frame-duration ring buffer. */
export const DEFAULT_TELEMETRY_RING_CAPACITY = 128;

/** Normative methodology statement explicitly noting exclusion of compositor presentation latency. */
export const TTFP_METHODOLOGY =
  "Main-thread SpectrumEngineController construction to start of second requestAnimationFrame after initial render() returns; excludes compositor/GPU presentation latency.";

/** Mutable percentile snapshot populated in place by `FrameTelemetryRing.readSnapshot`. */
export interface FramePercentileSnapshot {
  count: number;
  p50: number;
  p95: number;
  p99: number;
}

/** Allocates a reusable mutable percentile snapshot object once outside hot loops. */
export function createFramePercentileSnapshot(): FramePercentileSnapshot {
  return { count: 0, p50: 0, p95: 0, p99: 0 };
}

/**
 * In-place iterative heapsort over `arr[0..length-1]`.
 * Zero heap allocations, zero recursion stack growth, guaranteed O(n log n) worst-case.
 */
function heapSortInPlace(arr: Float64Array, length: number): void {
  // Build max-heap
  for (let start = (length >> 1) - 1; start >= 0; start -= 1) {
    siftDown(arr, start, length);
  }
  // Extract elements one by one
  for (let end = length - 1; end > 0; end -= 1) {
    const maxVal = arr[0]!;
    arr[0] = arr[end]!;
    arr[end] = maxVal;
    siftDown(arr, 0, end);
  }
}

function siftDown(arr: Float64Array, rootIndex: number, heapSize: number): void {
  let root = rootIndex;
  for (;;) {
    const left = (root << 1) + 1;
    if (left >= heapSize) {
      return;
    }
    let largest = root;
    if (arr[left]! > arr[largest]!) {
      largest = left;
    }
    const right = left + 1;
    if (right < heapSize && arr[right]! > arr[largest]!) {
      largest = right;
    }
    if (largest === root) {
      return;
    }
    const tmp = arr[root]!;
    arr[root] = arr[largest]!;
    arr[largest] = tmp;
    root = largest;
  }
}

/**
 * Fixed-capacity, pre-allocated ring buffer for frame durations (ms) with allocation-free
 * exact nearest-rank `p50`, `p95`, and `p99` percentile queries.
 */
export class FrameTelemetryRing {
  readonly capacity: number;
  readonly #ring: Float64Array;
  readonly #scratch: Float64Array;
  #writeIndex = 0;
  #count = 0;

  constructor(capacity: number = DEFAULT_TELEMETRY_RING_CAPACITY) {
    const safeCapacity = Math.max(1, Math.floor(capacity));
    this.capacity = safeCapacity;
    this.#ring = new Float64Array(safeCapacity);
    this.#scratch = new Float64Array(safeCapacity);
  }

  /** Number of valid samples currently stored in the ring (0..capacity). */
  get count(): number {
    return this.#count;
  }

  /** Records a non-negative finite frame duration in milliseconds without allocating. */
  push(durationMs: number): void {
    if (!Number.isFinite(durationMs) || durationMs < 0) {
      return;
    }
    this.#ring[this.#writeIndex] = durationMs;
    this.#writeIndex += 1;
    if (this.#writeIndex >= this.capacity) {
      this.#writeIndex = 0;
    }
    if (this.#count < this.capacity) {
      this.#count += 1;
    }
  }

  /** Resets sample counters without reallocating the backing buffers. */
  reset(): void {
    this.#writeIndex = 0;
    this.#count = 0;
  }

  /**
   * Computes exact nearest-rank `p50`, `p95`, and `p99` percentiles into `target` in place,
   * performing zero heap allocations (no `.subarray()`, no comparator closures).
   */
  readSnapshot(target: FramePercentileSnapshot): FramePercentileSnapshot {
    const n = this.#count;
    if (n === 0) {
      target.count = 0;
      target.p50 = 0;
      target.p95 = 0;
      target.p99 = 0;
      return target;
    }

    const ring = this.#ring;
    const scratch = this.#scratch;
    for (let i = 0; i < n; i += 1) {
      scratch[i] = ring[i]!;
    }

    if (n > 1) {
      heapSortInPlace(scratch, n);
    }

    const i50 = Math.min(n - 1, Math.max(0, Math.ceil(0.5 * n) - 1));
    const i95 = Math.min(n - 1, Math.max(0, Math.ceil(0.95 * n) - 1));
    const i99 = Math.min(n - 1, Math.max(0, Math.ceil(0.99 * n) - 1));

    target.count = n;
    target.p50 = scratch[i50]!;
    target.p95 = scratch[i95]!;
    target.p99 = scratch[i99]!;
    return target;
  }
}

/** Injectable clock and rAF scheduler dependencies for deterministic TTFP testing. */
export interface TtfpClockDeps {
  readonly now?: () => number;
  readonly raf?: (cb: FrameRequestCallback) => number;
  readonly caf?: (id: number) => void;
}

/**
 * Rigorous Time-To-First-Paint tracker:
 * 1. `markStart()` records `t0` immediately before `SpectrumEngineController` construction.
 * 2. `onFirstRenderComplete()` is called synchronously after the initial `render()` returns,
 *    scheduling rAF #1 -> rAF #2.
 * 3. At the start of rAF #2, records `t1` and resolves `ttfpMs = Math.max(0, t1 - t0)`.
 * 4. `cancel()` aborts any pending rAF immediately on early unmount.
 */
export class TtfpTracker {
  readonly #now: () => number;
  readonly #raf: (cb: FrameRequestCallback) => number;
  readonly #caf: (id: number) => void;
  #t0: number | null = null;
  #ttfpMs: number | null = null;
  #rafId: number | null = null;
  #cancelled = false;

  constructor(deps?: TtfpClockDeps) {
    this.#now = deps?.now ?? (() => performance.now());
    this.#raf = deps?.raf ?? ((cb) => window.requestAnimationFrame(cb));
    this.#caf = deps?.caf ?? ((id) => window.cancelAnimationFrame(id));
  }

  /** Resolved TTFP duration in milliseconds, or `null` while pending/unstarted. */
  get ttfpMs(): number | null {
    return this.#ttfpMs;
  }

  /** True once rAF #2 has resolved TTFP. */
  get resolved(): boolean {
    return this.#ttfpMs !== null;
  }

  /** True while rAF #1 or rAF #2 is still scheduled. */
  get pending(): boolean {
    return this.#rafId !== null;
  }

  /** Marks `t0` immediately before `SpectrumEngineController` construction. */
  markStart(): void {
    this.cancel();
    this.#cancelled = false;
    this.#ttfpMs = null;
    this.#t0 = this.#now();
  }

  /**
   * Schedules the two-rAF completion sequence immediately after the initial `render()` returns.
   */
  onFirstRenderComplete(onResolved?: (ttfpMs: number) => void): void {
    if (this.#cancelled || this.#t0 === null || this.#ttfpMs !== null || this.#rafId !== null) {
      return;
    }
    this.#rafId = this.#raf(() => {
      this.#rafId = null;
      if (this.#cancelled || this.#t0 === null) {
        return;
      }
      this.#rafId = this.#raf(() => {
        this.#rafId = null;
        if (this.#cancelled || this.#t0 === null) {
          return;
        }
        const elapsed = Math.max(0, this.#now() - this.#t0);
        this.#ttfpMs = elapsed;
        if (onResolved !== undefined) {
          onResolved(elapsed);
        }
      });
    });
  }

  /** Cancels any pending rAF callback and prevents late TTFP writes after unmount. */
  cancel(): void {
    this.#cancelled = true;
    if (this.#rafId !== null) {
      const id = this.#rafId;
      this.#rafId = null;
      this.#caf(id);
    }
  }
}

export type StressDecimationChoice = "default" | "lttb" | "min-max";

/** Schema-versioned JSON telemetry snapshot (`trace-kit.stress-telemetry/v1`). */
export interface StressTelemetrySnapshot {
  readonly schemaVersion: typeof STRESS_TELEMETRY_SCHEMA_VERSION;
  readonly capturedAt: string;
  readonly preset: OpticalPresetId;
  readonly sampleCount: number;
  readonly engine: {
    readonly requestedMode: EngineSelectionMode;
    readonly activeKind: FigureRendererKind;
    readonly decimationAlgorithm: StressDecimationChoice;
  };
  readonly ttfp: {
    readonly ms: number | null;
    readonly methodology: string;
    readonly excludesCompositorPresentationLatency: true;
  };
  readonly frameTiming: {
    readonly unit: "ms";
    readonly windowSize: number;
    readonly sampleCount: number;
    readonly p50: number;
    readonly p95: number;
    readonly p99: number;
  };
  readonly workCounts: {
    readonly framesRendered: number;
    readonly engineSwaps: number;
    readonly activeSamples: number;
  };
  readonly environment: {
    readonly viewportWidth: number;
    readonly viewportHeight: number;
    readonly dpr: number;
    readonly crossOriginIsolated: boolean;
  };
}

/** Input state required to build a `StressTelemetrySnapshot`. */
export interface BuildStressTelemetryInput {
  readonly capturedAt?: string;
  readonly preset: OpticalPresetId;
  readonly sampleCount: number;
  readonly requestedMode: EngineSelectionMode;
  readonly activeKind: FigureRendererKind;
  readonly decimationAlgorithm: StressDecimationChoice;
  readonly ttfpMs: number | null;
  readonly windowSize: number;
  readonly percentiles: Readonly<FramePercentileSnapshot>;
  readonly framesRendered: number;
  readonly engineSwaps: number;
  readonly activeSamples: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly dpr: number;
  readonly crossOriginIsolated: boolean;
}

/** Builds a structured, schema-versioned `trace-kit.stress-telemetry/v1` snapshot object. */
export function buildStressTelemetrySnapshot(
  input: BuildStressTelemetryInput,
): StressTelemetrySnapshot {
  return {
    schemaVersion: STRESS_TELEMETRY_SCHEMA_VERSION,
    capturedAt: input.capturedAt ?? new Date().toISOString(),
    preset: input.preset,
    sampleCount: Math.max(0, Math.floor(input.sampleCount)),
    engine: {
      requestedMode: input.requestedMode,
      activeKind: input.activeKind,
      decimationAlgorithm: input.decimationAlgorithm,
    },
    ttfp: {
      ms: input.ttfpMs,
      methodology: TTFP_METHODOLOGY,
      excludesCompositorPresentationLatency: true,
    },
    frameTiming: {
      unit: "ms",
      windowSize: Math.max(1, Math.floor(input.windowSize)),
      sampleCount: Math.max(0, Math.floor(input.percentiles.count)),
      p50: input.percentiles.p50,
      p95: input.percentiles.p95,
      p99: input.percentiles.p99,
    },
    workCounts: {
      framesRendered: Math.max(0, Math.floor(input.framesRendered)),
      engineSwaps: Math.max(0, Math.floor(input.engineSwaps)),
      activeSamples: Math.max(0, Math.floor(input.activeSamples)),
    },
    environment: {
      viewportWidth: Math.max(0, Math.round(input.viewportWidth)),
      viewportHeight: Math.max(0, Math.round(input.viewportHeight)),
      dpr: Number.isFinite(input.dpr) && input.dpr > 0 ? input.dpr : 1,
      crossOriginIsolated: Boolean(input.crossOriginIsolated),
    },
  };
}

/** Serializes a `trace-kit.stress-telemetry/v1` snapshot to formatted JSON. */
export function serializeStressTelemetry(input: BuildStressTelemetryInput): string {
  return JSON.stringify(buildStressTelemetrySnapshot(input), null, 2);
}

/** Triggers a browser Blob download for the serialized JSON telemetry snapshot. */
export function triggerTelemetryJsonDownload(
  json: string,
  filename = "trace-kit-stress-telemetry.json",
): void {
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    URL.revokeObjectURL(url);
  }
}
