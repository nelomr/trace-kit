import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  createTraceCollection,
  type TraceCollection,
} from "../../src/payload/trace-collection.js";
import type { SpectrumDataPayload } from "../../src/payload/spectrum-data-payload.js";
import {
  AXIS_SIDE_LEFT,
  createViewportTransform,
  projectAbsoluteX,
  projectX,
  unprojectX,
  Y_SCALE_KIND_LINEAR,
  type YAxisRegistration,
} from "../../src/viewport/index.js";
import {
  createSampleReadout,
  createTraceSampleReadout,
  resolveNearestSample,
  resolveTraceCollectionReadout,
  type SampleReadout,
  type TraceSampleReadout,
} from "../../src/sync/nearest-sample.js";
import { buildPayload } from "../support/payload-builder.js";

/**
 * Exhaustive O(N) binary64 reference oracle matching the normative `resolveNearestSample` contract:
 * - Strictly below firstX -> clamps to start, inBounds = false
 * - Strictly above lastX -> clamps to end - 1, inBounds = false
 * - Within [firstX, lastX] -> minimum |x[i] - targetX|, lower index wins on ties
 */
function linearNearestOracle(
  payload: SpectrumDataPayload,
  targetX: number,
  start = 0,
  end = payload.sampleCount,
): SampleReadout {
  if (start >= end || !Number.isFinite(targetX)) {
    return {
      found: false,
      sampleIndex: -1,
      x: Number.NaN,
      y: Number.NaN,
      dx: Number.NaN,
      isGap: false,
      inBounds: false,
    };
  }
  const origin = payload.xOrigin;
  const firstX = origin + (payload.x[start] as number);
  const lastX = origin + (payload.x[end - 1] as number);

  let chosen: number;
  let inBounds: boolean;
  if (targetX < firstX) {
    chosen = start;
    inBounds = false;
  } else if (targetX > lastX) {
    chosen = end - 1;
    inBounds = false;
  } else {
    inBounds = true;
    chosen = start;
    let bestDist = Math.abs(firstX - targetX);
    for (let i = start + 1; i < end; i += 1) {
      const sampleX = origin + (payload.x[i] as number);
      const dist = Math.abs(sampleX - targetX);
      if (dist < bestDist) {
        bestDist = dist;
        chosen = i;
      }
    }
  }

  const chosenX = origin + (payload.x[chosen] as number);
  const rawY = payload.y[chosen] as number;
  const isGap = !Number.isFinite(rawY);
  return {
    found: true,
    sampleIndex: chosen,
    x: chosenX,
    y: isGap ? Number.NaN : rawY,
    dx: chosenX - targetX,
    isGap,
    inBounds,
  };
}

/** Wraps payload.x in a Proxy that counts numeric element reads to verify O(log N) probe bound. */
function withProbeCounter(payload: SpectrumDataPayload): {
  tracked: SpectrumDataPayload;
  getProbes: () => number;
} {
  let probes = 0;
  const xProxy = new Proxy(payload.x, {
    get(target, prop): number | undefined {
      if (typeof prop === "string") {
        if (prop === "length") {
          return target.length;
        }
        if (/^\d+$/.test(prop)) {
          probes += 1;
          return target[Number(prop)];
        }
      }
      return undefined;
    },
  });
  const tracked: SpectrumDataPayload = {
    ...payload,
    x: xProxy,
  };
  return { tracked, getProbes: () => probes };
}

describe("projectAbsoluteX", () => {
  it("aligns identical physical X across differing xOrigin and xOrigin === 0", () => {
    const transformA = createViewportTransform({
      cssWidth: 600,
      cssHeight: 300,
      dpr: 1,
      insetLeft: 60,
      insetRight: 40,
      insetTop: 20,
      insetBottom: 30,
      xDomainMin: 1550,
      xDomainMax: 1560,
      yDomainMin: -60,
      yDomainMax: 0,
      xOrigin: 1550,
    });
    const transformB = createViewportTransform({
      cssWidth: 600,
      cssHeight: 300,
      dpr: 1,
      insetLeft: 60,
      insetRight: 40,
      insetTop: 20,
      insetBottom: 30,
      xDomainMin: 1550,
      xDomainMax: 1560,
      yDomainMin: -60,
      yDomainMax: 0,
      xOrigin: 0,
    });

    expect(projectAbsoluteX(transformA, 1555.0)).toBe(310);
    expect(projectAbsoluteX(transformB, 1555.0)).toBe(310);
    expect(projectAbsoluteX(transformA, 1555.0)).toBe(projectX(transformA, 5.0));
    expect(unprojectX(transformA, projectAbsoluteX(transformA, 1553.25))).toBeCloseTo(1553.25, 12);
    expect(unprojectX(transformB, projectAbsoluteX(transformB, 1553.25))).toBeCloseTo(1553.25, 12);
  });

  it("matches projectX with high-DPR transforms and large binary64 xOrigin", () => {
    const origin = 1.93e14;
    const t = createViewportTransform({
      cssWidth: 800,
      cssHeight: 400,
      dpr: 2,
      insetLeft: 50,
      insetRight: 20,
      insetTop: 10,
      insetBottom: 30,
      xDomainMin: origin,
      xDomainMax: origin + 1000,
      yDomainMin: 0,
      yDomainMax: 100,
      xOrigin: origin,
    });

    const offset = 250;
    expect(projectAbsoluteX(t, origin + offset)).toBe(projectX(t, offset));
  });
});

