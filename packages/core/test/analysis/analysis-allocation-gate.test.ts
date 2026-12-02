import {
  constants as perfConstants,
  performance as nodePerformance,
  type PerformanceEntry as NodePerformanceEntry,
  PerformanceObserver,
} from "node:perf_hooks";
import { beforeAll, describe, expect, it } from "vitest";
import {
  commitPayloadRevision,
  createSpectrumDataPayload,
  type MutableSpectrumDataPayload,
  type SpectrumDataPayload,
} from "../../src/payload/spectrum-data-payload.js";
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
  computeMarkerDelta,
  createEvaluatedMarker,
  createInterpolatedSample,
  createMarkerAnchor,
  createMarkerDeltaResult,
  createOpticalFsrResult,
  createOpticalFwhmResult,
  createOpticalQFactorResult,
  createPeakDetectionResult,
  createPeakDetectionScratch,
  createRefinedExtremum,
  detectPeaks,
  evaluateMarkerAnchor,
  evaluateMarkerAnchorOnCollection,
  extractOpticalFsr,
  extractOpticalFwhm,
  extractOpticalQFactor,
  interpolateSampleAtX,
  refineExtremumVertex,
  type MarkerDeltaOptions,
  type OpticalFsrOptions,
  type OpticalFwhmOptions,
  type OpticalQFactorOptions,
  type PeakDetectionOptions,
} from "../../src/analysis/index.js";

