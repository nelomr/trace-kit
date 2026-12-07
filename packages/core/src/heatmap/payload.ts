/**
 * Flat, V8-monomorphic 2D row-major `MatrixDataPayload` with binary64 `valueOrigin`,
 * uniform or strictly monotonic X/Y physical axes, monotonic revision tracking, and
 * zero-allocation circular-buffer waterfall row appends.
 */
import type { MatrixBuffer } from "../buffers/brand.js";

export const MATRIX_AXIS_UNIFORM = 0;
export const MATRIX_AXIS_MONOTONIC = 1;
export const MATRIX_HIT_NONE = -1;

export type MatrixAxisKind = 0 | 1;
export type MatrixValuesBacking = MatrixBuffer | Float64Array;
export type MatrixAxisValues = Float32Array | Float64Array;

export interface MatrixDataPayloadOptions {
  readonly rows: number;
  readonly cols: number;
  readonly values: MatrixValuesBacking;
  readonly rowStride?: number;
  readonly offset?: number;
  readonly valueOrigin?: number;
  readonly xAxisKind?: MatrixAxisKind;
  readonly xOrigin?: number;
  readonly xStart?: number;
  readonly xStep?: number;
  readonly xValues?: MatrixAxisValues | null;
  readonly yAxisKind?: MatrixAxisKind;
  readonly yOrigin?: number;
  readonly yStart?: number;
  readonly yStep?: number;
  readonly yValues?: MatrixAxisValues | null;
  readonly xUnit?: string;
  readonly yUnit?: string;
  readonly zUnit?: string;
  readonly rowHead?: number;
}

export interface MatrixDataPayload {
  readonly rows: number;
  readonly cols: number;
  readonly rowStride: number;
  readonly offset: number;
  readonly values: MatrixValuesBacking;
  readonly valueOrigin: number;
  readonly xAxisKind: MatrixAxisKind;
  readonly xOrigin: number;
  readonly xStart: number;
  readonly xStep: number;
  readonly xValues: MatrixAxisValues | null;
  readonly yAxisKind: MatrixAxisKind;
  readonly yOrigin: number;
  readonly yStart: number;
  readonly yStep: number;
  readonly yValues: MatrixAxisValues | null;
  readonly xUnit: string;
  readonly yUnit: string;
  readonly zUnit: string;
  readonly revision: number;
  readonly dirtyRowStart: number;
  readonly dirtyRowCount: number;
  readonly rowHead: number;
  readonly zMin: number;
  readonly zMax: number;
}

/** Internal mutable twin — never exported from `@nmdevs/trace-kit-core`. */
interface MutableMatrixDataPayload
  extends Omit<
    MatrixDataPayload,
    "revision" | "dirtyRowStart" | "dirtyRowCount" | "rowHead" | "zMin" | "zMax"
  > {
  revision: number;
  dirtyRowStart: number;
  dirtyRowCount: number;
  rowHead: number;
  zMin: number;
  zMax: number;
}

function assertNonNegativeInt(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer; received ${String(value)}.`);
  }
}

function assertFinite(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${label} must be finite; received ${String(value)}.`);
  }
}

function assertUsableTypedArray(arr: Float32Array | Float64Array, label: string): void {
  if (arr.byteLength === 0 && arr.length > 0) {
    throw new RangeError(`${label} is backed by a detached ArrayBuffer.`);
  }
}

function assertAxisKind(kind: number, label: string): asserts kind is MatrixAxisKind {
  if (kind !== MATRIX_AXIS_UNIFORM && kind !== MATRIX_AXIS_MONOTONIC) {
    throw new RangeError(`${label} must be 0 (uniform) or 1 (monotonic); received ${String(kind)}.`);
  }
}

