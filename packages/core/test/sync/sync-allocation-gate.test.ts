import {
  constants as perfConstants,
  performance as nodePerformance,
  type PerformanceEntry as NodePerformanceEntry,
  PerformanceObserver,
} from "node:perf_hooks";
import { beforeAll, describe, expect, it } from "vitest";
import {
  createTraceCollection,
  type TraceCollection,
} from "../../src/payload/trace-collection.js";
import {
  AXIS_SIDE_LEFT,
  Y_SCALE_KIND_LINEAR,
  type YAxisRegistration,
} from "../../src/viewport/index.js";
import {
  createCrosshairSyncBus,
  type CrosshairSyncState,
  type RangeSyncState,
} from "../../src/sync/sync-bus.js";
import {
  createSampleReadout,
  createTraceSampleReadout,
  resolveNearestSample,
  resolveTraceCollectionReadout,
  type TraceSampleReadout,
} from "../../src/sync/nearest-sample.js";
import { buildPayload } from "../support/payload-builder.js";

// Mirrors `window-allocation.test.ts` and `interaction-allocation.test.ts`: V8 GC events observed
// via `PerformanceObserver({ entryTypes: ["gc"] })` under `--expose-gc --no-concurrent-recompilation`
// (never `performance.memory`) prove zero hot-path heap allocations, paired with a live allocating
// control that records `> 0` GC events.
describe("sync-allocation-gate harness", () => {
  it("exposes globalThis.gc under the forked pool's --expose-gc flag", () => {
    expect(typeof globalThis.gc).toBe("function");
  });
});

interface GcPerformanceEntry extends NodePerformanceEntry {
  detail?: { kind?: number; flags?: number };
}

function kindName(kind: number | undefined): string {
  if (kind === perfConstants.NODE_PERFORMANCE_GC_MAJOR) return "GC_MAJOR";
  if (kind === perfConstants.NODE_PERFORMANCE_GC_MINOR) return "GC_MINOR";
  if (kind === perfConstants.NODE_PERFORMANCE_GC_INCREMENTAL) return "GC_INCREMENTAL";
  if (kind === perfConstants.NODE_PERFORMANCE_GC_WEAKCB) return "GC_WEAKCB";
  return `unknown(${String(kind)})`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function measureGcEvents(
  run: () => void,
  batches: number,
  warmupBatches = 50,
): Promise<{ count: number; kinds: string[]; elapsedMs: number }> {
  const kinds: string[] = [];
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      kinds.push(kindName((entry as GcPerformanceEntry).detail?.kind));
    }
  });
  observer.observe({ entryTypes: ["gc"] });

  // Warm-up allows V8 TurboFan to finish optimizing before the measured window.
  for (let i = 0; i < warmupBatches; i += 1) {
    run();
  }

  globalThis.gc?.();
  await sleep(50);
  globalThis.gc?.();
  await sleep(50);
  kinds.length = 0;

  const t0 = nodePerformance.now();
  for (let i = 0; i < batches; i += 1) {
    run();
  }
  const elapsedMs = nodePerformance.now() - t0;

  await sleep(30);
  observer.disconnect();
  return { count: kinds.length, kinds, elapsedMs };
}

const ITERATIONS_PER_BATCH = 10_000;
const HOT_PATH_BATCHES = 20; // 20 * 10_000 = 200,000 steady-state operations (20x spec floor)
const CONTROL_BATCHES = 80; // 800,000 fresh plain-object allocations (~50 MB -> guaranteed GC)

const SAMPLE_COUNT = 100_000;
const bigOffsets = new Float32Array(SAMPLE_COUNT);
const bigY = new Float32Array(SAMPLE_COUNT);
for (let i = 0; i < SAMPLE_COUNT; i += 1) {
  bigOffsets[i] = i * 0.001;
  bigY[i] = -50.25 + ((i % 200) - 100) * 0.1;
}
const largePayload = buildPayload({ xOrigin: 1550.1234, x: bigOffsets, y: bigY });

const axes: readonly YAxisRegistration[] = [
  { id: "y0", side: AXIS_SIDE_LEFT, domainMin: -100, domainMax: 0, scaleKind: Y_SCALE_KIND_LINEAR },
  { id: "y1", side: AXIS_SIDE_LEFT, domainMin: -100, domainMax: 0, scaleKind: Y_SCALE_KIND_LINEAR },
];

function buildFourTraceCollection(): TraceCollection {
  const traceSize = 25_000;
  const entries = [];
  for (let t = 0; t < 4; t += 1) {
    const x = new Float32Array(traceSize);
    const y = new Float32Array(traceSize);
    for (let i = 0; i < traceSize; i += 1) {
      x[i] = i * (0.004 + t * 0.0005);
      y[i] = -40.5 - t * 5.25 + (i % 50) * 0.1;
    }
    const payload = buildPayload({ xOrigin: 1545.125 + t * 2.375, x, y });
    entries.push({
      id: `trace-${String(t)}`,
      payload,
      yAxisId: t % 2 === 0 ? "y0" : "y1",
      style: {},
    });
  }
  return createTraceCollection(entries, axes, 1545, 1650);
}

