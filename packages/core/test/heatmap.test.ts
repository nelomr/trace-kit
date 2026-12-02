import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  MATRIX_AXIS_MONOTONIC,
  MATRIX_AXIS_UNIFORM,
  MATRIX_HIT_NONE,
  Y_SCALE_KIND_LOG,
  appendMatrixRow,
  asMatrixBuffer,
  allocateMatrixBuffer,
  commitMatrixRevision,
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
  getMatrixXAt,
  getMatrixYAt,
  hitTestMatrixCss,
  hitTestMatrixPoint,
} from "../src/index.js";

describe("MatrixDataPayload construction, coordinates, and revision tracking", () => {
  it("constructs a valid uniform-X / monotonic-Y payload with stride, offset, valueOrigin, and NaN", () => {
    const raw = allocateMatrixBuffer(2 + 4 * 6);
    // Fill 4x5 matrix at offset=2, rowStride=6
    const grid = [
      [1, 2, 3, 4, 5],
      [6, Number.NaN, 8, 9, 10],
      [-2, 0, 1, 2, 3],
      [11, 12, 13, 14, 15],
    ];
    for (let r = 0; r < 4; r += 1) {
      for (let c = 0; c < 5; c += 1) {
        raw[2 + r * 6 + c] = grid[r]![c]!;
      }
      // Put sentinel in padding column to ensure stride padding is ignored
      raw[2 + r * 6 + 5] = 999_999;
    }

    const payload = createMatrixDataPayload({
      rows: 4,
      cols: 5,
      rowStride: 6,
      offset: 2,
      values: raw,
      valueOrigin: 100,
      xAxisKind: MATRIX_AXIS_UNIFORM,
      xOrigin: 1550,
      xStart: 0,
      xStep: 0.1,
      yAxisKind: MATRIX_AXIS_MONOTONIC,
      yOrigin: 0,
      yValues: new Float64Array([0, 0.5, 2.0, 5.0]),
      xUnit: "nm",
      yUnit: "V",
      zUnit: "dBm",
    });

    expect(payload.revision).toBe(0);
    expect(payload.rows).toBe(4);
    expect(payload.cols).toBe(5);
    expect(payload.rowStride).toBe(6);
    expect(payload.offset).toBe(2);
    expect(payload.zMin).toBe(98);
    expect(payload.zMax).toBe(115);
    expect(getMatrixXAt(payload, 3)).toBeCloseTo(1550.3, 12);
    expect(getMatrixYAt(payload, 2)).toBe(2.0);
    expect(payload.xUnit).toBe("nm");
    expect(payload.yUnit).toBe("V");
    expect(payload.zUnit).toBe("dBm");
  });

  it("supports Float64Array backing and sets NaN extents when all samples are NaN", () => {
    const vals = new Float64Array([Number.NaN, Number.NaN, Number.NaN, Number.NaN]);
    const payload = createMatrixDataPayload({
      rows: 2,
      cols: 2,
      values: vals,
      valueOrigin: 1550.0,
    });
    expect(Number.isNaN(payload.zMin)).toBe(true);
    expect(Number.isNaN(payload.zMax)).toBe(true);
  });

  it("throws RangeError on invalid dimensions, stride overflow, detached backing, zero step, or non-monotonic axes", () => {
    const buf = allocateMatrixBuffer(12);

    // rowStride < cols
    expect(() =>
      createMatrixDataPayload({ rows: 2, cols: 4, rowStride: 3, values: buf }),
    ).toThrow(RangeError);

    // buffer overflow
    expect(() =>
      createMatrixDataPayload({ rows: 4, cols: 4, values: buf }),
    ).toThrow(RangeError);

    // negative/non-integer dims
    expect(() =>
      createMatrixDataPayload({ rows: -1, cols: 2, values: buf }),
    ).toThrow(RangeError);
    expect(() =>
      createMatrixDataPayload({ rows: 2.5, cols: 2, values: buf }),
    ).toThrow(RangeError);

    // zero uniform step
    expect(() =>
      createMatrixDataPayload({
        rows: 2,
        cols: 2,
        values: buf,
        xAxisKind: MATRIX_AXIS_UNIFORM,
        xStep: 0,
      }),
    ).toThrow(RangeError);

    // non-strictly-monotonic axis
    expect(() =>
      createMatrixDataPayload({
        rows: 4,
        cols: 2,
        values: buf,
        yAxisKind: MATRIX_AXIS_MONOTONIC,
        yValues: new Float32Array([0, 1, 1, 2]),
      }),
    ).toThrow(RangeError);

    // non-monotonic (up then down)
    expect(() =>
      createMatrixDataPayload({
        rows: 3,
        cols: 2,
        values: buf,
        yAxisKind: MATRIX_AXIS_MONOTONIC,
        yValues: new Float32Array([0, 2, 1]),
      }),
    ).toThrow(RangeError);

    // non-finite origin
    expect(() =>
      createMatrixDataPayload({
        rows: 2,
        cols: 2,
        values: buf,
        valueOrigin: Number.POSITIVE_INFINITY,
      }),
    ).toThrow(RangeError);

    // detached backing
    const ab = new ArrayBuffer(16);
    const detached = new Float32Array(ab);
    const origLen = detached.length;
    structuredClone(ab, { transfer: [ab] });
    Object.defineProperty(detached, "length", { value: origLen });
    expect(() =>
      createMatrixDataPayload({
        rows: 2,
        cols: 2,
        values: asMatrixBuffer(new Float32Array(4)),
        xAxisKind: MATRIX_AXIS_MONOTONIC,
        xValues: detached,
      }),
    ).toThrow(RangeError);
  });

  it("commits revisions monotonically and appends waterfall rows with ring wrap", () => {
    const payload = createMatrixDataPayload({
      rows: 4,
      cols: 3,
      values: allocateMatrixBuffer(12),
    });

    expect(payload.rowHead).toBe(0);
    expect(payload.revision).toBe(0);

    for (let step = 1; step <= 5; step += 1) {
      const rowData = new Float32Array([step * 10 + 1, step * 10 + 2, step * 10 + 3]);
      const rev = appendMatrixRow(payload, rowData);
      expect(rev).toBe(step);
      if (step === 1) {
        expect(payload.rowHead).toBe(1);
        expect(payload.dirtyRowStart).toBe(0);
        expect(payload.dirtyRowCount).toBe(1);
        expect(payload.values[0]).toBe(11);
        expect(payload.values[1]).toBe(12);
        expect(payload.values[2]).toBe(13);
      }
    }

    // After 5 calls on 4 rows, row 0 was overwritten by step 5 and rowHead wrapped to 1
    expect(payload.rowHead).toBe(1);
    expect(payload.revision).toBe(5);
    expect(payload.values[0]).toBe(51);
    expect(payload.values[1]).toBe(52);
    expect(payload.values[2]).toBe(53);

    const nextRev = commitMatrixRevision(payload, 0, 4);
    expect(nextRev).toBe(6);
    expect(payload.dirtyRowStart).toBe(0);
    expect(payload.dirtyRowCount).toBe(4);
    expect(payload.zMin).toBe(21);
    expect(payload.zMax).toBe(53);
  });
});

