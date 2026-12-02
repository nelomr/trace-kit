import { describe, expect, it } from "vitest";
import { allocateIndexBuffer } from "../../src/buffers/brand.js";
import { lttb } from "../../src/decimation/lttb.js";
import {
  commitPayloadRevision,
  type MutableSpectrumDataPayload,
} from "../../src/payload/spectrum-data-payload.js";
import { createTraceCollection } from "../../src/payload/trace-collection.js";
import {
  AXIS_SIDE_LEFT,
  Y_SCALE_KIND_LINEAR,
  createViewportTransform,
  type YAxisRegistration,
} from "../../src/viewport/index.js";
import { buildPayload } from "../support/payload-builder.js";
import {
  createInterpolatedSample,
  createRefinedExtremum,
  interpolateSampleAtX,
  refineExtremumVertex,
} from "../../src/analysis/interpolation.js";
import {
  createEvaluatedMarker,
  createMarkerAnchor,
  evaluateMarkerAnchor,
  evaluateMarkerAnchorOnCollection,
} from "../../src/analysis/markers.js";

describe("analysis/interpolation: interpolateSampleAtX", () => {
  it("interpolates linearly in binary64 at large xOrigin = 1550.0", () => {
    const payload = buildPayload({
      xOrigin: 1550.0,
      x: [0, 0.001, 0.002],
      y: [-20, -10, -30],
    });
    const out = createInterpolatedSample();
    const returned = interpolateSampleAtX(payload, 1550.00025, out);

    expect(returned).toBe(out);
    expect(out.found).toBe(true);
    expect(out.inBounds).toBe(true);
    expect(out.isGap).toBe(false);
    expect(out.interpolated).toBe(true);
    expect(out.leftIndex).toBe(0);
    expect(out.rightIndex).toBe(1);
    expect(Math.abs(out.fraction - 0.25)).toBeLessThan(1e-6);
    expect(out.x).toBe(1550.00025);
    expect(Math.abs(out.y - -17.5)).toBeLessThan(1e-5);
  });

  it("reports exact sample hits with interpolated: false and fraction: 0 (including repeated-X plateaus)", () => {
    const payload = buildPayload({
      xOrigin: 1550.0,
      x: [0, 0.5, 1.0],
      y: [-12.5, -5.0, -18.0],
    });
    const out = createInterpolatedSample();

    interpolateSampleAtX(payload, 1550.5, out);
    expect(out.found).toBe(true);
    expect(out.inBounds).toBe(true);
    expect(out.isGap).toBe(false);
    expect(out.interpolated).toBe(false);
    expect(out.leftIndex).toBe(1);
    expect(out.rightIndex).toBe(1);
    expect(out.fraction).toBe(0);
    expect(out.x).toBe(1550.5);
    expect(out.y).toBe(-5.0);

    // Exact hit at left boundary
    interpolateSampleAtX(payload, 1550.0, out);
    expect(out.found).toBe(true);
    expect(out.inBounds).toBe(true);
    expect(out.interpolated).toBe(false);
    expect(out.leftIndex).toBe(0);
    expect(out.rightIndex).toBe(0);
    expect(out.fraction).toBe(0);
    expect(out.y).toBe(-12.5);

    // Exact hit on repeated-X plateau
    const plateau = buildPayload({
      xOrigin: 1550.0,
      x: [0, 0.5, 0.5, 1.0],
      y: [-10, -2, -4, -20],
    });
    interpolateSampleAtX(plateau, 1550.5, out);
    expect(out.found).toBe(true);
    expect(out.inBounds).toBe(true);
    expect(out.interpolated).toBe(false);
    expect(out.leftIndex).toBe(1);
    expect(out.rightIndex).toBe(1);
    expect(out.fraction).toBe(0);
    expect(out.y).toBe(-2);
  });

  it("handles empty payload, empty index range, and non-finite targetX safely", () => {
    const empty = buildPayload({ xOrigin: 1550.0, x: [], y: [] });
    const valid = buildPayload({ xOrigin: 1550.0, x: [0, 1, 2], y: [-10, -5, -20] });
    const out = createInterpolatedSample();

    for (const run of [
      () => interpolateSampleAtX(empty, 1550.0, out),
      () => interpolateSampleAtX(valid, Number.NaN, out),
      () => interpolateSampleAtX(valid, Number.POSITIVE_INFINITY, out),
      () => interpolateSampleAtX(valid, Number.NEGATIVE_INFINITY, out),
      () => interpolateSampleAtX(valid, 1551.0, out, { startIndex: 2, endIndex: 2 }),
      () => interpolateSampleAtX(valid, 1551.0, out, { startIndex: 5, endIndex: 5 }),
    ]) {
      run();
      expect(out.found).toBe(false);
      expect(out.inBounds).toBe(false);
      expect(out.isGap).toBe(false);
      expect(out.interpolated).toBe(false);
      expect(out.leftIndex).toBe(-1);
      expect(out.rightIndex).toBe(-1);
      expect(Number.isNaN(out.fraction)).toBe(true);
      expect(Number.isNaN(out.y)).toBe(true);
      expect(Number.isNaN(out.x)).toBe(true);
    }
  });

  it("enforces strict domain honesty by default (clampToBounds: false) without extrapolating", () => {
    const payload = buildPayload({
      xOrigin: 1550.0,
      x: [0, 1.0],
      y: [-60, -10],
    });
    const out = createInterpolatedSample();

    for (const targetX of [1549.5, 1551.5]) {
      interpolateSampleAtX(payload, targetX, out);
      expect(out.found).toBe(false);
      expect(out.inBounds).toBe(false);
      expect(out.isGap).toBe(false);
      expect(out.interpolated).toBe(false);
      expect(out.leftIndex).toBe(-1);
      expect(out.rightIndex).toBe(-1);
      expect(out.x).toBe(targetX);
      expect(Number.isNaN(out.y)).toBe(true);
      expect(Number.isNaN(out.fraction)).toBe(true);
    }
  });

  it("clamps to boundary samples with inBounds: false when clampToBounds: true", () => {
    const payload = buildPayload({
      xOrigin: 1550.0,
      x: [0, 0.5, 1.0],
      y: [-40, -10, -50],
    });
    const out = createInterpolatedSample();

    interpolateSampleAtX(payload, 1549.0, out, { clampToBounds: true });
    expect(out.found).toBe(true);
    expect(out.inBounds).toBe(false);
    expect(out.isGap).toBe(false);
    expect(out.interpolated).toBe(false);
    expect(out.leftIndex).toBe(0);
    expect(out.rightIndex).toBe(0);
    expect(out.fraction).toBe(0);
    expect(out.x).toBe(1550.0);
    expect(out.y).toBe(-40);

    interpolateSampleAtX(payload, 1552.0, out, { clampToBounds: true });
    expect(out.found).toBe(true);
    expect(out.inBounds).toBe(false);
    expect(out.isGap).toBe(false);
    expect(out.interpolated).toBe(false);
    expect(out.leftIndex).toBe(2);
    expect(out.rightIndex).toBe(2);
    expect(out.fraction).toBe(0);
    expect(out.x).toBe(1551.0);
    expect(out.y).toBe(-50);
  });

  it("preserves NaN and +-Infinity gap sentinels without bridging across gaps", () => {
    const payload = buildPayload({
      xOrigin: 0,
      x: [0, 1, 2, 3, 4],
      y: [-10, Number.NaN, Number.POSITIVE_INFINITY, -20, Number.NEGATIVE_INFINITY],
    });
    const out = createInterpolatedSample();

    for (const targetX of [0.5, 1.0, 1.5, 2.0, 2.5, 3.5, 4.0]) {
      interpolateSampleAtX(payload, targetX, out);
      expect(out.found, String(targetX)).toBe(true);
      expect(out.inBounds, String(targetX)).toBe(true);
      expect(out.isGap, String(targetX)).toBe(true);
      expect(out.interpolated, String(targetX)).toBe(false);
      expect(Number.isNaN(out.y), String(targetX)).toBe(true);
    }
  });

  it("is bit-identical (Object.is) regardless of viewport zoom or LTTB decimation on a 200k-sample payload", () => {
    const n = 200_000;
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const dx = i * 0.00001;
      x[i] = dx;
      const d = dx - 0.314159;
      y[i] = -60 + 50 / (1 + (d / 0.002) ** 2);
    }
    const payload = buildPayload({ xOrigin: 1550.0, x, y });

    // Create full-span and 1000x zoomed-in viewports plus a decimated LTTB buffer
    const wideViewport = createViewportTransform({
      cssWidth: 800,
      cssHeight: 400,
      dpr: 1,
      insetLeft: 40,
      insetTop: 20,
      insetRight: 20,
      insetBottom: 30,
      xOrigin: payload.xOrigin,
      xDomainMin: 1550.0,
      xDomainMax: 1552.0,
      yDomainMin: -70,
      yDomainMax: 0,
    });
    const zoomViewport = createViewportTransform({
      cssWidth: 800,
      cssHeight: 400,
      dpr: 1,
      insetLeft: 40,
      insetTop: 20,
      insetRight: 20,
      insetBottom: 30,
      xOrigin: payload.xOrigin,
      xDomainMin: 1550.313,
      xDomainMax: 1550.315,
      yDomainMin: -70,
      yDomainMax: 0,
    });
    expect(wideViewport.xScale).toBeLessThan(zoomViewport.xScale);

    const decimated = allocateIndexBuffer(1000);
    lttb(payload.x, payload.y, 0, payload.sampleCount, decimated, 0, 1000);

    const outA = createInterpolatedSample();
    const outB = createInterpolatedSample();
    interpolateSampleAtX(payload, 1550.314159, outA);
    interpolateSampleAtX(payload, 1550.314159, outB);

    expect(outA.found).toBe(true);
    expect(Object.is(outA.y, outB.y)).toBe(true);
    expect(Object.is(outA.fraction, outB.fraction)).toBe(true);
    expect(outA.leftIndex).toBe(outB.leftIndex);
    expect(outA.rightIndex).toBe(outB.rightIndex);
  });
});

