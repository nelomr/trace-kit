import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createSampleSpan, resolveSampleWindow } from "../../src/viewport/window.js";
import { buildPayload } from "../support/payload-builder.js";
import {
  createPeakDetectionResult,
  createPeakDetectionScratch,
  detectPeaks,
  type PeakPolarity,
} from "../../src/analysis/peaks.js";

interface OraclePeak {
  readonly sampleIndex: number;
  readonly prominence: number;
  readonly leftBaseIndex: number;
  readonly rightBaseIndex: number;
  readonly baseLevelY: number;
}

/**
 * Independent O(N^2) textbook SciPy `find_peaks` + `peak_prominences` reference oracle
 * operating segment-by-segment across maximal contiguous finite runs.
 */
function scipyProminenceOracle(
  rawY: Float32Array,
  sampleCount: number,
  polarity: PeakPolarity,
): OraclePeak[] {
  const sign = polarity === "valley" ? -1 : 1;
  const results: OraclePeak[] = [];

  let segStart = 0;
  while (segStart < sampleCount) {
    while (segStart < sampleCount && !Number.isFinite(rawY[segStart])) {
      segStart += 1;
    }
    if (segStart >= sampleCount) break;
    let segEnd = segStart;
    while (segEnd < sampleCount && Number.isFinite(rawY[segEnd])) {
      segEnd += 1;
    }

    // Find interior local maxima (including flat plateaus) inside [segStart, segEnd)
    let i = segStart + 1;
    while (i < segEnd - 1) {
      const vi = sign * (rawY[i] as number);
      if (sign * (rawY[i - 1] as number) < vi) {
        let right = i;
        while (right + 1 < segEnd && sign * (rawY[right + 1] as number) === vi) {
          right += 1;
        }
        if (right + 1 < segEnd && sign * (rawY[right + 1] as number) < vi) {
          const peakIdx = Math.floor((i + right) / 2);
          // Textbook SciPy left scan: stop at first sample strictly greater than vi
          let leftMin = vi;
          let leftBase = peakIdx;
          for (let l = peakIdx - 1; l >= segStart; l -= 1) {
            const vl = sign * (rawY[l] as number);
            if (vl > vi) break;
            if (vl < leftMin) {
              leftMin = vl;
              leftBase = l;
            }
          }
          // Textbook SciPy right scan: stop at first sample strictly greater than vi
          let rightMin = vi;
          let rightBase = peakIdx;
          for (let r = peakIdx + 1; r < segEnd; r += 1) {
            const vr = sign * (rawY[r] as number);
            if (vr > vi) break;
            if (vr < rightMin) {
              rightMin = vr;
              rightBase = r;
            }
          }
          const col = Math.max(leftMin, rightMin);
          const prominence = vi - col;
          results.push({
            sampleIndex: peakIdx,
            prominence,
            leftBaseIndex: leftBase,
            rightBaseIndex: rightBase,
            baseLevelY: sign * col,
          });
        }
        i = right + 1;
      } else {
        i += 1;
      }
    }

    segStart = segEnd;
  }

  return results;
}

