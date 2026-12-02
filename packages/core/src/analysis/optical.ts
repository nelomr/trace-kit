/**
 * Unit-aware optical cavity metrology: FWHM (peaks and deep/shallow transmission notches via
 * exact linear-power-midpoint dB math), Q-factor & finesse, and Free Spectral Range (FSR).
 *
 * Pure ES2022 module with zero DOM/Node globals, zero top-level side effects, zero hot-path
 * heap allocations, and zero transcendental `Math.*` calls inside loops.
 */
import type { SpectrumDataPayload } from "../payload/spectrum-data-payload.js";
import type { IndexRangeOptions, PeakPolarity } from "./interpolation.js";
import type { PeakDetectionResult } from "./peaks.js";
import {
  classifyXUnit,
  classifyYUnit,
  EXACT_HALF_POWER_DB,
  resolveDbFactor,
  SPEED_OF_LIGHT_M_S,
  type YQuantityKind,
} from "./units.js";

export type FwhmThresholdMode = "half-power" | "drop-db" | "half-prominence";

export type FwhmFailureReason =
  | "none"
  | "invalid-index"
  | "non-finite-extremum"
  | "invalid-baseline"
  | "gap-before-crossing"
  | "left-crossing-not-found"
  | "right-crossing-not-found"
  | "zero-width";

export interface OpticalFwhmOptions extends IndexRangeOptions {
  /** Default: `"half-power"`. */
  readonly thresholdMode?: FwhmThresholdMode;
  /** Used when `thresholdMode === "drop-db"`. Default: `EXACT_HALF_POWER_DB` (`3.010299956639812`). */
  readonly dropDb?: number;
  /** Explicit baseline level in native Y units (e.g. `baseLevelY` from `DetectedPeak` or passband level). */
  readonly baselineY?: number;
  /** Override Y unit classification (defaults to `payload.yUnit`). */
  readonly yUnit?: string;
  readonly yScaleKind?: number;
  readonly yQuantity?: YQuantityKind;
  readonly dbFactor?: number;
  /** Use 3-point Lagrange refined extremum `(x, y)` as `extremumX` / `extremumY`. Default: `true`. */
  readonly refineExtremum?: boolean;
}

/** Caller-owned mutable scratch record populated by `extractOpticalFwhm`. */
export interface OpticalFwhmResult {
  valid: boolean;
  reason: FwhmFailureReason;
  fwhm: number;
  leftX: number;
  rightX: number;
  centerX: number;
  extremumX: number;
  extremumY: number;
  halfLevelY: number;
  baselineY: number;
  yQuantity: YQuantityKind;
}

export interface OpticalQFactorOptions {
  /** Physical X unit string (e.g. `"nm"`, `"GHz"`). */
  readonly xUnit?: string;
  /** Optional Free Spectral Range in the same X unit to compute cavity `finesse = fsr / fwhm`. */
  readonly fsr?: number;
}

/** Caller-owned mutable scratch record populated by `extractOpticalQFactor`. */
export interface OpticalQFactorResult {
  valid: boolean;
  /** Dimensionless quality factor `centerX / fwhm`. */
  qFactor: number;
  centerX: number;
  fwhm: number;
  /** `true` when `xUnit` is omitted/empty or a recognized physical wavelength/frequency unit. */
  unitConsistent: boolean;
  /** Equivalent optical frequency linewidth in Hz when `xUnit` is wavelength or frequency, else `NaN`. */
  fwhmHz: number;
  /** Cavity finesse `fsr / fwhm` when positive finite `fsr` is supplied, else `NaN`. */
  finesse: number;
}

export interface OpticalFsrOptions {
  /** Physical X unit string (e.g. `"nm"`, `"GHz"`). */
  readonly xUnit?: string;
  /** Optional caller-owned buffer receiving adjacent spacings `x[j+1] - x[j]` (zero allocation). */
  readonly spacingsOut?: Float64Array;
  /** Use `refinedX` (`true`, default) or discrete `x` (`false`) when reading `PeakDetectionResult`. */
  readonly useRefined?: boolean;
  /** Optional element count override when `positions` is an `ArrayLike<number>`. */
  readonly count?: number;
}

