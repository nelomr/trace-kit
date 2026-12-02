/**
 * Single-pass Welford online matrix statistics (`min`, `max`, `mean`, `stdDev`,
 * `finiteCount`, `nanCount`) with zero heap allocations and `Math.sqrt` strictly
 * outside loops.
 */
import type { MatrixDataPayload } from "./payload.js";

export interface MatrixStats {
  min: number;
  max: number;
  mean: number;
  stdDev: number;
  finiteCount: number;
  nanCount: number;
}

export function createMatrixStats(): MatrixStats {
  return {
    min: Number.NaN,
    max: Number.NaN,
    mean: Number.NaN,
    stdDev: Number.NaN,
    finiteCount: 0,
    nanCount: 0,
  };
}

export function computeMatrixStats(
  payload: MatrixDataPayload,
  out: MatrixStats,
): MatrixStats {
  const rows = payload.rows;
  const cols = payload.cols;
  const rowStride = payload.rowStride;
  const offset = payload.offset;
  const valueOrigin = payload.valueOrigin;
  const vals = payload.values;

  let minVal = Number.POSITIVE_INFINITY;
  let maxVal = Number.NEGATIVE_INFINITY;
  let mean = 0;
  let m2 = 0;
  let finiteCount = 0;
  let nanCount = 0;

  for (let r = 0; r < rows; r += 1) {
    const rowBase = offset + r * rowStride;
    for (let c = 0; c < cols; c += 1) {
      const v = valueOrigin + vals[rowBase + c]!;
      if (Number.isFinite(v)) {
        finiteCount += 1;
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
        const delta = v - mean;
        mean += delta / finiteCount;
        const delta2 = v - mean;
        m2 += delta * delta2;
      } else {
        nanCount += 1;
      }
    }
  }

  if (finiteCount === 0) {
    out.min = Number.NaN;
    out.max = Number.NaN;
    out.mean = Number.NaN;
    out.stdDev = Number.NaN;
    out.finiteCount = 0;
    out.nanCount = nanCount;
    return out;
  }

  out.min = minVal;
  out.max = maxVal;
  out.mean = mean;
  out.stdDev = Math.sqrt(m2 / finiteCount);
  out.finiteCount = finiteCount;
  out.nanCount = nanCount;
  return out;
}
