import {
  constants as perfConstants,
  performance as nodePerformance,
  type PerformanceEntry as NodePerformanceEntry,
  PerformanceObserver,
} from "node:perf_hooks";
import { beforeAll, describe, expect, it } from "vitest";
import {
  MATRIX_AXIS_MONOTONIC,
  MATRIX_AXIS_UNIFORM,
  allocateMatrixBuffer,
  appendMatrixRow,
  computeMatrixStats,
  createMatrixDataPayload,
  createMatrixHitResult,
  createMatrixStats,
  createSpectrumDataPayload,
  createViewportTransform,
  downsampleMatrix,
  extractMatrixColSlice,
  extractMatrixColToPayload,
  extractMatrixRowSlice,
  extractMatrixRowToPayload,
  hitTestMatrixCss,
  hitTestMatrixPoint,
} from "../../src/index.js";

describe("heatmap-allocation-gate harness", () => {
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
  warmupBatches = 20,
): Promise<{ count: number; kinds: string[]; elapsedMs: number }> {
  const kinds: string[] = [];
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      kinds.push(kindName((entry as GcPerformanceEntry).detail?.kind));
    }
  });
  observer.observe({ entryTypes: ["gc"] });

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

// Preallocated 64x64 uniform & monotonic matrices
const ROWS = 64;
const COLS = 64;
const uniformBuf = allocateMatrixBuffer(ROWS * COLS);
const monoBuf = allocateMatrixBuffer(ROWS * COLS);
const xMono = new Float64Array(COLS);
const yMono = new Float64Array(ROWS);
for (let c = 0; c < COLS; c += 1) {
  xMono[c] = c * 0.5 + (c * c) * 0.01;
}
for (let r = 0; r < ROWS; r += 1) {
  yMono[r] = (ROWS - 1 - r) * 0.25;
}
for (let r = 0; r < ROWS; r += 1) {
  for (let c = 0; c < COLS; c += 1) {
    const idx = r * COLS + c;
    const v = idx % 31 === 0 ? Number.NaN : -40 + (r * 0.15) - (c * 0.05);
    uniformBuf[idx] = v;
    monoBuf[idx] = v;
  }
}

const uniformPayload = createMatrixDataPayload({
  rows: ROWS,
  cols: COLS,
  values: uniformBuf,
  valueOrigin: 100,
  xAxisKind: MATRIX_AXIS_UNIFORM,
  xOrigin: 1550,
  xStart: 0,
  xStep: 0.1,
  yAxisKind: MATRIX_AXIS_UNIFORM,
  yOrigin: 0,
  yStart: 0,
  yStep: 0.2,
});

const monotonicPayload = createMatrixDataPayload({
  rows: ROWS,
  cols: COLS,
  values: monoBuf,
  valueOrigin: 100,
  xAxisKind: MATRIX_AXIS_MONOTONIC,
  xOrigin: 1550,
  xValues: xMono,
  yAxisKind: MATRIX_AXIS_MONOTONIC,
  yOrigin: 0,
  yValues: yMono,
});

const viewport = createViewportTransform({
  cssWidth: 640,
  cssHeight: 480,
  dpr: 1,
  insetLeft: 40,
  insetRight: 20,
  insetTop: 20,
  insetBottom: 40,
  xDomainMin: 1549.95,
  xDomainMax: 1556.35,
  yDomainMin: -0.1,
  yDomainMax: 12.7,
  xOrigin: 1550,
});

const CONTROL_ITERATIONS = 10_000;
const CONTROL_BATCHES = 80;

function runAllocatingControlBatch(): void {
  const sink: Array<{ row: number; col: number; xPhys: number; yPhys: number; value: number }> = [];
  for (let i = 0; i < CONTROL_ITERATIONS; i += 1) {
    sink.push({
      row: i % ROWS,
      col: i % COLS,
      xPhys: 1550 + (i % COLS) * 0.1,
      yPhys: (i % ROWS) * 0.2,
      value: 60 + i * 0.001,
    });
  }
  sink.length = 0;
}

