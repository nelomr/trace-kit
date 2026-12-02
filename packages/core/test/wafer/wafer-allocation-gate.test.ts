import {
  constants as perfConstants,
  performance as nodePerformance,
  type PerformanceEntry as NodePerformanceEntry,
  PerformanceObserver,
} from "node:perf_hooks";
import { beforeAll, describe, expect, it } from "vitest";
import {
  COLOR_SCALE_NORM_LINEAR,
  COLOR_SCALE_NORM_LOG,
  COLOR_SCALE_NORM_SYMMETRIC,
  COLOR_SCALE_OVERFLOW_CLAMP,
  COLOR_SCALE_OVERFLOW_CLIP,
  DEFAULT_EXCLUDED_RGBA,
  DEFAULT_NAN_RGBA,
  DEFAULT_OVERFLOW_RGBA,
  DEFAULT_UNDERFLOW_RGBA,
  createColorScaleLut,
  createColorScaleSampleResult,
  fillCategoricalBinLut,
  fillColorScaleLut,
  normalizeColorScaleValue,
  prepareColorScaleDomain,
  sampleColorScaleLutRgba,
  type CategoricalBinColor,
  type ColorScaleSpec,
} from "../../src/colormap/index.js";
import {
  WAFER_DIE_STATUS_FAIL,
  WAFER_DIE_STATUS_VALID,
  commitWaferMapRevision,
  computeWaferBinSummary,
  computeWaferDelta,
  computeWaferHistogram,
  computeWaferRadialProfile,
  computeWaferYieldSummary,
  createMutableWaferViewportState,
  createWaferBinSummaryMeta,
  createWaferDeltaStats,
  createWaferGeometry,
  createWaferHistogramMeta,
  createWaferRadialProfile,
  createWaferViewportTransform,
  createWaferYieldSummary,
  generateWaferGridPayload,
  hitTestWaferGrid,
  hitTestWaferMm,
  panWaferViewportByCss,
  projectWaferMmToCss,
  unprojectWaferCssToMm,
  zoomWaferViewportAtCss,
} from "../../src/wafer/index.js";

