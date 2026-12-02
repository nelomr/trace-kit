import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  SEMI_WAFER_DIAMETERS_MM,
  WAFER_DIE_STATUS_EDGE_EXCLUDED,
  WAFER_DIE_STATUS_FAIL,
  WAFER_DIE_STATUS_MISSING,
  WAFER_DIE_STATUS_REFERENCE,
  WAFER_DIE_STATUS_VALID,
  WAFER_HIT_NONE,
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
  createWaferMapPayload,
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
} from "../src/wafer/index.js";

describe("SEMI wafer geometry validation", () => {
  it("exposes SEMI standard wafer diameters and validates 300 mm and custom descriptors", () => {
    expect(SEMI_WAFER_DIAMETERS_MM).toEqual([100, 150, 200, 300]);
    expect(Object.isFrozen(SEMI_WAFER_DIAMETERS_MM)).toBe(true);

    const geom300 = createWaferGeometry({
      diameterMm: 300,
      dieWidthMm: 2.0,
      dieHeightMm: 1.5,
      scribeXMm: 0.1,
      scribeYMm: 0.1,
      edgeExclusionMm: 3.0,
    });

    expect(Object.isFrozen(geom300)).toBe(true);
    expect(geom300.diameterMm).toBe(300);
    expect(geom300.radiusMm).toBe(150);
    expect(geom300.edgeExclusionMm).toBe(3);
    expect(geom300.usableRadiusMm).toBe(147);
    expect(geom300.pitchXMm).toBeCloseTo(2.1, 12);
    expect(geom300.pitchYMm).toBeCloseTo(1.6, 12);
    expect(geom300.fiducialKind).toBe("notch");
    expect(geom300.orientation).toBe("bottom");
    expect(geom300.originOffsetXMm).toBe(0);
    expect(geom300.originOffsetYMm).toBe(0);
    expect(geom300.rowDirection).toBe(1);
    expect(geom300.colEdgesMm).toBeNull();
    expect(geom300.rowEdgesMm).toBeNull();

    const custom = createWaferGeometry({
      diameterMm: 76.2,
      dieWidthMm: 3,
      dieHeightMm: 2,
      fiducialKind: "flat",
      orientation: "left",
      rowDirection: -1,
    });
    expect(custom.radiusMm).toBeCloseTo(38.1, 12);
    expect(custom.edgeExclusionMm).toBe(0);
    expect(custom.usableRadiusMm).toBeCloseTo(38.1, 12);
    expect(custom.fiducialKind).toBe("flat");
    expect(custom.orientation).toBe("left");
    expect(custom.rowDirection).toBe(-1);
  });

  it("rejects invalid diameters, edge exclusions, and non-monotonic street edge tables", () => {
    // usableRadiusMm < 0
    expect(() =>
      createWaferGeometry({
        diameterMm: 200,
        dieWidthMm: 2,
        dieHeightMm: 2,
        edgeExclusionMm: 120,
      }),
    ).toThrow(RangeError);

    expect(() =>
      createWaferGeometry({ diameterMm: 0, dieWidthMm: 2, dieHeightMm: 2 }),
    ).toThrow(RangeError);
    expect(() =>
      createWaferGeometry({ diameterMm: 200, dieWidthMm: -1, dieHeightMm: 2 }),
    ).toThrow(RangeError);
    expect(() =>
      createWaferGeometry({
        diameterMm: 200,
        dieWidthMm: 2,
        dieHeightMm: 2,
        scribeXMm: -0.1,
      }),
    ).toThrow(RangeError);

    // Duplicate edge in colEdgesMm
    expect(() =>
      createWaferGeometry({
        diameterMm: 200,
        dieWidthMm: 2,
        dieHeightMm: 2,
        colEdgesMm: new Float64Array([-10, 0, 0, 10]),
      }),
    ).toThrow(RangeError);

    // Descending rowEdgesMm
    expect(() =>
      createWaferGeometry({
        diameterMm: 200,
        dieWidthMm: 2,
        dieHeightMm: 2,
        rowEdgesMm: new Float64Array([10, 0, -10]),
      }),
    ).toThrow(RangeError);

    // Too short (< 2)
    expect(() =>
      createWaferGeometry({
        diameterMm: 200,
        dieWidthMm: 2,
        dieHeightMm: 2,
        colEdgesMm: new Float64Array([0]),
      }),
    ).toThrow(RangeError);
  });
});

