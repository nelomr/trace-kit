/**
 * Physical X/Y unit classification and cancellation-free SI spectral delta conversion.
 *
 * Pure ES2022 module with zero DOM/Node globals, zero top-level side effects, and zero heap
 * allocations on steady-state calls.
 */
import { Y_SCALE_KIND_LOG } from "../viewport/transform.js";

/** Exact SI speed of light in vacuum (m/s). */
export const SPEED_OF_LIGHT_M_S = 299_792_458;

/** Exact `10 * Math.log10(2)` in IEEE 754 binary64 (3.010299956639812 dB). */
export const EXACT_HALF_POWER_DB = 3.010299956639812;

export type XUnitKind = "wavelength" | "frequency" | "other";

export interface XUnitClassification {
  readonly kind: XUnitKind;
  /** SI multiplier: meters per unit for wavelength, Hz per unit for frequency, `NaN` for `"other"`. */
  readonly scaleToSi: number;
}

export type YQuantityKind = "log-db" | "linear-power" | "linear";

/** Caller-owned mutable scratch record populated by `convertSpectralDelta`. */
export interface SpectralDeltaResult {
  valid: boolean;
  /** Signed optical frequency delta `nu2 - nu1` in Hz (`c0 * (lambda1 - lambda2) / (lambda1 * lambda2)`), or `NaN`. */
  deltaFrequencyHz: number;
  /** Signed vacuum wavelength delta `lambda2 - lambda1` in meters (`c0 * (nu1 - nu2) / (nu1 * nu2)`), or `NaN`. */
  deltaWavelengthM: number;
}

const X_UNIT_M: XUnitClassification = Object.freeze({ kind: "wavelength", scaleToSi: 1 });
const X_UNIT_MM: XUnitClassification = Object.freeze({ kind: "wavelength", scaleToSi: 1e-3 });
const X_UNIT_UM: XUnitClassification = Object.freeze({ kind: "wavelength", scaleToSi: 1e-6 });
const X_UNIT_NM: XUnitClassification = Object.freeze({ kind: "wavelength", scaleToSi: 1e-9 });
const X_UNIT_PM: XUnitClassification = Object.freeze({ kind: "wavelength", scaleToSi: 1e-12 });
const X_UNIT_FM: XUnitClassification = Object.freeze({ kind: "wavelength", scaleToSi: 1e-15 });

const X_UNIT_HZ: XUnitClassification = Object.freeze({ kind: "frequency", scaleToSi: 1 });
const X_UNIT_KHZ: XUnitClassification = Object.freeze({ kind: "frequency", scaleToSi: 1e3 });
const X_UNIT_MHZ: XUnitClassification = Object.freeze({ kind: "frequency", scaleToSi: 1e6 });
const X_UNIT_GHZ: XUnitClassification = Object.freeze({ kind: "frequency", scaleToSi: 1e9 });
const X_UNIT_THZ: XUnitClassification = Object.freeze({ kind: "frequency", scaleToSi: 1e12 });

const X_UNIT_OTHER: XUnitClassification = Object.freeze({
  kind: "other",
  scaleToSi: Number.NaN,
});

function matchNormalizedXUnit(unit: string): XUnitClassification {
  switch (unit) {
    case "m":
      return X_UNIT_M;
    case "mm":
      return X_UNIT_MM;
    case "um":
    case "\u00b5m":
    case "\u03bcm":
      return X_UNIT_UM;
    case "nm":
      return X_UNIT_NM;
    case "pm":
      return X_UNIT_PM;
    case "fm":
      return X_UNIT_FM;
    case "hz":
      return X_UNIT_HZ;
    case "khz":
      return X_UNIT_KHZ;
    case "mhz":
      return X_UNIT_MHZ;
    case "ghz":
      return X_UNIT_GHZ;
    case "thz":
      return X_UNIT_THZ;
    default:
      return X_UNIT_OTHER;
  }
}

