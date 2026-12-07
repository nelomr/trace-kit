/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { asXBuffer, asYBuffer } from "@nmdevs/trace-kit-core";
import {
  OPTICAL_PRESET_IDS,
  STRESS_LAB_MAX_SAMPLES,
  STRESS_LAB_SAMPLE_PRESETS,
  createStressLabBufferPool,
  generateOpticalPreset,
  type OpticalGeneratorParams,
  type OpticalPresetId,
} from "../../src/views/stress-test-lab/generators.js";
import {
  FrameTelemetryRing,
  createFramePercentileSnapshot,
} from "../../src/views/stress-test-lab/telemetry.js";

const TEST_PARAMS: OpticalGeneratorParams = {
  seed: 0x1357_9bdf,
  spanNm: 20.0,
  noiseFloor: 0.015,
  centerOffsetNm: 10.0,
  fwhmNm: 1.2,
  amplitude: 1.0,
  fanoQ: 2.5,
  fsrNm: 2.0,
  finesseCoeff: 40.0,
  gaussianSigmaNm: 0.55,
};

async function countGcEvents(run: () => void, iterations = 30): Promise<number> {
  if (typeof globalThis.gc !== "function") {
    throw new Error("run with --expose-gc");
  }
  let events = 0;
  const observer = new PerformanceObserver((list) => {
    events += list.getEntriesByType("gc").length;
  });
  observer.observe({ entryTypes: ["gc"] });

  // Warm-up: let JIT tiering and any one-time initialization happen before measurement.
  for (let i = 0; i < 5; i += 1) {
    run();
  }
  globalThis.gc();
  await new Promise((resolve) => setTimeout(resolve, 0));
  events = 0;

  for (let i = 0; i < iterations; i += 1) {
    run();
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
  observer.disconnect();
  return events;
}

describe("stress-test-lab optical line-shape generators", () => {
  it.each<OpticalPresetId>(OPTICAL_PRESET_IDS)(
    "produces bit-identical finite outputs for %s with identical parameters and seed",
    (preset) => {
      const sampleCount = 4_096;
      const x1 = asXBuffer(new Float32Array(sampleCount));
      const y1 = asYBuffer(new Float32Array(sampleCount));
      const x2 = asXBuffer(new Float32Array(sampleCount));
      const y2 = asYBuffer(new Float32Array(sampleCount));

      const written1 = generateOpticalPreset(preset, x1, y1, sampleCount, TEST_PARAMS);
      const written2 = generateOpticalPreset(preset, x2, y2, sampleCount, TEST_PARAMS);

      expect(written1).toBe(sampleCount);
      expect(written2).toBe(sampleCount);

      for (let i = 0; i < sampleCount; i += 1) {
        const xv1 = x1[i]!;
        const yv1 = y1[i]!;
        expect(Number.isFinite(xv1)).toBe(true);
        expect(Number.isFinite(yv1)).toBe(true);
        expect(Object.is(xv1, x2[i])).toBe(true);
        expect(Object.is(yv1, y2[i])).toBe(true);
      }
    },
  );

  it("exhibits characteristic physical profiles for all four optical line shapes", () => {
    const sampleCount = 4_096;
    const noiseless: OpticalGeneratorParams = { ...TEST_PARAMS, noiseFloor: 0 };
    const x = asXBuffer(new Float32Array(sampleCount));
    const y = asYBuffer(new Float32Array(sampleCount));

    // 1. Lorentzian: symmetric peak around centerOffsetNm (10.0 nm)
    generateOpticalPreset("lorentzian", x, y, sampleCount, noiseless);
    const mid = Math.floor(sampleCount / 2);
    expect(y[mid]!).toBeGreaterThan(0.95);
    expect(Math.abs(y[mid - 200]! - y[mid + 200]!)).toBeLessThan(0.01);

    // 2. Fano (q = 2.5): asymmetric resonance with peak > wing and dip < wing
    generateOpticalPreset("fano", x, y, sampleCount, noiseless);
    let fanoMax = Number.NEGATIVE_INFINITY;
    let fanoMin = Number.POSITIVE_INFINITY;
    let fanoMaxIdx = 0;
    let fanoMinIdx = 0;
    for (let i = 0; i < sampleCount; i += 1) {
      const v = y[i]!;
      if (v > fanoMax) {
        fanoMax = v;
        fanoMaxIdx = i;
      }
      if (v < fanoMin) {
        fanoMin = v;
        fanoMinIdx = i;
      }
    }
    expect(fanoMax).toBeGreaterThan(0.95);
    expect(fanoMin).toBeLessThan(0.02);
    // With q > 0, peak is at eps = +1/q (above center) and dip is at eps = -q (below center).
    expect(fanoMaxIdx).toBeGreaterThan(fanoMinIdx);

    // 3. Fabry-Perot: periodic multi-fringe comb (FSR = 2.0 nm over 20.0 nm -> >= 9 local peaks)
    generateOpticalPreset("fabry-perot", x, y, sampleCount, noiseless);
    let localPeaks = 0;
    for (let i = 1; i < sampleCount - 1; i += 1) {
      if (y[i]! > 0.9 && y[i]! >= y[i - 1]! && y[i]! > y[i + 1]!) {
        localPeaks += 1;
      }
    }
    expect(localPeaks).toBeGreaterThanOrEqual(8);

    // 4. Gaussian: multi-peak comb (5 distinct peaks across the span)
    generateOpticalPreset("gaussian", x, y, sampleCount, noiseless);
    let gaussianPeaks = 0;
    for (let i = 1; i < sampleCount - 1; i += 1) {
      if (y[i]! > 0.5 && y[i]! >= y[i - 1]! && y[i]! > y[i + 1]!) {
        gaussianPeaks += 1;
      }
    }
    expect(gaussianPeaks).toBe(5);
  });

  it("reuses pre-allocated X/Y buffers with strict === identity across sample counts up to 1,000,000", () => {
    const pool = createStressLabBufferPool(STRESS_LAB_MAX_SAMPLES);
    const initialX = pool.payload.x;
    const initialY = pool.payload.y;
    let prevRevision = pool.payload.revision;

    for (const sampleCount of STRESS_LAB_SAMPLE_PRESETS) {
      const written = pool.populate("fano", sampleCount, TEST_PARAMS);
      expect(written).toBe(sampleCount);
      expect(pool.payload.x).toBe(initialX);
      expect(pool.payload.y).toBe(initialY);
      expect(pool.payload.sampleCount).toBe(sampleCount);
      expect(pool.payload.revision).toBeGreaterThan(prevRevision);
      prevRevision = pool.payload.revision;
    }
  });

  it.each<OpticalPresetId>(OPTICAL_PRESET_IDS)(
    "reports 0 GC events at 1,000,000 samples for %s after warm-up",
    async (preset) => {
      const pool = createStressLabBufferPool(STRESS_LAB_MAX_SAMPLES);
      const initialX = pool.payload.x;
      const initialY = pool.payload.y;

      const events = await countGcEvents(() => {
        pool.populate(preset, STRESS_LAB_MAX_SAMPLES, TEST_PARAMS);
      }, 10);

      expect(events).toBe(0);
      expect(pool.payload.x).toBe(initialX);
      expect(pool.payload.y).toBe(initialY);
    },
    60_000,
  );
});

describe("FrameTelemetryRing percentile accuracy & 0-GC gate", () => {
  it("handles 0 and 1 recorded samples safely without NaN or throwing", () => {
    const ring = new FrameTelemetryRing(128);
    const snap = createFramePercentileSnapshot();

    ring.readSnapshot(snap);
    expect(snap).toEqual({ count: 0, p50: 0, p95: 0, p99: 0 });

    ring.push(4.25);
    ring.readSnapshot(snap);
    expect(snap).toEqual({ count: 1, p50: 4.25, p95: 4.25, p99: 4.25 });

    // Non-finite and negative values are ignored safely.
    ring.push(Number.NaN);
    ring.push(Number.POSITIVE_INFINITY);
    ring.push(-5);
    ring.readSnapshot(snap);
    expect(snap).toEqual({ count: 1, p50: 4.25, p95: 4.25, p99: 4.25 });
  });

  it("computes exact nearest-rank p50/p95/p99 across wrap-around", () => {
    const capacity = 128;
    const ring = new FrameTelemetryRing(capacity);
    const allSamples: number[] = [];

    for (let i = 0; i < 300; i += 1) {
      // Deterministic non-monotonic series
      const sample = ((i * 37) % 100) * 0.25 + 1.0;
      allSamples.push(sample);
      ring.push(sample);
    }

    const recent = allSamples.slice(-capacity).sort((a, b) => a - b);
    const idx = (p: number): number =>
      Math.min(recent.length - 1, Math.max(0, Math.ceil((p / 100) * recent.length) - 1));

    const snap = createFramePercentileSnapshot();
    ring.readSnapshot(snap);

    expect(snap.count).toBe(capacity);
    expect(snap.p50).toBe(recent[idx(50)]);
    expect(snap.p95).toBe(recent[idx(95)]);
    expect(snap.p99).toBe(recent[idx(99)]);
    expect(snap.p50).toBeLessThanOrEqual(snap.p95);
    expect(snap.p95).toBeLessThanOrEqual(snap.p99);
  });

  it("reports 0 GC events during steady-state push and readSnapshot calls", async () => {
    const ring = new FrameTelemetryRing(128);
    const snap = createFramePercentileSnapshot();
    let tick = 0;

    const events = await countGcEvents(() => {
      for (let i = 0; i < 64; i += 1) {
        tick += 1;
        ring.push(((tick * 29) % 120) * 0.1 + 0.5);
      }
      ring.readSnapshot(snap);
    }, 50);

    expect(events).toBe(0);
    expect(snap.count).toBe(128);
    expect(snap.p50).toBeLessThanOrEqual(snap.p95);
    expect(snap.p95).toBeLessThanOrEqual(snap.p99);
  }, 60_000);
});