describe("Matrix hit-testing (uniform, monotonic, CSS)", () => {
  it("resolves uniform interior/boundary cells in O(1) and rejects out-of-bounds points", () => {
    const values = allocateMatrixBuffer(20);
    for (let i = 0; i < 20; i += 1) values[i] = i;

    const payload = createMatrixDataPayload({
      rows: 4,
      cols: 5,
      values,
      valueOrigin: 10,
      xAxisKind: MATRIX_AXIS_UNIFORM,
      xOrigin: 1550,
      xStart: 0,
      xStep: 1,
      yAxisKind: MATRIX_AXIS_UNIFORM,
      yOrigin: 0,
      yStart: 10,
      yStep: -2,
    });

    const out = createMatrixHitResult();
    expect(hitTestMatrixPoint(payload, 1552.4, 8.1, out)).toBe(true);
    expect(out.found).toBe(true);
    expect(out.col).toBe(2);
    expect(out.row).toBe(1);
    expect(out.flatIndex).toBe(7);
    expect(out.xPhys).toBe(1552);
    expect(out.yPhys).toBe(8);
    expect(out.value).toBe(17);

    // Beyond outer half-cell 1554.5
    expect(hitTestMatrixPoint(payload, 1555.0, 8.0, out)).toBe(false);
    expect(out.found).toBe(false);
    expect(out.row).toBe(MATRIX_HIT_NONE);
    expect(out.col).toBe(MATRIX_HIT_NONE);
    expect(out.flatIndex).toBe(MATRIX_HIT_NONE);
    expect(Number.isNaN(out.xPhys)).toBe(true);
  });

  it("resolves monotonic increasing X and decreasing Y in O(log R + log C)", () => {
    const values = allocateMatrixBuffer(9);
    for (let i = 0; i < 9; i += 1) values[i] = i + 1;

    const payload = createMatrixDataPayload({
      rows: 3,
      cols: 3,
      values,
      xAxisKind: MATRIX_AXIS_MONOTONIC,
      xValues: new Float64Array([0, 1, 10]),
      yAxisKind: MATRIX_AXIS_MONOTONIC,
      yValues: new Float64Array([100, 20, 0]),
    });

    const out = createMatrixHitResult();
    expect(hitTestMatrixPoint(payload, 0.4, 65, out)).toBe(true);
    expect(out.row).toBe(0);
    expect(out.col).toBe(0);
    expect(out.xPhys).toBe(0);
    expect(out.yPhys).toBe(100);

    expect(hitTestMatrixPoint(payload, 6.0, 12, out)).toBe(true);
    expect(out.row).toBe(1);
    expect(out.col).toBe(2);
    expect(out.xPhys).toBe(10);
    expect(out.yPhys).toBe(20);
  });

  it("maps plot-area CSS pixels via ViewportTransform and rejects gutter pixels (linear & log)", () => {
    const values = allocateMatrixBuffer(100);
    for (let i = 0; i < 100; i += 1) values[i] = i;

    const payload = createMatrixDataPayload({
      rows: 10,
      cols: 10,
      values,
      xStart: 0,
      xStep: 1,
      yStart: 0,
      yStep: 1,
    });

    const transform = createViewportTransform({
      cssWidth: 300,
      cssHeight: 150,
      dpr: 1,
      insetLeft: 50,
      insetRight: 50,
      insetTop: 20,
      insetBottom: 30,
      xDomainMin: -0.5,
      xDomainMax: 9.5,
      yDomainMin: -0.5,
      yDomainMax: 9.5,
      xOrigin: 0,
    });

    const out = createMatrixHitResult();
    // plot rect is [50, 20, 200, 100]
    expect(hitTestMatrixCss(payload, transform, 50 + 200 * 0.55, 20 + 100 * 0.45, out)).toBe(true);
    expect(out.col).toBe(5);
    expect(out.row).toBe(5);

    // Gutter pixel (10, 10)
    expect(hitTestMatrixCss(payload, transform, 10, 10, out)).toBe(false);
    expect(out.found).toBe(false);
    expect(out.row).toBe(MATRIX_HIT_NONE);

    // Logarithmic Y viewport
    const logPayload = createMatrixDataPayload({
      rows: 3,
      cols: 3,
      values: allocateMatrixBuffer(9),
      xStart: 0,
      xStep: 1,
      yAxisKind: MATRIX_AXIS_MONOTONIC,
      yValues: new Float64Array([1, 10, 100]),
    });
    const logTransform = createViewportTransform({
      cssWidth: 200,
      cssHeight: 200,
      dpr: 1,
      insetLeft: 0,
      insetRight: 0,
      insetTop: 0,
      insetBottom: 0,
      xDomainMin: -0.5,
      xDomainMax: 2.5,
      yDomainMin: 1,
      yDomainMax: 100,
      xOrigin: 0,
      yScaleKind: Y_SCALE_KIND_LOG,
    });
    // Midpoint in log10([1, 100]) is y = 10 -> row 1
    expect(hitTestMatrixCss(logPayload, logTransform, 100, 100, out)).toBe(true);
    expect(out.row).toBe(1);
    expect(out.col).toBe(1);
  });

  it("fast-check: hitTestMatrixPoint round-trips every cell center (uniform and monotonic)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 1, max: 12 }),
        fc.double({ min: -50, max: 50, noNaN: true }),
        fc.double({ min: 0.25, max: 5, noNaN: true }),
        fc.boolean(),
        (rows, cols, origin, stepMag, invertY) => {
          const yStep = invertY ? -stepMag : stepMag;
          const values = allocateMatrixBuffer(rows * cols);
          for (let i = 0; i < values.length; i += 1) values[i] = i;
          const payload = createMatrixDataPayload({
            rows,
            cols,
            values,
            xOrigin: origin,
            xStart: 0,
            xStep: stepMag,
            yOrigin: origin,
            yStart: 0,
            yStep,
          });
          const out = createMatrixHitResult();
          for (let r = 0; r < rows; r += 1) {
            for (let c = 0; c < cols; c += 1) {
              const x = getMatrixXAt(payload, c);
              const y = getMatrixYAt(payload, r);
              const hit = hitTestMatrixPoint(payload, x, y, out);
              expect(hit).toBe(true);
              expect(out.row).toBe(r);
              expect(out.col).toBe(c);
            }
          }
        },
      ),
      { numRuns: 30 },
    );
  });
});

