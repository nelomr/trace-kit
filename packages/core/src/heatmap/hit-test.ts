/**
 * Zero-allocation physical-coordinate and CSS-pixel hit-testing for `MatrixDataPayload`.
 * Uniform axes resolve in O(1); monotonic axes resolve in O(log R + log C) binary search.
 */
import {
  isInsidePlotArea,
  unprojectX,
  unprojectY,
  type ViewportTransform,
} from "../viewport/transform.js";
import {
  MATRIX_AXIS_UNIFORM,
  MATRIX_HIT_NONE,
  type MatrixAxisValues,
  type MatrixDataPayload,
} from "./payload.js";

export interface MatrixHitResult {
  found: boolean;
  row: number;
  col: number;
  flatIndex: number;
  xPhys: number;
  yPhys: number;
  value: number;
}

const MONOTONIC_SINGLE_CELL_EPSILON = 1e-9;

export function createMatrixHitResult(): MatrixHitResult {
  return {
    found: false,
    row: MATRIX_HIT_NONE,
    col: MATRIX_HIT_NONE,
    flatIndex: MATRIX_HIT_NONE,
    xPhys: Number.NaN,
    yPhys: Number.NaN,
    value: Number.NaN,
  };
}

function clearHitResult(out: MatrixHitResult): false {
  out.found = false;
  out.row = MATRIX_HIT_NONE;
  out.col = MATRIX_HIT_NONE;
  out.flatIndex = MATRIX_HIT_NONE;
  out.xPhys = Number.NaN;
  out.yPhys = Number.NaN;
  out.value = Number.NaN;
  return false;
}

function resolveMonotonicIndex(
  rel: number,
  axisArr: MatrixAxisValues,
  count: number,
): number {
  if (count === 1) {
    const d = rel - axisArr[0]!;
    return d >= -MONOTONIC_SINGLE_CELL_EPSILON && d <= MONOTONIC_SINGLE_CELL_EPSILON
      ? 0
      : MATRIX_HIT_NONE;
  }

  const first = axisArr[0]!;
  const last = axisArr[count - 1]!;

  if (first < last) {
    const loBound = first - 0.5 * (axisArr[1]! - first);
    const hiBound = last + 0.5 * (last - axisArr[count - 2]!);
    if (rel < loBound || rel > hiBound) {
      return MATRIX_HIT_NONE;
    }

    let lo = 0;
    let hi = count - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (axisArr[mid]! < rel) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }

    if (lo === 0) {
      return 0;
    }
    return rel - axisArr[lo - 1]! <= axisArr[lo]! - rel ? lo - 1 : lo;
  }

  const hiBound = first + 0.5 * (first - axisArr[1]!);
  const loBound = last - 0.5 * (axisArr[count - 2]! - last);
  if (rel > hiBound || rel < loBound) {
    return MATRIX_HIT_NONE;
  }

  let lo = 0;
  let hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (axisArr[mid]! > rel) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }

  if (lo === 0) {
    return 0;
  }
  return axisArr[lo - 1]! - rel <= rel - axisArr[lo]! ? lo - 1 : lo;
}

function hitTestMatrixSlow(
  payload: MatrixDataPayload,
  xPhys: number,
  yPhys: number,
  out: MatrixHitResult,
): boolean {
  const rows = payload.rows;
  const cols = payload.cols;

  const xOrigin = payload.xOrigin;
  let col: number;
  let cellX: number;
  if (payload.xAxisKind === MATRIX_AXIS_UNIFORM) {
    const xStart = payload.xStart;
    const xStep = payload.xStep;
    col = Math.floor((xPhys - (xOrigin + xStart)) / xStep + 0.5);
    if (col < 0 || col >= cols) return clearHitResult(out);
    cellX = xOrigin + xStart + col * xStep;
  } else {
    const xv = payload.xValues;
    if (xv === null) return clearHitResult(out);
    col = resolveMonotonicIndex(xPhys - xOrigin, xv, cols);
    if (col === MATRIX_HIT_NONE) return clearHitResult(out);
    cellX = xOrigin + xv[col]!;
  }

  const yOrigin = payload.yOrigin;
  let row: number;
  let cellY: number;
  if (payload.yAxisKind === MATRIX_AXIS_UNIFORM) {
    const yStart = payload.yStart;
    const yStep = payload.yStep;
    row = Math.floor((yPhys - (yOrigin + yStart)) / yStep + 0.5);
    if (row < 0 || row >= rows) return clearHitResult(out);
    cellY = yOrigin + yStart + row * yStep;
  } else {
    const yv = payload.yValues;
    if (yv === null) return clearHitResult(out);
    row = resolveMonotonicIndex(yPhys - yOrigin, yv, rows);
    if (row === MATRIX_HIT_NONE) return clearHitResult(out);
    cellY = yOrigin + yv[row]!;
  }

  const flatIndex = payload.offset + row * payload.rowStride + col;
  const vals = payload.values;
  out.found = true;
  out.row = row;
  out.col = col;
  out.flatIndex = flatIndex;
  out.xPhys = cellX;
  out.yPhys = cellY;
  out.value = payload.valueOrigin + vals[flatIndex]!;
  return true;
}

export function hitTestMatrixPoint(
  payload: MatrixDataPayload,
  xPhys: number,
  yPhys: number,
  out: MatrixHitResult,
): boolean {
  const rows = payload.rows;
  const cols = payload.cols;
  if (rows === 0 || cols === 0 || !Number.isFinite(xPhys) || !Number.isFinite(yPhys)) {
    return clearHitResult(out);
  }
  if (payload.xAxisKind !== MATRIX_AXIS_UNIFORM || payload.yAxisKind !== MATRIX_AXIS_UNIFORM) {
    return hitTestMatrixSlow(payload, xPhys, yPhys, out);
  }

  const xBase = payload.xOrigin + payload.xStart;
  const xStep = payload.xStep;
  const col = Math.floor((xPhys - xBase) / xStep + 0.5);
  if (col < 0 || col >= cols) {
    return clearHitResult(out);
  }

  const yBase = payload.yOrigin + payload.yStart;
  const yStep = payload.yStep;
  const row = Math.floor((yPhys - yBase) / yStep + 0.5);
  if (row < 0 || row >= rows) {
    return clearHitResult(out);
  }

  const flatIndex = payload.offset + row * payload.rowStride + col;
  const vals = payload.values;
  out.found = true;
  out.row = row;
  out.col = col;
  out.flatIndex = flatIndex;
  out.xPhys = xBase + col * xStep;
  out.yPhys = yBase + row * yStep;
  out.value = payload.valueOrigin + vals[flatIndex]!;
  return true;
}

export function hitTestMatrixCss(
  payload: MatrixDataPayload,
  transform: ViewportTransform,
  cssX: number,
  cssY: number,
  out: MatrixHitResult,
): boolean {
  if (!Number.isFinite(cssX) || !Number.isFinite(cssY) || !isInsidePlotArea(transform, cssX, cssY)) {
    return clearHitResult(out);
  }
  const xPhys = unprojectX(transform, cssX);
  const yPhys = unprojectY(transform, cssY);
  return hitTestMatrixPoint(payload, xPhys, yPhys, out);
}
