import { describe, expect, it } from "vitest";
import { Y_SCALE_KIND_LINEAR, Y_SCALE_KIND_LOG } from "../../src/viewport/index.js";
import {
  classifyXUnit,
  classifyYUnit,
  convertSpectralDelta,
  createSpectralDeltaResult,
  EXACT_HALF_POWER_DB,
  resolveDbFactor,
  SPEED_OF_LIGHT_M_S,
} from "../../src/analysis/units.js";
import {
  computeMarkerDelta,
  createMarkerDeltaResult,
} from "../../src/analysis/delta.js";

describe("analysis/units: constants & unit classification", () => {
  it("exports exact SI speed of light and exact binary64 half-power dB constant", () => {
    expect(SPEED_OF_LIGHT_M_S).toBe(299_792_458);
    expect(EXACT_HALF_POWER_DB).toBe(3.010299956639812);
    expect(Math.abs(EXACT_HALF_POWER_DB - 10 * Math.log10(2))).toBeLessThan(1e-15);
  });

  it("classifies all 12 wavelength/frequency SI units case-insensitively with trimming and frozen singletons", () => {
    const wavelengthCases: ReadonlyArray<readonly [string, number]> = [
      ["m", 1],
      [" M ", 1],
      ["mm", 1e-3],
      ["MM", 1e-3],
      ["um", 1e-6],
      ["\u00b5m", 1e-6], // U+00B5 micro sign µm
      ["\u03bcm", 1e-6], // U+03BC Greek small letter mu μm
      [" nm ", 1e-9],
      ["NM", 1e-9],
      ["pm", 1e-12],
      ["fm", 1e-15],
    ];
    for (const [unit, expectedScale] of wavelengthCases) {
      const cls = classifyXUnit(unit);
      expect(cls.kind, unit).toBe("wavelength");
      expect(cls.scaleToSi, unit).toBe(expectedScale);
      expect(Object.isFrozen(cls), unit).toBe(true);
    }

    const frequencyCases: ReadonlyArray<readonly [string, number]> = [
      ["Hz", 1],
      [" hz ", 1],
      ["kHz", 1e3],
      ["MHz", 1e6],
      ["GHz", 1e9],
      ["THz", 1e12],
      [" thz ", 1e12],
    ];
    for (const [unit, expectedScale] of frequencyCases) {
      const cls = classifyXUnit(unit);
      expect(cls.kind, unit).toBe("frequency");
      expect(cls.scaleToSi, unit).toBe(expectedScale);
      expect(Object.isFrozen(cls), unit).toBe(true);
    }

    // Singleton identity checks (zero allocation)
    expect(classifyXUnit("nm")).toBe(classifyXUnit(" NM "));
    expect(classifyXUnit("\u00b5m")).toBe(classifyXUnit("\u03bcm"));
    expect(classifyXUnit("THz")).toBe(classifyXUnit("thz"));

    for (const otherUnit of ["s", "ms", "pixels", "", "   ", "cm-1"]) {
      const cls = classifyXUnit(otherUnit);
      expect(cls.kind, otherUnit).toBe("other");
      expect(Number.isNaN(cls.scaleToSi), otherUnit).toBe(true);
      expect(Object.isFrozen(cls), otherUnit).toBe(true);
      expect(cls).toBe(classifyXUnit("unknown"));
    }
  });

  it("classifies Y units into log-db, linear-power (with Y_SCALE_KIND_LOG), and linear", () => {
    for (const u of [
      "dB",
      "dBm",
      " dBm ",
      "dBW",
      "dBc",
      "dBuW",
      "dB\u00b5W",
      "dB\u03bcW",
      "dBmW",
      "dB/nm",
      "dBV",
      "dBuV",
      "dB\u00b5V",
      "dB\u03bcV",
    ]) {
      expect(classifyYUnit(u), u).toBe("log-db");
      // log-db takes precedence even if Y_SCALE_KIND_LOG is passed
      expect(classifyYUnit(u, Y_SCALE_KIND_LOG), `${u} log`).toBe("log-db");
    }

    for (const u of [
      "W",
      "mW",
      "uW",
      "\u00b5W",
      "\u03bcW",
      "nW",
      "pW",
      "fW",
      "kW",
      "a.u.",
      "au",
      "counts",
      "cps",
    ]) {
      expect(classifyYUnit(u), u).toBe("linear-power");
    }

    for (const u of ["rad", "deg", "ps/nm", "V", "A", ""]) {
      expect(classifyYUnit(u), u).toBe("linear");
      expect(classifyYUnit(u, Y_SCALE_KIND_LINEAR), `${u} linear`).toBe("linear");
      expect(classifyYUnit(u, Y_SCALE_KIND_LOG), `${u} log`).toBe("linear-power");
    }
  });

  it("resolves dB factor (10 vs 20 for field/voltage units, plus positive finite override)", () => {
    expect(resolveDbFactor("dBm")).toBe(10);
    expect(resolveDbFactor("dB")).toBe(10);
    expect(resolveDbFactor("mW")).toBe(10);
    expect(resolveDbFactor("dBV")).toBe(20);
    expect(resolveDbFactor("dBuV")).toBe(20);
    expect(resolveDbFactor(" dB\u00b5V ")).toBe(20);
    expect(resolveDbFactor("dB\u03bcV")).toBe(20);

    expect(resolveDbFactor("dBm", 20)).toBe(20);
    expect(resolveDbFactor("dBuV", 10)).toBe(10);
    // Non-positive or non-finite overrides fall back to unit-derived factor
    expect(resolveDbFactor("dBuV", 0)).toBe(20);
    expect(resolveDbFactor("dBuV", -10)).toBe(20);
    expect(resolveDbFactor("dBuV", Number.NaN)).toBe(20);
    expect(resolveDbFactor("dBm", Number.POSITIVE_INFINITY)).toBe(10);
  });
});