describe("flat SoA WaferMapPayload and revision tracking", () => {
  it("generates a 300 mm high-density wafer (>90,000 dies) with exact edge-exclusion and dense occupancyGrid", () => {
    const geom = createWaferGeometry({
      diameterMm: 300,
      dieWidthMm: 0.8,
      dieHeightMm: 0.8,
      scribeXMm: 0.05,
      scribeYMm: 0.05,
      edgeExclusionMm: 3.0,
    });
    const payload = generateWaferGridPayload(geom, {
      valueOrigin: 1550.0,
      metricName: "Resonance Wavelength",
      metricUnit: "nm",
    });

    expect(payload.dieCount).toBeGreaterThan(90_000);
    expect(payload.revision).toBe(1);
    expect(payload.valueOrigin).toBe(1550.0);
    expect(payload.metricName).toBe("Resonance Wavelength");
    expect(payload.metricUnit).toBe("nm");
    expect(payload.rows).toBeInstanceOf(Int32Array);
    expect(payload.cols).toBeInstanceOf(Int32Array);
    expect(payload.xMm).toBeInstanceOf(Float32Array);
    expect(payload.yMm).toBeInstanceOf(Float32Array);
    expect(payload.values).toBeInstanceOf(Float32Array);
    expect(payload.bins).toBeInstanceOf(Uint16Array);
    expect(payload.status).toBeInstanceOf(Uint8Array);
    expect(payload.occupancyGrid).toBeInstanceOf(Int32Array);

    const rSqMax = geom.radiusMm * geom.radiusMm + 1e-3;
    const usableSqMax = geom.usableRadiusMm * geom.usableRadiusMm;
    let edgeExcludedCount = 0;
    let validCount = 0;
    let radiusViolations = 0;
    let edgeStatusViolations = 0;
    let validStatusViolations = 0;
    let occupancyMismatches = 0;

    for (let i = 0; i < payload.dieCount; i += 1) {
      const x = payload.xMm[i]!;
      const y = payload.yMm[i]!;
      const rSq = x * x + y * y;
      if (rSq > rSqMax) {
        radiusViolations += 1;
      }
      if (rSq > usableSqMax + 1e-2) {
        if (payload.status[i] !== WAFER_DIE_STATUS_EDGE_EXCLUDED) {
          edgeStatusViolations += 1;
        }
        edgeExcludedCount += 1;
      } else if (rSq < usableSqMax - 1e-2) {
        if (payload.status[i] !== WAFER_DIE_STATUS_VALID) {
          validStatusViolations += 1;
        }
        validCount += 1;
      }
      const gridSlot =
        (payload.rows[i]! - payload.minRow) * payload.gridCols +
        (payload.cols[i]! - payload.minCol);
      if (payload.occupancyGrid[gridSlot] !== i) {
        occupancyMismatches += 1;
      }
    }

    expect(radiusViolations).toBe(0);
    expect(edgeStatusViolations).toBe(0);
    expect(validStatusViolations).toBe(0);
    expect(occupancyMismatches).toBe(0);
    expect(edgeExcludedCount).toBeGreaterThan(0);
    expect(validCount).toBeGreaterThan(80_000);
    expect(WAFER_HIT_NONE).toBe(-1);
  });

  it("commitWaferMapRevision computes finite extents excluding EDGE_EXCLUDED and NaN dies and increments revision", () => {
    const geom = createWaferGeometry({
      diameterMm: 100,
      dieWidthMm: 5,
      dieHeightMm: 5,
      edgeExclusionMm: 3,
    });
    const payload = createWaferMapPayload({
      geometry: geom,
      capacity: 5,
      valueOrigin: 1550.0,
    });

    // 0: VALID -0.5
    payload.rows[0] = 0;
    payload.cols[0] = 0;
    payload.xMm[0] = 0;
    payload.yMm[0] = 0;
    payload.values[0] = -0.5;
    payload.status[0] = WAFER_DIE_STATUS_VALID;

    // 1: FAIL +1.25
    payload.rows[1] = 0;
    payload.cols[1] = 1;
    payload.xMm[1] = 5;
    payload.yMm[1] = 0;
    payload.values[1] = 1.25;
    payload.status[1] = WAFER_DIE_STATUS_FAIL;

    // 2: MISSING NaN
    payload.rows[2] = 1;
    payload.cols[2] = 0;
    payload.xMm[2] = 0;
    payload.yMm[2] = 5;
    payload.values[2] = Number.NaN;
    payload.status[2] = WAFER_DIE_STATUS_MISSING;

    // 3: EDGE_EXCLUDED outlier +999.0
    payload.rows[3] = 1;
    payload.cols[3] = 1;
    payload.xMm[3] = 5;
    payload.yMm[3] = 5;
    payload.values[3] = 999.0;
    payload.status[3] = WAFER_DIE_STATUS_EDGE_EXCLUDED;

    // 4: REFERENCE +0.25
    payload.rows[4] = -1;
    payload.cols[4] = 0;
    payload.xMm[4] = 0;
    payload.yMm[4] = -5;
    payload.values[4] = 0.25;
    payload.status[4] = WAFER_DIE_STATUS_REFERENCE;

    const rev1 = commitWaferMapRevision(payload, 5);
    expect(rev1).toBe(1);
    expect(payload.revision).toBe(1);
    expect(payload.dieCount).toBe(5);
    expect(payload.valueMin).toBeCloseTo(-0.5, 6);
    expect(payload.valueMax).toBeCloseTo(1.25, 6);

    // Calling commitWaferMapRevision(payload) without dieCount retains current dieCount and increments revision
    payload.values[4] = 2.5;
    const rev2 = commitWaferMapRevision(payload);
    expect(rev2).toBe(2);
    expect(payload.revision).toBe(2);
    expect(payload.valueMax).toBeCloseTo(2.5, 6);

    // Invalid dieCount throws RangeError
    expect(() => commitWaferMapRevision(payload, 6)).toThrow(RangeError);
    expect(() => commitWaferMapRevision(payload, -1)).toThrow(RangeError);
  });

  it("property: generated payloads maintain exact 1:1 occupancyGrid mapping for arbitrary valid geometries", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 20, max: 100, noNaN: true }),
        fc.double({ min: 4, max: 12, noNaN: true }),
        fc.double({ min: 4, max: 12, noNaN: true }),
        fc.constantFrom<1 | -1>(1, -1),
        (diameterMm, dieWidthMm, dieHeightMm, rowDirection) => {
          const geom = createWaferGeometry({
            diameterMm,
            dieWidthMm,
            dieHeightMm,
            edgeExclusionMm: Math.min(2, diameterMm * 0.1),
            rowDirection,
          });
          const payload = generateWaferGridPayload(geom);
          for (let i = 0; i < payload.dieCount; i += 1) {
            const slot =
              (payload.rows[i]! - payload.minRow) * payload.gridCols +
              (payload.cols[i]! - payload.minCol);
            expect(payload.occupancyGrid[slot]).toBe(i);
          }
        },
      ),
      { numRuns: 20 },
    );
  });
});

