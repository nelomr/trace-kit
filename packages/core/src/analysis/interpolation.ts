/**
 * Pre-decimation O(log N) binary64 sub-sample linear interpolation and local-offset 3-point
 * non-uniform Lagrange parabolic extremum vertex refinement.
 *
 * Pure ES2022 module with zero DOM/Node globals, zero top-level side effects, and zero heap
 * allocations on steady-state calls.
 */
import type { SpectrumDataPayload } from "../payload/spectrum-data-payload.js";

export type PeakPolarity = "peak" | "valley";

export interface IndexRangeOptions {
  /** Inclusive lower sample index bound (clamped to `[0, sampleCount]`). Default: `0`. */
  readonly startIndex?: number;
  /** Exclusive upper sample index bound (clamped to `[startIndex, sampleCount]`). Default: `sampleCount`. */
  readonly endIndex?: number;
}

export interface InterpolateSampleOptions extends IndexRangeOptions {
  /**
   * When `false` (default), out-of-bounds `targetX` yields `found: false, inBounds: false, y: NaN`
   * without extrapolating. When `true`, clamps to boundary sample `(xFirst, yFirst)` or `(xLast, yLast)`.
   */
  readonly clampToBounds?: boolean;
}

/** Caller-owned mutable scratch record populated by `interpolateSampleAtX`. */
export interface InterpolatedSample {
  found: boolean;
  inBounds: boolean;
  isGap: boolean;
  interpolated: boolean;
  /** Exact binary64 query `targetX` (or clamped boundary X when `clampToBounds: true`, or `NaN` when empty/non-finite). */
  x: number;
  /** Authoritative linearly interpolated Y in binary64, or `NaN` on gap / not found. */
  y: number;
  leftIndex: number;
  rightIndex: number;
  /** `(x - xLeft) / (xRight - xLeft)` in `[0, 1]` (`0` on exact hit or clamped boundary; `NaN` when not found). */
  fraction: number;
}

/** Caller-owned mutable scratch record populated by `refineExtremumVertex`. */
export interface RefinedExtremum {
  /** `true` when `centerIndex` is valid and `y[centerIndex]` is finite. */
  valid: boolean;
  /** `true` when 3-point parabolic refinement succeeded within `(x0, x2)` with expected curvature sign. */
  refined: boolean;
  centerIndex: number;
  /** Refined binary64 absolute X (or discrete `xOrigin + x[centerIndex]` fallback when `refined: false`). */
  x: number;
  /** Refined binary64 Y (or discrete `y[centerIndex]` fallback when `refined: false`). */
  y: number;
  /** Leading quadratic coefficient `a` (`< 0` for peak, `> 0` for valley, `0` on discrete fallback, `NaN` when invalid). */
  curvature: number;
}

/** Allocates one reusable `InterpolatedSample` scratch record. Cold path. */
export function createInterpolatedSample(): InterpolatedSample {
  return {
    found: false,
    inBounds: false,
    isGap: false,
    interpolated: false,
    x: Number.NaN,
    y: Number.NaN,
    leftIndex: -1,
    rightIndex: -1,
    fraction: Number.NaN,
  };
}

/** Allocates one reusable `RefinedExtremum` scratch record. Cold path. */
export function createRefinedExtremum(): RefinedExtremum {
  return {
    valid: false,
    refined: false,
    centerIndex: -1,
    x: Number.NaN,
    y: Number.NaN,
    curvature: Number.NaN,
  };
}

function resolveStartIndex(n: number, rawStart: number | undefined): number {
  if (rawStart === undefined || Number.isNaN(rawStart) || rawStart <= 0) {
    return 0;
  }
  if (rawStart >= n) {
    return n;
  }
  return Math.floor(rawStart);
}

function resolveEndIndex(n: number, start: number, rawEnd: number | undefined): number {
  if (rawEnd === undefined) {
    return n;
  }
  if (Number.isNaN(rawEnd) || rawEnd <= start) {
    return start;
  }
  if (rawEnd >= n) {
    return n;
  }
  return Math.floor(rawEnd);
}