describe("analysis/units: cancellation-free convertSpectralDelta", () => {
  it("preserves full binary64 precision at 1550.0000 nm vs 1550.0001 nm (< 1e-7 relative error)", () => {
    const out = createSpectralDeltaResult();
    const returned = convertSpectralDelta(1550.0, 1550.0001, "nm", out);
    expect(returned).toBe(out);
    expect(out.valid).toBe(true);
    expect(Math.abs(out.deltaWavelengthM - 1e-13)).toBeLessThan(1e-22);

    const exactHz =
      (-SPEED_OF_LIGHT_M_S * 1e-13) / (1.55e-6 * 1.5500001e-6);
    const relErr = Math.abs(out.deltaFrequencyHz - exactHz) / Math.abs(exactHz);
    expect(relErr).toBeLessThan(1e-7);
    expect(out.deltaFrequencyHz).toBeLessThan(0);
  });

  it("converts frequency pairs (193.40 THz vs 193.50 THz) to wavelength delta with exact sign", () => {
    const out = createSpectralDeltaResult();
    convertSpectralDelta(193.4, 193.5, "THz", out);
    expect(out.valid).toBe(true);
    expect(Math.abs(out.deltaFrequencyHz - 1e11)).toBeLessThan(1e-3);
    const expectedLambdaM =
      (SPEED_OF_LIGHT_M_S * (193.4 - 193.5)) / (193.4 * 193.5 * 1e12);
    expect(out.deltaWavelengthM).toBeLessThan(0);
    expect(
      Math.abs(out.deltaWavelengthM - expectedLambdaM) / Math.abs(expectedLambdaM),
    ).toBeLessThan(1e-12);
  });

  it("returns valid: false and NaN deltas for non-positive, non-finite, or non-spectral inputs", () => {
    const out = createSpectralDeltaResult();
    const invalidCases: ReadonlyArray<readonly [number, number, string]> = [
      [0, 1550, "nm"],
      [1550, 0, "nm"],
      [-1550, 1550, "nm"],
      [Number.NaN, 1550, "nm"],
      [1550, Number.POSITIVE_INFINITY, "nm"],
      [1550, 1551, "s"],
      [1550, 1551, ""],
    ];
    for (const [x1, x2, unit] of invalidCases) {
      convertSpectralDelta(x1, x2, unit, out);
      expect(out.valid, `${String(x1)},${String(x2)},${unit}`).toBe(false);
      expect(Number.isNaN(out.deltaFrequencyHz)).toBe(true);
      expect(Number.isNaN(out.deltaWavelengthM)).toBe(true);
    }
  });
});