function assertStrictlyMonotonic(
  axisArr: MatrixAxisValues,
  count: number,
  label: string,
): void {
  assertUsableTypedArray(axisArr, label);
  if (axisArr.length < count) {
    throw new RangeError(
      `${label}.length (${axisArr.length}) must be >= ${count}.`,
    );
  }

  let nonFiniteIdx = -1;
  let nonMonotonicIdx = -1;
  let direction = 0;

  for (let i = 0; i < count; i += 1) {
    const cur = axisArr[i]!;
    if (!Number.isFinite(cur)) {
      nonFiniteIdx = i;
      break;
    }
    if (i > 0) {
      const prev = axisArr[i - 1]!;
      const diff = cur - prev;
      if (diff === 0) {
        nonMonotonicIdx = i;
        break;
      }
      if (direction === 0) {
        direction = diff > 0 ? 1 : -1;
      } else if ((direction > 0 && diff <= 0) || (direction < 0 && diff >= 0)) {
        nonMonotonicIdx = i;
        break;
      }
    }
  }

  if (nonFiniteIdx !== -1) {
    throw new RangeError(`${label}[${nonFiniteIdx}] must be finite.`);
  }
  if (nonMonotonicIdx !== -1) {
    throw new RangeError(`${label} must be strictly monotonic (failed at index ${nonMonotonicIdx}).`);
  }
}

function scanFullExtents(
  vals: MatrixValuesBacking,
  rows: number,
  cols: number,
  rowStride: number,
  offset: number,
  valueOrigin: number,
  target: MutableMatrixDataPayload,
): void {
  let minVal = Number.POSITIVE_INFINITY;
  let maxVal = Number.NEGATIVE_INFINITY;
  let hasFinite = false;

  for (let r = 0; r < rows; r += 1) {
    const rowBase = offset + r * rowStride;
    for (let c = 0; c < cols; c += 1) {
      const v = valueOrigin + vals[rowBase + c]!;
      if (Number.isFinite(v)) {
        hasFinite = true;
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
      }
    }
  }

  target.zMin = hasFinite ? minVal : Number.NaN;
  target.zMax = hasFinite ? maxVal : Number.NaN;
}

