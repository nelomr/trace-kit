/**
 * O(1) uniform and O(log C + log R) non-uniform spatial hit-testing for WaferMapPayload.
 *
 * Allocation-free and zero transcendental calls.
 */

import { WAFER_HIT_NONE, type WaferMapPayload } from "./payload.js";

export { WAFER_HIT_NONE };

/**
 * Binary-search strictly ascending `edges` (length >= 2) for interval `k` such that
 * `edges[k] <= coord < edges[k + 1]` (or `k = edges.length - 2` when `coord === edges[last]`).
 * Returns `WAFER_HIT_NONE` when `coord` lies outside `[edges[0], edges[last]]`.
 */
function findEdgeInterval(edges: Float64Array, coord: number): number {
  const last = edges.length - 1;
  if (last < 1) {
    return WAFER_HIT_NONE;
  }
  const firstEdge = edges[0]!;
  const lastEdge = edges[last]!;
  if (coord < firstEdge || coord > lastEdge) {
    return WAFER_HIT_NONE;
  }
  if (coord === lastEdge) {
    return last - 1;
  }

  let lo = 0;
  let hi = last - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (coord < edges[mid]!) {
      hi = mid - 1;
    } else if (coord >= edges[mid + 1]!) {
      lo = mid + 1;
    } else {
      return mid;
    }
  }
  return WAFER_HIT_NONE;
}

export function hitTestWaferGrid(payload: WaferMapPayload, row: number, col: number): number {
  if (!Number.isInteger(row) || !Number.isInteger(col)) {
    return WAFER_HIT_NONE;
  }
  const r = row - payload.minRow;
  const c = col - payload.minCol;
  if (r < 0 || r >= payload.gridRows || c < 0 || c >= payload.gridCols) {
    return WAFER_HIT_NONE;
  }
  const idx = payload.occupancyGrid[r * payload.gridCols + c];
  return idx === undefined ? WAFER_HIT_NONE : idx;
}

export function hitTestWaferMm(
  payload: WaferMapPayload,
  xMm: number,
  yMm: number,
  includeScribe = false,
): number {
  if (!Number.isFinite(xMm) || !Number.isFinite(yMm) || payload.dieCount === 0) {
    return WAFER_HIT_NONE;
  }

  const geom = payload.geometry;
  const colEdges = geom.colEdgesMm;
  const rowEdges = geom.rowEdgesMm;

  let col: number;
  if (colEdges !== null) {
    col = findEdgeInterval(colEdges, xMm);
    if (col === WAFER_HIT_NONE) {
      return WAFER_HIT_NONE;
    }
  } else {
    col = Math.floor((xMm - payload.gridOriginXMm) / geom.pitchXMm + 0.5) + payload.minCol;
  }

  let row: number;
  if (rowEdges !== null) {
    row = findEdgeInterval(rowEdges, yMm);
    if (row === WAFER_HIT_NONE) {
      return WAFER_HIT_NONE;
    }
  } else {
    row =
      Math.floor((geom.rowDirection * (yMm - payload.gridOriginYMm)) / geom.pitchYMm + 0.5) +
      payload.minRow;
  }

  const idx = hitTestWaferGrid(payload, row, col);
  if (idx < 0 || idx >= payload.dieCount) {
    return WAFER_HIT_NONE;
  }

  if (!includeScribe) {
    const halfW =
      colEdges !== null
        ? Math.max(0, (colEdges[col + 1]! - colEdges[col]! - geom.scribeXMm) * 0.5)
        : geom.dieWidthMm * 0.5;
    const halfH =
      rowEdges !== null
        ? Math.max(0, (rowEdges[row + 1]! - rowEdges[row]! - geom.scribeYMm) * 0.5)
        : geom.dieHeightMm * 0.5;
    if (
      Math.abs(xMm - payload.xMm[idx]!) > halfW ||
      Math.abs(yMm - payload.yMm[idx]!) > halfH
    ) {
      return WAFER_HIT_NONE;
    }
  }

  return idx;
}