describe("analysis/delta: computeMarkerDelta", () => {
  it("treats dBm y2 - y1 directly as deltaDb and derives exact linearRatio = 10**(dy/dbFactor)", () => {
    const out = createMarkerDeltaResult();
    const returned = computeMarkerDelta(
      1550.0,
      -10.0,
      1550.8,
      -10.0 - EXACT_HALF_POWER_DB,
      out,
      { xUnit: "nm", yUnit: "dBm" },
    );

    expect(returned).toBe(out);
    expect(out.valid).toBe(true);
    expect(out.hasXDelta).toBe(true);
    expect(out.hasYDelta).toBe(true);
    expect(out.yQuantity).toBe("log-db");
    expect(out.dbFactor).toBe(10);
    expect(Math.abs(out.dx - 0.8)).toBeLessThan(1e-12);
    expect(Math.abs(out.absDx - 0.8)).toBeLessThan(1e-12);
    expect(Math.abs(out.dy - -EXACT_HALF_POWER_DB)).toBeLessThan(1e-12);
    expect(out.deltaDb).toBe(out.dy);
    expect(Math.abs(out.linearRatio - 0.5)).toBeLessThan(1e-12);
    expect(Math.abs(out.slope - out.dy / out.dx)).toBeLessThan(1e-12);

    const expectedHz =
      (SPEED_OF_LIGHT_M_S * (1550.0e-9 - 1550.8e-9)) / (1550.0e-9 * 1550.8e-9);
    expect(out.deltaFrequencyHz).toBeLessThan(0);
    expect(
      Math.abs(out.deltaFrequencyHz - expectedHz) / Math.abs(expectedHz),
    ).toBeLessThan(1e-6);

    // Voltage dB unit uses dbFactor = 20
    computeMarkerDelta(100, 20, 200, 40, out, { xUnit: "MHz", yUnit: "dBuV" });
    expect(out.yQuantity).toBe("log-db");
    expect(out.dbFactor).toBe(20);
    expect(out.deltaDb).toBe(20);
    expect(Math.abs(out.linearRatio - 10)).toBeLessThan(1e-12);
  });

  it("computes 10 * log10(y2 / y1) for linear-power (mW and Y_SCALE_KIND_LOG) and guards non-positive power safely", () => {
    const out = createMarkerDeltaResult();
    computeMarkerDelta(1550.0, 4.0, 1550.5, 1.0, out, { xUnit: "nm", yUnit: "mW" });
    expect(out.valid).toBe(true);
    expect(out.yQuantity).toBe("linear-power");
    expect(out.dbFactor).toBe(10);
    expect(out.linearRatio).toBe(0.25);
    expect(Math.abs(out.deltaDb - -6.020599913279624)).toBeLessThan(1e-12);

    // Non-positive power yields NaN ratio/dB without tainting dx/dy/valid
    computeMarkerDelta(1550.0, 4.0, 1550.5, 0.0, out, { xUnit: "nm", yUnit: "mW" });
    expect(out.valid).toBe(true);
    expect(out.dx).toBe(0.5);
    expect(out.dy).toBe(-4.0);
    expect(Number.isNaN(out.linearRatio)).toBe(true);
    expect(Number.isNaN(out.deltaDb)).toBe(true);

    // Y_SCALE_KIND_LOG upgrades non-log-db unit ("rad") to linear-power
    computeMarkerDelta(1550.0, 10.0, 1551.0, 100.0, out, {
      xUnit: "nm",
      yUnit: "rad",
      yScaleKind: Y_SCALE_KIND_LOG,
    });
    expect(out.yQuantity).toBe("linear-power");
    expect(out.linearRatio).toBe(10);
    expect(Math.abs(out.deltaDb - 10)).toBeLessThan(1e-12);
  });

  it("handles linear units (rad), dx === 0 slope guard, and partial validity on NaN Y-gap", () => {
    const out = createMarkerDeltaResult();

    // Linear unit ("rad"): deltaDb = NaN, linearRatio = y2 / y1 (or NaN when y1 === 0)
    computeMarkerDelta(1550.0, 2.0, 1550.0, 6.0, out, { xUnit: "nm", yUnit: "rad" });
    expect(out.valid).toBe(true);
    expect(out.yQuantity).toBe("linear");
    expect(out.dx).toBe(0);
    expect(Number.isNaN(out.slope)).toBe(true);
    expect(out.linearRatio).toBe(3);
    expect(Number.isNaN(out.deltaDb)).toBe(true);

    // NaN Y-gap preserves X and spectral delta while marking Y delta invalid
    computeMarkerDelta(1550.0, -10.0, 1550.4, Number.NaN, out, {
      xUnit: "nm",
      yUnit: "dBm",
    });
    expect(out.hasXDelta).toBe(true);
    expect(out.hasYDelta).toBe(false);
    expect(out.valid).toBe(false);
    expect(Math.abs(out.dx - 0.4)).toBeLessThan(1e-12);
    expect(Math.abs(out.absDx - 0.4)).toBeLessThan(1e-12);
    expect(Number.isFinite(out.deltaFrequencyHz)).toBe(true);
    expect(Number.isFinite(out.deltaWavelengthM)).toBe(true);
    expect(Number.isNaN(out.dy)).toBe(true);
    expect(Number.isNaN(out.absDy)).toBe(true);
    expect(Number.isNaN(out.slope)).toBe(true);
    expect(Number.isNaN(out.deltaDb)).toBe(true);
    expect(Number.isNaN(out.linearRatio)).toBe(true);
  });
});