describe("wafer-allocation-gate harness", () => {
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
  warmupBatches = 30,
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

// Build 10,000+ die uniform 300mm wafer payload pair
const uniformGeom = createWaferGeometry({
  diameterMm: 300,
  dieWidthMm: 2.5,
  dieHeightMm: 2.5,
  scribeXMm: 0.1,
  scribeYMm: 0.1,
  edgeExclusionMm: 3.0,
});
const payload10kA = generateWaferGridPayload(uniformGeom, { valueOrigin: 1550.0 });
const payload10kB = generateWaferGridPayload(uniformGeom, { valueOrigin: 1550.0 });

for (let i = 0; i < payload10kA.dieCount; i += 1) {
  const x = payload10kA.xMm[i]!;
  const y = payload10kA.yMm[i]!;
  const rSq = x * x + y * y;
  payload10kA.values[i] = 10.0 - 0.0002 * rSq + ((i & 7) - 3) * 0.02;
  payload10kA.bins[i] = (i % 8) + 1;
  if (payload10kA.status[i] === WAFER_DIE_STATUS_VALID && i % 17 === 0) {
    payload10kA.status[i] = WAFER_DIE_STATUS_FAIL;
  }
  payload10kB.values[i] = 9.95 - 0.0002 * rSq;
  payload10kB.bins[i] = (i % 8) + 1;
}
commitWaferMapRevision(payload10kA);
commitWaferMapRevision(payload10kB);

// Build non-uniform street table wafer payload
const nonUniformColEdges = new Float64Array(101);
const nonUniformRowEdges = new Float64Array(101);
for (let i = 0; i <= 100; i += 1) {
  nonUniformColEdges[i] = -150 + i * 3 + (i > 0 && i < 100 ? (i & 1) * 0.35 : 0);
  nonUniformRowEdges[i] = -150 + i * 3 + (i > 0 && i < 100 ? ((i + 1) & 1) * 0.35 : 0);
}
const nonUniformGeom = createWaferGeometry({
  diameterMm: 300,
  dieWidthMm: 2.5,
  dieHeightMm: 2.5,
  scribeXMm: 0.1,
  scribeYMm: 0.1,
  edgeExclusionMm: 3.0,
  colEdgesMm: nonUniformColEdges,
  rowEdgesMm: nonUniformRowEdges,
});
const nonUniformPayload = generateWaferGridPayload(nonUniformGeom);

const CONTROL_ITERATIONS = 10_000;
const CONTROL_BATCHES = 80;

function runAllocatingControlBatch(): void {
  const sink: Array<{ dieIndex: number; xMm: number; yMm: number; value: number }> = [];
  for (let i = 0; i < CONTROL_ITERATIONS; i += 1) {
    sink.push({
      dieIndex: i,
      xMm: (i % 100) * 1.5,
      yMm: (i % 80) * 1.5,
      value: 1550.0 + i * 0.001,
    });
  }
  sink.length = 0;
}

describe("allocation-gate: colormap and wafer hot paths record 0 GC events", () => {
  beforeAll(async () => {
    expect(payload10kA.dieCount).toBeGreaterThan(10_000);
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

  it("1. fillColorScaleLut, fillCategoricalBinLut, normalizeColorScaleValue, and sampleColorScaleLutRgba record 0 GC events", async () => {
    const lut = createColorScaleLut();
    const catLut = createColorScaleLut();
    const rgbaOut = new Uint8Array(4);
    const sample = createColorScaleSampleResult();
    const viridisSpec: ColorScaleSpec = { preset: "viridis", reverse: false };
    const plasmaSpec: ColorScaleSpec = { preset: "plasma", reverse: true };
    const catEntries: readonly CategoricalBinColor[] = [
      { bin: 1, rgba: [0, 200, 80, 255] },
      { bin: 2, rgba: [220, 40, 40, 255] },
      { bin: 3, rgba: [240, 180, 20, 255] },
    ];
    const linDomain = prepareColorScaleDomain({
      mode: COLOR_SCALE_NORM_LINEAR,
      min: -5,
      max: 15,
      overflow: COLOR_SCALE_OVERFLOW_CLAMP,
    });
    const logDomain = prepareColorScaleDomain({
      mode: COLOR_SCALE_NORM_LOG,
      min: 0.1,
      max: 1000,
      overflow: COLOR_SCALE_OVERFLOW_CLIP,
    });
    const symDomain = prepareColorScaleDomain({
      mode: COLOR_SCALE_NORM_SYMMETRIC,
      center: 0,
      halfSpan: 10,
      overflow: COLOR_SCALE_OVERFLOW_CLIP,
    });

    const runBatch = (): void => {
      let acc = 0;
      for (let i = 0; i < 10_000; i += 1) {
        if ((i & 255) === 0) {
          fillColorScaleLut((i & 512) === 0 ? viridisSpec : plasmaSpec, lut);
          fillCategoricalBinLut(catEntries, DEFAULT_NAN_RGBA, catLut);
        }
        const phase = i & 3;
        if (phase === 0) {
          normalizeColorScaleValue((i % 200) * 0.1 - 5, linDomain, sample);
        } else if (phase === 1) {
          normalizeColorScaleValue(0.1 + (i % 500), logDomain, sample);
        } else if (phase === 2) {
          normalizeColorScaleValue((i % 25) - 12, symDomain, sample);
        } else {
          normalizeColorScaleValue(Number.NaN, linDomain, sample);
        }
        sampleColorScaleLutRgba(
          lut,
          sample,
          DEFAULT_NAN_RGBA,
          DEFAULT_EXCLUDED_RGBA,
          DEFAULT_UNDERFLOW_RGBA,
          DEFAULT_OVERFLOW_RGBA,
          rgbaOut,
        );
        acc += rgbaOut[0]! + rgbaOut[3]!;
      }
      if (acc < 0) throw new Error("unreachable");
    };

    const { count, kinds } = await measureGcEvents(runBatch, 6);
    expect(count, kinds.join(", ")).toBe(0);
  }, 60_000);

  it("2. hitTestWaferGrid and hitTestWaferMm (uniform and non-uniform) record 0 GC events (50_000 queries)", async () => {
    const runBatch = (): void => {
      let acc = 0;
      for (let i = 0; i < 50_000; i += 1) {
        const r = (i % 40) - 20;
        const c = ((i >> 2) % 40) - 20;
        const x = ((i % 200) - 100) * 1.1;
        const y = (((i >> 3) % 200) - 100) * 1.1;
        acc += hitTestWaferGrid(payload10kA, r, c);
        acc += hitTestWaferMm(payload10kA, x, y, (i & 1) === 0);
        acc += hitTestWaferMm(nonUniformPayload, x, y, false);
      }
      if (acc === -999_999_999) throw new Error("unreachable");
    };

    const { count, kinds } = await measureGcEvents(runBatch, 4);
    expect(count, kinds.join(", ")).toBe(0);
  }, 60_000);

  it("3. projectWaferMmToCss, unprojectWaferCssToMm, zoomWaferViewportAtCss, panWaferViewportByCss record 0 GC events (50_000 calls)", async () => {
    const transform = createWaferViewportTransform({
      diameterMm: 300,
      cssWidth: 960,
      cssHeight: 640,
      dpr: 2,
      zoom: 1.5,
      panXMm: 5,
      panYMm: -3,
    });
    const pt = { x: 0, y: 0 };
    const state = createMutableWaferViewportState();

    const runBatch = (): void => {
      let acc = 0;
      for (let i = 0; i < 50_000; i += 1) {
        const xMm = ((i % 200) - 100) * 1.2;
        const yMm = (((i >> 2) % 200) - 100) * 1.2;
        projectWaferMmToCss(transform, xMm, yMm, pt);
        unprojectWaferCssToMm(transform, pt.x, pt.y, pt);
        zoomWaferViewportAtCss(transform, state, 480 + (i & 63), 320 - (i & 63), 1.25, 0.5, 128);
        panWaferViewportByCss(transform, state, (i & 15) - 7, ((i >> 1) & 15) - 7);
        acc += pt.x + state.zoom;
      }
      if (!Number.isFinite(acc)) throw new Error("unreachable");
    };

    const { count, kinds } = await measureGcEvents(runBatch, 4);
    expect(count, kinds.join(", ")).toBe(0);
  }, 60_000);

  it("4. all five wafer analytics kernels record 0 GC events over 10_000+ die payload", async () => {
    const yieldOut = createWaferYieldSummary();
    const histCounts = new Uint32Array(32);
    const histMeta = createWaferHistogramMeta();
    const binCounts = new Uint32Array(16);
    const binMeta = createWaferBinSummaryMeta();
    const radialOut = createWaferRadialProfile(8);
    const deltaOut = new Float32Array(payload10kA.dieCount);
    const deltaStats = createWaferDeltaStats();

    const runBatch = (): void => {
      let acc = 0;
      for (let i = 0; i < 10; i += 1) {
        computeWaferYieldSummary(payload10kA, yieldOut);
        computeWaferHistogram(payload10kA, 1554, 1561, histCounts, histMeta);
        computeWaferBinSummary(payload10kA, binCounts, binMeta);
        computeWaferRadialProfile(payload10kA, radialOut);
        computeWaferDelta(payload10kA, payload10kB, deltaOut, deltaStats);
        acc +=
          yieldOut.pass +
          histMeta.inRangeCount +
          binMeta.totalBinned +
          radialOut.counts[0]! +
          deltaStats.matchedCount;
      }
      if (acc <= 0) throw new Error("unreachable");
    };

    const { count, kinds } = await measureGcEvents(runBatch, 6, 15);
    expect(count, kinds.join(", ")).toBe(0);
  }, 60_000);
});