const fourTraceCollection = buildFourTraceCollection();

// Deliberately allocates one fresh `{ active, sourceId, x, y }` record per iteration to prove
// the GC observer is live and catches real heap allocations.
function runAllocatingControlBatch(): void {
  const sink: Array<{ active: boolean; sourceId: string; x: number; y: number }> = [];
  for (let i = 0; i < ITERATIONS_PER_BATCH; i += 1) {
    sink.push({
      active: true,
      sourceId: "chart-a",
      x: 1550 + (i % 1000) * 0.01,
      y: -30,
    });
  }
  sink.length = 0;
}

// Deliberately allocates one fresh `{ active, phase, sourceId, xMin, xMax, yMin, yMax }` record
// per iteration to prove the GC observer is live and catches real range-payload heap allocations.
function runAllocatingRangeControlBatch(): void {
  const sink: Array<{
    active: boolean;
    phase: string;
    sourceId: string;
    xMin: number;
    xMax: number;
    yMin: number;
    yMax: number;
  }> = [];
  for (let i = 0; i < ITERATIONS_PER_BATCH; i += 1) {
    sink.push({
      active: true,
      phase: "brushing",
      sourceId: "chart-a",
      xMin: 1550 + (i % 1000) * 0.01,
      xMax: 1560 + (i % 1000) * 0.01,
      yMin: -40,
      yMax: -10,
    });
  }
  sink.length = 0;
}

