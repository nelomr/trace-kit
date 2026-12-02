/**
 * Flat Structure-of-Arrays (SoA) WaferMapPayload with binary64 valueOrigin,
 * dense Int32Array occupancyGrid, and monotonic revision tracking.
 */

import type { WaferGeometry } from "./geometry.js";

export const WAFER_DIE_STATUS_VALID = 0;
export const WAFER_DIE_STATUS_FAIL = 1;
export const WAFER_DIE_STATUS_EDGE_EXCLUDED = 2;
export const WAFER_DIE_STATUS_MISSING = 3;
export const WAFER_DIE_STATUS_REFERENCE = 4;

export type WaferDieStatus = 0 | 1 | 2 | 3 | 4;

export const WAFER_HIT_NONE = -1;

// Safe upper bound on dense occupancyGrid cells (~64 MB Int32Array) to guard against
// pathological sparse coordinate bounding boxes.
const MAX_OCCUPANCY_CELLS = 16_777_216;

export interface WaferMapPayloadOptions {
  readonly geometry: WaferGeometry;
  readonly capacity: number;
  readonly valueOrigin?: number;
  readonly metricName?: string;
  readonly metricUnit?: string;
  readonly minRow?: number;
  readonly minCol?: number;
  readonly gridRows?: number;
  readonly gridCols?: number;
}

export interface WaferMapPayload {
  readonly geometry: WaferGeometry;
  readonly capacity: number;
  dieCount: number;
  revision: number;
  readonly rows: Int32Array;
  readonly cols: Int32Array;
  readonly xMm: Float32Array;
  readonly yMm: Float32Array;
  readonly values: Float32Array;
  valueOrigin: number;
  readonly bins: Uint16Array;
  readonly status: Uint8Array;
  occupancyGrid: Int32Array;
  minRow: number;
  minCol: number;
  gridRows: number;
  gridCols: number;
  gridOriginXMm: number;
  gridOriginYMm: number;
  metricName: string;
  metricUnit: string;
  valueMin: number;
  valueMax: number;
}

export interface GenerateWaferGridOptions {
  readonly valueOrigin?: number;
  readonly metricName?: string;
  readonly metricUnit?: string;
  readonly includeEdgeExcluded?: boolean;
}

