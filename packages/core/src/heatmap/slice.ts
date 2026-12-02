/**
 * Zero-allocation cross-section row and column slice extraction from `MatrixDataPayload`
 * into caller-owned typed arrays or directly into a 1D `SpectrumDataPayload`.
 */
import {
  commitPayloadRevision,
  type SpectrumDataPayload,
} from "../payload/spectrum-data-payload.js";
import { MATRIX_AXIS_UNIFORM, type MatrixDataPayload } from "./payload.js";

function assertValidIndex(idx: number, limit: number, label: string): void {
  if (!Number.isInteger(idx) || idx < 0 || idx >= limit) {
    throw new RangeError(`${label} must be an integer in [0, ${limit - 1}]; received ${String(idx)}.`);
  }
}

export function extractMatrixRowSlice(
  payload: MatrixDataPayload,
  row: number,
  outX: Float32Array,
  outY: Float32Array,
): number {
  assertValidIndex(row, payload.rows, "row");
  const cols = payload.cols;
  if (outX.length < cols || outY.length < cols) {
    throw new RangeError(
      `Output buffers must have length >= cols (${cols}); received outX=${outX.length}, outY=${outY.length}.`,
    );
  }

  const vals = payload.values;
  const rowBase = payload.offset + row * payload.rowStride;
  const valueOrigin = payload.valueOrigin;
  const xOrigin = payload.xOrigin;

  if (payload.xAxisKind === MATRIX_AXIS_UNIFORM) {
    const xBase = xOrigin + payload.xStart;
    const xStep = payload.xStep;
    for (let c = 0; c < cols; c += 1) {
      outX[c] = xBase + c * xStep;
      outY[c] = valueOrigin + vals[rowBase + c]!;
    }
  } else {
    const xv = payload.xValues!;
    for (let c = 0; c < cols; c += 1) {
      outX[c] = xOrigin + xv[c]!;
      outY[c] = valueOrigin + vals[rowBase + c]!;
    }
  }

  return cols;
}

export function extractMatrixColSlice(
  payload: MatrixDataPayload,
  col: number,
  outX: Float32Array,
  outY: Float32Array,
): number {
  assertValidIndex(col, payload.cols, "col");
  const rows = payload.rows;
  if (outX.length < rows || outY.length < rows) {
    throw new RangeError(
      `Output buffers must have length >= rows (${rows}); received outX=${outX.length}, outY=${outY.length}.`,
    );
  }

  const vals = payload.values;
  const offset = payload.offset;
  const rowStride = payload.rowStride;
  const valueOrigin = payload.valueOrigin;
  const yOrigin = payload.yOrigin;

  if (payload.yAxisKind === MATRIX_AXIS_UNIFORM) {
    const yBase = yOrigin + payload.yStart;
    const yStep = payload.yStep;
    for (let r = 0; r < rows; r += 1) {
      outX[r] = yBase + r * yStep;
      outY[r] = valueOrigin + vals[offset + r * rowStride + col]!;
    }
  } else {
    const yv = payload.yValues!;
    for (let r = 0; r < rows; r += 1) {
      outX[r] = yOrigin + yv[r]!;
      outY[r] = valueOrigin + vals[offset + r * rowStride + col]!;
    }
  }

  return rows;
}

export function extractMatrixRowToPayload(
  payload: MatrixDataPayload,
  row: number,
  target: SpectrumDataPayload,
): number {
  assertValidIndex(row, payload.rows, "row");
  const cols = payload.cols;
  if (target.capacity < cols) {
    throw new RangeError(
      `target.capacity (${target.capacity}) must be >= cols (${cols}).`,
    );
  }

  const vals = payload.values;
  const targetX = target.x;
  const targetY = target.y;
  const targetXOrigin = target.xOrigin;
  const rowBase = payload.offset + row * payload.rowStride;
  const valueOrigin = payload.valueOrigin;
  const xOriginDelta = payload.xOrigin - targetXOrigin;

  if (payload.xAxisKind === MATRIX_AXIS_UNIFORM) {
    const xOffsetBase = xOriginDelta + payload.xStart;
    const xStep = payload.xStep;
    for (let c = 0; c < cols; c += 1) {
      targetX[c] = xOffsetBase + c * xStep;
      targetY[c] = valueOrigin + vals[rowBase + c]!;
    }
  } else {
    const xv = payload.xValues!;
    for (let c = 0; c < cols; c += 1) {
      targetX[c] = xOriginDelta + xv[c]!;
      targetY[c] = valueOrigin + vals[rowBase + c]!;
    }
  }

  commitPayloadRevision(target, cols);
  return cols;
}

export function extractMatrixColToPayload(
  payload: MatrixDataPayload,
  col: number,
  target: SpectrumDataPayload,
): number {
  assertValidIndex(col, payload.cols, "col");
  const rows = payload.rows;
  if (target.capacity < rows) {
    throw new RangeError(
      `target.capacity (${target.capacity}) must be >= rows (${rows}).`,
    );
  }

  const vals = payload.values;
  const targetX = target.x;
  const targetY = target.y;
  const targetXOrigin = target.xOrigin;
  const offset = payload.offset;
  const rowStride = payload.rowStride;
  const valueOrigin = payload.valueOrigin;
  const yOriginDelta = payload.yOrigin - targetXOrigin;

  if (payload.yAxisKind === MATRIX_AXIS_UNIFORM) {
    const yOffsetBase = yOriginDelta + payload.yStart;
    const yStep = payload.yStep;
    for (let r = 0; r < rows; r += 1) {
      targetX[r] = yOffsetBase + r * yStep;
      targetY[r] = valueOrigin + vals[offset + r * rowStride + col]!;
    }
  } else {
    const yv = payload.yValues!;
    for (let r = 0; r < rows; r += 1) {
      targetX[r] = yOriginDelta + yv[r]!;
      targetY[r] = valueOrigin + vals[offset + r * rowStride + col]!;
    }
  }

  commitPayloadRevision(target, rows);
  return rows;
}
