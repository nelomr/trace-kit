/**
 * Deterministic zero-allocation block downsampling for `MatrixDataPayload` across
 * `"mean"`, `"max"`, `"min"`, and `"nearest"` reduction modes with all-`NaN` honesty.
 */
import type { MatrixDataPayload } from "./payload.js";

export type MatrixDownsampleMode = "mean" | "max" | "min" | "nearest";

export function downsampleMatrix(
  payload: MatrixDataPayload,
  targetRows: number,
  targetCols: number,
  outValues: Float32Array,
  mode: MatrixDownsampleMode = "mean",
): number {
  if (!Number.isInteger(targetRows) || targetRows < 0) {
    throw new RangeError(`targetRows must be a non-negative integer; received ${String(targetRows)}.`);
  }
  if (!Number.isInteger(targetCols) || targetCols < 0) {
    throw new RangeError(`targetCols must be a non-negative integer; received ${String(targetCols)}.`);
  }
  if (outValues.byteLength === 0 && outValues.length > 0) {
    throw new RangeError("outValues is backed by a detached ArrayBuffer.");
  }

  const outCount = targetRows * targetCols;
  if (outValues.length < outCount) {
    throw new RangeError(
      `outValues.length (${outValues.length}) must be >= targetRows * targetCols (${outCount}).`,
    );
  }

  if (mode !== "mean" && mode !== "max" && mode !== "min" && mode !== "nearest") {
    throw new RangeError(`Invalid downsample mode: ${String(mode)}.`);
  }

  if (outCount === 0) {
    return 0;
  }

  const rows = payload.rows;
  const cols = payload.cols;
  if (rows === 0 || cols === 0) {
    for (let i = 0; i < outCount; i += 1) {
      outValues[i] = Number.NaN;
    }
    return outCount;
  }

  const vals = payload.values;
  const offset = payload.offset;
  const rowStride = payload.rowStride;
  const valueOrigin = payload.valueOrigin;

  if (mode === "nearest") {
    for (let tr = 0; tr < targetRows; tr += 1) {
      let sr = Math.floor(((tr + 0.5) * rows) / targetRows);
      if (sr >= rows) sr = rows - 1;
      const srcRowBase = offset + sr * rowStride;
      const outRowBase = tr * targetCols;
      for (let tc = 0; tc < targetCols; tc += 1) {
        let sc = Math.floor(((tc + 0.5) * cols) / targetCols);
        if (sc >= cols) sc = cols - 1;
        outValues[outRowBase + tc] = valueOrigin + vals[srcRowBase + sc]!;
      }
    }
    return outCount;
  }

  if (mode === "mean") {
    for (let tr = 0; tr < targetRows; tr += 1) {
      const r0 = Math.floor((tr * rows) / targetRows);
      let r1 = Math.floor(((tr + 1) * rows) / targetRows);
      if (r1 <= r0) r1 = r0 + 1;
      if (r1 > rows) r1 = rows;
      const outRowBase = tr * targetCols;

      for (let tc = 0; tc < targetCols; tc += 1) {
        const c0 = Math.floor((tc * cols) / targetCols);
        let c1 = Math.floor(((tc + 1) * cols) / targetCols);
        if (c1 <= c0) c1 = c0 + 1;
        if (c1 > cols) c1 = cols;

        let rawSum = 0;
        let finiteCount = 0;
        for (let r = r0; r < r1; r += 1) {
          const rowBase = offset + r * rowStride;
          for (let c = c0; c < c1; c += 1) {
            const raw = vals[rowBase + c]!;
            if (Number.isFinite(raw)) {
              rawSum += raw;
              finiteCount += 1;
            }
          }
        }
        outValues[outRowBase + tc] =
          finiteCount === 0 ? Number.NaN : valueOrigin + rawSum / finiteCount;
      }
    }
    return outCount;
  }

  if (mode === "max") {
    for (let tr = 0; tr < targetRows; tr += 1) {
      const r0 = Math.floor((tr * rows) / targetRows);
      let r1 = Math.floor(((tr + 1) * rows) / targetRows);
      if (r1 <= r0) r1 = r0 + 1;
      if (r1 > rows) r1 = rows;
      const outRowBase = tr * targetCols;

      for (let tc = 0; tc < targetCols; tc += 1) {
        const c0 = Math.floor((tc * cols) / targetCols);
        let c1 = Math.floor(((tc + 1) * cols) / targetCols);
        if (c1 <= c0) c1 = c0 + 1;
        if (c1 > cols) c1 = cols;

        let maxRaw = Number.NEGATIVE_INFINITY;
        let hasFinite = false;
        for (let r = r0; r < r1; r += 1) {
          const rowBase = offset + r * rowStride;
          for (let c = c0; c < c1; c += 1) {
            const raw = vals[rowBase + c]!;
            if (Number.isFinite(raw)) {
              hasFinite = true;
              if (raw > maxRaw) maxRaw = raw;
            }
          }
        }
        outValues[outRowBase + tc] = hasFinite ? valueOrigin + maxRaw : Number.NaN;
      }
    }
    return outCount;
  }

  // mode === "min"
  for (let tr = 0; tr < targetRows; tr += 1) {
    const r0 = Math.floor((tr * rows) / targetRows);
    let r1 = Math.floor(((tr + 1) * rows) / targetRows);
    if (r1 <= r0) r1 = r0 + 1;
    if (r1 > rows) r1 = rows;
    const outRowBase = tr * targetCols;

    for (let tc = 0; tc < targetCols; tc += 1) {
      const c0 = Math.floor((tc * cols) / targetCols);
      let c1 = Math.floor(((tc + 1) * cols) / targetCols);
      if (c1 <= c0) c1 = c0 + 1;
      if (c1 > cols) c1 = cols;

      let minRaw = Number.POSITIVE_INFINITY;
      let hasFinite = false;
      for (let r = r0; r < r1; r += 1) {
        const rowBase = offset + r * rowStride;
        for (let c = c0; c < c1; c += 1) {
          const raw = vals[rowBase + c]!;
          if (Number.isFinite(raw)) {
            hasFinite = true;
            if (raw < minRaw) minRaw = raw;
          }
        }
      }
      outValues[outRowBase + tc] = hasFinite ? valueOrigin + minRaw : Number.NaN;
    }
  }
  return outCount;
}
