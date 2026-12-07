import { describe, expect, it } from "vitest";
import {
  AXIS_MASK_NONE,
  AXIS_MASK_X,
  AXIS_MASK_XY,
  AXIS_MASK_Y,
  Y_SCALE_KIND_LINEAR,
  Y_SCALE_KIND_LOG,
  capturePanGestureSnapshot,
  clampViewportDomain,
  computeBoxZoomDomain,
  computePanDomain,
  computeZoomDomain,
  createMutableViewportDomain,
  createPanGestureSnapshot,
  createViewportTransform,
} from "../../src/index.js";

function makeLinearTransform(overrides: Partial<Parameters<typeof createViewportTransform>[0]> = {}) {
  return createViewportTransform({
    cssWidth: 800,
    cssHeight: 400,
    dpr: 1,
    insetLeft: 50,
    insetRight: 50,
    insetTop: 20,
    insetBottom: 30,
    xDomainMin: 0,
    xDomainMax: 100,
    xOrigin: 0,
    yDomainMin: -50,
    yDomainMax: 50,
    yScaleKind: Y_SCALE_KIND_LINEAR,
    ...overrides,
  });
}

function makeLogTransform(overrides: Partial<Parameters<typeof createViewportTransform>[0]> = {}) {
  return createViewportTransform({
    cssWidth: 800,
    cssHeight: 400,
    dpr: 1,
    insetLeft: 50,
    insetRight: 50,
    insetTop: 20,
    insetBottom: 30,
    xDomainMin: 0,
    xDomainMax: 100,
    xOrigin: 0,
    yDomainMin: 1e-4,
    yDomainMax: 1e2,
    yScaleKind: Y_SCALE_KIND_LOG,
    ...overrides,
  });
}