function writeEmptyNotFound(out: InterpolatedSample): InterpolatedSample {
  out.found = false;
  out.inBounds = false;
  out.isGap = false;
  out.interpolated = false;
  out.x = Number.NaN;
  out.y = Number.NaN;
  out.leftIndex = -1;
  out.rightIndex = -1;
  out.fraction = Number.NaN;
  return out;
}

function writeOutOfBounds(out: InterpolatedSample, targetX: number): InterpolatedSample {
  out.found = false;
  out.inBounds = false;
  out.isGap = false;
  out.interpolated = false;
  out.x = targetX;
  out.y = Number.NaN;
  out.leftIndex = -1;
  out.rightIndex = -1;
  out.fraction = Number.NaN;
  return out;
}

/**
 * Evaluates authoritative `y(targetX)` by O(log N) binary64 linear interpolation directly over
 * pre-decimation `SpectrumDataPayload` typed arrays (`payload.xOrigin + payload.x[i]`), writing
 * into caller-owned `out` with zero heap allocations.
 *
 * By default (`clampToBounds: false`), never extrapolates beyond `[xFirst, xLast]` and never
 * bridges across `NaN` or non-finite gap sentinels.
 */
export function interpolateSampleAtX(
  payload: SpectrumDataPayload,
  targetX: number,
  out: InterpolatedSample,
  options?: InterpolateSampleOptions,
): InterpolatedSample {
  const n = payload.sampleCount;
  let start = 0;
  let end = n;
  let clampToBounds = false;
  if (options !== undefined) {
    start = resolveStartIndex(n, options.startIndex);
    end = resolveEndIndex(n, start, options.endIndex);
    clampToBounds = options.clampToBounds === true;
  }

  if (start >= end || !Number.isFinite(targetX)) {
    return writeEmptyNotFound(out);
  }

  const x = payload.x;
  const y = payload.y;
  const origin = payload.xOrigin;

  let lo = start;
  let hi = end;
  let leftX = Number.NaN;
  let rightX = Number.NaN;
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    const midX = origin + (x[mid] as number);
    if (midX < targetX) {
      lo = mid + 1;
      leftX = midX;
    } else {
      hi = mid;
      rightX = midX;
    }
  }

  if (lo === start) {
    if (targetX === rightX) {
      const rawY = y[start] as number;
      const isGap = !Number.isFinite(rawY);
      out.found = true;
      out.inBounds = true;
      out.isGap = isGap;
      out.interpolated = false;
      out.x = targetX;
      out.y = isGap ? Number.NaN : rawY;
      out.leftIndex = start;
      out.rightIndex = start;
      out.fraction = 0;
      return out;
    }
    if (!clampToBounds) {
      return writeOutOfBounds(out, targetX);
    }
    const rawY = y[start] as number;
    const isGap = !Number.isFinite(rawY);
    out.found = true;
    out.inBounds = false;
    out.isGap = isGap;
    out.interpolated = false;
    out.x = rightX;
    out.y = isGap ? Number.NaN : rawY;
    out.leftIndex = start;
    out.rightIndex = start;
    out.fraction = 0;
    return out;
  }

  if (lo === end) {
    if (!clampToBounds) {
      return writeOutOfBounds(out, targetX);
    }
    const lastIdx = end - 1;
    const rawY = y[lastIdx] as number;
    const isGap = !Number.isFinite(rawY);
    out.found = true;
    out.inBounds = false;
    out.isGap = isGap;
    out.interpolated = false;
    out.x = leftX;
    out.y = isGap ? Number.NaN : rawY;
    out.leftIndex = lastIdx;
    out.rightIndex = lastIdx;
    out.fraction = 0;
    return out;
  }

  if (targetX === rightX) {
    const rawY = y[lo] as number;
    const isGap = !Number.isFinite(rawY);
    out.found = true;
    out.inBounds = true;
    out.isGap = isGap;
    out.interpolated = false;
    out.x = targetX;
    out.y = isGap ? Number.NaN : rawY;
    out.leftIndex = lo;
    out.rightIndex = lo;
    out.fraction = 0;
    return out;
  }

  const i0 = lo - 1;
  const i1 = lo;
  const y0 = y[i0] as number;
  const y1 = y[i1] as number;
  const spanX = rightX - leftX;
  const fraction = spanX > 0 ? (targetX - leftX) / spanX : 0;

  if (!Number.isFinite(y0) || !Number.isFinite(y1)) {
    out.found = true;
    out.inBounds = true;
    out.isGap = true;
    out.interpolated = false;
    out.x = targetX;
    out.y = Number.NaN;
    out.leftIndex = i0;
    out.rightIndex = i1;
    out.fraction = fraction;
    return out;
  }

  out.found = true;
  out.inBounds = true;
  out.isGap = false;
  out.interpolated = true;
  out.x = targetX;
  out.y = y0 + (y1 - y0) * fraction;
  out.leftIndex = i0;
  out.rightIndex = i1;
  out.fraction = fraction;
  return out;
}