describe("O(1) uniform and O(log C + log R) non-uniform hit-testing", () => {
  it("resolves uniform die interiors, rejects scribe gaps when includeScribe=false, and hits when includeScribe=true", () => {
    const geom = createWaferGeometry({
      diameterMm: 100,
      dieWidthMm: 4.0,
      dieHeightMm: 4.0,
      scribeXMm: 1.0,
      scribeYMm: 1.0,
      edgeExclusionMm: 2.0,
    });
    const payload = generateWaferGridPayload(geom);

    // Find center die (row=0, col=0)
    const idx = hitTestWaferGrid(payload, 0, 0);
    expect(idx).toBeGreaterThanOrEqual(0);
    const cx = payload.xMm[idx]!;
    const cy = payload.yMm[idx]!;

    // Interior hit
    expect(hitTestWaferMm(payload, cx + 1.5, cy - 1.5, false)).toBe(idx);
    // Scribe gap (half die width = 2.0, pitch = 5.0 -> 2.3 is inside scribe street)
    expect(hitTestWaferMm(payload, cx + 2.3, cy, false)).toBe(WAFER_HIT_NONE);
    expect(hitTestWaferMm(payload, cx + 2.3, cy, true)).toBe(idx);

    // Out-of-bounds, non-integer, and non-finite guards
    expect(hitTestWaferGrid(payload, 9999, 0)).toBe(WAFER_HIT_NONE);
    expect(hitTestWaferGrid(payload, 0.5, 0)).toBe(WAFER_HIT_NONE);
    expect(hitTestWaferGrid(payload, Number.NaN, 0)).toBe(WAFER_HIT_NONE);
    expect(hitTestWaferMm(payload, Number.NaN, 0)).toBe(WAFER_HIT_NONE);
    expect(hitTestWaferMm(payload, Number.POSITIVE_INFINITY, 0)).toBe(WAFER_HIT_NONE);
  });

  it("resolves non-uniform colEdgesMm and rowEdgesMm via O(log C + log R) binary search", () => {
    // Columns with varying widths: [-20,-12] (8mm), [-12,-10] (2mm), [-10,0] (10mm), [0,15] (15mm)
    const colEdgesMm = new Float64Array([-20, -12, -10, 0, 15]);
    // Rows with varying heights: [-15,-5] (10mm), [-5,0] (5mm), [0,12] (12mm)
    const rowEdgesMm = new Float64Array([-15, -5, 0, 12]);
    const geom = createWaferGeometry({
      diameterMm: 100,
      dieWidthMm: 4,
      dieHeightMm: 4,
      scribeXMm: 0.2,
      scribeYMm: 0.2,
      colEdgesMm,
      rowEdgesMm,
    });
    const payload = generateWaferGridPayload(geom);

    // Check every populated die center and interior offset matches hitTestWaferGrid
    for (let i = 0; i < payload.dieCount; i += 1) {
      const r = payload.rows[i]!;
      const c = payload.cols[i]!;
      expect(hitTestWaferGrid(payload, r, c)).toBe(i);
      const cx = payload.xMm[i]!;
      const cy = payload.yMm[i]!;
      expect(hitTestWaferMm(payload, cx, cy, false)).toBe(i);
    }

    // Wide column 3 ([0, 15], center 7.5): query at x=12.0, y=6.0 (row 2 [0, 12])
    const wideIdx = hitTestWaferGrid(payload, 2, 3);
    expect(wideIdx).toBeGreaterThanOrEqual(0);
    expect(hitTestWaferMm(payload, 12.0, 6.0, false)).toBe(wideIdx);

    // Narrow column 1 ([-12, -10], center -11.0): query at x=-11.2, y=-2.5 (row 1 [-5, 0])
    const narrowIdx = hitTestWaferGrid(payload, 1, 1);
    expect(narrowIdx).toBeGreaterThanOrEqual(0);
    expect(hitTestWaferMm(payload, -11.2, -2.5, false)).toBe(narrowIdx);

    // Outside street table bounds
    expect(hitTestWaferMm(payload, -25, 0, true)).toBe(WAFER_HIT_NONE);
    expect(hitTestWaferMm(payload, 16, 0, true)).toBe(WAFER_HIT_NONE);
    expect(hitTestWaferMm(payload, 0, -20, true)).toBe(WAFER_HIT_NONE);
    expect(hitTestWaferMm(payload, 0, 15, true)).toBe(WAFER_HIT_NONE);
  });
});

