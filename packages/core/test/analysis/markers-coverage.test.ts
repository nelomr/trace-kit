import { describe, expect, it } from "vitest";
import {
  AXIS_SIDE_LEFT,
  Y_SCALE_KIND_LINEAR,
  Y_SCALE_KIND_LOG,
  classifyXUnit,
  classifyYUnit,
  commitPayloadRevision,
  computeMarkerDelta,
  convertSpectralDelta,
  createEvaluatedMarker,
  createMarkerAnchor,
  createMarkerDeltaResult,
  createSpectralDeltaResult,
  createSpectrumDataPayload,
  createTraceCollection,
  evaluateMarkerAnchor,
  evaluateMarkerAnchorOnCollection,
  resolveDbFactor,
  type SpectrumDataPayload,
} from "../../src/index.js";

function buildPayload(
  xs: readonly number[],
  ys: readonly number[],
  xOrigin = 100,
): SpectrumDataPayload {
  const payload = createSpectrumDataPayload({
    capacity: Math.max(1, xs.length),
    xOrigin,
    xUnit: "nm",
    yUnit: "dBm",
  });
  for (let i = 0; i < xs.length; i += 1) {
    payload.x[i] = xs[i] ?? 0;
    payload.y[i] = ys[i] ?? Number.NaN;
  }
  commitPayloadRevision(payload, xs.length);
  return payload;
}