export function createMatrixDataPayload(
  options: MatrixDataPayloadOptions,
): MatrixDataPayload {
  const rows = options.rows;
  const cols = options.cols;
  const vals = options.values;

  assertNonNegativeInt(rows, "rows");
  assertNonNegativeInt(cols, "cols");
  assertUsableTypedArray(vals, "values");

  const rowStride = options.rowStride ?? cols;
  const offset = options.offset ?? 0;
  assertNonNegativeInt(offset, "offset");
  if (!Number.isInteger(rowStride) || rowStride < cols) {
    throw new RangeError(
      `rowStride must be an integer >= cols (${cols}); received ${String(rowStride)}.`,
    );
  }

  if (rows > 0 && cols > 0) {
    const requiredLen = offset + (rows - 1) * rowStride + cols;
    if (requiredLen > vals.length) {
      throw new RangeError(
        `values.length (${vals.length}) is smaller than required (${requiredLen}).`,
      );
    }
  }

  const valueOrigin = options.valueOrigin ?? 0;
  const xOrigin = options.xOrigin ?? 0;
  const yOrigin = options.yOrigin ?? 0;
  assertFinite(valueOrigin, "valueOrigin");
  assertFinite(xOrigin, "xOrigin");
  assertFinite(yOrigin, "yOrigin");

  const xAxisKind: number =
    options.xAxisKind ??
    (options.xValues !== undefined && options.xValues !== null
      ? MATRIX_AXIS_MONOTONIC
      : MATRIX_AXIS_UNIFORM);
  const yAxisKind: number =
    options.yAxisKind ??
    (options.yValues !== undefined && options.yValues !== null
      ? MATRIX_AXIS_MONOTONIC
      : MATRIX_AXIS_UNIFORM);
  assertAxisKind(xAxisKind, "xAxisKind");
  assertAxisKind(yAxisKind, "yAxisKind");

  let xStart: number;
  let xStep: number;
  let xValues: MatrixAxisValues | null;
  if (xAxisKind === MATRIX_AXIS_UNIFORM) {
    xStart = options.xStart ?? 0;
    xStep = options.xStep ?? 1;
    assertFinite(xStart, "xStart");
    assertFinite(xStep, "xStep");
    if (xStep === 0) {
      throw new RangeError("xStep must be non-zero for a uniform X axis.");
    }
    xValues = null;
  } else {
    const xv = options.xValues;
    if (xv === undefined || xv === null) {
      throw new RangeError("xValues is required when xAxisKind is MATRIX_AXIS_MONOTONIC.");
    }
    assertStrictlyMonotonic(xv, cols, "xValues");
    xValues = xv;
    xStart = cols > 0 ? xv[0]! : 0;
    xStep = 0;
  }

  let yStart: number;
  let yStep: number;
  let yValues: MatrixAxisValues | null;
  if (yAxisKind === MATRIX_AXIS_UNIFORM) {
    yStart = options.yStart ?? 0;
    yStep = options.yStep ?? 1;
    assertFinite(yStart, "yStart");
    assertFinite(yStep, "yStep");
    if (yStep === 0) {
      throw new RangeError("yStep must be non-zero for a uniform Y axis.");
    }
    yValues = null;
  } else {
    const yv = options.yValues;
    if (yv === undefined || yv === null) {
      throw new RangeError("yValues is required when yAxisKind is MATRIX_AXIS_MONOTONIC.");
    }
    assertStrictlyMonotonic(yv, rows, "yValues");
    yValues = yv;
    yStart = rows > 0 ? yv[0]! : 0;
    yStep = 0;
  }

  const rowHead = options.rowHead ?? 0;
  assertNonNegativeInt(rowHead, "rowHead");
  if ((rows === 0 && rowHead !== 0) || (rows > 0 && rowHead >= rows)) {
    throw new RangeError(
      `rowHead must be in [0, ${rows === 0 ? 0 : rows - 1}]; received ${rowHead}.`,
    );
  }

  const payload: MutableMatrixDataPayload = {
    rows,
    cols,
    rowStride,
    offset,
    values: vals,
    valueOrigin,
    xAxisKind,
    xOrigin,
    xStart,
    xStep,
    xValues,
    yAxisKind,
    yOrigin,
    yStart,
    yStep,
    yValues,
    xUnit: options.xUnit ?? "",
    yUnit: options.yUnit ?? "",
    zUnit: options.zUnit ?? "",
    revision: 0,
    dirtyRowStart: 0,
    dirtyRowCount: rows,
    rowHead,
    zMin: Number.NaN,
    zMax: Number.NaN,
  };

  scanFullExtents(vals, rows, cols, rowStride, offset, valueOrigin, payload);
  return payload;
}

export function getMatrixXAt(payload: MatrixDataPayload, col: number): number {
  if (payload.xAxisKind === MATRIX_AXIS_UNIFORM) {
    return payload.xOrigin + payload.xStart + col * payload.xStep;
  }
  const xv = payload.xValues;
  if (xv === null || col < 0 || col >= payload.cols) {
    return Number.NaN;
  }
  return payload.xOrigin + xv[col]!;
}

export function getMatrixYAt(payload: MatrixDataPayload, row: number): number {
  if (payload.yAxisKind === MATRIX_AXIS_UNIFORM) {
    return payload.yOrigin + payload.yStart + row * payload.yStep;
  }
  const yv = payload.yValues;
  if (yv === null || row < 0 || row >= payload.rows) {
    return Number.NaN;
  }
  return payload.yOrigin + yv[row]!;
}