/**
 * Classifies a physical X unit string into wavelength, frequency, or other, returning a frozen
 * singleton classification record with zero heap allocations on standard unit strings.
 */
export function classifyXUnit(xUnit: string): XUnitClassification {
  // Fast path avoids `.trim().toLowerCase()` string allocations on standard SI casings.
  switch (xUnit) {
    case "nm":
      return X_UNIT_NM;
    case "um":
    case "\u00b5m":
    case "\u03bcm":
      return X_UNIT_UM;
    case "pm":
      return X_UNIT_PM;
    case "fm":
      return X_UNIT_FM;
    case "mm":
      return X_UNIT_MM;
    case "m":
      return X_UNIT_M;
    case "Hz":
    case "hz":
      return X_UNIT_HZ;
    case "kHz":
    case "khz":
      return X_UNIT_KHZ;
    case "MHz":
    case "mhz":
      return X_UNIT_MHZ;
    case "GHz":
    case "ghz":
      return X_UNIT_GHZ;
    case "THz":
    case "thz":
      return X_UNIT_THZ;
    case "":
    case "s":
    case "ms":
    case "us":
    case "ns":
      return X_UNIT_OTHER;
    default:
      return matchNormalizedXUnit(xUnit.trim().toLowerCase());
  }
}

function matchNormalizedYUnit(unit: string, yScaleKind?: number): YQuantityKind {
  switch (unit) {
    case "db":
    case "dbm":
    case "dbw":
    case "dbc":
    case "dbuw":
    case "db\u00b5w":
    case "db\u03bcw":
    case "dbmw":
    case "db/nm":
    case "dbv":
    case "dbuv":
    case "db\u00b5v":
    case "db\u03bcv":
      return "log-db";
    case "w":
    case "mw":
    case "uw":
    case "\u00b5w":
    case "\u03bcw":
    case "nw":
    case "pw":
    case "fw":
    case "kw":
    case "a.u.":
    case "au":
    case "counts":
    case "cps":
      return "linear-power";
    default:
      return yScaleKind === Y_SCALE_KIND_LOG ? "linear-power" : "linear";
  }
}

/**
 * Classifies a Y unit string (and optional `yScaleKind`) into `"log-db"`, `"linear-power"`,
 * or `"linear"`. `"log-db"` units take precedence over `yScaleKind === Y_SCALE_KIND_LOG`.
 */
export function classifyYUnit(yUnit: string, yScaleKind?: number): YQuantityKind {
  switch (yUnit) {
    case "dBm":
    case "dB":
    case "dBW":
    case "dBc":
    case "dBuW":
    case "dB\u00b5W":
    case "dB\u03bcW":
    case "dBmW":
    case "dB/nm":
    case "dBV":
    case "dBuV":
    case "dB\u00b5V":
    case "dB\u03bcV":
    case "db":
    case "dbm":
    case "dbw":
    case "dbc":
    case "dbuw":
    case "db\u00b5w":
    case "db\u03bcw":
    case "dbmw":
    case "db/nm":
    case "dbv":
    case "dbuv":
    case "db\u00b5v":
    case "db\u03bcv":
      return "log-db";
    case "W":
    case "mW":
    case "uW":
    case "\u00b5W":
    case "\u03bcW":
    case "nW":
    case "pW":
    case "fW":
    case "kW":
    case "a.u.":
    case "au":
    case "counts":
    case "cps":
    case "w":
    case "mw":
    case "uw":
    case "\u00b5w":
    case "\u03bcw":
    case "nw":
    case "pw":
    case "fw":
    case "kw":
      return "linear-power";
    case "":
    case "rad":
    case "deg":
    case "ps/nm":
    case "V":
    case "A":
    case "v":
    case "a":
      return yScaleKind === Y_SCALE_KIND_LOG ? "linear-power" : "linear";
    default:
      return matchNormalizedYUnit(yUnit.trim().toLowerCase(), yScaleKind);
  }
}