describe("1:1 mm isotropic wafer viewport transform", () => {
  it("preserves identical X/Y pxPerMm in 1200x400 and 400x1200 containers and round-trips within <= 1e-9 mm", () => {
    const outCss = { x: 0, y: 0 };
    const outMm = { x: 0, y: 0 };

    for (const [cssWidth, cssHeight] of [
      [1200, 400],
      [400, 1200],
    ] as const) {
      const t = createWaferViewportTransform({
        diameterMm: 300,
        cssWidth,
        cssHeight,
        marginCss: 20,
      });

      const pCenter = projectWaferMmToCss(t, 0, 0, { x: 0, y: 0 });
      const pX = projectWaferMmToCss(t, 100, 0, { x: 0, y: 0 });
      const pY = projectWaferMmToCss(t, 0, 100, { x: 0, y: 0 });

      const dx = Math.abs(pX.x - pCenter.x);
      const dy = Math.abs(pY.y - pCenter.y);
      expect(Math.abs(dx - dy)).toBeLessThanOrEqual(1e-12);
      // +Y mm maps upward (-Y CSS)
      expect(pY.y).toBeLessThan(pCenter.y);

      // Round-trip (100, 0) and (0, 100)
      projectWaferMmToCss(t, 100, 0, outCss);
      unprojectWaferCssToMm(t, outCss.x, outCss.y, outMm);
      expect(Math.abs(outMm.x - 100)).toBeLessThanOrEqual(1e-9);
      expect(Math.abs(outMm.y - 0)).toBeLessThanOrEqual(1e-9);

      projectWaferMmToCss(t, 0, 100, outCss);
      unprojectWaferCssToMm(t, outCss.x, outCss.y, outMm);
      expect(Math.abs(outMm.x - 0)).toBeLessThanOrEqual(1e-9);
      expect(Math.abs(outMm.y - 100)).toBeLessThanOrEqual(1e-9);
    }
  });

  it("cursor-anchored zoomWaferViewportAtCss keeps hovered mm fixed within <= 1e-6 CSS px and clamps zoom", () => {
    const state = createMutableWaferViewportState();
    const t0 = createWaferViewportTransform({
      diameterMm: 300,
      cssWidth: 800,
      cssHeight: 600,
      zoom: state.zoom,
      panXMm: state.panXMm,
      panYMm: state.panYMm,
    });

    const cursorCssX = 560;
    const cursorCssY = 210;
    const targetMm = unprojectWaferCssToMm(t0, cursorCssX, cursorCssY, { x: 0, y: 0 });

    const returned = zoomWaferViewportAtCss(t0, state, cursorCssX, cursorCssY, 2.5, 0.5, 128);
    expect(returned).toBe(state);
    expect(state.zoom).toBeCloseTo(2.5, 12);

    const t1 = createWaferViewportTransform({
      diameterMm: 300,
      cssWidth: 800,
      cssHeight: 600,
      zoom: state.zoom,
      panXMm: state.panXMm,
      panYMm: state.panYMm,
    });
    const afterCss = projectWaferMmToCss(t1, targetMm.x, targetMm.y, { x: 0, y: 0 });
    expect(Math.abs(afterCss.x - cursorCssX)).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(afterCss.y - cursorCssY)).toBeLessThanOrEqual(1e-6);

    // Zoom clamping
    zoomWaferViewportAtCss(t1, state, cursorCssX, cursorCssY, 1000, 0.5, 128);
    expect(state.zoom).toBe(128);
    zoomWaferViewportAtCss(t1, state, cursorCssX, cursorCssY, 0.0001, 0.5, 128);
    expect(state.zoom).toBe(0.5);
  });

  it("panWaferViewportByCss translates viewport proportionally to 1/pxPerMm", () => {
    const state = createMutableWaferViewportState();
    const t0 = createWaferViewportTransform({
      diameterMm: 300,
      cssWidth: 800,
      cssHeight: 600,
      zoom: 2,
      panXMm: 0,
      panYMm: 0,
    });

    const deltaX = 40;
    const deltaY = -30;
    const beforeOrigin = projectWaferMmToCss(t0, 0, 0, { x: 0, y: 0 });
    expect(panWaferViewportByCss(t0, state, deltaX, deltaY)).toBe(state);

    const t1 = createWaferViewportTransform({
      diameterMm: 300,
      cssWidth: 800,
      cssHeight: 600,
      zoom: state.zoom,
      panXMm: state.panXMm,
      panYMm: state.panYMm,
    });
    const afterOrigin = projectWaferMmToCss(t1, 0, 0, { x: 0, y: 0 });
    expect(afterOrigin.x - beforeOrigin.x).toBeCloseTo(deltaX, 9);
    expect(afterOrigin.y - beforeOrigin.y).toBeCloseTo(deltaY, 9);
  });

  it("property: cursor-anchored zoom invariant holds across arbitrary cursor positions and zoom factors", () => {
    const state = createMutableWaferViewportState();
    const mmPt = { x: 0, y: 0 };
    const cssPt = { x: 0, y: 0 };
    fc.assert(
      fc.property(
        fc.double({ min: 50, max: 750, noNaN: true }),
        fc.double({ min: 50, max: 550, noNaN: true }),
        fc.double({ min: 0.25, max: 8, noNaN: true }),
        (cx, cy, factor) => {
          state.zoom = 1.5;
          state.panXMm = 12;
          state.panYMm = -8;
          const t0 = createWaferViewportTransform({
            diameterMm: 300,
            cssWidth: 800,
            cssHeight: 600,
            zoom: state.zoom,
            panXMm: state.panXMm,
            panYMm: state.panYMm,
          });
          unprojectWaferCssToMm(t0, cx, cy, mmPt);
          zoomWaferViewportAtCss(t0, state, cx, cy, factor, 0.5, 128);
          const t1 = createWaferViewportTransform({
            diameterMm: 300,
            cssWidth: 800,
            cssHeight: 600,
            zoom: state.zoom,
            panXMm: state.panXMm,
            panYMm: state.panYMm,
          });
          projectWaferMmToCss(t1, mmPt.x, mmPt.y, cssPt);
          expect(Math.abs(cssPt.x - cx)).toBeLessThanOrEqual(1e-6);
          expect(Math.abs(cssPt.y - cy)).toBeLessThanOrEqual(1e-6);
        },
      ),
    );
  });
});

