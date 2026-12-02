/**
 * Deterministic caller-owned 256x4 straight-alpha RGBA8 LUT builders and zero-allocation sampler.
 */

import {
  COLOR_SCALE_STATUS_EXCLUDED,
  COLOR_SCALE_STATUS_OVERFLOW,
  COLOR_SCALE_STATUS_UNDERFLOW,
  COLOR_SCALE_STATUS_VALID,
  type ColorScaleSampleResult,
} from "./normalize.js";
import {
  getColorScalePresetStops,
  isColorScalePresetId,
  type ColorScalePresetId,
  type ColorScaleStop,
  type RgbaTuple,
} from "./presets.js";

export const COLOR_SCALE_LUT_ENTRIES = 256;
export const COLOR_SCALE_LUT_BYTES = 1024;

export interface CategoricalBinColor {
  /** Integer bin index in [0, 255]. */
  readonly bin: number;
  /** Straight-alpha sRGB color tuple [r, g, b, a] with channels in 0..255. */
  readonly rgba: RgbaTuple;
}

export interface ColorScaleSpec {
  readonly preset?: ColorScalePresetId;
  readonly stops?: readonly ColorScaleStop[];
  readonly reverse?: boolean;
}

function clampByte(value: number): number {
  const rounded = Math.round(value);
  if (rounded <= 0) return 0;
  if (rounded >= 255) return 255;
  return rounded;
}

export function createColorScaleLut(): Uint8Array {
  return new Uint8Array(COLOR_SCALE_LUT_BYTES);
}

export function fillColorScaleLut(
  spec: ColorScalePresetId | ColorScaleSpec,
  out: Uint8Array,
): Uint8Array {
  if (out.length < COLOR_SCALE_LUT_BYTES) {
    throw new RangeError(
      `LUT output buffer must have length >= ${COLOR_SCALE_LUT_BYTES}, received ${out.length}`,
    );
  }

  let stops: readonly ColorScaleStop[];
  let reverse = false;

  if (typeof spec === "string") {
    const rawId: string = spec;
    if (!isColorScalePresetId(rawId)) {
      throw new RangeError(`Unknown color-scale preset: "${rawId}"`);
    }
    stops = getColorScalePresetStops(rawId);
  } else {
    reverse = spec.reverse === true;
    if (spec.stops !== undefined) {
      stops = spec.stops;
    } else {
      const rawId: string = spec.preset ?? "viridis";
      if (!isColorScalePresetId(rawId)) {
        throw new RangeError(`Unknown color-scale preset: "${rawId}"`);
      }
      stops = getColorScalePresetStops(rawId);
    }
  }

  const stopCount = stops.length;
  if (stopCount < 2) {
    throw new RangeError(`Color-scale stops must contain at least 2 entries, received ${stopCount}`);
  }

  let invalidIdx = -1;
  let prevT = -1;
  for (let i = 0; i < stopCount; i += 1) {
    const stop = stops[i];
    if (stop === undefined) {
      invalidIdx = i;
      break;
    }
    const t = stop.t;
    if (!Number.isFinite(t) || t < 0 || t > 1 || (i > 0 && t < prevT)) {
      invalidIdx = i;
      break;
    }
    const rgba = stop.rgba;
    if (
      rgba.length < 4 ||
      !Number.isFinite(rgba[0]) ||
      !Number.isFinite(rgba[1]) ||
      !Number.isFinite(rgba[2]) ||
      !Number.isFinite(rgba[3])
    ) {
      invalidIdx = i;
      break;
    }
    prevT = t;
  }
  if (invalidIdx !== -1) {
    throw new RangeError(
      `Invalid or non-monotonic color-scale stop at index ${invalidIdx} (t must be finite, ascending, and within [0, 1])`,
    );
  }

  const lastStopIndex = stopCount - 1;
  const firstStop = stops[0]!;
  const lastStop = stops[lastStopIndex]!;

  for (let i = 0; i < COLOR_SCALE_LUT_ENTRIES; i += 1) {
    const tRaw = i / 255;
    const t = reverse ? 1 - tRaw : tRaw;
    const base = i * 4;

    if (t <= firstStop.t) {
      out[base] = clampByte(firstStop.rgba[0]);
      out[base + 1] = clampByte(firstStop.rgba[1]);
      out[base + 2] = clampByte(firstStop.rgba[2]);
      out[base + 3] = clampByte(firstStop.rgba[3]);
      continue;
    }
    if (t >= lastStop.t) {
      out[base] = clampByte(lastStop.rgba[0]);
      out[base + 1] = clampByte(lastStop.rgba[1]);
      out[base + 2] = clampByte(lastStop.rgba[2]);
      out[base + 3] = clampByte(lastStop.rgba[3]);
      continue;
    }

    // Binary search for enclosing segment [lo, lo + 1]
    let lo = 0;
    let hi = lastStopIndex;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (stops[mid]!.t <= t) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    const s0 = stops[lo]!;
    const s1 = stops[lo + 1]!;
    const dt = s1.t - s0.t;
    const frac = dt > 0 ? (t - s0.t) / dt : 0;

    out[base] = clampByte(s0.rgba[0] + (s1.rgba[0] - s0.rgba[0]) * frac);
    out[base + 1] = clampByte(s0.rgba[1] + (s1.rgba[1] - s0.rgba[1]) * frac);
    out[base + 2] = clampByte(s0.rgba[2] + (s1.rgba[2] - s0.rgba[2]) * frac);
    out[base + 3] = clampByte(s0.rgba[3] + (s1.rgba[3] - s0.rgba[3]) * frac);
  }

  return out;
}