describe("viewport/interaction edge-case coverage", () => {
  it("clamps linear and log domains across span limits, bounds sliding, and invalid rollback", () => {
    // Invalid X returns false
    const badX = createMutableViewportDomain(10, 5, 0, 10);
    expect(clampViewportDomain(badX, Y_SCALE_KIND_LINEAR, undefined, false)).toBe(false);

    // Valid X + invalid Y rolls back X
    const badY = createMutableViewportDomain(-20, 200, 10, 5);
    expect(
      clampViewportDomain(badY, Y_SCALE_KIND_LINEAR, { bounds: { xMin: 0, xMax: 100 } }, false),
    ).toBe(false);
    expect(badY.xMin).toBe(-20);
    expect(badY.xMax).toBe(200);

    // Linear minSpan/maxSpan inversion + bounds tighter than minSpan + sliding left & right
    const d = createMutableViewportDomain(49.5, 50.5, -100, 100);
    expect(
      clampViewportDomain(
        d,
        Y_SCALE_KIND_LINEAR,
        {
          minSpanX: 20,
          maxSpanX: 10, // < minSpanX -> clamped to minSpanX
          bounds: { xMin: 0, xMax: 15, yMin: -10, yMax: 10 }, // boundSpan 15 < minSpanX 20
        },
        false,
      ),
    ).toBe(true);
    expect(d.xMin).toBe(0);
    expect(d.xMax).toBe(15);
    expect(d.yMin).toBe(-10);
    expect(d.yMax).toBe(10);

    // Slide from left (< boundMin) and right (> boundMax) with preserveSpan = true
    const slideLeft = createMutableViewportDomain(-10, 10, -20, -5);
    expect(
      clampViewportDomain(
        slideLeft,
        Y_SCALE_KIND_LINEAR,
        { bounds: { xMin: 0, xMax: 100, yMin: -10, yMax: 10 } },
        true,
      ),
    ).toBe(true);
    expect(slideLeft.xMin).toBe(0);
    expect(slideLeft.xMax).toBe(20);
    expect(slideLeft.yMin).toBe(-10);
    expect(slideLeft.yMax).toBe(5);

    const slideRight = createMutableViewportDomain(90, 120, 5, 20);
    expect(
      clampViewportDomain(
        slideRight,
        Y_SCALE_KIND_LINEAR,
        { bounds: { xMin: 0, xMax: 100, yMin: -10, yMax: 10 } },
        true,
      ),
    ).toBe(true);
    expect(slideRight.xMin).toBe(70);
    expect(slideRight.xMax).toBe(100);
    expect(slideRight.yMin).toBe(-5);
    expect(slideRight.yMax).toBe(10);

    // Log Y invalid bounds (expHi <= expLo) & non-positive Y
    const badLog = createMutableViewportDomain(0, 10, -1, 10);
    expect(clampViewportDomain(badLog, Y_SCALE_KIND_LOG, undefined, false)).toBe(false);

    const badLogBounds = createMutableViewportDomain(0, 10, 1, 10);
    expect(
      clampViewportDomain(
        badLogBounds,
        Y_SCALE_KIND_LOG,
        { bounds: { yMin: 100, yMax: 10 } },
        false,
      ),
    ).toBe(false);

    // Log Y span clamping (minLogDecadesY < 1e-12 and > maxDecades) + sliding both ends
    const logD = createMutableViewportDomain(0, 10, 1e-8, 1e8);
    expect(
      clampViewportDomain(
        logD,
        Y_SCALE_KIND_LOG,
        { bounds: { yMin: 1e-2, yMax: 1e2 }, minLogDecadesY: 1e-20 },
        false,
      ),
    ).toBe(true);
    expect(logD.yMin).toBeCloseTo(1e-2, 8);
    expect(logD.yMax).toBeCloseTo(1e2, 8);

    const logTiny = createMutableViewportDomain(0, 10, 1, 1.00000001);
    expect(
      clampViewportDomain(
        logTiny,
        Y_SCALE_KIND_LOG,
        { bounds: { yMin: 1e-2, yMax: 1e2 }, minLogDecadesY: 10 },
        false,
      ),
    ).toBe(true);
    expect(logTiny.yMin).toBeCloseTo(1e-2, 8);
    expect(logTiny.yMax).toBeCloseTo(1e2, 8);

    const logSlideLo = createMutableViewportDomain(0, 10, 1e-5, 1e-3);
    expect(
      clampViewportDomain(logSlideLo, Y_SCALE_KIND_LOG, { bounds: { yMin: 1e-2, yMax: 1e4 } }, true),
    ).toBe(true);
    expect(logSlideLo.yMin).toBeCloseTo(1e-2, 8);
    expect(logSlideLo.yMax).toBeCloseTo(1, 6);

    const logSlideHi = createMutableViewportDomain(0, 10, 1e3, 1e5);
    expect(
      clampViewportDomain(logSlideHi, Y_SCALE_KIND_LOG, { bounds: { yMin: 1e-2, yMax: 1e4 } }, true),
    ).toBe(true);
    expect(logSlideHi.yMin).toBeCloseTo(1e2, 4);
    expect(logSlideHi.yMax).toBeCloseTo(1e4, 4);
  });

  it("covers computeZoomDomain linear & log bounds, min/max spans, and clamped anchors", () => {
    const out = createMutableViewportDomain();
    const lin = makeLinearTransform({ xDomainMin: 20, xDomainMax: 80, yDomainMin: -20, yDomainMax: 20 });

    // Zoom out past bounds (nextSpan >= boundSpan) with anchor outside plot (u = 0 and u = 1)
    expect(
      computeZoomDomain(
        lin,
        5,
        5,
        0, // < plotLeft -> u = 0
        1000, // > plotBottom -> u = 0
        AXIS_MASK_XY,
        {
          minSpanX: 10,
          maxSpanX: 5, // < minSpanX
          minSpanY: 10,
          maxSpanY: 5, // < minSpanY
          bounds: { xMin: 0, xMax: 100, yMin: -50, yMax: 50 },
        },
        out,
      ),
    ).toBe(true);

    // Zoom out sliding against boundMin and boundMax
    const linNearLeft = makeLinearTransform({ xDomainMin: 2, xDomainMax: 22, yDomainMin: -48, yDomainMax: -28 });
    expect(
      computeZoomDomain(
        linNearLeft,
        2,
        2,
        750, // > plotRight -> u = 1
        0, // < plotTop -> u = 1
        AXIS_MASK_XY,
        { bounds: { xMin: 0, xMax: 100, yMin: -50, yMax: 50 } },
        out,
      ),
    ).toBe(true);
    expect(out.xMin).toBe(0);
    expect(out.yMin).toBe(-50);

    const linNearRight = makeLinearTransform({ xDomainMin: 78, xDomainMax: 98, yDomainMin: 28, yDomainMax: 48 });
    expect(
      computeZoomDomain(
        linNearRight,
        2,
        2,
        50,
        370,
        AXIS_MASK_XY,
        { bounds: { xMin: 0, xMax: 100, yMin: -50, yMax: 50 } },
        out,
      ),
    ).toBe(true);
    expect(out.xMax).toBe(100);
    expect(out.yMax).toBe(50);

    // Log Y zoom with bounds, minLogDecadesY clamping, sliding both ends, and full-bound fill
    const log = makeLogTransform({ yDomainMin: 1e-1, yDomainMax: 1e1 });
    expect(
      computeZoomDomain(
        log,
        1,
        10, // exceeds maxDecades -> fills [expLo, expHi]
        400,
        200,
        AXIS_MASK_Y,
        { bounds: { yMin: 1e-2, yMax: 1e2 }, minLogDecadesY: 1e-20 },
        out,
      ),
    ).toBe(true);
    expect(out.yMin).toBeCloseTo(1e-2, 8);
    expect(out.yMax).toBeCloseTo(1e2, 8);

    // Log Y zoom in clamped by minLogDecadesY > maxDecades
    expect(
      computeZoomDomain(
        log,
        1,
        0.001,
        400,
        200,
        AXIS_MASK_Y,
        { bounds: { yMin: 1e-2, yMax: 1e2 }, minLogDecadesY: 10 },
        out,
      ),
    ).toBe(true);

    // Log Y zoom sliding against expLo and expHi
    const logLow = makeLogTransform({ yDomainMin: 1e-2, yDomainMax: 1e-1 });
    expect(
      computeZoomDomain(
        logLow,
        1,
        2,
        400,
        20, // top -> u = 1
        AXIS_MASK_Y,
        { bounds: { yMin: 1e-2, yMax: 1e2 } },
        out,
      ),
    ).toBe(true);
    expect(out.yMin).toBeCloseTo(1e-2, 8);

    const logHigh = makeLogTransform({ yDomainMin: 1e1, yDomainMax: 1e2 });
    expect(
      computeZoomDomain(
        logHigh,
        1,
        2,
        400,
        370, // bottom -> u = 0
        AXIS_MASK_Y,
        { bounds: { yMin: 1e-2, yMax: 1e2 } },
        out,
      ),
    ).toBe(true);
    expect(out.yMax).toBeCloseTo(1e2, 4);
  });

  it("covers computePanDomain linear & log bounds sliding and zero displacement", () => {
    const out = createMutableViewportDomain();
    const snap = createPanGestureSnapshot();

    // Linear pan: span >= boundSpan, slide < boundMin, slide > boundMax
    capturePanGestureSnapshot(makeLinearTransform(), 400, 200, snap);
    expect(
      computePanDomain(
        snap,
        400,
        200,
        AXIS_MASK_XY,
        { bounds: { xMin: 10, xMax: 50, yMin: -10, yMax: 10 } },
        out,
      ),
    ).toBe(true);
    expect(out.xMin).toBe(10);
    expect(out.xMax).toBe(50);
    expect(out.yMin).toBe(-10);
    expect(out.yMax).toBe(10);

    expect(
      computePanDomain(
        snap,
        1000, // drags right -> shifts X min negative
        -1000, // drags up -> shifts Y negative
        AXIS_MASK_XY,
        { bounds: { xMin: 0, xMax: 200, yMin: -50, yMax: 100 } },
        out,
      ),
    ).toBe(true);
    expect(out.xMin).toBe(0);
    expect(out.yMin).toBe(-50);

    expect(
      computePanDomain(
        snap,
        -1000, // shifts X past boundMax
        1000, // shifts Y past boundMax
        AXIS_MASK_XY,
        { bounds: { xMin: -100, xMax: 100, yMin: -100, yMax: 50 } },
        out,
      ),
    ).toBe(true);
    expect(out.xMax).toBe(100);
    expect(out.yMax).toBe(50);

    // Log Y pan: span >= expHi - expLo, slide < expLo, slide > expHi, and zero displacement
    capturePanGestureSnapshot(makeLogTransform({ yDomainMin: 1e-1, yDomainMax: 1e1 }), 400, 200, snap);
    expect(
      computePanDomain(snap, 400, 200, AXIS_MASK_Y, { bounds: { yMin: 1e-2, yMax: 1e2 } }, out),
    ).toBe(true);
    expect(out.yMin).toBeCloseTo(1e-1, 8);

    expect(
      computePanDomain(snap, 400, 200, AXIS_MASK_Y, { bounds: { yMin: 1, yMax: 10 } }, out),
    ).toBe(true);
    expect(out.yMin).toBeCloseTo(1, 8);
    expect(out.yMax).toBeCloseTo(10, 6);

    expect(
      computePanDomain(snap, 400, -1000, AXIS_MASK_Y, { bounds: { yMin: 1e-2, yMax: 1e2 } }, out),
    ).toBe(true);
    expect(out.yMin).toBeCloseTo(1e-2, 8);

    expect(
      computePanDomain(snap, 400, 1000, AXIS_MASK_Y, { bounds: { yMin: 1e-2, yMax: 1e2 } }, out),
    ).toBe(true);
    expect(out.yMax).toBeCloseTo(1e2, 4);
  });

  it("covers computeBoxZoomDomain rejection, single-axis copies, log Y, and clamp rollback", () => {
    const lin = makeLinearTransform();
    const log = makeLogTransform();
    const out = createMutableViewportDomain(1, 2, 3, 4);

    // AXIS_MASK_NONE and non-finite coords
    expect(computeBoxZoomDomain(lin, 100, 100, 200, 200, AXIS_MASK_NONE, undefined, out)).toBe(false);
    expect(computeBoxZoomDomain(lin, Number.NaN, 100, 200, 200, AXIS_MASK_XY, undefined, out)).toBe(
      false,
    );

    // Zero-extent X and zero-extent Y
    expect(computeBoxZoomDomain(lin, 100, 100, 100, 200, AXIS_MASK_XY, undefined, out)).toBe(false);
    expect(computeBoxZoomDomain(lin, 100, 100, 200, 100, AXIS_MASK_XY, undefined, out)).toBe(false);

    // X-only copies Y from transform
    expect(computeBoxZoomDomain(lin, 100, 100, 300, 100, AXIS_MASK_X, undefined, out)).toBe(true);
    expect(out.yMin).toBe(lin.yDomainMin);
    expect(out.yMax).toBe(lin.yDomainMax);

    // Y-only copies X from transform (log Y)
    expect(computeBoxZoomDomain(log, 100, 100, 100, 300, AXIS_MASK_Y, undefined, out)).toBe(true);
    expect(out.xMin).toBe(log.xDomainMin);
    expect(out.xMax).toBe(log.xDomainMax);

    // Rollback when log Y clamp fails (inverted y bounds)
    const prev = createMutableViewportDomain(11, 22, 33, 44);
    expect(
      computeBoxZoomDomain(
        log,
        100,
        100,
        300,
        300,
        AXIS_MASK_XY,
        { bounds: { yMin: 100, yMax: 10 } },
        prev,
      ),
    ).toBe(false);
    expect(prev).toEqual({ xMin: 11, xMax: 22, yMin: 33, yMax: 44 });
  });
});