describe("Cross-section slice extraction", () => {
  it("extracts row and column slices into raw Float32Arrays and SpectrumDataPayload", () => {
    const raw = asMatrixBuffer(
      new Float32Array([
        1, 2, 3, 4,
        5, Number.NaN, 7, 8,
        9, 10, 11, 12,
      ]),
    );
    const payload = createMatrixDataPayload({
      rows: 3,
      cols: 4,
      values: raw,
      valueOrigin: -40,
      xOrigin: 1550,
      xStart: 0,
      xStep: 0.5,
      yOrigin: 10,
      yStart: 0,
      yStep: 2,
    });

    const outX = new Float32Array(4);
    const outY = new Float32Array(4);
    expect(extractMatrixRowSlice(payload, 1, outX, outY)).toBe(4);
    expect(Array.from(outX)).toEqual([1550, 1550.5, 1551, 1551.5]);
    expect(outY[0]).toBe(-35);
    expect(Number.isNaN(outY[1]!)).toBe(true);
    expect(outY[2]).toBe(-33);
    expect(outY[3]).toBe(-32);

    const colX = new Float32Array(3);
    const colY = new Float32Array(3);
    expect(extractMatrixColSlice(payload, 1, colX, colY)).toBe(3);
    expect(Array.from(colX)).toEqual([10, 12, 14]);
    expect(colY[0]).toBe(-38);
    expect(Number.isNaN(colY[1]!)).toBe(true);
    expect(colY[2]).toBe(-30);

    const targetRow = createSpectrumDataPayload({
      capacity: 8,
      xOrigin: 1550,
      xUnit: "nm",
      yUnit: "dBm",
    });
    expect(extractMatrixRowToPayload(payload, 1, targetRow)).toBe(4);
    expect(targetRow.sampleCount).toBe(4);
    expect(targetRow.revision).toBe(1);
    expect(Array.from(targetRow.x.slice(0, 4))).toEqual([0, 0.5, 1.0, 1.5]);
    expect(targetRow.y[0]).toBe(-35);
    expect(Number.isNaN(targetRow.y[1]!)).toBe(true);
    expect(targetRow.y[2]).toBe(-33);
    expect(targetRow.y[3]).toBe(-32);

    const targetCol = createSpectrumDataPayload({
      capacity: 8,
      xOrigin: 10,
      xUnit: "V",
      yUnit: "dBm",
    });
    expect(extractMatrixColToPayload(payload, 2, targetCol)).toBe(3);
    expect(targetCol.sampleCount).toBe(3);
    expect(targetCol.revision).toBe(1);
    expect(Array.from(targetCol.x.slice(0, 3))).toEqual([0, 2, 4]);
    expect(Array.from(targetCol.y.slice(0, 3))).toEqual([-37, -33, -29]);
  });
});