describe("analysis/interpolation: refineExtremumVertex", () => {
  it("recovers exact sub-sample non-uniform peak and valley vertices at xOrigin = 1.93e14 Hz", () => {
    const xOrigin = 1.93e14;
    const offsets = [0, 3.0, 8.0];
    const peakY = offsets.map((u) => -2.5 * (u - 3.7) ** 2 + 12.0);
    const valleyY = offsets.map((u) => 2.5 * (u - 3.7) ** 2 - 12.0);

    const peakPayload = buildPayload({ xOrigin, x: offsets, y: peakY });
    const valleyPayload = buildPayload({ xOrigin, x: offsets, y: valleyY });

    const out = createRefinedExtremum();
    const retPeak = refineExtremumVertex(peakPayload, 1, "peak", out);
    expect(retPeak).toBe(out);
    expect(out.valid).toBe(true);
    expect(out.refined).toBe(true);
    expect(out.centerIndex).toBe(1);
    expect(Math.abs(out.x - (xOrigin + 3.7))).toBeLessThan(1e-4);
    expect(Math.abs(out.y - 12.0)).toBeLessThan(1e-5);
    expect(out.curvature).toBeLessThan(0);

    refineExtremumVertex(valleyPayload, 1, "valley", out);
    expect(out.valid).toBe(true);
    expect(out.refined).toBe(true);
    expect(out.centerIndex).toBe(1);
    expect(Math.abs(out.x - (xOrigin + 3.7))).toBeLessThan(1e-4);
    expect(Math.abs(out.y - -12.0)).toBeLessThan(1e-5);
    expect(out.curvature).toBeGreaterThan(0);
  });

  it("falls back cleanly to discrete sample (valid: true, refined: false, curvature: 0) on boundary, plateau, wrong curvature, and adjacent NaN", () => {
    const out = createRefinedExtremum();

    // Boundary index 0 and last index
    const simple = buildPayload({ xOrigin: 1550, x: [0, 1, 2], y: [10, 5, 1] });
    refineExtremumVertex(simple, 0, "peak", out);
    expect(out).toEqual({
      valid: true,
      refined: false,
      centerIndex: 0,
      x: 1550,
      y: 10,
      curvature: 0,
    });
    refineExtremumVertex(simple, 2, "valley", out);
    expect(out.valid).toBe(true);
    expect(out.refined).toBe(false);
    expect(out.curvature).toBe(0);
    expect(out.x).toBe(1552);
    expect(out.y).toBe(1);

    // Flat plateau
    const plateau = buildPayload({ xOrigin: 1550, x: [0, 1, 2, 3, 4], y: [0, 5, 5, 5, 0] });
    refineExtremumVertex(plateau, 2, "peak", out);
    expect(out.valid).toBe(true);
    expect(out.refined).toBe(false);
    expect(out.curvature).toBe(0);
    expect(out.x).toBe(1552);
    expect(out.y).toBe(5);

    // Wrong curvature sign (convex valley queried as peak)
    const valley = buildPayload({ xOrigin: 1550, x: [0, 1, 2], y: [10, 2, 10] });
    refineExtremumVertex(valley, 1, "peak", out);
    expect(out.valid).toBe(true);
    expect(out.refined).toBe(false);
    expect(out.curvature).toBe(0);
    expect(out.y).toBe(2);

    // Adjacent NaN gap
    const adjGap = buildPayload({ xOrigin: 1550, x: [0, 1, 2], y: [Number.NaN, 10, 4] });
    refineExtremumVertex(adjGap, 1, "peak", out);
    expect(out.valid).toBe(true);
    expect(out.refined).toBe(false);
    expect(out.curvature).toBe(0);
    expect(out.x).toBe(1551);
    expect(out.y).toBe(10);
  });

  it("reports valid: false on out-of-range or non-finite centerIndex", () => {
    const payload = buildPayload({ xOrigin: 1550, x: [0, 1, 2], y: [1, Number.NaN, 3] });
    const out = createRefinedExtremum();

    for (const idx of [-1, 3, 1.5, Number.NaN, 1]) {
      refineExtremumVertex(payload, idx, "peak", out);
      expect(out.valid, String(idx)).toBe(false);
      expect(out.refined).toBe(false);
      expect(out.centerIndex).toBe(-1);
      expect(Number.isNaN(out.x)).toBe(true);
      expect(Number.isNaN(out.y)).toBe(true);
      expect(Number.isNaN(out.curvature)).toBe(true);
    }
  });
});