describe("analysis/markers edge-case coverage", () => {
  it("validates createMarkerAnchor inputs and fills optional defaults", () => {
    expect(() => createMarkerAnchor({ id: "", x: 10 })).toThrow(RangeError);
    expect(() => createMarkerAnchor({ id: "   ", x: 10 })).toThrow(RangeError);
    expect(() => createMarkerAnchor({ id: "m1", x: Number.NaN })).toThrow(RangeError);
    expect(() => createMarkerAnchor({ id: "m1", x: Infinity })).toThrow(RangeError);

    const anchor = createMarkerAnchor({ id: "m1", x: 102.5 });
    expect(anchor.id).toBe("m1");
    expect(anchor.x).toBe(102.5);
    expect(anchor.traceId).toBeNull();
    expect(anchor.kind).toBe("point");
    expect(anchor.label).toBe("m1");
    expect(anchor.referenceMarkerId).toBeNull();
  });

  it("handles startIndex/endIndex window bounds and empty ranges", () => {
    const payload = buildPayload([0, 1, 2, 3, 4], [10, 20, 30, 40, 50], 100);
    const out = createEvaluatedMarker();

    // startIndex >= n -> empty
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 102 }), payload, out, {
      startIndex: 10,
      endIndex: 20,
    });
    expect(out.found).toBe(false);
    expect(out.leftIndex).toBe(-1);

    // endIndex <= start -> empty; NaN startIndex -> 0; NaN endIndex -> start
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 102 }), payload, out, {
      startIndex: Number.NaN,
      endIndex: Number.NaN,
    });
    expect(out.found).toBe(false);

    // Fractional startIndex/endIndex floored -> [1, 3) covers indices 1 (101) and 2 (102)
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 101.5 }), payload, out, {
      startIndex: 1.7,
      endIndex: 3.9,
    });
    expect(out.found).toBe(true);
    expect(out.interpolated).toBe(true);
    expect(out.y).toBeCloseTo(25, 6);
    expect(out.leftIndex).toBe(1);
    expect(out.rightIndex).toBe(2);

    // endIndex >= n clamps to n
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 104 }), payload, out, {
      startIndex: -5,
      endIndex: 99,
    });
    expect(out.found).toBe(true);
    expect(out.y).toBe(50);
  });

  it("covers nearest interpolation mode at start, end, interior left/right, and gap", () => {
    const payload = buildPayload([0, 2, 4, 6], [10, Number.NaN, 30, 40], 100);
    const out = createEvaluatedMarker();

    // Below start (lo === start, not exact)
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 95 }), payload, out, {
      interpolation: "nearest",
    });
    expect(out.found).toBe(true);
    expect(out.inBounds).toBe(false);
    expect(out.x).toBe(100);
    expect(out.y).toBe(10);

    // Exact start (lo === start, exact)
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 100 }), payload, out, {
      interpolation: "nearest",
    });
    expect(out.inBounds).toBe(true);
    expect(out.leftIndex).toBe(0);

    // Above end (lo === end)
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 120 }), payload, out, {
      interpolation: "nearest",
    });
    expect(out.found).toBe(true);
    expect(out.inBounds).toBe(false);
    expect(out.x).toBe(106);
    expect(out.y).toBe(40);

    // Interior closer to left (104.4 -> index 2 at 104)
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 104.4 }), payload, out, {
      interpolation: "nearest",
    });
    expect(out.inBounds).toBe(true);
    expect(out.leftIndex).toBe(2);
    expect(out.y).toBe(30);

    // Interior closer to right (105.6 -> index 3 at 106)
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 105.6 }), payload, out, {
      interpolation: "nearest",
    });
    expect(out.leftIndex).toBe(3);
    expect(out.y).toBe(40);

    // Nearest hits NaN gap sample (101.9 -> index 1 at 102)
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 101.9 }), payload, out, {
      interpolation: "nearest",
    });
    expect(out.found).toBe(true);
    expect(out.isGap).toBe(true);
    expect(Number.isNaN(out.y)).toBe(true);
  });

  it("covers linear mode boundary hits, clampToBounds true/false, exact interior hits, and gaps", () => {
    const payload = buildPayload([0, 2, 4, 6], [Number.NaN, 20, Number.NaN, 40], 100);
    const out = createEvaluatedMarker();

    // Exact start on NaN gap
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 100 }), payload, out);
    expect(out.found).toBe(true);
    expect(out.inBounds).toBe(true);
    expect(out.isGap).toBe(true);

    // Below start without clamping
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 99 }), payload, out);
    expect(out.found).toBe(false);
    expect(out.inBounds).toBe(false);

    // Below start with clampToBounds (hits NaN at index 0)
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 99 }), payload, out, {
      clampToBounds: true,
    });
    expect(out.found).toBe(true);
    expect(out.inBounds).toBe(false);
    expect(out.isGap).toBe(true);
    expect(out.x).toBe(100);

    // Above end without clamping
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 110 }), payload, out);
    expect(out.found).toBe(false);

    // Above end with clampToBounds (hits finite 40 at index 3)
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 110 }), payload, out, {
      clampToBounds: true,
    });
    expect(out.found).toBe(true);
    expect(out.inBounds).toBe(false);
    expect(out.isGap).toBe(false);
    expect(out.x).toBe(106);
    expect(out.y).toBe(40);

    // Exact interior hit on finite sample (102 -> 20)
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 102 }), payload, out);
    expect(out.found).toBe(true);
    expect(out.interpolated).toBe(false);
    expect(out.isGap).toBe(false);
    expect(out.y).toBe(20);

    // Exact interior hit on NaN sample (104 -> NaN)
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 104 }), payload, out);
    expect(out.found).toBe(true);
    expect(out.isGap).toBe(true);
    expect(Number.isNaN(out.y)).toBe(true);

    // Interior between finite and NaN (103 -> gap)
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 103 }), payload, out);
    expect(out.found).toBe(true);
    expect(out.isGap).toBe(true);
    expect(out.interpolated).toBe(false);
    expect(out.leftIndex).toBe(1);
    expect(out.rightIndex).toBe(2);

    // Clamp below start on finite first sample and above end on NaN last sample
    const payload2 = buildPayload([0, 2], [15, Number.NaN], 100);
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 90 }), payload2, out, {
      clampToBounds: true,
    });
    expect(out.isGap).toBe(false);
    expect(out.y).toBe(15);
    evaluateMarkerAnchor(createMarkerAnchor({ id: "m", x: 110 }), payload2, out, {
      clampToBounds: true,
    });
    expect(out.isGap).toBe(true);
  });

  it("evaluates markers on TraceCollection with null, matching, and missing traceId", () => {
    const p1 = buildPayload([0, 10], [1, 11], 0);
    const p2 = buildPayload([0, 10], [20, 40], 0);
    const axes = [
      { id: "y0", scaleKind: Y_SCALE_KIND_LINEAR, domainMin: 0, domainMax: 50, side: AXIS_SIDE_LEFT },
    ] as const;
    const collection = createTraceCollection(
      [
        { id: "t1", payload: p1, yAxisId: "y0", style: {} },
        { id: "t2", payload: p2, yAxisId: "y0", style: {} },
      ],
      axes,
      0,
      10,
    );
    const out = createEvaluatedMarker();

    // traceId === null -> entries[0] ("t1")
    evaluateMarkerAnchorOnCollection(createMarkerAnchor({ id: "m0", x: 5 }), collection, out);
    expect(out.found).toBe(true);
    expect(out.traceId).toBe("t1");
    expect(out.y).toBeCloseTo(6, 6);

    // traceId === "t2" -> matches second trace
    evaluateMarkerAnchorOnCollection(
      createMarkerAnchor({ id: "m2", x: 5, traceId: "t2" }),
      collection,
      out,
    );
    expect(out.found).toBe(true);
    expect(out.traceId).toBe("t2");
    expect(out.y).toBeCloseTo(30, 6);

    // Missing traceId -> unresolved
    evaluateMarkerAnchorOnCollection(
      createMarkerAnchor({ id: "mMissing", x: 5, traceId: "does-not-exist" }),
      collection,
      out,
    );
    expect(out.found).toBe(false);
    expect(out.sourceRevision).toBe(-1);
    expect(out.traceId).toBe("does-not-exist");
  });

  it("covers computeMarkerDelta, resolveDbFactor, and convertSpectralDelta edge branches", () => {
    const out = createMarkerDeltaResult();

    // Missing options + zero y1 linear ratio -> NaN, dx === 0 -> slope NaN
    computeMarkerDelta(0, 0, 0, 5, out);
    expect(out.valid).toBe(true);
    expect(Number.isNaN(out.slope)).toBe(true);
    expect(Number.isNaN(out.linearRatio)).toBe(true);

    // Non-positive x1 with wavelength unit skips spectral conversion
    computeMarkerDelta(-10, 2, 10, 4, out, { xUnit: "nm", yUnit: "a.u.", yQuantity: "linear" });
    expect(Number.isNaN(out.deltaFrequencyHz)).toBe(true);
    expect(out.linearRatio).toBe(2);

    // Frequency unit (GHz) + linear-power with non-positive y
    computeMarkerDelta(193_000, -1, 193_100, 2, out, {
      xUnit: "GHz",
      yUnit: "mW",
      yQuantity: "linear-power",
      dbFactor: 10,
    });
    expect(Number.isFinite(out.deltaFrequencyHz)).toBe(true);
    expect(Number.isFinite(out.deltaWavelengthM)).toBe(true);
    expect(Number.isNaN(out.deltaDb)).toBe(true);

    // Non-finite x with valid y -> partial validity
    computeMarkerDelta(Number.NaN, 10, 20, 20, out, { xUnit: "nm", yUnit: "dBm" });
    expect(out.hasXDelta).toBe(false);
    expect(out.hasYDelta).toBe(true);
    expect(out.valid).toBe(false);
    expect(out.deltaDb).toBe(10);

    // resolveDbFactor trimmed/mixed-case default paths
    expect(resolveDbFactor(" dBV ")).toBe(20);
    expect(resolveDbFactor(" dBuV ")).toBe(20);
    expect(resolveDbFactor("customUnit")).toBe(10);
    expect(resolveDbFactor("dBm", 20)).toBe(20);

    // convertSpectralDelta unknown unit & overflow to Infinity
    const specOut = createSpectralDeltaResult();
    convertSpectralDelta(1, 2, "unknown-unit", specOut);
    expect(specOut.valid).toBe(false);

    convertSpectralDelta(1e-308, 2e-308, "nm", specOut);
    expect(specOut.valid).toBe(false);

    convertSpectralDelta(1e-308, 2e-308, "Hz", specOut);
    expect(specOut.valid).toBe(false);

    // Normalized X and Y unit classification fallback paths
    for (const unit of [" M ", " MM ", " UM ", " NM ", " PM ", " FM "]) {
      expect(classifyXUnit(unit).kind).toBe("wavelength");
    }
    for (const unit of [" HZ ", " KHZ ", " MHZ ", " GHZ ", " THZ "]) {
      expect(classifyXUnit(unit).kind).toBe("frequency");
    }
    expect(classifyXUnit(" unknown ").kind).toBe("other");
    expect(classifyYUnit(" dBm ")).toBe("log-db");
    expect(classifyYUnit(" mW ")).toBe("linear-power");
    expect(classifyYUnit(" custom ", Y_SCALE_KIND_LOG)).toBe("linear-power");
    expect(classifyYUnit(" custom ", Y_SCALE_KIND_LINEAR)).toBe("linear");
  });
});