/** Caller-owned mutable scratch record populated by `extractOpticalFsr`. */
export interface OpticalFsrResult {
  valid: boolean;
  pairCount: number;
  meanFsr: number;
  minFsr: number;
  maxFsr: number;
  /** Population standard deviation of adjacent spacings (`0` when `pairCount === 1`). */
  stdDevFsr: number;
  /** Mean FSR in Hz via exact cancellation-free adjacent optical frequency spacing, or `NaN`. */
  meanFsrHz: number;
}

/** Allocates one reusable `OpticalFwhmResult` scratch record. Cold path. */
export function createOpticalFwhmResult(): OpticalFwhmResult {
  return {
    valid: false,
    reason: "none",
    fwhm: Number.NaN,
    leftX: Number.NaN,
    rightX: Number.NaN,
    centerX: Number.NaN,
    extremumX: Number.NaN,
    extremumY: Number.NaN,
    halfLevelY: Number.NaN,
    baselineY: Number.NaN,
    yQuantity: "linear",
  };
}

/** Allocates one reusable `OpticalQFactorResult` scratch record. Cold path. */
export function createOpticalQFactorResult(): OpticalQFactorResult {
  return {
    valid: false,
    qFactor: Number.NaN,
    centerX: Number.NaN,
    fwhm: Number.NaN,
    unitConsistent: false,
    fwhmHz: Number.NaN,
    finesse: Number.NaN,
  };
}