describe("analysis-allocation-gate harness", () => {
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

function buildCombPayload(sampleCount: number, yUnit: string): SpectrumDataPayload {
  const payload = createSpectrumDataPayload({
    capacity: sampleCount,
    xOrigin: 1550.0,
    xUnit: "nm",
    yUnit,
  }) as MutableSpectrumDataPayload;

  const spanNm = 8.0;
  const fsr = 0.8;
  const fcCoeff = 400;
  for (let i = 0; i < sampleCount; i += 1) {
    const u = (i / (sampleCount - 1)) * spanNm;
    payload.x[i] = u;
    const s = Math.sin((Math.PI * (u - 0.4)) / fsr);
    const t = 1 / (1 + fcCoeff * s * s);
    payload.y[i] = yUnit === "dBm" ? 10 * Math.log10(1e-6 + t) : t;
  }
  commitPayloadRevision(payload, sampleCount);
  return payload;
}

const payload100k = buildCombPayload(100_000, "dBm");
const payload10k = buildCombPayload(10_000, "dBm");

const axes: readonly YAxisRegistration[] = [
  { id: "y0", side: AXIS_SIDE_LEFT, domainMin: -70, domainMax: 5, scaleKind: Y_SCALE_KIND_LINEAR },
];
const collection: TraceCollection = createTraceCollection(
  [
    { id: "ch1", payload: payload100k, yAxisId: "y0", style: {} },
    { id: "ch2", payload: payload10k, yAxisId: "y0", style: {} },
  ],
  axes,
  1550.0,
  1558.0,
);

// Locate a concrete peak index in payload100k for refinement and FWHM gates
const bootstrapScratch = createPeakDetectionScratch(256);
const bootstrapPeaks = createPeakDetectionResult(64);
detectPeaks(payload100k, bootstrapScratch, bootstrapPeaks, { minProminence: 10 });
const primaryPeakIndex = bootstrapPeaks.peaks[2]!.sampleIndex;

const CONTROL_ITERATIONS = 10_000;
const CONTROL_BATCHES = 80;

// Deliberately allocates fresh result objects per iteration to prove the GC observer is live.
function runAllocatingControlBatch(): void {
  const sink: Array<{ found: boolean; x: number; y: number; fwhm: number }> = [];
  for (let i = 0; i < CONTROL_ITERATIONS; i += 1) {
    sink.push({
      found: true,
      x: 1550.4 + (i % 100) * 0.01,
      y: -12.5,
      fwhm: 0.025,
    });
  }
  sink.length = 0;
}

describe("allocation-gate: all five core analytical modules record 0 GC events", () => {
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

  it("1. interpolateSampleAtX and refineExtremumVertex record 0 GC events (10_000+ calls over 100k payload)", async () => {
    const sampleOut = createInterpolatedSample();
    const refinedOut = createRefinedExtremum();
    const mismatch = new Int32Array(1);

    const runBatch = (): void => {
      let acc = 0;
      for (let i = 0; i < 10_000; i += 1) {
        const phase = i & 3;
        const targetX =
          phase === 0 ? 1550.4125 : phase === 1 ? 1552.0125 : phase === 2 ? 1554.4125 : 1556.8125;
        const r1 = interpolateSampleAtX(payload100k, targetX, sampleOut);
        const r2 = refineExtremumVertex(payload100k, primaryPeakIndex, "peak", refinedOut);
        if (r1 !== sampleOut || r2 !== refinedOut) {
          mismatch[0] = 1;
        }
        acc += r1.leftIndex + r2.centerIndex;
      }
      if (acc < 0) throw new Error("unreachable");
    };

    const { count, kinds } = await measureGcEvents(runBatch, 10);
    expect(count, kinds.join(", ")).toBe(0);
    expect(mismatch[0]).toBe(0);
  }, 60_000);

  it("2. evaluateMarkerAnchor and evaluateMarkerAnchorOnCollection record 0 GC events (10_000+ calls)", async () => {
    const anchor1 = createMarkerAnchor({ id: "M1", x: 1552.0125, traceId: "ch1" });
    const anchor2 = createMarkerAnchor({ id: "M2", x: 1554.4125, traceId: "ch2" });
    const out = createEvaluatedMarker();
    const mismatch = new Int32Array(1);

    const runBatch = (): void => {
      let acc = 0;
      for (let i = 0; i < 10_000; i += 1) {
        const a = (i & 1) === 0 ? anchor1 : anchor2;
        const r1 = evaluateMarkerAnchor(a, payload100k, out);
        const r2 = evaluateMarkerAnchorOnCollection(a, collection, out);
        if (r1 !== out || r2 !== out) {
          mismatch[0] = 1;
        }
        acc += r1.leftIndex + r2.sourceRevision;
      }
      if (acc < 0) throw new Error("unreachable");
    };

    const { count, kinds } = await measureGcEvents(runBatch, 10);
    expect(count, kinds.join(", ")).toBe(0);
    expect(mismatch[0]).toBe(0);
  }, 60_000);

  it("3. computeMarkerDelta records 0 GC events across log-db and linear-power modes (10_000+ calls)", async () => {
    const out = createMarkerDeltaResult();
    const dbOpts: MarkerDeltaOptions = { xUnit: "nm", yUnit: "dBm" };
    const mwOpts: MarkerDeltaOptions = { xUnit: "nm", yUnit: "mW" };
    const mismatch = new Int32Array(1);

    const runBatch = (): void => {
      let ok = 0;
      for (let i = 0; i < 10_000; i += 1) {
        const r1 = computeMarkerDelta(1550.4, -10.5, 1551.2, -13.5, out, dbOpts);
        if (r1 !== out) mismatch[0] = 1;
        if (r1.valid) ok += 1;
        const r2 = computeMarkerDelta(1550.4, 4.0, 1551.2, 1.0, out, mwOpts);
        if (r2 !== out) mismatch[0] = 1;
        if (r2.valid) ok += 1;
      }
      if (ok === 0) throw new Error("unreachable");
    };

    const { count, kinds } = await measureGcEvents(runBatch, 10);
    expect(count, kinds.join(", ")).toBe(0);
    expect(mismatch[0]).toBe(0);
  }, 60_000);

  it("4. detectPeaks records 0 GC events (1_000+ calls over 10_000-sample multi-peak spectrum)", async () => {
    const scratch = createPeakDetectionScratch(512);
    const out = createPeakDetectionResult(64);
    const opts: PeakDetectionOptions = {
      polarity: "peak",
      minProminence: 10,
      minDistanceX: 0.2,
      refineVertices: true,
    };
    const mismatch = new Int32Array(1);

    const runBatch = (): void => {
      let total = 0;
      for (let i = 0; i < 100; i += 1) {
        const r = detectPeaks(payload10k, scratch, out, opts);
        if (r !== out) mismatch[0] = 1;
        total += r.count;
      }
      if (total === 0) throw new Error("unreachable");
    };

    const { count, kinds } = await measureGcEvents(runBatch, 10, 10);
    expect(count, kinds.join(", ")).toBe(0);
    expect(mismatch[0]).toBe(0);
  }, 60_000);

  it("5. extractOpticalFwhm, extractOpticalQFactor, and extractOpticalFsr record 0 GC events (10_000+ calls)", async () => {
    const fwhmOut = createOpticalFwhmResult();
    const qOut = createOpticalQFactorResult();
    const fsrOut = createOpticalFsrResult();
    const spacings = new Float64Array(16);

    const fwhmOpts: OpticalFwhmOptions = { baselineY: -60, refineExtremum: true };
    const qOpts: OpticalQFactorOptions = { xUnit: "nm", fsr: 0.8 };
    const fsrOpts: OpticalFsrOptions = { xUnit: "nm", spacingsOut: spacings };
    const mismatch = new Int32Array(1);

    const runBatch = (): void => {
      let validCount = 0;
      for (let i = 0; i < 10_000; i += 1) {
        const r1 = extractOpticalFwhm(payload100k, primaryPeakIndex, "peak", fwhmOut, fwhmOpts);
        const r2 = extractOpticalQFactor(1552.0, 0.025468, qOut, qOpts);
        const r3 = extractOpticalFsr(bootstrapPeaks, fsrOut, fsrOpts);
        if (r1 !== fwhmOut || r2 !== qOut || r3 !== fsrOut) {
          mismatch[0] = 1;
        }
        if (r1.valid && r2.valid && r3.valid) {
          validCount += 1;
        }
      }
      if (validCount === 0) throw new Error("unreachable");
    };

    const { count, kinds } = await measureGcEvents(runBatch, 4, 10);
    expect(count, kinds.join(", ")).toBe(0);
    expect(mismatch[0]).toBe(0);
  }, 60_000);
});