describe("allocation-gate: heatmap core hot paths record 0 GC events", () => {
  beforeAll(async () => {
    const { count } = await measureGcEvents(runAllocatingControlBatch, CONTROL_BATCHES, 5);
    if (count === 0) {
      throw new Error("allocating control reported 0 GC events; the GC gate is blind.");
    }
  }, 60_000);

  it("live allocating control records > 0 GC events", async () => {
    const { count, elapsedMs } = await measureGcEvents(
      runAllocatingControlBatch,
      CONTROL_BATCHES,
      5,
    );
    expect(count).toBeGreaterThan(0);
    expect(Number.isFinite(elapsedMs) && elapsedMs >= 0).toBe(true);
  }, 60_000);

  it("1. hitTestMatrixPoint (uniform & monotonic) and hitTestMatrixCss record 0 GC events (50_000 queries)", async () => {
    const hitOut = createMatrixHitResult();
    const runBatch = (): void => {
      let acc = 0;
      for (let i = 0; i < 50_000; i += 1) {
        const x = 1550 + (i % COLS) * 0.1;
        const y = ((i >> 2) % ROWS) * 0.2;
        if (hitTestMatrixPoint(uniformPayload, x, y, hitOut)) {
          acc += hitOut.flatIndex;
        }
        const mx = 1550 + xMono[i % COLS]!;
        const my = yMono[(i >> 2) % ROWS]!;
        if (hitTestMatrixPoint(monotonicPayload, mx, my, hitOut)) {
          acc += hitOut.flatIndex;
        }
        const cssX = 40 + (i % 580);
        const cssY = 20 + ((i >> 1) % 420);
        if (hitTestMatrixCss(uniformPayload, viewport, cssX, cssY, hitOut)) {
          acc += hitOut.row;
        }
      }
      if (acc < 0) throw new Error("unreachable");
    };

    const { count, kinds } = await measureGcEvents(runBatch, 4);
    expect(count, kinds.join(", ")).toBe(0);
  }, 60_000);

  it("2. extractMatrixRowSlice, extractMatrixColSlice, extractMatrixRowToPayload, and extractMatrixColToPayload record 0 GC events (10_000 invocations)", async () => {
    const outX = new Float32Array(COLS);
    const outY = new Float32Array(COLS);
    const targetRow = createSpectrumDataPayload({
      capacity: COLS,
      xOrigin: 1550,
      xUnit: "nm",
      yUnit: "dBm",
    });
    const targetCol = createSpectrumDataPayload({
      capacity: ROWS,
      xOrigin: 0,
      xUnit: "V",
      yUnit: "dBm",
    });

    const runBatch = (): void => {
      let acc = 0;
      for (let i = 0; i < 10_000; i += 1) {
        const r = i % ROWS;
        const c = i % COLS;
        acc += extractMatrixRowSlice(uniformPayload, r, outX, outY);
        acc += extractMatrixColSlice(uniformPayload, c, outX, outY);
        acc += extractMatrixRowToPayload(uniformPayload, r, targetRow);
        acc += extractMatrixColToPayload(uniformPayload, c, targetCol);
      }
      if (acc <= 0) throw new Error("unreachable");
    };

    const { count, kinds } = await measureGcEvents(runBatch, 4);
    expect(count, kinds.join(", ")).toBe(0);
  }, 60_000);

  it("3. computeMatrixStats records 0 GC events (5_000 invocations over 64x64 matrix)", async () => {
    const statsOut = createMatrixStats();
    const runBatch = (): void => {
      let acc = 0;
      for (let i = 0; i < 5_000; i += 1) {
        computeMatrixStats(uniformPayload, statsOut);
        acc += statsOut.finiteCount;
      }
      if (acc <= 0) throw new Error("unreachable");
    };

    const { count, kinds } = await measureGcEvents(runBatch, 3, 10);
    expect(count, kinds.join(", ")).toBe(0);
  }, 60_000);

  it("4. appendMatrixRow (10_000 appends) and downsampleMatrix (2_000 reductions) record 0 GC events", async () => {
    const streamPayload = createMatrixDataPayload({
      rows: ROWS,
      cols: COLS,
      values: allocateMatrixBuffer(ROWS * COLS),
      valueOrigin: 100,
    });
    const incomingRow = new Float32Array(COLS);
    for (let c = 0; c < COLS; c += 1) incomingRow[c] = -35 + c * 0.1;
    const downOut = new Float32Array(16 * 16);

    const runBatch = (): void => {
      let acc = 0;
      for (let i = 0; i < 10_000; i += 1) {
        acc += appendMatrixRow(streamPayload, incomingRow);
      }
      for (let i = 0; i < 2_000; i += 1) {
        acc += downsampleMatrix(uniformPayload, 16, 16, downOut, "mean");
        acc += downsampleMatrix(uniformPayload, 16, 16, downOut, "max");
      }
      if (acc <= 0) throw new Error("unreachable");
    };

    const { count, kinds } = await measureGcEvents(runBatch, 3, 10);
    expect(count, kinds.join(", ")).toBe(0);
  }, 60_000);
});