export function fillCategoricalBinLut(
  entries: readonly CategoricalBinColor[],
  fallbackRgba: RgbaTuple,
  out: Uint8Array,
): Uint8Array {
  if (out.length < COLOR_SCALE_LUT_BYTES) {
    throw new RangeError(
      `Categorical LUT output buffer must have length >= ${COLOR_SCALE_LUT_BYTES}, received ${out.length}`,
    );
  }

  if (
    fallbackRgba.length < 4 ||
    !Number.isFinite(fallbackRgba[0]) ||
    !Number.isFinite(fallbackRgba[1]) ||
    !Number.isFinite(fallbackRgba[2]) ||
    !Number.isFinite(fallbackRgba[3])
  ) {
    throw new RangeError("Categorical fallbackRgba must contain 4 finite channels");
  }

  const entryCount = entries.length;
  let invalidBinIdx = -1;
  for (let i = 0; i < entryCount; i += 1) {
    const entry = entries[i];
    if (entry === undefined) {
      invalidBinIdx = i;
      break;
    }
    const bin = entry.bin;
    if (!Number.isInteger(bin) || bin < 0 || bin >= COLOR_SCALE_LUT_ENTRIES) {
      invalidBinIdx = i;
      break;
    }
    const rgba = entry.rgba;
    if (
      rgba.length < 4 ||
      !Number.isFinite(rgba[0]) ||
      !Number.isFinite(rgba[1]) ||
      !Number.isFinite(rgba[2]) ||
      !Number.isFinite(rgba[3])
    ) {
      invalidBinIdx = i;
      break;
    }
  }
  if (invalidBinIdx !== -1) {
    throw new RangeError(
      `Invalid categorical bin entry at index ${invalidBinIdx} (bin must be an integer in [0, 255])`,
    );
  }

  const fbR = clampByte(fallbackRgba[0]);
  const fbG = clampByte(fallbackRgba[1]);
  const fbB = clampByte(fallbackRgba[2]);
  const fbA = clampByte(fallbackRgba[3]);

  for (let i = 0; i < COLOR_SCALE_LUT_ENTRIES; i += 1) {
    const base = i * 4;
    out[base] = fbR;
    out[base + 1] = fbG;
    out[base + 2] = fbB;
    out[base + 3] = fbA;
  }

  for (let i = 0; i < entryCount; i += 1) {
    const entry = entries[i]!;
    const base = entry.bin * 4;
    out[base] = clampByte(entry.rgba[0]);
    out[base + 1] = clampByte(entry.rgba[1]);
    out[base + 2] = clampByte(entry.rgba[2]);
    out[base + 3] = clampByte(entry.rgba[3]);
  }

  return out;
}

export function sampleColorScaleLutRgba(
  lut: Uint8Array,
  sample: ColorScaleSampleResult,
  nanRgba: RgbaTuple,
  excludedRgba: RgbaTuple,
  underflowRgba: RgbaTuple,
  overflowRgba: RgbaTuple,
  outRgba: Uint8Array,
  outOffset = 0,
): Uint8Array {
  const status = sample.status;
  if (status === COLOR_SCALE_STATUS_VALID) {
    const idx = sample.lutIndex;
    if (idx >= 0 && idx < COLOR_SCALE_LUT_ENTRIES) {
      const src = idx * 4;
      outRgba[outOffset] = lut[src]!;
      outRgba[outOffset + 1] = lut[src + 1]!;
      outRgba[outOffset + 2] = lut[src + 2]!;
      outRgba[outOffset + 3] = lut[src + 3]!;
      return outRgba;
    }
  }

  let tuple: RgbaTuple;
  if (status === COLOR_SCALE_STATUS_EXCLUDED) {
    tuple = excludedRgba;
  } else if (status === COLOR_SCALE_STATUS_UNDERFLOW) {
    tuple = underflowRgba;
  } else if (status === COLOR_SCALE_STATUS_OVERFLOW) {
    tuple = overflowRgba;
  } else {
    tuple = nanRgba;
  }

  outRgba[outOffset] = tuple[0];
  outRgba[outOffset + 1] = tuple[1];
  outRgba[outOffset + 2] = tuple[2];
  outRgba[outOffset + 3] = tuple[3];
  return outRgba;
}
