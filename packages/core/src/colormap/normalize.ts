/**
 * Pure, loop-free scalar normalization and sentinel defaults for scientific color scales.
 *
 * Matches the WebGL2 GLSL ES 3.00 `sampleColorScaleLut` contract bit-for-bit within
 * floating-point tolerance (using `Math.log2(v) * LOG10_2` to mirror GLSL `log2(v) * LOG10_2`).
 */

import type { RgbaTuple } from "./presets.js";

export const COLOR_SCALE_NORM_LINEAR = 0;
export const COLOR_SCALE_NORM_LOG = 1;
export const COLOR_SCALE_NORM_SYMMETRIC = 2;
export const COLOR_SCALE_NORM_CATEGORICAL = 3;

export type ColorScaleNormMode = 0 | 1 | 2 | 3;

export const COLOR_SCALE_OVERFLOW_CLAMP = 0;
export const COLOR_SCALE_OVERFLOW_CLIP = 1;

export type ColorScaleOverflowMode = 0 | 1;

export const COLOR_SCALE_STATUS_VALID = 0;
export const COLOR_SCALE_STATUS_NAN = 1;
export const COLOR_SCALE_STATUS_UNDERFLOW = 2;
export const COLOR_SCALE_STATUS_OVERFLOW = 3;
export const COLOR_SCALE_STATUS_EXCLUDED = 4;

export type ColorScaleSampleStatus = 0 | 1 | 2 | 3 | 4;

export const DEFAULT_NAN_RGBA: RgbaTuple = /*#__PURE__*/ Object.freeze([120, 128, 140, 255] as const);
export const DEFAULT_EXCLUDED_RGBA: RgbaTuple = /*#__PURE__*/ Object.freeze([62, 68, 78, 180] as const);
export const DEFAULT_UNDERFLOW_RGBA: RgbaTuple = /*#__PURE__*/ Object.freeze([24, 32, 56, 255] as const);
export const DEFAULT_OVERFLOW_RGBA: RgbaTuple = /*#__PURE__*/ Object.freeze([255, 255, 255, 255] as const);

export interface ColorScaleDomainConfig {
  readonly mode: ColorScaleNormMode;
  readonly min?: number;
  readonly max?: number;
  /** Center pivot for `COLOR_SCALE_NORM_SYMMETRIC` (default `0`). */
  readonly center?: number;
  /** Optional explicit non-negative half-span for `COLOR_SCALE_NORM_SYMMETRIC`. */
  readonly halfSpan?: number;
  /** Overflow policy (default `COLOR_SCALE_OVERFLOW_CLAMP`). */
  readonly overflow?: ColorScaleOverflowMode;
}

export interface ColorScalePreparedDomain {
  readonly normMode: ColorScaleNormMode;
  readonly overflowMode: ColorScaleOverflowMode;
  readonly domainMin: number;
  readonly domainMax: number;
  readonly invSpan: number;
  readonly logDomainMin: number;
  readonly invLogSpan: number;
  readonly center: number;
  readonly halfSpan: number;
  readonly invHalfSpan: number;
}

export interface ColorScaleSampleResult {
  t: number;
  lutIndex: number;
  status: ColorScaleSampleStatus;
}

const LOG10_2 = 0.3010299956639812;

export function createColorScaleSampleResult(): ColorScaleSampleResult {
  return {
    t: Number.NaN,
    lutIndex: -1,
    status: COLOR_SCALE_STATUS_NAN,
  };
}