/**
 * Resolves the decibel scaling factor (`20` for field/voltage dB units, `10` for power units),
 * honoring a positive finite caller override when supplied.
 */
export function resolveDbFactor(yUnit: string, explicitDbFactor?: number): number {
  if (
    explicitDbFactor !== undefined &&
    Number.isFinite(explicitDbFactor) &&
    explicitDbFactor > 0
  ) {
    return explicitDbFactor;
  }
  switch (yUnit) {
    case "dBV":
    case "dBuV":
    case "dB\u00b5V":
    case "dB\u03bcV":
    case "dbv":
    case "dbuv":
    case "db\u00b5v":
    case "db\u03bcv":
      return 20;
    case "dBm":
    case "dB":
    case "dBW":
    case "dBc":
    case "dBuW":
    case "dBmW":
    case "dB/nm":
    case "mW":
    case "W":
    case "uW":
    case "a.u.":
    case "rad":
    case "":
      return 10;
    default: {
      const normalized = yUnit.trim().toLowerCase();
      if (
        normalized === "dbv" ||
        normalized === "dbuv" ||
        normalized === "db\u00b5v" ||
        normalized === "db\u03bcv"
      ) {
        return 20;
      }
      return 10;
    }
  }
}

/** Allocates one reusable `SpectralDeltaResult` scratch record. Cold path. */
export function createSpectralDeltaResult(): SpectralDeltaResult {
  return {
    valid: false,
    deltaFrequencyHz: Number.NaN,
    deltaWavelengthM: Number.NaN,
  };
}

/**
 * Computes cancellation-free exact spectral deltas (`deltaFrequencyHz`, `deltaWavelengthM`)
 * between positive physical coordinates `x1` and `x2` in `xUnit`, writing directly into `out`.
 */
export function convertSpectralDelta(
  x1: number,
  x2: number,
  xUnit: string,
  out: SpectralDeltaResult,
): SpectralDeltaResult {
  if (!Number.isFinite(x1) || !Number.isFinite(x2) || x1 <= 0 || x2 <= 0) {
    out.valid = false;
    out.deltaFrequencyHz = Number.NaN;
    out.deltaWavelengthM = Number.NaN;
    return out;
  }

  const cls = classifyXUnit(xUnit);
  if (cls.kind === "wavelength") {
    const s = cls.scaleToSi;
    const deltaWavelengthM = (x2 - x1) * s;
    const deltaFrequencyHz = (SPEED_OF_LIGHT_M_S * (x1 - x2)) / (x1 * x2 * s);
    if (Number.isFinite(deltaFrequencyHz) && Number.isFinite(deltaWavelengthM)) {
      out.valid = true;
      out.deltaFrequencyHz = deltaFrequencyHz;
      out.deltaWavelengthM = deltaWavelengthM;
    } else {
      out.valid = false;
      out.deltaFrequencyHz = Number.NaN;
      out.deltaWavelengthM = Number.NaN;
    }
    return out;
  }

  if (cls.kind === "frequency") {
    const s = cls.scaleToSi;
    const nu1 = x1 * s;
    const nu2 = x2 * s;
    const deltaFrequencyHz = nu2 - nu1;
    const deltaWavelengthM = (SPEED_OF_LIGHT_M_S * (x1 - x2)) / (x1 * x2 * s);
    if (Number.isFinite(deltaFrequencyHz) && Number.isFinite(deltaWavelengthM)) {
      out.valid = true;
      out.deltaFrequencyHz = deltaFrequencyHz;
      out.deltaWavelengthM = deltaWavelengthM;
    } else {
      out.valid = false;
      out.deltaFrequencyHz = Number.NaN;
      out.deltaWavelengthM = Number.NaN;
    }
    return out;
  }

  out.valid = false;
  out.deltaFrequencyHz = Number.NaN;
  out.deltaWavelengthM = Number.NaN;
  return out;
}