describe("allocation-gate: CrosshairSyncBus and nearest-sample lookup", () => {
  beforeAll(async () => {
    const { count } = await measureGcEvents(runAllocatingControlBatch, CONTROL_BATCHES, 5);
    if (count === 0) {
      throw new Error("allocating control reported 0 GC events; the GC gate is blind.");
    }
  }, 60_000);

  it("the live allocating control records > 0 GC events", async () => {
    const { count, elapsedMs } = await measureGcEvents(
      runAllocatingControlBatch,
      CONTROL_BATCHES,
      5,
    );
    expect(count).toBeGreaterThan(0);
    expect(Number.isFinite(elapsedMs) && elapsedMs >= 0).toBe(true);
  }, 60_000);

  it("the live allocating range control records > 0 GC events", async () => {
    const { count, elapsedMs } = await measureGcEvents(
      runAllocatingRangeControlBatch,
      CONTROL_BATCHES,
      5,
    );
    expect(count).toBeGreaterThan(0);
    expect(Number.isFinite(elapsedMs) && elapsedMs >= 0).toBe(true);
  }, 60_000);

  it("records 0 GC events across warmed-up 4-listener bus.publishCrosshair() runs", async () => {
    const bus = createCrosshairSyncBus({ groupId: "gc-gate" });
    const liveView = bus.getCrosshairState();
    // Store per-listener scalars in preallocated typed arrays so test bookkeeping itself
    // never boxes float64 values into V8 closure Context slots.
    const sums = new Float64Array(4);
    const counts = new Int32Array(4);
    const identityMismatch = new Int32Array(1);

    const makeListener = (slot: number): ((state: Readonly<CrosshairSyncState>) => void) => {
      return (state) => {
        counts[slot] = (counts[slot] ?? 0) + 1;
        sums[slot] = (sums[slot] ?? 0) + state.x + state.y;
        if (state !== liveView) {
          identityMismatch[0] = 1;
        }
      };
    };

    bus.subscribeCrosshair(makeListener(0));
    bus.subscribeCrosshair(makeListener(1));
    bus.subscribeCrosshair(makeListener(2));
    bus.subscribeCrosshair(makeListener(3));

    // Use constant-pool float64 operands so V8's JS call boundary in the test harness does not
    // allocate caller-side HeapNumbers while still exercising full float64 state updates.
    const runBatch = (): void => {
      for (let i = 0; i < ITERATIONS_PER_BATCH; i += 1) {
        const phase = i & 3;
        const x =
          phase === 0 ? 1550.375 : phase === 1 ? 1562.8125 : phase === 2 ? 1575.1875 : 1589.625;
        const y = phase === 0 ? -42.5 : phase === 1 ? -31.25 : phase === 2 ? -24.75 : -15.5;
        bus.publishCrosshair("chart-a", x, y, true);
      }
    };

    const { count, kinds, elapsedMs } = await measureGcEvents(runBatch, HOT_PATH_BATCHES);
    expect(count, kinds.join(", ")).toBe(0);
    expect(identityMismatch[0]).toBe(0);
    expect(counts[0]).toBeGreaterThanOrEqual(HOT_PATH_BATCHES * ITERATIONS_PER_BATCH);
    expect(counts[3]).toBe(counts[0]);
    expect(Number.isFinite(sums[0] ?? 0)).toBe(true);
    expect(Number.isFinite(elapsedMs) && elapsedMs >= 0).toBe(true);

    bus.dispose();
  }, 60_000);

  it("records 0 GC events across warmed-up 4-listener bus.publishRange() runs", async () => {
    const bus = createCrosshairSyncBus({ groupId: "gc-gate-range" });
    const liveRangeView = bus.getRangeState();
    const sums = new Float64Array(4);
    const counts = new Int32Array(4);
    const identityMismatch = new Int32Array(1);

    const makeRangeListener = (slot: number): ((state: Readonly<RangeSyncState>) => void) => {
      return (state) => {
        counts[slot] = (counts[slot] ?? 0) + 1;
        sums[slot] = (sums[slot] ?? 0) + state.xMin + state.xMax + state.yMin + state.yMax;
        if (state !== liveRangeView) {
          identityMismatch[0] = 1;
        }
      };
    };

    bus.subscribeRange(makeRangeListener(0));
    bus.subscribeRange(makeRangeListener(1));
    bus.subscribeRange(makeRangeListener(2));
    bus.subscribeRange(makeRangeListener(3));

    const runBatch = (): void => {
      for (let i = 0; i < ITERATIONS_PER_BATCH; i += 1) {
        const phase = i & 3;
        const xMin =
          phase === 0 ? 1550.375 : phase === 1 ? 1562.8125 : phase === 2 ? 1575.1875 : 1589.625;
        const xMax =
          phase === 0 ? 1560.375 : phase === 1 ? 1572.8125 : phase === 2 ? 1585.1875 : 1599.625;
        const yMin = phase === 0 ? -42.5 : phase === 1 ? -31.25 : phase === 2 ? -24.75 : -15.5;
        const yMax = phase === 0 ? -12.5 : phase === 1 ? -8.25 : phase === 2 ? -4.75 : -1.5;
        bus.publishRange("chart-a", xMin, xMax, yMin, yMax, true, "brushing");
      }
    };

    const { count, kinds, elapsedMs } = await measureGcEvents(runBatch, HOT_PATH_BATCHES);
    expect(count, kinds.join(", ")).toBe(0);
    expect(identityMismatch[0]).toBe(0);
    expect(counts[0]).toBeGreaterThanOrEqual(HOT_PATH_BATCHES * ITERATIONS_PER_BATCH);
    expect(counts[3]).toBe(counts[0]);
    expect(Number.isFinite(sums[0] ?? 0)).toBe(true);
    expect(Number.isFinite(elapsedMs) && elapsedMs >= 0).toBe(true);

    bus.dispose();
  }, 60_000);

  it("records 0 GC events across warmed-up 100k-sample resolveNearestSample() runs", async () => {
    const out = createSampleReadout();
    const identityMismatch = new Int32Array(1);

    const runBatch = (): void => {
      let acc = 0;
      for (let i = 0; i < ITERATIONS_PER_BATCH; i += 1) {
        // Smi & constant-pool targets against fractional `xOrigin = 1550.1234` exercise full
        // binary64 arithmetic and float64 readout writes without caller-side HeapNumber boxing.
        const targetX = 1551 + (i % 95);
        const result = resolveNearestSample(largePayload, targetX, out);
        if (result !== out) {
          identityMismatch[0] = 1;
        }
        acc += result.sampleIndex;
      }
      if (acc < 0) throw new Error("unreachable");
    };

    const { count, kinds, elapsedMs } = await measureGcEvents(runBatch, HOT_PATH_BATCHES);
    expect(count, kinds.join(", ")).toBe(0);
    expect(identityMismatch[0]).toBe(0);
    expect(Number.isFinite(elapsedMs) && elapsedMs >= 0).toBe(true);
  }, 60_000);

  it("records 0 GC events across warmed-up 4-trace resolveTraceCollectionReadout() runs", async () => {
    const out: TraceSampleReadout[] = [
      createTraceSampleReadout(),
      createTraceSampleReadout(),
      createTraceSampleReadout(),
      createTraceSampleReadout(),
    ];
    const slot0 = out[0];
    const slot1 = out[1];
    const slot2 = out[2];
    const slot3 = out[3];
    const identityMismatch = new Int32Array(1);

    const runBatch = (): void => {
      let acc = 0;
      for (let i = 0; i < ITERATIONS_PER_BATCH; i += 1) {
        const phase = i & 3;
        const targetX =
          phase === 0 ? 1552.375 : phase === 1 ? 1574.625 : phase === 2 ? 1598.125 : 1621.875;
        const countResolved = resolveTraceCollectionReadout(fourTraceCollection, targetX, out);
        acc += countResolved + out[0]!.sampleIndex + out[3]!.sampleIndex;
        if (
          out[0] !== slot0 ||
          out[1] !== slot1 ||
          out[2] !== slot2 ||
          out[3] !== slot3
        ) {
          identityMismatch[0] = 1;
        }
      }
      if (acc < 0) throw new Error("unreachable");
    };

    const { count, kinds, elapsedMs } = await measureGcEvents(runBatch, HOT_PATH_BATCHES);
    expect(count, kinds.join(", ")).toBe(0);
    expect(identityMismatch[0]).toBe(0);
    expect(Number.isFinite(elapsedMs) && elapsedMs >= 0).toBe(true);
  }, 60_000);
});