describe("Welford matrix statistics and deterministic block downsampling", () => {
  it("computes single-pass Welford stats accurately with NaN and valueOrigin", () => {
    const payload = createMatrixDataPayload({
      rows: 2,
      cols: 3,
      values: asMatrixBuffer(new Float32Array([2, 4, 4, 4, Number.NaN, 6])),
      valueOrigin: 1000,
    });
    const out = createMatrixStats();
    const res = computeMatrixStats(payload, out);
    expect(res).toBe(out);
    expect(out.finiteCount).toBe(5);
    expect(out.nanCount).toBe(1);
    expect(out.min).toBe(1002);
    expect(out.max).toBe(1006);
    expect(out.mean).toBe(1004);
    expect(out.stdDev).toBeCloseTo(Math.sqrt(1.6), 9);
  });

  it("returns NaN stats when all samples are NaN", () => {
    const payload = createMatrixDataPayload({
      rows: 2,
      cols: 2,
      values: asMatrixBuffer(new Float32Array([Number.NaN, Number.NaN, Number.NaN, Number.NaN])),
    });
    const out = createMatrixStats();
    computeMatrixStats(payload, out);
    expect(out.finiteCount).toBe(0);
    expect(out.nanCount).toBe(4);
    expect(Number.isNaN(out.min)).toBe(true);
    expect(Number.isNaN(out.max)).toBe(true);
    expect(Number.isNaN(out.mean)).toBe(true);
    expect(Number.isNaN(out.stdDev)).toBe(true);
  });

  it("downsamples deterministically across mean, max, min, and nearest with all-NaN honesty", () => {
    // 4x4 matrix partitioned into four 2x2 blocks:
    // TL: [1, 3, NaN, 5]      TR: [NaN, NaN, NaN, NaN]
    // BL: [10, 20, 30, 40]    BR: [-5, -2, -8, -1]
    const payload = createMatrixDataPayload({
      rows: 4,
      cols: 4,
      values: asMatrixBuffer(
        new Float32Array([
          1, 3, Number.NaN, Number.NaN,
          Number.NaN, 5, Number.NaN, Number.NaN,
          10, 20, -5, -2,
          30, 40, -8, -1,
        ]),
      ),
    });

    const out = new Float32Array(4);

    expect(downsampleMatrix(payload, 2, 2, out, "mean")).toBe(4);
    expect(out[0]).toBe(3);
    expect(Number.isNaN(out[1]!)).toBe(true);
    expect(out[2]).toBe(25);
    expect(out[3]).toBe(-4);

    expect(downsampleMatrix(payload, 2, 2, out, "max")).toBe(4);
    expect(out[0]).toBe(5);
    expect(Number.isNaN(out[1]!)).toBe(true);
    expect(out[2]).toBe(40);
    expect(out[3]).toBe(-1);

    expect(downsampleMatrix(payload, 2, 2, out, "min")).toBe(4);
    expect(out[0]).toBe(1);
    expect(Number.isNaN(out[1]!)).toBe(true);
    expect(out[2]).toBe(10);
    expect(out[3]).toBe(-8);

    expect(downsampleMatrix(payload, 2, 2, out, "nearest")).toBe(4);
    // Center of 2x2 block at floor((0.5 * 4) / 2) = 1 -> row 1, col 1 -> 5
    expect(out[0]).toBe(5);
    expect(Number.isNaN(out[1]!)).toBe(true);
    expect(out[2]).toBe(40);
    expect(out[3]).toBe(-1);
  });
});