describe("resolveNearestSample", () => {
  it("initializes createSampleReadout with clean not-found sentinel values", () => {
    const out = createSampleReadout();
    expect(out.found).toBe(false);
    expect(out.sampleIndex).toBe(-1);
    expect(Number.isNaN(out.x)).toBe(true);
    expect(Number.isNaN(out.y)).toBe(true);
    expect(Number.isNaN(out.dx)).toBe(true);
    expect(out.isGap).toBe(false);
    expect(out.inBounds).toBe(false);
  });

  it("returns clean not-found readout for empty payload and non-finite targetX", () => {
    const empty = buildPayload({ x: [] });
    const populated = buildPayload({
      xOrigin: 1550,
      x: Float32Array.of(0, 1, 2),
      y: Float32Array.of(-10, -20, -30),
    });
    const out = createSampleReadout();

    // Seed with non-default values to confirm full overwrite on not-found
    resolveNearestSample(populated, 1551, out);
    expect(out.found).toBe(true);

    const resEmpty = resolveNearestSample(empty, 1551, out);
    expect(resEmpty).toBe(out);
    expect(out.found).toBe(false);
    expect(out.sampleIndex).toBe(-1);
    expect(Number.isNaN(out.x)).toBe(true);
    expect(Number.isNaN(out.y)).toBe(true);
    expect(Number.isNaN(out.dx)).toBe(true);
    expect(out.isGap).toBe(false);
    expect(out.inBounds).toBe(false);

    for (const badTarget of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      resolveNearestSample(populated, 1551, out);
      expect(out.found).toBe(true);

      const resBad = resolveNearestSample(populated, badTarget, out);
      expect(resBad).toBe(out);
      expect(out.found).toBe(false);
      expect(out.sampleIndex).toBe(-1);
      expect(Number.isNaN(out.x)).toBe(true);
      expect(Number.isNaN(out.y)).toBe(true);
      expect(Number.isNaN(out.dx)).toBe(true);
      expect(out.isGap).toBe(false);
      expect(out.inBounds).toBe(false);
    }
  });

  it("breaks exact midpoint ties deterministically in favor of the lower index", () => {
    const payload = buildPayload({
      xOrigin: 1550,
      x: Float32Array.of(0, 2, 4),
      y: Float32Array.of(-10, -20, -30),
    });
    const out = createSampleReadout();

    const result = resolveNearestSample(payload, 1551.0, out);
    expect(result).toBe(out);
    expect(out).toEqual({
      found: true,
      sampleIndex: 0,
      x: 1550,
      y: -10,
      dx: -1,
      isGap: false,
      inBounds: true,
    });

    resolveNearestSample(payload, 1553.0, out);
    expect(out).toEqual({
      found: true,
      sampleIndex: 1,
      x: 1552,
      y: -20,
      dx: -1,
      isGap: false,
      inBounds: true,
    });
  });

  it("clamps out-of-bounds queries with inBounds false and exact signed dx", () => {
    const payload = buildPayload({
      xOrigin: 1550,
      x: Float32Array.of(0, 2, 4),
      y: Float32Array.of(-10, -20, -30),
    });
    const out = createSampleReadout();

    resolveNearestSample(payload, 1548.5, out);
    expect(out).toEqual({
      found: true,
      sampleIndex: 0,
      x: 1550,
      y: -10,
      dx: 1.5,
      isGap: false,
      inBounds: false,
    });

    resolveNearestSample(payload, 1550.0, out);
    expect(out.inBounds).toBe(true);
    expect(out.sampleIndex).toBe(0);
    expect(out.dx).toBe(0);

    resolveNearestSample(payload, 1554.0, out);
    expect(out.inBounds).toBe(true);
    expect(out.sampleIndex).toBe(2);
    expect(out.dx).toBe(0);

    resolveNearestSample(payload, 1556.25, out);
    expect(out).toEqual({
      found: true,
      sampleIndex: 2,
      x: 1554,
      y: -30,
      dx: -2.25,
      isGap: false,
      inBounds: false,
    });
  });

  it("preserves binary64 precision for large optical frequency xOrigin (1.9e14 Hz)", () => {
    const origin = 1.9e14;
    const payload = buildPayload({
      xOrigin: origin,
      x: Float32Array.of(0, 100, 200, 300),
      y: Float32Array.of(-5, -15, -25, -35),
    });
    const out = createSampleReadout();

    resolveNearestSample(payload, origin + 199.75, out);
    expect(out.found).toBe(true);
    expect(out.sampleIndex).toBe(2);
    expect(out.x).toBe(origin + 200);
    expect(out.y).toBe(-25);
    expect(out.dx).toBeCloseTo(0.25, 10);
    expect(out.inBounds).toBe(true);
  });

  it("preserves NaN / non-finite gap sentinels without interpolating or skipping to a farther sample", () => {
    const payload = buildPayload({
      xOrigin: 1500,
      x: Float32Array.of(0, 1, 2, 3),
      y: Float32Array.of(-10, Number.NaN, Number.POSITIVE_INFINITY, -30),
    });
    const out = createSampleReadout();

    resolveNearestSample(payload, 1501.1, out);
    expect(out.found).toBe(true);
    expect(out.sampleIndex).toBe(1);
    expect(out.x).toBe(1501);
    expect(Number.isNaN(out.y)).toBe(true);
    expect(out.dx).toBeCloseTo(-0.1, 10);
    expect(out.isGap).toBe(true);
    expect(out.inBounds).toBe(true);

    resolveNearestSample(payload, 1502.0, out);
    expect(out.found).toBe(true);
    expect(out.sampleIndex).toBe(2);
    expect(Number.isNaN(out.y)).toBe(true);
    expect(out.isGap).toBe(true);
    expect(out.inBounds).toBe(true);
  });

  it("respects [startIndex, endIndex) sub-range clamping and stale-tail isolation", () => {
    const payload = buildPayload({
      xOrigin: 100,
      x: Float32Array.of(0, 1, 2, 3, 4, 5),
      y: Float32Array.of(10, 20, 30, 40, 50, 60),
      capacity: 10,
      staleTail: 2.5,
    });
    const out = createSampleReadout();

    resolveNearestSample(payload, 100.5, out, { startIndex: 2, endIndex: 5 });
    expect(out).toEqual({
      found: true,
      sampleIndex: 2,
      x: 102,
      y: 30,
      dx: 1.5,
      isGap: false,
      inBounds: false,
    });

    resolveNearestSample(payload, 105.0, out, { startIndex: 2, endIndex: 5 });
    expect(out).toEqual({
      found: true,
      sampleIndex: 4,
      x: 104,
      y: 50,
      dx: -1,
      isGap: false,
      inBounds: false,
    });

    // Clamped out-of-range bounds still work cleanly
    resolveNearestSample(payload, 105.0, out, { startIndex: -10, endIndex: 999 });
    expect(out.found).toBe(true);
    expect(out.sampleIndex).toBe(5);
    expect(out.inBounds).toBe(true);

    // Inverted / empty sub-range returns not-found
    resolveNearestSample(payload, 102.0, out, { startIndex: 4, endIndex: 4 });
    expect(out.found).toBe(false);
    expect(out.sampleIndex).toBe(-1);

    resolveNearestSample(payload, 102.0, out, { startIndex: 5, endIndex: 2 });
    expect(out.found).toBe(false);
    expect(out.sampleIndex).toBe(-1);
  });

  it("matches the O(N) linear oracle bit-for-bit across fast-check cases and obeys <= ceil(log2(n + 1)) probes", () => {
    const originArb = fc.oneof(
      fc.constant(0),
      fc.constant(1550),
      fc.constant(1e9),
      fc.constant(1.9e14),
      fc.double({ noNaN: true, noDefaultInfinity: true, min: -1e6, max: 1e6 }),
    );

    const yValArb = fc.oneof(
      fc.float({ noNaN: true, noDefaultInfinity: true, min: -1e3, max: 1e3 }),
      fc.constant(Number.NaN),
    );

    fc.assert(
      fc.property(
        originArb,
        fc.integer({ min: 1, max: 4_096 }),
        fc.double({ noNaN: true, noDefaultInfinity: true, min: 0.05, max: 50 }),
        fc.double({ noNaN: true, noDefaultInfinity: true, min: -0.25, max: 1.25 }),
        fc.array(yValArb, { minLength: 1, maxLength: 32 }),
        (xOrigin, length, step, normalizedTarget, yPattern) => {
          // Construct strictly increasing offsets with spacing >= 1 ULP at xOrigin
          const minUlp = Math.max(1, Math.abs(xOrigin) * 1e-13);
          const effectiveStep = Math.max(step, minUlp);
          const xArr = new Float32Array(length);
          const yArr = new Float32Array(length);
          let prevAbs = Number.NEGATIVE_INFINITY;
          for (let i = 0; i < length; i += 1) {
            const offset = i * effectiveStep;
            xArr[i] = offset;
            const absX = xOrigin + (xArr[i] as number);
            if (absX <= prevAbs) {
              // Skip degenerately collapsed f32/f64 step
              return true;
            }
            prevAbs = absX;
            yArr[i] = yPattern[i % yPattern.length] ?? 0;
          }

          const payload = buildPayload({ x: xArr, y: yArr, xOrigin });
          const firstX = xOrigin + (payload.x[0] as number);
          const lastX = xOrigin + (payload.x[length - 1] as number);
          const span = Math.max(effectiveStep, lastX - firstX);
          const targetX = firstX + normalizedTarget * span;

          const { tracked, getProbes } = withProbeCounter(payload);
          const out = createSampleReadout();
          resolveNearestSample(tracked, targetX, out);

          const expected = linearNearestOracle(payload, targetX);
          const maxProbes = Math.ceil(Math.log2(length + 1));

          expect(getProbes()).toBeLessThanOrEqual(maxProbes);
          expect(out.found).toBe(expected.found);
          expect(out.sampleIndex).toBe(expected.sampleIndex);
          expect(out.x).toBe(expected.x);
          expect(out.dx).toBe(expected.dx);
          expect(out.inBounds).toBe(expected.inBounds);
          expect(out.isGap).toBe(expected.isGap);
          if (expected.isGap) {
            expect(Number.isNaN(out.y)).toBe(true);
          } else {
            expect(out.y).toBe(expected.y);
          }
          return true;
        },
      ),
      { numRuns: 150 },
    );
  });

  it("handles non-decreasing arrays with duplicate X values within O(log N) probes", () => {
    fc.assert(
      fc.property(
        fc
          .array(fc.float({ noNaN: true, noDefaultInfinity: true, min: -1000, max: 1000 }), {
            minLength: 1,
            maxLength: 256,
          })
          .map((vals) => [...vals].sort((a, b) => a - b)),
        fc.double({ noNaN: true, noDefaultInfinity: true, min: -1000, max: 1000 }),
        fc.double({ noNaN: true, noDefaultInfinity: true, min: -2500, max: 2500 }),
        (sortedOffsets, xOrigin, targetX) => {
          const payload = buildPayload({ x: sortedOffsets, xOrigin });
          const { tracked, getProbes } = withProbeCounter(payload);
          const out = createSampleReadout();
          resolveNearestSample(tracked, targetX, out);

          const maxProbes = Math.ceil(Math.log2(payload.sampleCount + 1));
          expect(getProbes()).toBeLessThanOrEqual(maxProbes);
          expect(out.found).toBe(true);
          expect(out.sampleIndex).toBeGreaterThanOrEqual(0);
          expect(out.sampleIndex).toBeLessThan(payload.sampleCount);

          // Verify minimum distance across all samples
          let minDist = Number.POSITIVE_INFINITY;
          for (let i = 0; i < payload.sampleCount; i += 1) {
            const d = Math.abs(xOrigin + (payload.x[i] as number) - targetX);
            if (d < minDist) minDist = d;
          }
          expect(Math.abs(out.dx)).toBe(minDist);
          return true;
        },
      ),
      { numRuns: 150 },
    );
  });
});