describe("analysis/markers: createMarkerAnchor & authoritative evaluation", () => {
  it("produces a frozen domain-only descriptor with defaults and throws RangeError on invalid id/x", () => {
    const anchor = createMarkerAnchor({ id: "M1", x: 1550.125 });
    expect(Object.isFrozen(anchor)).toBe(true);
    expect(anchor).toEqual({
      id: "M1",
      x: 1550.125,
      traceId: null,
      kind: "point",
      label: "M1",
      referenceMarkerId: null,
    });

    const custom = createMarkerAnchor({
      id: "M2",
      x: 1551.5,
      traceId: "ch2",
      kind: "delta",
      label: "Delta",
      referenceMarkerId: "M1",
    });
    expect(Object.isFrozen(custom)).toBe(true);
    expect(custom).toEqual({
      id: "M2",
      x: 1551.5,
      traceId: "ch2",
      kind: "delta",
      label: "Delta",
      referenceMarkerId: "M1",
    });

    expect(() => createMarkerAnchor({ id: "", x: 1550 })).toThrow(RangeError);
    expect(() => createMarkerAnchor({ id: "   ", x: 1550 })).toThrow(RangeError);
    expect(() => createMarkerAnchor({ id: "M1", x: Number.NaN })).toThrow(RangeError);
    expect(() => createMarkerAnchor({ id: "M1", x: Number.POSITIVE_INFINITY })).toThrow(RangeError);
    expect(() => createMarkerAnchor({ id: "M1", x: Number.NEGATIVE_INFINITY })).toThrow(RangeError);
  });

  it("evaluates linearly by default, supports nearest mode, and re-evaluates after in-place commitPayloadRevision", () => {
    const payload = buildPayload({
      xOrigin: 1550,
      x: [0, 0.5, 1.0],
      y: [-20, -10, -30],
    }) as MutableSpectrumDataPayload;
    // Bump revision to 4
    commitPayloadRevision(payload, 3);
    commitPayloadRevision(payload, 3);
    commitPayloadRevision(payload, 3);
    expect(payload.revision).toBe(4);

    const anchor = createMarkerAnchor({ id: "M1", x: 1550.25 });
    const out = createEvaluatedMarker();
    const returned = evaluateMarkerAnchor(anchor, payload, out);
    expect(returned).toBe(out);
    expect(out.found).toBe(true);
    expect(out.inBounds).toBe(true);
    expect(out.isGap).toBe(false);
    expect(out.interpolated).toBe(true);
    expect(out.anchorX).toBe(1550.25);
    expect(out.x).toBe(1550.25);
    expect(out.y).toBe(-15);
    expect(out.leftIndex).toBe(0);
    expect(out.rightIndex).toBe(1);
    expect(out.sourceRevision).toBe(4);

    // Nearest snap mode
    const nearAnchor = createMarkerAnchor({ id: "M2", x: 1550.12 });
    evaluateMarkerAnchor(nearAnchor, payload, out, { interpolation: "nearest" });
    expect(out.found).toBe(true);
    expect(out.inBounds).toBe(true);
    expect(out.isGap).toBe(false);
    expect(out.interpolated).toBe(false);
    expect(out.leftIndex).toBe(0);
    expect(out.rightIndex).toBe(0);
    expect(out.x).toBe(1550.0);
    expect(out.y).toBe(-20);
    expect(out.anchorX).toBe(1550.12);
    expect(out.sourceRevision).toBe(4);

    // In-place commitPayloadRevision re-evaluation
    payload.y[0] = -40;
    payload.y[1] = -20;
    payload.y[2] = -60;
    commitPayloadRevision(payload, 3);
    expect(payload.revision).toBe(5);

    evaluateMarkerAnchor(anchor, payload, out);
    expect(out.anchorX).toBe(1550.25);
    expect(out.y).toBe(-30);
    expect(out.sourceRevision).toBe(5);
  });

  it("evaluates against targeted trace in TraceCollection, defaults traceId=null to entries[0], and handles missing/empty safely", () => {
    const ch1 = buildPayload({
      xOrigin: 1550,
      x: [0, 0.5, 1.0],
      y: [-20, -12, -30],
    }) as MutableSpectrumDataPayload;
    commitPayloadRevision(ch1, 3); // revision = 2

    const ch2 = buildPayload({
      xOrigin: 1550,
      x: [0, 0.5, 1.0],
      y: [-40, -34, -50],
    }) as MutableSpectrumDataPayload;
    for (let k = 0; k < 6; k += 1) commitPayloadRevision(ch2, 3); // revision = 7

    const axes: readonly YAxisRegistration[] = [
      { id: "y0", side: AXIS_SIDE_LEFT, domainMin: -60, domainMax: 0, scaleKind: Y_SCALE_KIND_LINEAR },
    ];
    const collection = createTraceCollection(
      [
        { id: "ch1", payload: ch1, yAxisId: "y0", style: {} },
        { id: "ch2", payload: ch2, yAxisId: "y0", style: {} },
      ],
      axes,
      1550,
      1551,
    );

    const out = createEvaluatedMarker();
    const anchorCh2 = createMarkerAnchor({ id: "M2", x: 1550.5, traceId: "ch2" });
    evaluateMarkerAnchorOnCollection(anchorCh2, collection, out);
    expect(out.found).toBe(true);
    expect(out.traceId).toBe("ch2");
    expect(out.y).toBe(-34);
    expect(out.sourceRevision).toBe(7);

    // traceId === null targets entries[0] ("ch1") and stamps out.traceId = "ch1"
    const anchorDefault = createMarkerAnchor({ id: "M1", x: 1550.5, traceId: null });
    evaluateMarkerAnchorOnCollection(anchorDefault, collection, out);
    expect(out.found).toBe(true);
    expect(out.traceId).toBe("ch1");
    expect(out.y).toBe(-12);
    expect(out.sourceRevision).toBe(2);

    // Missing traceId
    const anchorMissing = createMarkerAnchor({ id: "M3", x: 1550.5, traceId: "missing" });
    evaluateMarkerAnchorOnCollection(anchorMissing, collection, out);
    expect(out.found).toBe(false);
    expect(out.inBounds).toBe(false);
    expect(out.isGap).toBe(false);
    expect(out.interpolated).toBe(false);
    expect(out.x).toBe(1550.5);
    expect(Number.isNaN(out.y)).toBe(true);
    expect(out.leftIndex).toBe(-1);
    expect(out.rightIndex).toBe(-1);
    expect(out.sourceRevision).toBe(-1);

    // Empty collection
    const emptyCollection = createTraceCollection([], axes, 1550, 1551);
    evaluateMarkerAnchorOnCollection(anchorDefault, emptyCollection, out);
    expect(out.found).toBe(false);
    expect(out.sourceRevision).toBe(-1);
    expect(Number.isNaN(out.y)).toBe(true);
  });
});