/** Allocates one reusable `OpticalFsrResult` scratch record. Cold path. */
export function createOpticalFsrResult(): OpticalFsrResult {
  return {
    valid: false,
    pairCount: 0,
    meanFsr: Number.NaN,
    minFsr: Number.NaN,
    maxFsr: Number.NaN,
    stdDevFsr: Number.NaN,
    meanFsrHz: Number.NaN,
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

function writeFwhmFailure(
  out: OpticalFwhmResult,
  reason: FwhmFailureReason,
  extremumX: number,
  extremumY: number,
  halfLevelY: number,
  baselineY: number,
  yQuantity: YQuantityKind,
): OpticalFwhmResult {
  out.valid = false;
  out.reason = reason;
  out.fwhm = Number.NaN;
  out.leftX = Number.NaN;
  out.rightX = Number.NaN;
  out.centerX = Number.NaN;
  out.extremumX = extremumX;
  out.extremumY = extremumY;
  out.halfLevelY = halfLevelY;
  out.baselineY = baselineY;
  out.yQuantity = yQuantity;
  return out;
}

/**
 * Extracts unit-aware optical Full Width at Half Maximum (FWHM) around `sampleIndex` for a peak
 * or transmission notch (`polarity: "peak" | "valley"`), writing into caller-owned `out` with
 * zero heap allocations and zero transcendental `Math.*` calls inside loops.
 */
export function extractOpticalFwhm(
  payload: SpectrumDataPayload,
  sampleIndex: number,
  polarity: PeakPolarity,
  out: OpticalFwhmResult,
  options?: OpticalFwhmOptions,
): OpticalFwhmResult {
  const yUnit =
    options !== undefined && options.yUnit !== undefined ? options.yUnit : payload.yUnit;
  const yScaleKind = options !== undefined ? options.yScaleKind : undefined;
  const yQuantity =
    options !== undefined && options.yQuantity !== undefined
      ? options.yQuantity
      : classifyYUnit(yUnit, yScaleKind);
  const dbFactor = resolveDbFactor(yUnit, options !== undefined ? options.dbFactor : undefined);

  const n = payload.sampleCount;
  let start = 0;
  let end = n;
  if (options !== undefined) {
    start = resolveStartIndex(n, options.startIndex);
    end = resolveEndIndex(n, start, options.endIndex);
  }

  if (
    !Number.isFinite(sampleIndex) ||
    Math.floor(sampleIndex) !== sampleIndex ||
    sampleIndex < start ||
    sampleIndex >= end
  ) {
    return writeFwhmFailure(
      out,
      "invalid-index",
      Number.NaN,
      Number.NaN,
      Number.NaN,
      Number.NaN,
      yQuantity,
    );
  }

  const x = payload.x;
  const y = payload.y;
  const origin = payload.xOrigin;
  const isPeak = polarity === "peak";

  const off1 = x[sampleIndex] as number;
  const x1 = origin + off1;
  const y1 = y[sampleIndex] as number;
  if (!Number.isFinite(x1) || !Number.isFinite(y1)) {
    return writeFwhmFailure(
      out,
      "non-finite-extremum",
      Number.NaN,
      Number.NaN,
      Number.NaN,
      Number.NaN,
      yQuantity,
    );
  }

  let extremumX = x1;
  let extremumY = y1;
  const refineExtremum = options === undefined || options.refineExtremum !== false;
  if (refineExtremum && sampleIndex > start && sampleIndex < end - 1) {
    const y0 = y[sampleIndex - 1] as number;
    const y2 = y[sampleIndex + 1] as number;
    if (Number.isFinite(y0) && Number.isFinite(y2)) {
      const off0 = x[sampleIndex - 1] as number;
      const off2 = x[sampleIndex + 1] as number;
      const x0 = origin + off0;
      const x2 = origin + off2;
      const d10 = off1 - off0;
      const d21 = off2 - off1;
      const d20 = d10 + d21;
      if (d10 > 0 && d21 > 0 && d20 > 0 && x0 < x1 && x1 < x2) {
        const s1 = (y1 - y0) / d10;
        const s2 = (y2 - y1) / d21;
        const a = (s2 - s1) / d20;
        if ((isPeak ? a < 0 : a > 0) && Number.isFinite(a)) {
          const b = (s1 * d21 + s2 * d10) / d20;
          const uStar = -b / (2 * a);
          if (uStar > -d10 && uStar < d21) {
            const xStar = x1 + uStar;
            const yStar = y1 - (b * b) / (4 * a);
            if (Number.isFinite(xStar) && Number.isFinite(yStar) && xStar > x0 && xStar < x2) {
              extremumX = xStar;
              extremumY = yStar;
            }
          }
        }
      }
    }
  }

  const thresholdMode: FwhmThresholdMode =
    options !== undefined && options.thresholdMode !== undefined
      ? options.thresholdMode
      : "half-power";
  const hasExplicitBaseline = options !== undefined && options.baselineY !== undefined;
  const rawBaseline =
    options !== undefined && options.baselineY !== undefined ? options.baselineY : Number.NaN;

  let baselineY: number;
  let halfLevelY: number;

  if (thresholdMode === "half-power") {
    if (isPeak) {
      if (hasExplicitBaseline) {
        if (Number.isNaN(rawBaseline)) {
          return writeFwhmFailure(
            out,
            "invalid-baseline",
            extremumX,
            extremumY,
            Number.NaN,
            rawBaseline,
            yQuantity,
          );
        }
        baselineY = rawBaseline;
      } else {
        baselineY = yQuantity === "log-db" ? Number.NEGATIVE_INFINITY : 0;
      }

      if (Number.isFinite(baselineY) && !(extremumY > baselineY)) {
        return writeFwhmFailure(
          out,
          "invalid-baseline",
          extremumX,
          extremumY,
          Number.NaN,
          baselineY,
          yQuantity,
        );
      }

      if (yQuantity === "log-db") {
        if (!Number.isFinite(baselineY)) {
          if (baselineY === Number.POSITIVE_INFINITY) {
            return writeFwhmFailure(
              out,
              "invalid-baseline",
              extremumX,
              extremumY,
              Number.NaN,
              baselineY,
              yQuantity,
            );
          }
          halfLevelY = extremumY - (dbFactor / 10) * EXACT_HALF_POWER_DB;
        } else {
          // Exact linear-power-midpoint in dB strictly outside loops
          const maxY = extremumY >= baselineY ? extremumY : baselineY;
          const diff = Math.abs(extremumY - baselineY);
          halfLevelY = maxY + dbFactor * Math.log10((1 + 10 ** (-diff / dbFactor)) * 0.5);
        }
      } else {
        if (!Number.isFinite(baselineY)) {
          return writeFwhmFailure(
            out,
            "invalid-baseline",
            extremumX,
            extremumY,
            Number.NaN,
            baselineY,
            yQuantity,
          );
        }
        halfLevelY = (extremumY + baselineY) * 0.5;
      }
    } else {
      // Valley / transmission notch requires finite baselineY > extremumY
      if (!hasExplicitBaseline || !Number.isFinite(rawBaseline) || !(rawBaseline > extremumY)) {
        return writeFwhmFailure(
          out,
          "invalid-baseline",
          extremumX,
          extremumY,
          Number.NaN,
          rawBaseline,
          yQuantity,
        );
      }
      baselineY = rawBaseline;
      if (yQuantity === "log-db") {
        const maxY = extremumY >= baselineY ? extremumY : baselineY;
        const diff = Math.abs(extremumY - baselineY);
        halfLevelY = maxY + dbFactor * Math.log10((1 + 10 ** (-diff / dbFactor)) * 0.5);
      } else {
        halfLevelY = (extremumY + baselineY) * 0.5;
      }
    }
  } else if (thresholdMode === "drop-db") {
    const dropDb =
      options !== undefined && options.dropDb !== undefined
        ? options.dropDb
        : EXACT_HALF_POWER_DB;
    if (!Number.isFinite(dropDb) || !(dropDb > 0)) {
      return writeFwhmFailure(
        out,
        "invalid-baseline",
        extremumX,
        extremumY,
        Number.NaN,
        rawBaseline,
        yQuantity,
      );
    }

    if (isPeak) {
      baselineY = hasExplicitBaseline ? rawBaseline : Number.NEGATIVE_INFINITY;
      if (hasExplicitBaseline && (!Number.isFinite(rawBaseline) || !(extremumY > rawBaseline))) {
        return writeFwhmFailure(
          out,
          "invalid-baseline",
          extremumX,
          extremumY,
          Number.NaN,
          rawBaseline,
          yQuantity,
        );
      }
      if (yQuantity === "linear-power") {
        if (!(extremumY > 0)) {
          return writeFwhmFailure(
            out,
            "invalid-baseline",
            extremumX,
            extremumY,
            Number.NaN,
            baselineY,
            yQuantity,
          );
        }
        halfLevelY = extremumY * 10 ** (-dropDb / dbFactor);
      } else {
        halfLevelY = extremumY - dropDb;
      }
    } else {
      if (!hasExplicitBaseline || !Number.isFinite(rawBaseline) || !(rawBaseline > extremumY)) {
        return writeFwhmFailure(
          out,
          "invalid-baseline",
          extremumX,
          extremumY,
          Number.NaN,
          rawBaseline,
          yQuantity,
        );
      }
      baselineY = rawBaseline;
      if (yQuantity === "linear-power") {
        if (!(baselineY > 0)) {
          return writeFwhmFailure(
            out,
            "invalid-baseline",
            extremumX,
            extremumY,
            Number.NaN,
            baselineY,
            yQuantity,
          );
        }
        halfLevelY = baselineY * 10 ** (-dropDb / dbFactor);
      } else {
        halfLevelY = baselineY - dropDb;
      }
      if (!(halfLevelY > extremumY)) {
        return writeFwhmFailure(
          out,
          "invalid-baseline",
          extremumX,
          extremumY,
          halfLevelY,
          baselineY,
          yQuantity,
        );
      }
    }
  } else {
    // "half-prominence": midpoint in native Y coordinates requiring finite baselineY on opposite side
    if (
      !hasExplicitBaseline ||
      !Number.isFinite(rawBaseline) ||
      !(isPeak ? extremumY > rawBaseline : rawBaseline > extremumY)
    ) {
      return writeFwhmFailure(
        out,
        "invalid-baseline",
        extremumX,
        extremumY,
        Number.NaN,
        rawBaseline,
        yQuantity,
      );
    }
    baselineY = rawBaseline;
    halfLevelY = (extremumY + baselineY) * 0.5;
  }

  if (!Number.isFinite(halfLevelY)) {
    return writeFwhmFailure(
      out,
      "invalid-baseline",
      extremumX,
      extremumY,
      Number.NaN,
      baselineY,
      yQuantity,
    );
  }

  // Gap-safe left skirt crossing scan
  let leftX = Number.NaN;
  let foundLeft = false;
  for (let i = sampleIndex - 1; i >= start; i -= 1) {
    const yi = y[i] as number;
    if (!Number.isFinite(yi)) {
      return writeFwhmFailure(
        out,
        "gap-before-crossing",
        extremumX,
        extremumY,
        halfLevelY,
        baselineY,
        yQuantity,
      );
    }
    if (isPeak ? yi <= halfLevelY : yi >= halfLevelY) {
      const yNext = y[i + 1] as number;
      const xLeft = origin + (x[i] as number);
      const dx = (x[i + 1] as number) - (x[i] as number);
      const dy = yNext - yi;
      leftX = dy !== 0 ? xLeft + ((halfLevelY - yi) / dy) * dx : xLeft;
      foundLeft = true;
      break;
    }
  }

  if (!foundLeft) {
    return writeFwhmFailure(
      out,
      "left-crossing-not-found",
      extremumX,
      extremumY,
      halfLevelY,
      baselineY,
      yQuantity,
    );
  }

  // Gap-safe right skirt crossing scan
  let rightX = Number.NaN;
  let foundRight = false;
  for (let i = sampleIndex + 1; i < end; i += 1) {
    const yi = y[i] as number;
    if (!Number.isFinite(yi)) {
      return writeFwhmFailure(
        out,
        "gap-before-crossing",
        extremumX,
        extremumY,
        halfLevelY,
        baselineY,
        yQuantity,
      );
    }
    if (isPeak ? yi <= halfLevelY : yi >= halfLevelY) {
      const yPrev = y[i - 1] as number;
      const xPrev = origin + (x[i - 1] as number);
      const dx = (x[i] as number) - (x[i - 1] as number);
      const dy = yi - yPrev;
      rightX = dy !== 0 ? xPrev + ((halfLevelY - yPrev) / dy) * dx : xPrev;
      foundRight = true;
      break;
    }
  }

  if (!foundRight) {
    return writeFwhmFailure(
      out,
      "right-crossing-not-found",
      extremumX,
      extremumY,
      halfLevelY,
      baselineY,
      yQuantity,
    );
  }

  const fwhm = rightX - leftX;
  if (!Number.isFinite(fwhm) || !(fwhm > 0)) {
    return writeFwhmFailure(
      out,
      "zero-width",
      extremumX,
      extremumY,
      halfLevelY,
      baselineY,
      yQuantity,
    );
  }

  out.valid = true;
  out.reason = "none";
  out.fwhm = fwhm;
  out.leftX = leftX;
  out.rightX = rightX;
  out.centerX = (leftX + rightX) * 0.5;
  out.extremumX = extremumX;
  out.extremumY = extremumY;
  out.halfLevelY = halfLevelY;
  out.baselineY = baselineY;
  out.yQuantity = yQuantity;
  return out;
}

/**
 * Extracts optical quality factor `Q = centerX / fwhm` strictly in binary64 absolute physical
 * coordinates, together with unit consistency, cancellation-free `fwhmHz`, and optional cavity
 * `finesse = fsr / fwhm`. Zero heap allocations.
 */
export function extractOpticalQFactor(
  centerX: number,
  fwhm: number,
  out: OpticalQFactorResult,
  options?: OpticalQFactorOptions,
): OpticalQFactorResult {
  const xUnit = options !== undefined && options.xUnit !== undefined ? options.xUnit : "";
  const cls = classifyXUnit(xUnit);
  const unitConsistent = xUnit.length === 0 || cls.kind !== "other";

  if (!Number.isFinite(centerX) || !(centerX > 0) || !Number.isFinite(fwhm) || !(fwhm > 0)) {
    out.valid = false;
    out.qFactor = Number.NaN;
    out.centerX = centerX;
    out.fwhm = fwhm;
    out.unitConsistent = unitConsistent;
    out.fwhmHz = Number.NaN;
    out.finesse = Number.NaN;
    return out;
  }

  const qFactor = centerX / fwhm;
  let fwhmHz = Number.NaN;
  if (cls.kind === "wavelength") {
    const s = cls.scaleToSi;
    const halfWidth = fwhm * 0.5;
    const leftX = centerX - halfWidth;
    const rightX = centerX + halfWidth;
    if (leftX > 0 && rightX > 0) {
      const hz = (SPEED_OF_LIGHT_M_S * fwhm) / (leftX * rightX * s);
      if (Number.isFinite(hz)) {
        fwhmHz = Math.abs(hz);
      }
    }
  } else if (cls.kind === "frequency") {
    const hz = fwhm * cls.scaleToSi;
    if (Number.isFinite(hz)) {
      fwhmHz = hz;
    }
  }

  const fsr = options !== undefined ? options.fsr : undefined;
  const finesse = fsr !== undefined && Number.isFinite(fsr) && fsr > 0 ? fsr / fwhm : Number.NaN;

  out.valid = Number.isFinite(qFactor);
  out.qFactor = out.valid ? qFactor : Number.NaN;
  out.centerX = centerX;
  out.fwhm = fwhm;
  out.unitConsistent = unitConsistent;
  out.fwhmHz = out.valid ? fwhmHz : Number.NaN;
  out.finesse = out.valid ? finesse : Number.NaN;
  return out;
}

function isPeakDetectionResult(
  positions: PeakDetectionResult | ArrayLike<number>,
): positions is PeakDetectionResult {
  return "peaks" in positions && "count" in positions;
}

function writeFsrInvalid(out: OpticalFsrResult): OpticalFsrResult {
  out.valid = false;
  out.pairCount = 0;
  out.meanFsr = Number.NaN;
  out.minFsr = Number.NaN;
  out.maxFsr = Number.NaN;
  out.stdDevFsr = Number.NaN;
  out.meanFsrHz = Number.NaN;
  return out;
}

/**
 * Extracts Free Spectral Range (FSR) statistics (`meanFsr`, `minFsr`, `maxFsr`, two-pass
 * `stdDevFsr`, and cancellation-free `meanFsrHz`) over ordered peak positions (`PeakDetectionResult`
 * or `ArrayLike<number>`). Writes adjacent spacings into optional caller-owned `spacingsOut` with
 * zero heap allocations and zero loop transcendentals.
 */
export function extractOpticalFsr(
  positions: PeakDetectionResult | ArrayLike<number>,
  out: OpticalFsrResult,
  options?: OpticalFsrOptions,
): OpticalFsrResult {
  const isResult = isPeakDetectionResult(positions);
  const useRefined = options === undefined || options.useRefined !== false;
  const xUnit = options !== undefined && options.xUnit !== undefined ? options.xUnit : "";
  const spacingsOut = options !== undefined ? options.spacingsOut : undefined;

  let count: number;
  if (isResult) {
    count = positions.count;
  } else {
    const rawCount = options !== undefined && options.count !== undefined ? options.count : positions.length;
    if (!Number.isFinite(rawCount) || rawCount <= 0) {
      return writeFsrInvalid(out);
    }
    const floored = Math.floor(rawCount);
    count = floored < positions.length ? floored : positions.length;
  }

  if (count < 2) {
    return writeFsrInvalid(out);
  }

  const cls = classifyXUnit(xUnit);
  const isWavelength = cls.kind === "wavelength";
  const isFrequency = cls.kind === "frequency";
  const s = cls.scaleToSi;

  const pairCount = count - 1;
  let sumDx = 0;
  let minDx = Number.POSITIVE_INFINITY;
  let maxDx = Number.NEGATIVE_INFINITY;
  let sumFsrHz = 0;
  let allPositiveWavelength = isWavelength;

  let xPrev: number;
  if (isResult) {
    const first = positions.peaks[0]!;
    xPrev = useRefined ? first.refinedX : first.x;
  } else {
    xPrev = positions[0] as number;
  }
  if (!Number.isFinite(xPrev)) {
    return writeFsrInvalid(out);
  }

  // Pass 1: accumulate spacing sum, min, max, optional spacingsOut, and exact optical frequency FSR
  for (let j = 0; j < pairCount; j += 1) {
    let xNext: number;
    if (isResult) {
      const nextPeak = positions.peaks[j + 1]!;
      xNext = useRefined ? nextPeak.refinedX : nextPeak.x;
    } else {
      xNext = positions[j + 1] as number;
    }

    if (!Number.isFinite(xNext) || !(xNext > xPrev)) {
      return writeFsrInvalid(out);
    }

    const dx = xNext - xPrev;
    sumDx += dx;
    if (dx < minDx) minDx = dx;
    if (dx > maxDx) maxDx = dx;
    if (spacingsOut !== undefined && j < spacingsOut.length) {
      spacingsOut[j] = dx;
    }

    if (allPositiveWavelength) {
      if (xPrev > 0 && xNext > 0) {
        const hz = (SPEED_OF_LIGHT_M_S * dx) / (xPrev * xNext * s);
        if (Number.isFinite(hz)) {
          sumFsrHz += hz;
        } else {
          allPositiveWavelength = false;
        }
      } else {
        allPositiveWavelength = false;
      }
    }

    xPrev = xNext;
  }

  const meanFsr = sumDx / pairCount;

  // Pass 2: exact two-pass population variance (zero transcendental calls inside loop)
  let sumSqDev = 0;
  if (pairCount > 1) {
    if (isResult) {
      const first = positions.peaks[0]!;
      xPrev = useRefined ? first.refinedX : first.x;
    } else {
      xPrev = positions[0] as number;
    }
    for (let j = 0; j < pairCount; j += 1) {
      let xNext: number;
      if (isResult) {
        const nextPeak = positions.peaks[j + 1]!;
        xNext = useRefined ? nextPeak.refinedX : nextPeak.x;
      } else {
        xNext = positions[j + 1] as number;
      }
      const diff = xNext - xPrev - meanFsr;
      sumSqDev += diff * diff;
      xPrev = xNext;
    }
  }

  // Scalar Math.sqrt strictly outside loops
  const stdDevFsr = pairCount === 1 ? 0 : Math.sqrt(sumSqDev / pairCount);

  let meanFsrHz = Number.NaN;
  if (isWavelength) {
    if (allPositiveWavelength) {
      meanFsrHz = sumFsrHz / pairCount;
    }
  } else if (isFrequency) {
    const hz = meanFsr * s;
    if (Number.isFinite(hz)) {
      meanFsrHz = hz;
    }
  }

  out.valid = true;
  out.pairCount = pairCount;
  out.meanFsr = meanFsr;
  out.minFsr = minDx;
  out.maxFsr = maxDx;
  out.stdDevFsr = stdDevFsr;
  out.meanFsrHz = meanFsrHz;
  return out;
}