export function commitMatrixRevision(
  payload: MatrixDataPayload,
  dirtyRowStart = 0,
  dirtyRowCount = payload.rows,
): number {
  const rows = payload.rows;
  const cols = payload.cols;
  assertNonNegativeInt(dirtyRowStart, "dirtyRowStart");
  assertNonNegativeInt(dirtyRowCount, "dirtyRowCount");

  if (rows === 0) {
    if (dirtyRowStart !== 0 || dirtyRowCount !== 0) {
      throw new RangeError("dirtyRowStart and dirtyRowCount must be 0 when rows === 0.");
    }
  } else if (dirtyRowStart >= rows || dirtyRowCount > rows) {
    throw new RangeError(
      `dirtyRowStart (${dirtyRowStart}) must be < rows (${rows}) and dirtyRowCount (${dirtyRowCount}) <= rows.`,
    );
  }

  const mutable = payload as MutableMatrixDataPayload;
  const vals = payload.values;
  const rowStride = payload.rowStride;
  const offset = payload.offset;
  const valueOrigin = payload.valueOrigin;

  if (dirtyRowCount === rows) {
    scanFullExtents(vals, rows, cols, rowStride, offset, valueOrigin, mutable);
  } else if (dirtyRowCount > 0 && cols > 0) {
    let minVal = Number.isNaN(mutable.zMin) ? Number.POSITIVE_INFINITY : mutable.zMin;
    let maxVal = Number.isNaN(mutable.zMax) ? Number.NEGATIVE_INFINITY : mutable.zMax;
    let hasFinite = !Number.isNaN(mutable.zMin);

    for (let i = 0; i < dirtyRowCount; i += 1) {
      const r = (dirtyRowStart + i) % rows;
      const rowBase = offset + r * rowStride;
      for (let c = 0; c < cols; c += 1) {
        const v = valueOrigin + vals[rowBase + c]!;
        if (Number.isFinite(v)) {
          hasFinite = true;
          if (v < minVal) minVal = v;
          if (v > maxVal) maxVal = v;
        }
      }
    }

    mutable.zMin = hasFinite ? minVal : Number.NaN;
    mutable.zMax = hasFinite ? maxVal : Number.NaN;
  }

  mutable.dirtyRowStart = dirtyRowStart;
  mutable.dirtyRowCount = dirtyRowCount;
  mutable.revision += 1;
  return mutable.revision;
}

export function appendMatrixRow(
  payload: MatrixDataPayload,
  rowValues: Float32Array | Float64Array,
  yValue?: number,
): number {
  const rows = payload.rows;
  const cols = payload.cols;
  if (rows === 0) {
    throw new RangeError("Cannot append a row to a MatrixDataPayload with 0 rows.");
  }
  assertUsableTypedArray(rowValues, "rowValues");
  if (rowValues.length < cols) {
    throw new RangeError(
      `rowValues.length (${rowValues.length}) must be >= cols (${cols}).`,
    );
  }
  if (yValue !== undefined) {
    assertFinite(yValue, "yValue");
  }

  const mutable = payload as MutableMatrixDataPayload;
  const vals = payload.values;
  const writtenRow = mutable.rowHead;
  const rowBase = payload.offset + writtenRow * payload.rowStride;
  const valueOrigin = payload.valueOrigin;

  let minVal = Number.isNaN(mutable.zMin) ? Number.POSITIVE_INFINITY : mutable.zMin;
  let maxVal = Number.isNaN(mutable.zMax) ? Number.NEGATIVE_INFINITY : mutable.zMax;
  let hasFinite = !Number.isNaN(mutable.zMin);

  for (let c = 0; c < cols; c += 1) {
    const raw = rowValues[c]!;
    vals[rowBase + c] = raw;
    const v = valueOrigin + raw;
    if (Number.isFinite(v)) {
      hasFinite = true;
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }
  }

  if (yValue !== undefined && payload.yAxisKind === MATRIX_AXIS_MONOTONIC) {
    const yv = payload.yValues;
    if (yv !== null) {
      yv[writtenRow] = yValue - payload.yOrigin;
    }
  }

  mutable.zMin = hasFinite ? minVal : Number.NaN;
  mutable.zMax = hasFinite ? maxVal : Number.NaN;
  mutable.dirtyRowStart = writtenRow;
  mutable.dirtyRowCount = 1;
  mutable.rowHead = (writtenRow + 1) % rows;
  mutable.revision += 1;
  return mutable.revision;
}