describe("zero-allocation spatial wafer analytics", () => {
  it("computeWaferYieldSummary preserves binary64 Welford accuracy at valueOrigin = 1550.0", () => {
    const geom = createWaferGeometry({
      diameterMm: 100,
      dieWidthMm: 5,
      dieHeightMm: 5,
    });
    const payload = createWaferMapPayload({
      geometry: geom,
      capacity: 9,
      valueOrigin: 1550.0,
    });

    const offsets = [-0.002, -0.001, 0.0, 0.001, 0.002];
    for (let i = 0; i < 5; i += 1) {
      payload.rows[i] = 0;
      payload.cols[i] = i;
      payload.xMm[i] = i * 5;
      payload.yMm[i] = 0;
      payload.values[i] = offsets[i]!;
      payload.status[i] = WAFER_DIE_STATUS_VALID;
    }
    // 2 FAIL dies with NaN values so Welford stats test pure offsets cleanly (or finite fail values)
    payload.rows[5] = 1;
    payload.cols[5] = 0;
    payload.values[5] = -0.002;
    payload.status[5] = WAFER_DIE_STATUS_FAIL;

    payload.rows[6] = 1;
    payload.cols[6] = 1;
    payload.values[6] = 0.002;
    payload.status[6] = WAFER_DIE_STATUS_FAIL;

    // 1 MISSING die
    payload.rows[7] = 1;
    payload.cols[7] = 2;
    payload.values[7] = Number.NaN;
    payload.status[7] = WAFER_DIE_STATUS_MISSING;

    // 1 EDGE_EXCLUDED die with huge outlier
    payload.rows[8] = 1;
    payload.cols[8] = 3;
    payload.values[8] = 9999.0;
    payload.status[8] = WAFER_DIE_STATUS_EDGE_EXCLUDED;

    commitWaferMapRevision(payload, 9);

    const out = createWaferYieldSummary();
    expect(computeWaferYieldSummary(payload, out)).toBe(out);

    expect(out.total).toBe(9);
    expect(out.valid).toBe(5);
    expect(out.pass).toBe(5);
    expect(out.fail).toBe(2);
    expect(out.missing).toBe(1);
    expect(out.edgeExcluded).toBe(1);
    expect(out.reference).toBe(0);
    expect(out.tested).toBe(7);
    expect(out.yieldPercent).toBeCloseTo((5 / 7) * 100, 12);
    expect(out.finiteCount).toBe(7);
    expect(out.mean).toBeCloseTo(1550.0, 9);
    expect(out.min).toBeCloseTo(1550.0 - 0.002, 6);
    expect(out.max).toBeCloseTo(1550.0 + 0.002, 6);
    // Exact variance of [-0.002, -0.001, 0, 0.001, 0.002, -0.002, 0.002] (float32-stored)
    const vals = [-0.002, -0.001, 0, 0.001, 0.002, -0.002, 0.002].map((v) => Math.fround(v));
    const expectedVar = vals.reduce((acc, v) => acc + v * v, 0) / vals.length;
    expect(out.variance).toBeCloseTo(expectedVar, 12);
    expect(out.stdDev).toBeCloseTo(Math.sqrt(expectedVar), 10);
  });

  it("computeWaferHistogram maps domainMax into the final bin and counts underflow/overflow/nan/excluded", () => {
    const geom = createWaferGeometry({ diameterMm: 100, dieWidthMm: 5, dieHeightMm: 5 });
    const payload = createWaferMapPayload({ geometry: geom, capacity: 8, valueOrigin: 0 });
    const entries: Array<[number, number]> = [
      [0, WAFER_DIE_STATUS_VALID], // bin 0
      [5, WAFER_DIE_STATUS_VALID], // bin 2
      [10, WAFER_DIE_STATUS_VALID], // domainMax -> final bin (3)
      [10, WAFER_DIE_STATUS_VALID], // domainMax -> final bin (3)
      [-1, WAFER_DIE_STATUS_VALID], // underflow
      [11, WAFER_DIE_STATUS_VALID], // overflow
      [Number.NaN, WAFER_DIE_STATUS_MISSING], // nan
      [3, WAFER_DIE_STATUS_EDGE_EXCLUDED], // excluded
    ];
    for (let i = 0; i < entries.length; i += 1) {
      payload.rows[i] = 0;
      payload.cols[i] = i;
      payload.values[i] = entries[i]![0];
      payload.status[i] = entries[i]![1];
    }
    commitWaferMapRevision(payload, entries.length);

    const counts = new Uint32Array(4);
    const meta = createWaferHistogramMeta();
    expect(computeWaferHistogram(payload, 0, 10, counts, meta)).toBe(meta);

    expect(Array.from(counts)).toEqual([1, 0, 1, 2]);
    expect(meta.binCount).toBe(4);
    expect(meta.inRangeCount).toBe(4);
    expect(meta.underflowCount).toBe(1);
    expect(meta.overflowCount).toBe(1);
    expect(meta.nanCount).toBe(1);
    expect(meta.excludedCount).toBe(1);
    expect(meta.maxBinCount).toBe(2);
  });

  it("computeWaferBinSummary tracks distinctBins, overflow/outOfRange, unbinned, excluded, and dominantBin", () => {
    const geom = createWaferGeometry({ diameterMm: 100, dieWidthMm: 5, dieHeightMm: 5 });
    const payload = createWaferMapPayload({ geometry: geom, capacity: 7 });
    const bins = [1, 1, 3, 1, 20, 0, 2];
    const statuses = [
      WAFER_DIE_STATUS_VALID,
      WAFER_DIE_STATUS_VALID,
      WAFER_DIE_STATUS_FAIL,
      WAFER_DIE_STATUS_VALID,
      WAFER_DIE_STATUS_FAIL, // overflow (>= 8)
      WAFER_DIE_STATUS_MISSING, // unbinned
      WAFER_DIE_STATUS_EDGE_EXCLUDED, // excluded
    ];
    for (let i = 0; i < 7; i += 1) {
      payload.rows[i] = 0;
      payload.cols[i] = i;
      payload.bins[i] = bins[i]!;
      payload.status[i] = statuses[i]!;
    }
    commitWaferMapRevision(payload, 7);

    const outCounts = new Uint32Array(8);
    const meta = createWaferBinSummaryMeta();
    expect(computeWaferBinSummary(payload, outCounts, meta)).toBe(meta);

    expect(outCounts[1]).toBe(3);
    expect(outCounts[3]).toBe(1);
    expect(meta.totalBinned).toBe(4);
    expect(meta.distinctBins).toBe(2);
    expect(meta.overflowBinCount).toBe(1);
    expect(meta.outOfRangeBinCount).toBe(1);
    expect(meta.unbinnedCount).toBe(1);
    expect(meta.excludedCount).toBe(1);
    expect(meta.dominantBin).toBe(1);
  });

  it("computeWaferRadialProfile detects monotonic CMP/etch edge roll-off v(r) = 10 - 0.0002 * r^2 across 5 rings", () => {
    const geom = createWaferGeometry({
      diameterMm: 300,
      dieWidthMm: 6,
      dieHeightMm: 6,
      edgeExclusionMm: 3,
    });
    const payload = generateWaferGridPayload(geom);
    for (let i = 0; i < payload.dieCount; i += 1) {
      const x = payload.xMm[i]!;
      const y = payload.yMm[i]!;
      payload.values[i] = 10.0 - 0.0002 * (x * x + y * y);
    }
    commitWaferMapRevision(payload);

    const profile = createWaferRadialProfile(5);
    expect(computeWaferRadialProfile(payload, profile)).toBe(profile);
    expect(profile.ringCount).toBe(5);
    expect(profile.radiusMm).toBe(147);

    for (let k = 0; k < 5; k += 1) {
      expect(profile.counts[k]).toBeGreaterThan(0);
      expect(profile.mins[k]!).toBeLessThanOrEqual(profile.means[k]!);
      expect(profile.means[k]!).toBeLessThanOrEqual(profile.maxs[k]!);
      expect(Number.isFinite(profile.stdDevs[k]!)).toBe(true);
      if (k > 0) {
        expect(profile.means[k - 1]!).toBeGreaterThan(profile.means[k]!);
      }
    }
  });

  it("computeWaferDelta aligns shuffled die orderings by (row, col) and computes exact binary64 shifts", () => {
    const geom = createWaferGeometry({ diameterMm: 100, dieWidthMm: 5, dieHeightMm: 5 });

    const payloadA = createWaferMapPayload({ geometry: geom, capacity: 4, valueOrigin: 1550.1 });
    const payloadB = createWaferMapPayload({ geometry: geom, capacity: 3, valueOrigin: 1550.0 });

    // Payload A: 3 matched dies + 1 unmatched die at (row=2, col=2)
    const coordsA: Array<[number, number, number]> = [
      [0, 0, 0.2],
      [0, 1, 0.4],
      [1, 0, 0.6],
      [2, 2, 0.9], // unmatched
    ];
    for (let i = 0; i < coordsA.length; i += 1) {
      payloadA.rows[i] = coordsA[i]![0];
      payloadA.cols[i] = coordsA[i]![1];
      payloadA.values[i] = coordsA[i]![2];
      payloadA.status[i] = WAFER_DIE_STATUS_VALID;
    }
    commitWaferMapRevision(payloadA, 4);

    // Payload B: same 3 dies stored in reversed order!
    const coordsB: Array<[number, number, number]> = [
      [1, 0, 0.1],
      [0, 1, 0.2],
      [0, 0, 0.1],
    ];
    for (let i = 0; i < coordsB.length; i += 1) {
      payloadB.rows[i] = coordsB[i]![0];
      payloadB.cols[i] = coordsB[i]![1];
      payloadB.values[i] = coordsB[i]![2];
      payloadB.status[i] = WAFER_DIE_STATUS_VALID;
    }
    commitWaferMapRevision(payloadB, 3);

    const outDelta = new Float32Array(4);
    const stats = createWaferDeltaStats();
    expect(computeWaferDelta(payloadA, payloadB, outDelta, stats)).toBe(stats);

    // Expected deltas:
    // (0,0): (1550.1 - 1550.0) + (0.2 - 0.1) = 0.2
    // (0,1): (1550.1 - 1550.0) + (0.4 - 0.2) = 0.3
    // (1,0): (1550.1 - 1550.0) + (0.6 - 0.1) = 0.6
    // (2,2): NaN
    expect(outDelta[0]).toBeCloseTo(0.2, 5);
    expect(outDelta[1]).toBeCloseTo(0.3, 5);
    expect(outDelta[2]).toBeCloseTo(0.6, 5);
    expect(Number.isNaN(outDelta[3])).toBe(true);

    expect(stats.matchedCount).toBe(3);
    expect(stats.unmatchedCount).toBe(1);
    expect(stats.finiteCount).toBe(3);
    expect(stats.nanCount).toBe(1);
    expect(stats.minDelta).toBeCloseTo(0.2, 5);
    expect(stats.maxDelta).toBeCloseTo(0.6, 5);
    expect(stats.meanDelta).toBeCloseTo((0.2 + 0.3 + 0.6) / 3, 5);
    expect(stats.rmsDelta).toBeCloseTo(Math.sqrt((0.04 + 0.09 + 0.36) / 3), 5);
  });

  it("property: Welford yield summary matches reference two-pass mean and variance", () => {
    const geom = createWaferGeometry({ diameterMm: 100, dieWidthMm: 5, dieHeightMm: 5 });
    const out = createWaferYieldSummary();
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: -100, max: 100, noNaN: true }), { minLength: 2, maxLength: 64 }),
        (nums) => {
          const payload = createWaferMapPayload({
            geometry: geom,
            capacity: nums.length,
            valueOrigin: 1550.0,
          });
          for (let i = 0; i < nums.length; i += 1) {
            payload.rows[i] = 0;
            payload.cols[i] = i;
            payload.values[i] = nums[i]!;
            payload.status[i] = WAFER_DIE_STATUS_VALID;
          }
          commitWaferMapRevision(payload, nums.length);
          computeWaferYieldSummary(payload, out);

          let sum = 0;
          for (let i = 0; i < nums.length; i += 1) {
            sum += payload.values[i]!;
          }
          const refOffsetMean = sum / nums.length;
          let sumSq = 0;
          for (let i = 0; i < nums.length; i += 1) {
            const d = payload.values[i]! - refOffsetMean;
            sumSq += d * d;
          }
          const refVar = sumSq / nums.length;
          expect(out.mean).toBeCloseTo(1550.0 + refOffsetMean, 8);
          expect(out.variance).toBeCloseTo(refVar, 6);
        },
      ),
      { numRuns: 30 },
    );
  });
});