function validateNonNegativeInt(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer, received ${String(value)}`);
  }
}

export function createWaferMapPayload(options: WaferMapPayloadOptions): WaferMapPayload {
  const geometry = options.geometry;
  const capacity = options.capacity;
  validateNonNegativeInt(capacity, "capacity");

  const valueOrigin = options.valueOrigin ?? 0;
  if (!Number.isFinite(valueOrigin)) {
    throw new RangeError(`valueOrigin must be finite, received ${String(valueOrigin)}`);
  }

  const minRow = options.minRow ?? 0;
  const minCol = options.minCol ?? 0;
  if (!Number.isInteger(minRow) || !Number.isInteger(minCol)) {
    throw new RangeError("minRow and minCol must be integers");
  }

  const gridRows = options.gridRows ?? (geometry.rowEdgesMm !== null ? geometry.rowEdgesMm.length - 1 : 0);
  const gridCols = options.gridCols ?? (geometry.colEdgesMm !== null ? geometry.colEdgesMm.length - 1 : 0);
  validateNonNegativeInt(gridRows, "gridRows");
  validateNonNegativeInt(gridCols, "gridCols");

  const gridCells = gridRows * gridCols;
  if (gridCells > MAX_OCCUPANCY_CELLS) {
    throw new RangeError(
      `occupancyGrid size (${gridRows} x ${gridCols} = ${gridCells}) exceeds maximum allowed (${MAX_OCCUPANCY_CELLS})`,
    );
  }

  const occupancyGrid = new Int32Array(gridCells);
  for (let i = 0; i < gridCells; i += 1) {
    occupancyGrid[i] = WAFER_HIT_NONE;
  }

  return {
    geometry,
    capacity,
    dieCount: 0,
    revision: 0,
    rows: new Int32Array(capacity),
    cols: new Int32Array(capacity),
    xMm: new Float32Array(capacity),
    yMm: new Float32Array(capacity),
    values: new Float32Array(capacity),
    valueOrigin,
    bins: new Uint16Array(capacity),
    status: new Uint8Array(capacity),
    occupancyGrid,
    minRow,
    minCol,
    gridRows,
    gridCols,
    gridOriginXMm: geometry.originOffsetXMm + minCol * geometry.pitchXMm,
    gridOriginYMm: geometry.originOffsetYMm + geometry.rowDirection * minRow * geometry.pitchYMm,
    metricName: options.metricName ?? "",
    metricUnit: options.metricUnit ?? "",
    valueMin: Number.NaN,
    valueMax: Number.NaN,
  };
}

export function generateWaferGridPayload(
  geometry: WaferGeometry,
  options?: GenerateWaferGridOptions,
): WaferMapPayload {
  const valueOrigin = options?.valueOrigin ?? 0;
  const metricName = options?.metricName ?? "";
  const metricUnit = options?.metricUnit ?? "";
  const includeEdgeExcluded = options?.includeEdgeExcluded ?? true;

  const radiusMm = geometry.radiusMm;
  const usableRadiusMm = geometry.usableRadiusMm;
  const limitRadius = includeEdgeExcluded ? radiusMm : usableRadiusMm;
  const limitSq = limitRadius * limitRadius;
  const usableSq = usableRadiusMm * usableRadiusMm;

  const colEdges = geometry.colEdgesMm;
  const rowEdges = geometry.rowEdgesMm;

  let rStart: number;
  let rEnd: number;
  let cStart: number;
  let cEnd: number;

  if (rowEdges !== null) {
    rStart = 0;
    rEnd = rowEdges.length - 2;
  } else {
    const maxRowIdx =
      Math.ceil((radiusMm + Math.abs(geometry.originOffsetYMm)) / geometry.pitchYMm) + 1;
    rStart = -maxRowIdx;
    rEnd = maxRowIdx;
  }

  if (colEdges !== null) {
    cStart = 0;
    cEnd = colEdges.length - 2;
  } else {
    const maxColIdx =
      Math.ceil((radiusMm + Math.abs(geometry.originOffsetXMm)) / geometry.pitchXMm) + 1;
    cStart = -maxColIdx;
    cEnd = maxColIdx;
  }

  // Pass 1: count dies inside wafer radius and compute bounding grid indices.
  let count = 0;
  let minR = 2147483647;
  let maxR = -2147483648;
  let minC = 2147483647;
  let maxC = -2147483648;

  for (let r = rStart; r <= rEnd; r += 1) {
    const y =
      rowEdges !== null
        ? 0.5 * (rowEdges[r]! + rowEdges[r + 1]!)
        : geometry.originOffsetYMm + geometry.rowDirection * r * geometry.pitchYMm;
    const ySq = y * y;
    if (ySq > limitSq) {
      continue;
    }
    for (let c = cStart; c <= cEnd; c += 1) {
      const x =
        colEdges !== null
          ? 0.5 * (colEdges[c]! + colEdges[c + 1]!)
          : geometry.originOffsetXMm + c * geometry.pitchXMm;
      if (x * x + ySq <= limitSq) {
        count += 1;
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
      }
    }
  }

  const finalMinRow = rowEdges !== null ? 0 : count > 0 ? minR : 0;
  const finalGridRows =
    rowEdges !== null ? rowEdges.length - 1 : count > 0 ? maxR - minR + 1 : 0;
  const finalMinCol = colEdges !== null ? 0 : count > 0 ? minC : 0;
  const finalGridCols =
    colEdges !== null ? colEdges.length - 1 : count > 0 ? maxC - minC + 1 : 0;

  const payload = createWaferMapPayload({
    geometry,
    capacity: count,
    valueOrigin,
    metricName,
    metricUnit,
    minRow: finalMinRow,
    minCol: finalMinCol,
    gridRows: finalGridRows,
    gridCols: finalGridCols,
  });

  // Pass 2: fill SoA typed arrays with zero heap allocations per die.
  const outRows = payload.rows;
  const outCols = payload.cols;
  const outXMm = payload.xMm;
  const outYMm = payload.yMm;
  const outValues = payload.values;
  const outBins = payload.bins;
  const outStatus = payload.status;

  let idx = 0;
  for (let r = rStart; r <= rEnd; r += 1) {
    const y =
      rowEdges !== null
        ? 0.5 * (rowEdges[r]! + rowEdges[r + 1]!)
        : geometry.originOffsetYMm + geometry.rowDirection * r * geometry.pitchYMm;
    const ySq = y * y;
    if (ySq > limitSq) {
      continue;
    }
    for (let c = cStart; c <= cEnd; c += 1) {
      const x =
        colEdges !== null
          ? 0.5 * (colEdges[c]! + colEdges[c + 1]!)
          : geometry.originOffsetXMm + c * geometry.pitchXMm;
      const rSq = x * x + ySq;
      if (rSq <= limitSq) {
        outRows[idx] = r;
        outCols[idx] = c;
        outXMm[idx] = x;
        outYMm[idx] = y;
        outValues[idx] = 0;
        outBins[idx] = 0;
        outStatus[idx] =
          rSq <= usableSq ? WAFER_DIE_STATUS_VALID : WAFER_DIE_STATUS_EDGE_EXCLUDED;
        idx += 1;
      }
    }
  }

  commitWaferMapRevision(payload, idx);
  return payload;
}

export function commitWaferMapRevision(payload: WaferMapPayload, dieCount?: number): number {
  const nextCount = dieCount ?? payload.dieCount;
  if (!Number.isInteger(nextCount) || nextCount < 0 || nextCount > payload.capacity) {
    throw new RangeError(
      `dieCount (${String(nextCount)}) must be an integer in [0, ${payload.capacity}]`,
    );
  }

  payload.dieCount = nextCount;

  const geometry = payload.geometry;
  const rows = payload.rows;
  const cols = payload.cols;
  const values = payload.values;
  const status = payload.status;

  if (nextCount === 0) {
    const existingLen = payload.occupancyGrid.length;
    for (let i = 0; i < existingLen; i += 1) {
      payload.occupancyGrid[i] = WAFER_HIT_NONE;
    }
    payload.valueMin = Number.NaN;
    payload.valueMax = Number.NaN;
    payload.revision += 1;
    return payload.revision;
  }

  let minR = rows[0]!;
  let maxR = minR;
  let minC = cols[0]!;
  let maxC = minC;

  for (let i = 1; i < nextCount; i += 1) {
    const r = rows[i]!;
    const c = cols[i]!;
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
    if (c < minC) minC = c;
    if (c > maxC) maxC = c;
  }

  const resolvedMinRow = geometry.rowEdgesMm !== null ? 0 : minR;
  const resolvedGridRows =
    geometry.rowEdgesMm !== null ? geometry.rowEdgesMm.length - 1 : maxR - minR + 1;
  const resolvedMinCol = geometry.colEdgesMm !== null ? 0 : minC;
  const resolvedGridCols =
    geometry.colEdgesMm !== null ? geometry.colEdgesMm.length - 1 : maxC - minC + 1;

  const neededCells = resolvedGridRows * resolvedGridCols;
  if (neededCells > MAX_OCCUPANCY_CELLS) {
    throw new RangeError(
      `occupancyGrid size (${resolvedGridRows} x ${resolvedGridCols} = ${neededCells}) exceeds maximum allowed (${MAX_OCCUPANCY_CELLS})`,
    );
  }

  if (payload.occupancyGrid.length < neededCells) {
    payload.occupancyGrid = new Int32Array(neededCells);
  }

  payload.minRow = resolvedMinRow;
  payload.minCol = resolvedMinCol;
  payload.gridRows = resolvedGridRows;
  payload.gridCols = resolvedGridCols;
  payload.gridOriginXMm = geometry.originOffsetXMm + resolvedMinCol * geometry.pitchXMm;
  payload.gridOriginYMm =
    geometry.originOffsetYMm + geometry.rowDirection * resolvedMinRow * geometry.pitchYMm;

  const grid = payload.occupancyGrid;
  for (let i = 0; i < neededCells; i += 1) {
    grid[i] = WAFER_HIT_NONE;
  }

  let vMin = Number.POSITIVE_INFINITY;
  let vMax = Number.NEGATIVE_INFINITY;
  let hasFinite = false;

  for (let i = 0; i < nextCount; i += 1) {
    const rr = rows[i]! - resolvedMinRow;
    const cc = cols[i]! - resolvedMinCol;
    if (rr >= 0 && rr < resolvedGridRows && cc >= 0 && cc < resolvedGridCols) {
      grid[rr * resolvedGridCols + cc] = i;
    }

    const st = status[i]!;
    if (st !== WAFER_DIE_STATUS_EDGE_EXCLUDED && st !== WAFER_DIE_STATUS_MISSING) {
      const v = values[i]!;
      if (Number.isFinite(v)) {
        if (v < vMin) vMin = v;
        if (v > vMax) vMax = v;
        hasFinite = true;
      }
    }
  }

  payload.valueMin = hasFinite ? vMin : Number.NaN;
  payload.valueMax = hasFinite ? vMax : Number.NaN;
  payload.revision += 1;
  return payload.revision;
}
