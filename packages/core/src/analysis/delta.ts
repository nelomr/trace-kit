/**
 * Unit- and scale-aware pairwise marker delta computation with cancellation-free spectral
 * conversion and gap-tolerant partial validity.
 *
 * Pure ES2022 module with zero DOM/Node globals, zero top-level side effects, zero loops, and
 * zero heap allocations on steady-state calls.
 */
import {
  classifyXUnit,
  classifyYUnit,
  resolveDbFactor,
  SPEED_OF_LIGHT_M_S,
  type YQuantityKind,
} from "./units.js";

export interface MarkerDeltaOptions {
  /** Physical X unit string (e.g. `"nm"`, `"GHz"`). Used for exact spectral conversion. */
  readonly xUnit?: string;
  /** Physical Y unit string (e.g. `"dBm"`, `"mW"`, `"rad"`). */
  readonly yUnit?: string;
  /** Viewport Y scale kind (`Y_SCALE_KIND_LINEAR = 0` or `Y_SCALE_KIND_LOG = 1`). */
  readonly yScaleKind?: number;
  /** Explicit override of Y quantity classification. */
  readonly yQuantity?: YQuantityKind;
  /** Explicit decibel factor (`10` for power, `20` for field amplitude). Auto-resolved from `yUnit` when omitted. */
  readonly dbFactor?: number;
}

/** Caller-owned mutable scratch record populated by `computeMarkerDelta`. */
export interface MarkerDeltaResult {
  /** `true` iff both `hasXDelta` and `hasYDelta` are `true`. */
  valid: boolean;
  hasXDelta: boolean;
  hasYDelta: boolean;
  dx: number;
  absDx: number;
  dy: number;
  absDy: number;
  /** `dy / dx`, or `NaN` when `dx === 0` or `!valid`. */
  slope: number;
  /** Logarithmic power/field ratio in dB, or `NaN` when inapplicable or non-positive linear power. */
  deltaDb: number;
  /** Linear power/field ratio `R`, or `NaN` when inapplicable or division by zero / non-positive. */
  linearRatio: number;
  /** Signed optical frequency delta `nu2 - nu1` in Hz, or `NaN`. */
  deltaFrequencyHz: number;
  /** Signed vacuum wavelength delta `lambda2 - lambda1` in meters, or `NaN`. */
  deltaWavelengthM: number;
  yQuantity: YQuantityKind;
  dbFactor: number;
}

/** Allocates one reusable `MarkerDeltaResult` scratch record. Cold path. */
export function createMarkerDeltaResult(): MarkerDeltaResult {
  return {
    valid: false,
    hasXDelta: false,
    hasYDelta: false,
    dx: Number.NaN,
    absDx: Number.NaN,
    dy: Number.NaN,
    absDy: Number.NaN,
    slope: Number.NaN,
    deltaDb: Number.NaN,
    linearRatio: Number.NaN,
    deltaFrequencyHz: Number.NaN,
    deltaWavelengthM: Number.NaN,
    yQuantity: "linear",
    dbFactor: 10,
  };
}

/**
 * Computes unit- and scale-aware pairwise marker deltas between `(x1, y1)` and `(x2, y2)`,
 * writing directly into caller-owned `out` with zero heap allocations.
 */
export function computeMarkerDelta(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  out: MarkerDeltaResult,
  options?: MarkerDeltaOptions,
): MarkerDeltaResult {
  const xUnit = options !== undefined && options.xUnit !== undefined ? options.xUnit : "";
  const yUnit = options !== undefined && options.yUnit !== undefined ? options.yUnit : "";
  const yScaleKind = options !== undefined ? options.yScaleKind : undefined;
  const yQuantity =
    options !== undefined && options.yQuantity !== undefined
      ? options.yQuantity
      : classifyYUnit(yUnit, yScaleKind);
  const dbFactor = resolveDbFactor(yUnit, options !== undefined ? options.dbFactor : undefined);

  out.yQuantity = yQuantity;
  out.dbFactor = dbFactor;

  const hasXDelta = Number.isFinite(x1) && Number.isFinite(x2);
  let dx = Number.NaN;
  let absDx = Number.NaN;
  let deltaFrequencyHz = Number.NaN;
  let deltaWavelengthM = Number.NaN;

  if (hasXDelta) {
    dx = x2 - x1;
    absDx = Math.abs(dx);
    if (x1 > 0 && x2 > 0) {
      const cls = classifyXUnit(xUnit);
      if (cls.kind === "wavelength") {
        const s = cls.scaleToSi;
        const dLambda = dx * s;
        const dNu = (SPEED_OF_LIGHT_M_S * (x1 - x2)) / (x1 * x2 * s);
        if (Number.isFinite(dNu) && Number.isFinite(dLambda)) {
          deltaFrequencyHz = dNu;
          deltaWavelengthM = dLambda;
        }
      } else if (cls.kind === "frequency") {
        const s = cls.scaleToSi;
        const nu1 = x1 * s;
        const nu2 = x2 * s;
        const dNu = nu2 - nu1;
        const dLambda = (SPEED_OF_LIGHT_M_S * (x1 - x2)) / (x1 * x2 * s);
        if (Number.isFinite(dNu) && Number.isFinite(dLambda)) {
          deltaFrequencyHz = dNu;
          deltaWavelengthM = dLambda;
        }
      }
    }
  }

  const hasYDelta = Number.isFinite(y1) && Number.isFinite(y2);
  let dy = Number.NaN;
  let absDy = Number.NaN;
  let slope = Number.NaN;
  let deltaDb = Number.NaN;
  let linearRatio = Number.NaN;

  if (hasYDelta) {
    dy = y2 - y1;
    absDy = Math.abs(dy);
    slope = hasXDelta && dx !== 0 ? dy / dx : Number.NaN;

    if (yQuantity === "log-db") {
      deltaDb = dy;
      linearRatio = 10 ** (dy / dbFactor);
    } else if (yQuantity === "linear-power") {
      if (y1 > 0 && y2 > 0) {
        linearRatio = y2 / y1;
        deltaDb = dbFactor * Math.log10(linearRatio);
      }
    } else {
      linearRatio = y1 !== 0 ? y2 / y1 : Number.NaN;
    }
  }

  out.hasXDelta = hasXDelta;
  out.hasYDelta = hasYDelta;
  out.valid = hasXDelta && hasYDelta;
  out.dx = dx;
  out.absDx = absDx;
  out.dy = dy;
  out.absDy = absDy;
  out.slope = slope;
  out.deltaDb = deltaDb;
  out.linearRatio = linearRatio;
  out.deltaFrequencyHz = deltaFrequencyHz;
  out.deltaWavelengthM = deltaWavelengthM;
  return out;
}