/**
 * Refines an interior local peak or valley using a local-offset 3-point non-uniform Lagrange
 * quadratic fit centered at `x[centerIndex]`, eliminating binary64 cancellation at large `xOrigin`.
 * Falls back cleanly to the discrete sample (`valid: true, refined: false, curvature: 0`) on
 * boundaries, flat plateaus, wrong curvature sign, non-strict X spacing, or adjacent `NaN` gaps.
 */
export function refineExtremumVertex(
  payload: SpectrumDataPayload,
  centerIndex: number,
  polarity: PeakPolarity,
  out: RefinedExtremum,
  options?: IndexRangeOptions,
): RefinedExtremum {
  const n = payload.sampleCount;
  let start = 0;
  let end = n;
  if (options !== undefined) {
    start = resolveStartIndex(n, options.startIndex);
    end = resolveEndIndex(n, start, options.endIndex);
  }

  if (
    !Number.isFinite(centerIndex) ||
    Math.floor(centerIndex) !== centerIndex ||
    centerIndex < start ||
    centerIndex >= end
  ) {
    out.valid = false;
    out.refined = false;
    out.centerIndex = -1;
    out.x = Number.NaN;
    out.y = Number.NaN;
    out.curvature = Number.NaN;
    return out;
  }

  const x = payload.x;
  const y = payload.y;
  const origin = payload.xOrigin;

  const off1 = x[centerIndex] as number;
  const x1 = origin + off1;
  const y1 = y[centerIndex] as number;
  if (!Number.isFinite(x1) || !Number.isFinite(y1)) {
    out.valid = false;
    out.refined = false;
    out.centerIndex = -1;
    out.x = Number.NaN;
    out.y = Number.NaN;
    out.curvature = Number.NaN;
    return out;
  }

  // Discrete fallback baseline
  out.valid = true;
  out.refined = false;
  out.centerIndex = centerIndex;
  out.x = x1;
  out.y = y1;
  out.curvature = 0;

  if (centerIndex <= start || centerIndex >= end - 1) {
    return out;
  }

  const y0 = y[centerIndex - 1] as number;
  const y2 = y[centerIndex + 1] as number;
  if (!Number.isFinite(y0) || !Number.isFinite(y2)) {
    return out;
  }

  const off0 = x[centerIndex - 1] as number;
  const off2 = x[centerIndex + 1] as number;
  const x0 = origin + off0;
  const x2 = origin + off2;
  const d10 = off1 - off0;
  const d21 = off2 - off1;
  const d20 = d10 + d21;
  if (!(d10 > 0) || !(d21 > 0) || !(d20 > 0) || !(x0 < x1) || !(x1 < x2)) {
    return out;
  }

  const s1 = (y1 - y0) / d10;
  const s2 = (y2 - y1) / d21;
  const a = (s2 - s1) / d20;
  const validCurvature = polarity === "peak" ? a < 0 : a > 0;
  if (!validCurvature || !Number.isFinite(a)) {
    return out;
  }

  const b = (s1 * d21 + s2 * d10) / d20;
  const uStar = -b / (2 * a);
  if (!(uStar > -d10) || !(uStar < d21)) {
    return out;
  }

  const xStar = x1 + uStar;
  const yStar = y1 - (b * b) / (4 * a);
  if (!Number.isFinite(xStar) || !Number.isFinite(yStar) || !(xStar > x0) || !(xStar < x2)) {
    return out;
  }

  out.refined = true;
  out.x = xStar;
  out.y = yStar;
  out.curvature = a;
  return out;
}