export function prepareColorScaleDomain(
  config: ColorScaleDomainConfig,
): ColorScalePreparedDomain {
  const normMode = config.mode;
  if (
    normMode !== COLOR_SCALE_NORM_LINEAR &&
    normMode !== COLOR_SCALE_NORM_LOG &&
    normMode !== COLOR_SCALE_NORM_SYMMETRIC &&
    normMode !== COLOR_SCALE_NORM_CATEGORICAL
  ) {
    throw new RangeError(`Invalid color-scale normalization mode: ${String(normMode)}`);
  }

  const overflowMode = config.overflow ?? COLOR_SCALE_OVERFLOW_CLAMP;
  if (
    overflowMode !== COLOR_SCALE_OVERFLOW_CLAMP &&
    overflowMode !== COLOR_SCALE_OVERFLOW_CLIP
  ) {
    throw new RangeError(`Invalid color-scale overflow mode: ${String(overflowMode)}`);
  }

  if (normMode === COLOR_SCALE_NORM_CATEGORICAL) {
    const domainMin = config.min ?? 0;
    const domainMax = config.max ?? 255;
    if (!Number.isFinite(domainMin) || !Number.isFinite(domainMax) || domainMin > domainMax) {
      throw new RangeError("Categorical domain bounds must be finite with min <= max");
    }
    return Object.freeze({
      normMode,
      overflowMode,
      domainMin,
      domainMax,
      invSpan: 0,
      logDomainMin: 0,
      invLogSpan: 0,
      center: 0,
      halfSpan: 0,
      invHalfSpan: 0,
    });
  }

  if (normMode === COLOR_SCALE_NORM_SYMMETRIC) {
    const center = config.center ?? 0;
    if (!Number.isFinite(center)) {
      throw new RangeError("Symmetric color-scale center must be finite");
    }
    let halfSpan: number;
    let domainMin: number;
    let domainMax: number;
    if (config.halfSpan !== undefined) {
      if (!Number.isFinite(config.halfSpan) || config.halfSpan < 0) {
        throw new RangeError("Symmetric color-scale halfSpan must be finite and >= 0");
      }
      halfSpan = config.halfSpan;
      domainMin = center - halfSpan;
      domainMax = center + halfSpan;
    } else {
      const min = config.min;
      const max = config.max;
      if (min === undefined || max === undefined || !Number.isFinite(min) || !Number.isFinite(max) || min > max) {
        throw new RangeError("Symmetric color-scale requires finite min <= max or explicit halfSpan");
      }
      const dMin = Math.abs(min - center);
      const dMax = Math.abs(max - center);
      halfSpan = dMax > dMin ? dMax : dMin;
      domainMin = center - halfSpan;
      domainMax = center + halfSpan;
    }
    const invHalfSpan = halfSpan > 0 ? 1 / halfSpan : 0;
    return Object.freeze({
      normMode,
      overflowMode,
      domainMin,
      domainMax,
      invSpan: invHalfSpan,
      logDomainMin: 0,
      invLogSpan: 0,
      center,
      halfSpan,
      invHalfSpan,
    });
  }

  const min = config.min;
  const max = config.max;
  if (min === undefined || max === undefined || !Number.isFinite(min) || !Number.isFinite(max) || min > max) {
    throw new RangeError("Color-scale domain requires finite min <= max");
  }

  if (normMode === COLOR_SCALE_NORM_LOG) {
    if (min <= 0 || max <= 0) {
      throw new RangeError("Logarithmic color-scale domain requires strictly positive bounds (0 < min <= max)");
    }
    const logDomainMin = Math.log10(min);
    const logDomainMax = Math.log10(max);
    const logSpan = logDomainMax - logDomainMin;
    const invLogSpan = logSpan > 0 ? 1 / logSpan : 0;
    return Object.freeze({
      normMode,
      overflowMode,
      domainMin: min,
      domainMax: max,
      invSpan: invLogSpan,
      logDomainMin,
      invLogSpan,
      center: 0,
      halfSpan: 0,
      invHalfSpan: 0,
    });
  }

  const span = max - min;
  const invSpan = span > 0 ? 1 / span : 0;
  return Object.freeze({
    normMode,
    overflowMode,
    domainMin: min,
    domainMax: max,
    invSpan,
    logDomainMin: 0,
    invLogSpan: 0,
    center: 0,
    halfSpan: 0,
    invHalfSpan: 0,
  });
}