describe("resolveTraceCollectionReadout", () => {
  const axes: readonly YAxisRegistration[] = [
    {
      id: "dbm",
      side: AXIS_SIDE_LEFT,
      domainMin: -80,
      domainMax: 0,
      scaleKind: Y_SCALE_KIND_LINEAR,
    },
    {
      id: "rad",
      side: AXIS_SIDE_LEFT,
      domainMin: -3.14,
      domainMax: 3.14,
      scaleKind: Y_SCALE_KIND_LINEAR,
    },
  ];

  function buildHeterogeneousCollection(): TraceCollection {
    const nA = 1_000;
    const xA = new Float32Array(nA);
    const yA = new Float32Array(nA);
    for (let i = 0; i < nA; i += 1) {
      xA[i] = i * 0.01;
      yA[i] = -40 + Math.sin(i * 0.01) * 10;
    }
    const payloadA = buildPayload({ xOrigin: 1550, x: xA, y: yA });

    const nB = 500;
    const xB = new Float32Array(nB);
    const yB = new Float32Array(nB);
    for (let i = 0; i < nB; i += 1) {
      xB[i] = i * 0.02;
      yB[i] = i === 499 ? 0 : Math.cos(i * 0.02);
    }
    // 1545 + 0.02 * 500 -> index 500 is out of bounds; put gap at 1545 + 10.0? Wait:
    // 1545 + 0.02 * 250 = 1550.0, 1545 + 0.02 * 499 = 1554.98; let's use spacing 0.03 so 1555.0 is inside!
    for (let i = 0; i < nB; i += 1) {
      xB[i] = i * 0.04;
      yB[i] = Math.cos(i * 0.04);
    }
    // At i = 250: 1545 + 250 * 0.04 = 1555.0 exact!
    yB[250] = Number.NaN;
    const payloadB = buildPayload({ xOrigin: 1545, x: xB, y: yB });

    return createTraceCollection(
      [
        { id: "tx", payload: payloadA, yAxisId: "dbm", style: { color: "#38bdf8" } },
        { id: "phase", payload: payloadB, yAxisId: "rad", style: { color: "#f97316" } },
      ],
      axes,
      1550,
      1560,
    );
  }

  it("resolves heterogeneous xOrigin and grids, preserves gaps, and reuses preallocated slots", () => {
    const collection = buildHeterogeneousCollection();
    const slot0 = createTraceSampleReadout();
    const slot1 = createTraceSampleReadout();
    const out: TraceSampleReadout[] = [slot0, slot1];

    const count = resolveTraceCollectionReadout(collection, 1555.0, out);
    expect(count).toBe(2);
    // Exact object identity preserved (zero steady-state re-allocation)
    expect(out[0]).toBe(slot0);
    expect(out[1]).toBe(slot1);

    // Trace A: 1550 + 500 * 0.01 = 1555.0
    expect(slot0.traceId).toBe("tx");
    expect(slot0.yAxisId).toBe("dbm");
    expect(slot0.found).toBe(true);
    expect(slot0.sampleIndex).toBe(500);
    expect(slot0.x).toBeCloseTo(1555.0, 4);
    expect(slot0.isGap).toBe(false);
    expect(slot0.inBounds).toBe(true);

    // Trace B: 1545 + 250 * 0.04 = 1555.0 (NaN gap sentinel)
    expect(slot1.traceId).toBe("phase");
    expect(slot1.yAxisId).toBe("rad");
    expect(slot1.found).toBe(true);
    expect(slot1.sampleIndex).toBe(250);
    expect(slot1.x).toBeCloseTo(1555.0, 4);
    expect(Number.isNaN(slot1.y)).toBe(true);
    expect(slot1.isGap).toBe(true);
    expect(slot1.inBounds).toBe(true);

    // Second call with different targetX reuses the exact same slot objects
    const count2 = resolveTraceCollectionReadout(collection, 1551.0, out);
    expect(count2).toBe(2);
    expect(out[0]).toBe(slot0);
    expect(out[1]).toBe(slot1);
    expect(slot1.isGap).toBe(false);
    expect(Number.isFinite(slot1.y)).toBe(true);
  });

  it("lazily grows an initially empty out array and returns 0 for an empty collection", () => {
    const collection = buildHeterogeneousCollection();
    const out: TraceSampleReadout[] = [];

    const count = resolveTraceCollectionReadout(collection, 1552.0, out);
    expect(count).toBe(2);
    expect(out.length).toBe(2);
    const ref0 = out[0];
    const ref1 = out[1];

    resolveTraceCollectionReadout(collection, 1553.0, out);
    expect(out[0]).toBe(ref0);
    expect(out[1]).toBe(ref1);

    const emptyCollection = createTraceCollection([], axes, 1550, 1560);
    expect(resolveTraceCollectionReadout(emptyCollection, 1552.0, out)).toBe(0);
  });
});