describe("analysis/peaks: O(N) streaming monotonic-stack prominence", () => {
  it("matches an independent O(N^2) textbook SciPy oracle on 100% of random traces, plateaus, equal peaks, and NaN gaps (fast-check)", () => {
    const scratch = createPeakDetectionScratch(1024);
    const out = createPeakDetectionResult(1024);

    // Arbitrary generating small discrete integer heights (maximizing equal-height & plateau collisions) plus NaN gaps
    const sampleArb = fc.oneof(
      { weight: 8, arbitrary: fc.integer({ min: -8, max: 8 }) },
      { weight: 1, arbitrary: fc.constant(Number.NaN) },
    );

    fc.assert(
      fc.property(
        fc.array(sampleArb, { minLength: 0, maxLength: 80 }),
        fc.constantFrom<PeakPolarity>("peak", "valley"),
        (values, polarity) => {
          const x = new Float32Array(values.length);
          const y = new Float32Array(values.length);
          for (let i = 0; i < values.length; i += 1) {
            x[i] = i * 0.1;
            y[i] = values[i] ?? 0;
          }
          const payload = buildPayload({ xOrigin: 1550, x, y });
          const expected = scipyProminenceOracle(payload.y, payload.sampleCount, polarity);

          detectPeaks(payload, scratch, out, { polarity, refineVertices: false });

          expect(out.truncated).toBe(false);
          expect(out.polarity).toBe(polarity);
          expect(out.sourceRevision).toBe(payload.revision);
          expect(out.count).toBe(expected.length);

          for (let k = 0; k < expected.length; k += 1) {
            const actual = out.peaks[k]!;
            const ref = expected[k]!;
            expect(actual.sampleIndex).toBe(ref.sampleIndex);
            expect(Math.abs(actual.prominence - ref.prominence)).toBeLessThan(1e-5);
            expect(Math.abs(actual.baseLevelY - ref.baseLevelY)).toBeLessThan(1e-5);
            expect(actual.leftBaseIndex).toBe(ref.leftBaseIndex);
            expect(actual.rightBaseIndex).toBe(ref.rightBaseIndex);
            expect(actual.refined).toBe(false);
            expect(actual.refinedX).toBe(actual.x);
            expect(actual.refinedY).toBe(actual.y);
          }
        },
      ),
      { numRuns: 300, seed: 20261305 },
    );
  });

  it("matches SciPy oracle on tricky multi-equal-height peak chains and high boundaries", () => {
    const cases: ReadonlyArray<readonly number[]> = [
      [0, 10, 4, 10, 1, 10, 3, 20, 0],
      [0, 20, 5, 10, 2, 10, 4, 15, 0],
      [100, 1, 5, 2, 100],
      [0, 10, 2, 2, 10, 0],
      [5, 10, 1, 10, 3, 10, 0],
      [0, 10, 4, 10, 2],
    ];
    const scratch = createPeakDetectionScratch(64);
    const out = createPeakDetectionResult(64);

    for (const arr of cases) {
      const x = arr.map((_, i) => i);
      const payload = buildPayload({ xOrigin: 0, x, y: arr });
      const expected = scipyProminenceOracle(payload.y, payload.sampleCount, "peak");
      detectPeaks(payload, scratch, out, { polarity: "peak", refineVertices: false });
      expect(out.count).toBe(expected.length);
      for (let k = 0; k < expected.length; k += 1) {
        expect(out.peaks[k]!.sampleIndex).toBe(expected[k]!.sampleIndex);
        expect(out.peaks[k]!.prominence).toBe(expected[k]!.prominence);
        expect(out.peaks[k]!.leftBaseIndex).toBe(expected[k]!.leftBaseIndex);
        expect(out.peaks[k]!.rightBaseIndex).toBe(expected[k]!.rightBaseIndex);
      }
    }
  });

  it("detects transmission notches (polarity: valley) with positive prominence and exact passband baseLevelY", () => {
    // 0 dBm passband with -20 dBm notch, -2 dBm saddle, and -12 dBm notch
    const y = [0, -5, -20, -10, -2, -7, -12, -4, 0];
    const x = y.map((_, i) => i * 0.1);
    const payload = buildPayload({ xOrigin: 1550, x, y });
    const scratch = createPeakDetectionScratch(64);
    const out = createPeakDetectionResult(64);

    detectPeaks(payload, scratch, out, { polarity: "valley", minProminence: 5 });
    expect(out.count).toBe(2);
    expect(out.polarity).toBe("valley");
    expect(out.peaks[0]!.sampleIndex).toBe(2);
    expect(Math.abs(out.peaks[0]!.prominence - 20)).toBeLessThan(1e-5);
    expect(Math.abs(out.peaks[0]!.baseLevelY - 0)).toBeLessThan(1e-5);
    expect(out.peaks[1]!.sampleIndex).toBe(6);
    expect(Math.abs(out.peaks[1]!.prominence - 10)).toBeLessThan(1e-5);
    expect(Math.abs(out.peaks[1]!.baseLevelY - -2)).toBeLessThan(1e-5);
  });

  it("reports midpoint sampleIndex for flat plateaus", () => {
    const payload = buildPayload({
      xOrigin: 1550,
      x: [0, 1, 2, 3, 4, 5],
      y: [0, 10, 10, 10, 10, 0],
    });
    const scratch = createPeakDetectionScratch(64);
    const out = createPeakDetectionResult(64);

    detectPeaks(payload, scratch, out, { polarity: "peak" });
    expect(out.count).toBe(1);
    expect(out.peaks[0]!.sampleIndex).toBe(2);
    expect(out.peaks[0]!.prominence).toBe(10);
  });

  it("splits finite segments at NaN gaps with zero cross-gap base leakage and no false gap-adjacent peaks", () => {
    const n = 51;
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      x[i] = i * 0.1;
      if (i <= 20) {
        // Peak at i=10 (-10 dBm on -40 dBm floor), rising slightly at boundary 20? Keep boundary 20 at -20 (higher than 19=-30) to test no false boundary peak!
        y[i] = -40 + 30 * Math.exp(-(((i - 10) / 3) ** 2));
      } else if (i <= 25) {
        y[i] = Number.NaN;
      } else {
        // Taller peak at i=38 (0 dBm on -30 dBm floor)
        y[i] = -30 + 30 * Math.exp(-(((i - 38) / 3) ** 2));
      }
    }
    // Elevate boundary samples 20 and 26 relative to their interior neighbors to verify they are NOT emitted as interior peaks
    y[20] = -15;
    y[26] = -5;

    const payload = buildPayload({ xOrigin: 1550, x, y });
    const scratch = createPeakDetectionScratch(128);
    const out = createPeakDetectionResult(32);

    detectPeaks(payload, scratch, out, { polarity: "peak", minProminence: 10 });
    expect(out.count).toBe(2);
    expect(out.peaks[0]!.sampleIndex).toBe(10);
    expect(out.peaks[0]!.leftBaseIndex).toBeGreaterThanOrEqual(0);
    expect(out.peaks[0]!.leftBaseIndex).toBeLessThanOrEqual(20);
    expect(out.peaks[0]!.rightBaseIndex).toBeGreaterThanOrEqual(0);
    expect(out.peaks[0]!.rightBaseIndex).toBeLessThanOrEqual(20);

    expect(out.peaks[1]!.sampleIndex).toBe(38);
    expect(out.peaks[1]!.leftBaseIndex).toBeGreaterThanOrEqual(26);
    expect(out.peaks[1]!.leftBaseIndex).toBeLessThanOrEqual(50);
    expect(out.peaks[1]!.rightBaseIndex).toBeGreaterThanOrEqual(26);
    expect(out.peaks[1]!.rightBaseIndex).toBeLessThanOrEqual(50);
  });

  it("applies minDistanceX and minDistanceSamples suppression via in-place heapsort and returns ascending X order with optional vertex refinement", () => {
    // -5 dBm peak at 1550.00, -12 dBm side-lobe at 1550.08, -6 dBm peak at 1550.50
    const n = 200;
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const off = i * 0.005 - 0.1; // [-0.1, 0.895]
      x[i] = off;
      const p1 = 55 / (1 + ((off - 0.0) / 0.015) ** 2);
      const p2 = 48 / (1 + ((off - 0.08) / 0.012) ** 2);
      const p3 = 54 / (1 + ((off - 0.5) / 0.015) ** 2);
      y[i] = -60 + Math.max(p1, p2, p3);
    }
    const payload = buildPayload({ xOrigin: 1550.0, x, y });
    const scratch = createPeakDetectionScratch(128);
    const out = createPeakDetectionResult(32);

    detectPeaks(payload, scratch, out, {
      polarity: "peak",
      minDistanceX: 0.2,
      minProminence: 2,
    });
    expect(out.count).toBe(2);
    expect(out.peaks[0]!.x).toBeLessThan(out.peaks[1]!.x);
    expect(Math.abs(out.peaks[0]!.refinedX - 1550.0)).toBeLessThan(0.005);
    expect(Math.abs(out.peaks[1]!.refinedX - 1550.5)).toBeLessThan(0.005);
    expect(out.peaks[0]!.refined).toBe(true);
    expect(out.peaks[1]!.refined).toBe(true);

    // minDistanceSamples suppression + refineVertices: false
    detectPeaks(payload, scratch, out, {
      polarity: "peak",
      minDistanceSamples: 40,
      minProminence: 2,
      refineVertices: false,
    });
    expect(out.count).toBe(2);
    expect(out.peaks[0]!.refined).toBe(false);
    expect(out.peaks[0]!.refinedX).toBe(out.peaks[0]!.x);
  });

  it("composes with resolveSampleWindow for brushed-range peak detection", () => {
    const n = 10_000;
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const off = (i / (n - 1)) * 10.0; // [1550, 1560]
      x[i] = off;
      let val = -50;
      for (let p = 0; p < 10; p += 1) {
        const center = 0.5 + p; // 1550.5, 1551.5, ..., 1559.5
        val = Math.max(val, -50 + 40 / (1 + ((off - center) / 0.05) ** 2));
      }
      y[i] = val;
    }
    const payload = buildPayload({ xOrigin: 1550.0, x, y });
    const span = createSampleSpan();
    resolveSampleWindow(payload, 1552.0, 1555.0, span);

    const scratch = createPeakDetectionScratch(256);
    const out = createPeakDetectionResult(64);
    detectPeaks(payload, scratch, out, {
      startIndex: span.start,
      endIndex: span.end,
      minProminence: 5,
    });

    expect(out.count).toBe(3); // 1552.5, 1553.5, 1554.5
    for (let k = 0; k < out.count; k += 1) {
      const p = out.peaks[k]!;
      expect(p.sampleIndex).toBeGreaterThanOrEqual(span.start);
      expect(p.sampleIndex).toBeLessThan(span.end);
      expect(p.x).toBeGreaterThanOrEqual(1552.0);
      expect(p.x).toBeLessThanOrEqual(1555.0);
    }
  });

  it("validates capacities with RangeError, handles output/scratch overflow safely with truncated: true, and resets cleanly across reuse", () => {
    expect(() => createPeakDetectionScratch(0)).toThrow(RangeError);
    expect(() => createPeakDetectionScratch(-4)).toThrow(RangeError);
    expect(() => createPeakDetectionScratch(1.5)).toThrow(RangeError);
    expect(() => createPeakDetectionResult(0)).toThrow(RangeError);
    expect(() => createPeakDetectionResult(Number.NaN)).toThrow(RangeError);

    // 20 distinct peaks
    const n = 2000;
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      x[i] = i * 0.01;
      y[i] = Math.sin((i / 100) * 2 * Math.PI) * 10;
    }
    const payload = buildPayload({ xOrigin: 1550, x, y });
    const scratch = createPeakDetectionScratch(256);
    const smallOut = createPeakDetectionResult(5);

    detectPeaks(payload, scratch, smallOut, { minProminence: 1 });
    expect(smallOut.capacity).toBe(5);
    expect(smallOut.count).toBe(5);
    expect(smallOut.truncated).toBe(true);
    for (let k = 1; k < smallOut.count; k += 1) {
      expect(smallOut.peaks[k]!.x).toBeGreaterThan(smallOut.peaks[k - 1]!.x);
    }

    // Reusing the same scratch and result on a 1-peak payload clears truncated and count cleanly
    const onePeak = buildPayload({ xOrigin: 1550, x: [0, 1, 2], y: [0, 10, 0] });
    detectPeaks(onePeak, scratch, smallOut, { minProminence: 1 });
    expect(smallOut.truncated).toBe(false);
    expect(smallOut.count).toBe(1);
    expect(smallOut.peaks[0]!.sampleIndex).toBe(1);
  });
});