export function normalizeColorScaleValue(
  value: number,
  domain: ColorScalePreparedDomain,
  out: ColorScaleSampleResult,
): ColorScaleSampleResult {
  if (!Number.isFinite(value)) {
    out.t = Number.NaN;
    out.lutIndex = -1;
    out.status = COLOR_SCALE_STATUS_NAN;
    return out;
  }

  const mode = domain.normMode;
  if (mode === COLOR_SCALE_NORM_CATEGORICAL) {
    const bin = Math.trunc(value);
    if (bin !== value || bin < 0 || bin > 255) {
      out.t = Number.NaN;
      out.lutIndex = -1;
      out.status = COLOR_SCALE_STATUS_NAN;
      return out;
    }
    out.t = bin / 255;
    out.lutIndex = bin;
    out.status = COLOR_SCALE_STATUS_VALID;
    return out;
  }

  let t: number;
  if (mode === COLOR_SCALE_NORM_LINEAR) {
    if (domain.invSpan === 0) {
      if (domain.overflowMode === COLOR_SCALE_OVERFLOW_CLIP) {
        if (value < domain.domainMin) {
          out.t = -1;
          out.lutIndex = -1;
          out.status = COLOR_SCALE_STATUS_UNDERFLOW;
          return out;
        }
        if (value > domain.domainMax) {
          out.t = 2;
          out.lutIndex = -1;
          out.status = COLOR_SCALE_STATUS_OVERFLOW;
          return out;
        }
      }
      t = 0.5;
    } else {
      t = (value - domain.domainMin) * domain.invSpan;
    }
  } else if (mode === COLOR_SCALE_NORM_LOG) {
    if (value <= 0) {
      out.t = Number.NaN;
      out.lutIndex = -1;
      out.status = COLOR_SCALE_STATUS_NAN;
      return out;
    }
    if (domain.invLogSpan === 0) {
      if (domain.overflowMode === COLOR_SCALE_OVERFLOW_CLIP) {
        if (value < domain.domainMin) {
          out.t = -1;
          out.lutIndex = -1;
          out.status = COLOR_SCALE_STATUS_UNDERFLOW;
          return out;
        }
        if (value > domain.domainMax) {
          out.t = 2;
          out.lutIndex = -1;
          out.status = COLOR_SCALE_STATUS_OVERFLOW;
          return out;
        }
      }
      t = 0.5;
    } else {
      t = (Math.log2(value) * LOG10_2 - domain.logDomainMin) * domain.invLogSpan;
    }
  } else {
    // COLOR_SCALE_NORM_SYMMETRIC
    if (domain.invHalfSpan === 0) {
      if (domain.overflowMode === COLOR_SCALE_OVERFLOW_CLIP) {
        if (value < domain.center) {
          out.t = -1;
          out.lutIndex = -1;
          out.status = COLOR_SCALE_STATUS_UNDERFLOW;
          return out;
        }
        if (value > domain.center) {
          out.t = 2;
          out.lutIndex = -1;
          out.status = COLOR_SCALE_STATUS_OVERFLOW;
          return out;
        }
      }
      t = 0.5;
    } else {
      t = 0.5 + 0.5 * (value - domain.center) * domain.invHalfSpan;
    }
  }

  if (t < 0) {
    if (domain.overflowMode === COLOR_SCALE_OVERFLOW_CLIP) {
      out.t = t;
      out.lutIndex = -1;
      out.status = COLOR_SCALE_STATUS_UNDERFLOW;
      return out;
    }
    out.t = 0;
    out.lutIndex = 0;
    out.status = COLOR_SCALE_STATUS_VALID;
    return out;
  }

  if (t > 1) {
    if (domain.overflowMode === COLOR_SCALE_OVERFLOW_CLIP) {
      out.t = t;
      out.lutIndex = -1;
      out.status = COLOR_SCALE_STATUS_OVERFLOW;
      return out;
    }
    out.t = 1;
    out.lutIndex = 255;
    out.status = COLOR_SCALE_STATUS_VALID;
    return out;
  }

  out.t = t;
  out.lutIndex = Math.round(t * 255);
  out.status = COLOR_SCALE_STATUS_VALID;
  return out;
}
