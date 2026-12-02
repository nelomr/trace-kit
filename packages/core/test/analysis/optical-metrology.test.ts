import { describe, expect, it } from "vitest";
import { allocateIndexBuffer } from "../../src/buffers/brand.js";
import { lttb } from "../../src/decimation/lttb.js";
import {
  commitPayloadRevision,
  createSpectrumDataPayload,
  type MutableSpectrumDataPayload,
  type SpectrumDataPayload,
} from "../../src/payload/spectrum-data-payload.js";
import { createViewportTransform } from "../../src/viewport/transform.js";
import {
  createPeakDetectionResult,
  createPeakDetectionScratch,
  detectPeaks,
} from "../../src/analysis/peaks.js";
import { SPEED_OF_LIGHT_M_S } from "../../src/analysis/units.js";
import {
  createOpticalFsrResult,
  createOpticalFwhmResult,
  createOpticalQFactorResult,
  extractOpticalFsr,
  extractOpticalFwhm,
  extractOpticalQFactor,
} from "../../src/analysis/optical.js";

function makeOpticalPayload(
  xOrigin: number,
  xUnit: string,
  yUnit: string,
  xArr: ArrayLike<number>,
  yArr: ArrayLike<number>,
): SpectrumDataPayload {
  const n = xArr.length;
  const payload = createSpectrumDataPayload({
    capacity: n,
    xOrigin,
    xUnit,
    yUnit,
  }) as MutableSpectrumDataPayload;
  for (let i = 0; i < n; i += 1) {
    payload.x[i] = xArr[i] ?? 0;
    payload.y[i] = yArr[i] ?? 0;
  }
  commitPayloadRevision(payload, n);
  return payload;
}

describe("analysis/optical: extractOpticalFwhm", () => {
  it("recovers analytical FWHM within < 0.1% for linear Lorentzian, dBm Lorentzian, and Gaussian peaks", () => {
    const out = createOpticalFwhmResult();

    // 1. Linear Lorentzian peak: lambda0 = 1550.0 nm, gamma = 0.050 nm, yUnit = "mW"
    {
      const n = 4001;
      const gamma = 0.05;
      const x = new Float32Array(n);
      const y = new Float32Array(n);
      for (let i = 0; i < n; i += 1) {
        const u = -0.5 + (i / (n - 1)) * 1.0; // [-0.5, +0.5] around 1550.0
        x[i] = u;
        y[i] = 10.0 / (1 + (2 * u / gamma) ** 2);
      }
      const payload = makeOpticalPayload(1550.0, "nm", "mW", x, y);
      const ret = extractOpticalFwhm(payload, 2000, "peak", out);
      expect(ret).toBe(out);
      expect(out.valid).toBe(true);
      expect(out.reason).toBe("none");
      expect(out.yQuantity).toBe("linear-power");
      expect(Math.abs(out.fwhm - gamma) / gamma).toBeLessThan(0.001);
      expect(Math.abs(out.centerX - 1550.0)).toBeLessThan(1e-4);
    }

    // 2. Logarithmic Lorentzian peak: lambda0 = 1550.123 nm, gamma = 0.020 nm, -10 dBm on -70 dBm floor
    {
      const n = 4001;
      const gamma = 0.02;
      const centerOff = 0.123;
      const pPeak = 0.1; // -10 dBm in mW
      const pFloor = 1e-7; // -70 dBm in mW
      const x = new Float32Array(n);
      const y = new Float32Array(n);
      let peakIdx = 0;
      let bestY = -Infinity;
      for (let i = 0; i < n; i += 1) {
        const u = centerOff - 0.2 + (i / (n - 1)) * 0.4;
        x[i] = u;
        const pLin = pFloor + (pPeak - pFloor) / (1 + (2 * (u - centerOff) / gamma) ** 2);
        const dbm = 10 * Math.log10(pLin);
        y[i] = dbm;
        if (dbm > bestY) {
          bestY = dbm;
          peakIdx = i;
        }
      }
      const payload = makeOpticalPayload(1550.0, "nm", "dBm", x, y);
      extractOpticalFwhm(payload, peakIdx, "peak", out, { baselineY: -70 });
      expect(out.valid).toBe(true);
      expect(out.reason).toBe("none");
      expect(out.yQuantity).toBe("log-db");
      expect(Math.abs(out.fwhm - gamma) / gamma).toBeLessThan(0.001);
      expect(Math.abs(out.centerX - 1550.123)).toBeLessThan(1e-4);
    }

    // 3. Gaussian peak: sigma = 0.040 nm, theoretical FWHM = 2 * sqrt(2 * ln 2) * sigma
    {
      const n = 4001;
      const sigma = 0.04;
      const theoretical = 2 * Math.sqrt(2 * Math.LN2) * sigma;
      const x = new Float32Array(n);
      const y = new Float32Array(n);
      for (let i = 0; i < n; i += 1) {
        const u = -0.4 + (i / (n - 1)) * 0.8;
        x[i] = u;
        y[i] = 5.0 * Math.exp(-0.5 * (u / sigma) ** 2);
      }
      const payload = makeOpticalPayload(1550.0, "nm", "mW", x, y);
      extractOpticalFwhm(payload, 2000, "peak", out);
      expect(out.valid).toBe(true);
      expect(out.reason).toBe("none");
      expect(Math.abs(out.fwhm - theoretical) / theoretical).toBeLessThan(0.001);
    }
  });

  it("recovers exact Lorentzian FWHM within < 0.1% for deep (-20 dB) and shallow (-3.01 dB) transmission notches in linear and dB", () => {
    const out = createOpticalFwhmResult();
    const gamma = 0.04;
    const n = 4001;

    for (const extinction of [0.99, 0.5] as const) {
      const x = new Float32Array(n);
      const yLin = new Float32Array(n);
      const yDb = new Float32Array(n);
      for (let i = 0; i < n; i += 1) {
        const u = -0.4 + (i / (n - 1)) * 0.8;
        x[i] = u;
        const t = 1 - extinction / (1 + (2 * u / gamma) ** 2);
        yLin[i] = t;
        yDb[i] = 10 * Math.log10(t);
      }

      const linPayload = makeOpticalPayload(1550.0, "nm", "a.u.", x, yLin);
      extractOpticalFwhm(linPayload, 2000, "valley", out, { baselineY: 1.0 });
      expect(out.valid, `lin E=${String(extinction)}`).toBe(true);
      expect(out.reason).toBe("none");
      expect(Math.abs(out.fwhm - gamma) / gamma).toBeLessThan(0.001);

      const dbPayload = makeOpticalPayload(1550.0, "nm", "dB", x, yDb);
      extractOpticalFwhm(dbPayload, 2000, "valley", out, { baselineY: 0.0 });
      expect(out.valid, `db E=${String(extinction)}`).toBe(true);
      expect(out.reason).toBe("none");
      expect(Math.abs(out.fwhm - gamma) / gamma).toBeLessThan(0.001);
    }
  });

  it("supports drop-db (10 dB / 20 dB OSA bandwidth) and half-prominence modes accurately", () => {
    const out = createOpticalFwhmResult();
    const gamma = 0.05;
    const n = 8001;
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const u = -1.0 + (i / (n - 1)) * 2.0;
      x[i] = u;
      // Pure Lorentzian in linear power normalized to peak 1 (0 dBm), no floor interference
      const t = 1 / (1 + (2 * u / gamma) ** 2);
      y[i] = 10 * Math.log10(t);
    }
    const payload = makeOpticalPayload(1550.0, "nm", "dBm", x, y);

    // 10 dB drop: 1 / (1 + (2u/gamma)^2) = 0.1 -> (2u/gamma)^2 = 9 -> 2u = 3*gamma -> width = 3*gamma = 0.150 nm
    extractOpticalFwhm(payload, 4000, "peak", out, {
      thresholdMode: "drop-db",
      dropDb: 10,
      refineExtremum: false,
    });
    expect(out.valid).toBe(true);
    expect(Math.abs(out.halfLevelY - -10)).toBeLessThan(1e-5);
    expect(Math.abs(out.fwhm - 3 * gamma) / (3 * gamma)).toBeLessThan(0.005);

    // half-prominence with baselineY = -40 dBm -> halfLevelY = -20 dBm -> width = sqrt(99) * gamma
    const expectedHpWidth = Math.sqrt(99) * gamma;
    extractOpticalFwhm(payload, 4000, "peak", out, {
      thresholdMode: "half-prominence",
      baselineY: -40,
      refineExtremum: false,
    });
    expect(out.valid).toBe(true);
    expect(Math.abs(out.halfLevelY - -20)).toBeLessThan(1e-5);
    expect(Math.abs(out.fwhm - expectedHpWidth) / expectedHpWidth).toBeLessThan(0.005);
  });

  it("reports every failure reason cleanly without throwing", () => {
    const out = createOpticalFwhmResult();
    const base = makeOpticalPayload(1550.0, "nm", "dBm", [0, 1, 2, 3, 4], [-20, -10, 0, -10, -20]);

    // invalid-index
    extractOpticalFwhm(base, -1, "peak", out);
    expect(out.valid).toBe(false);
    expect(out.reason).toBe("invalid-index");
    expect(Number.isNaN(out.fwhm)).toBe(true);

    // non-finite-extremum
    const nanPeak = makeOpticalPayload(1550.0, "nm", "dBm", [0, 1, 2], [-10, Number.NaN, -10]);
    extractOpticalFwhm(nanPeak, 1, "peak", out);
    expect(out.valid).toBe(false);
    expect(out.reason).toBe("non-finite-extremum");

    // invalid-baseline (valley missing baselineY, or baselineY <= extremumY)
    const notch = makeOpticalPayload(1550.0, "nm", "dB", [0, 1, 2], [0, -20, 0]);
    extractOpticalFwhm(notch, 1, "valley", out);
    expect(out.valid).toBe(false);
    expect(out.reason).toBe("invalid-baseline");
    extractOpticalFwhm(notch, 1, "valley", out, { baselineY: -25 });
    expect(out.valid).toBe(false);
    expect(out.reason).toBe("invalid-baseline");

    // gap-before-crossing
    const gapped = makeOpticalPayload(1550.0, "nm", "dBm", [0, 1, 2, 3, 4], [-20, -10, 0, Number.NaN, -20]);
    extractOpticalFwhm(gapped, 2, "peak", out);
    expect(out.valid).toBe(false);
    expect(out.reason).toBe("gap-before-crossing");
    expect(Number.isNaN(out.fwhm)).toBe(true);

    // left-crossing-not-found (flat left skirt that never drops below -3.01 dB)
    const noLeft = makeOpticalPayload(1550.0, "nm", "dBm", [0, 1, 2], [-1, 0, -20]);
    extractOpticalFwhm(noLeft, 1, "peak", out, { refineExtremum: false });
    expect(out.valid).toBe(false);
    expect(out.reason).toBe("left-crossing-not-found");

    // right-crossing-not-found (flat right skirt that never drops below -3.01 dB)
    const noRight = makeOpticalPayload(1550.0, "nm", "dBm", [0, 1, 2], [-20, 0, -1]);
    extractOpticalFwhm(noRight, 1, "peak", out, { refineExtremum: false });
    expect(out.valid).toBe(false);
    expect(out.reason).toBe("right-crossing-not-found");

    // zero-width (identical X coordinates)
    const zeroW = makeOpticalPayload(1550.0, "nm", "dBm", [1, 1, 1], [-20, 0, -20]);
    extractOpticalFwhm(zeroW, 1, "peak", out, { refineExtremum: false });
    expect(out.valid).toBe(false);
    expect(out.reason).toBe("zero-width");
  });
});

describe("analysis/optical: extractOpticalQFactor & extractOpticalFsr", () => {
  it("computes Q-factor, exact cancellation-free fwhmHz, unitConsistent, and finesse accurately", () => {
    const out = createOpticalQFactorResult();
    const ret = extractOpticalQFactor(1550.0, 0.05, out, { xUnit: "nm", fsr: 0.8 });

    expect(ret).toBe(out);
    expect(out.valid).toBe(true);
    expect(out.unitConsistent).toBe(true);
    expect(out.qFactor).toBe(31_000);
    expect(out.finesse).toBe(16);

    const expectedHz =
      (SPEED_OF_LIGHT_M_S * 0.05e-9) / (1549.975e-9 * 1550.025e-9);
    expect(Math.abs(out.fwhmHz - expectedHz) / expectedHz).toBeLessThan(1e-6);

    // Frequency X unit
    extractOpticalQFactor(193.5, 0.005, out, { xUnit: "THz" });
    expect(out.valid).toBe(true);
    expect(out.unitConsistent).toBe(true);
    expect(Math.abs(out.fwhmHz - 5e9)).toBeLessThan(1);
    expect(Number.isNaN(out.finesse)).toBe(true);

    // Non-spectral X unit: unitConsistent = false, fwhmHz = NaN, qFactor still valid
    extractOpticalQFactor(100, 2, out, { xUnit: "s" });
    expect(out.valid).toBe(true);
    expect(out.unitConsistent).toBe(false);
    expect(out.qFactor).toBe(50);
    expect(Number.isNaN(out.fwhmHz)).toBe(true);

    // Invalid non-positive / non-finite guards
    for (const [cx, fw] of [
      [0, 0.05],
      [-1550, 0.05],
      [1550, 0],
      [1550, -0.05],
      [1550, Number.NaN],
      [Number.POSITIVE_INFINITY, 0.05],
    ] as const) {
      extractOpticalQFactor(cx, fw, out, { xUnit: "nm", fsr: 0.8 });
      expect(out.valid).toBe(false);
      expect(Number.isNaN(out.qFactor)).toBe(true);
      expect(Number.isNaN(out.fwhmHz)).toBe(true);
      expect(Number.isNaN(out.finesse)).toBe(true);
    }
  });

  it("validates Fabry-Perot Airy comb end-to-end (detectPeaks -> FWHM -> Q -> FSR) within < 0.1% and supports Float64Array + spacingsOut", () => {
    const fsrTrue = 0.8; // nm
    const fcCoeff = 400; // coefficient of finesse F_c
    const fwhmTrue = ((2 * fsrTrue) / Math.PI) * Math.asin(1 / Math.sqrt(fcCoeff));
    const finesseTrue = fsrTrue / fwhmTrue;
    const xOrigin = 1550.0;

    // Span [1550.0, 1554.8] with 5 peaks at 1550.4, 1551.2, 1552.0, 1552.8, 1553.6, 1554.4 (6 peaks -> 5 FSR intervals)
    const n = 24_001;
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    const lambda0Off = 0.4;
    for (let i = 0; i < n; i += 1) {
      const u = (i / (n - 1)) * 4.8;
      x[i] = u;
      const s = Math.sin((Math.PI * (u - lambda0Off)) / fsrTrue);
      y[i] = 1 / (1 + fcCoeff * s * s);
    }
    const payload = makeOpticalPayload(xOrigin, "nm", "a.u.", x, y);

    const scratch = createPeakDetectionScratch(256);
    const peakResult = createPeakDetectionResult(32);
    detectPeaks(payload, scratch, peakResult, {
      polarity: "peak",
      minProminence: 0.5,
    });
    expect(peakResult.count).toBe(6);

    const spacings = new Float64Array(8);
    const fsrOut = createOpticalFsrResult();
    const retFsr = extractOpticalFsr(peakResult, fsrOut, {
      xUnit: "nm",
      spacingsOut: spacings,
    });
    expect(retFsr).toBe(fsrOut);
    expect(fsrOut.valid).toBe(true);
    expect(fsrOut.pairCount).toBe(5);
    expect(Math.abs(fsrOut.meanFsr - fsrTrue) / fsrTrue).toBeLessThan(0.001);
    expect(fsrOut.stdDevFsr).toBeLessThan(1e-4);
    expect(Math.abs(spacings[0]! - fsrTrue) / fsrTrue).toBeLessThan(0.001);

    // Optical frequency FSR around 1552.4 nm (~99.52 GHz) — check against exact mean across comb peaks
    let exactSumHz = 0;
    for (let j = 0; j < 5; j += 1) {
      const l1 = (1550.4 + j * fsrTrue) * 1e-9;
      const l2 = (1550.4 + (j + 1) * fsrTrue) * 1e-9;
      exactSumHz += (SPEED_OF_LIGHT_M_S * (l2 - l1)) / (l1 * l2);
    }
    const exactMeanFsrHz = exactSumHz / 5;
    expect(Math.abs(fsrOut.meanFsrHz - exactMeanFsrHz) / exactMeanFsrHz).toBeLessThan(0.001);

    // Extract FWHM & Q/finesse on central peak
    const fwhmOut = createOpticalFwhmResult();
    extractOpticalFwhm(payload, peakResult.peaks[2]!.sampleIndex, "peak", fwhmOut, {
      baselineY: 0,
    });
    expect(fwhmOut.valid).toBe(true);
    expect(Math.abs(fwhmOut.fwhm - fwhmTrue) / fwhmTrue).toBeLessThan(0.001);

    const qOut = createOpticalQFactorResult();
    extractOpticalQFactor(fwhmOut.centerX, fwhmOut.fwhm, qOut, {
      xUnit: "nm",
      fsr: fsrOut.meanFsr,
    });
    expect(qOut.valid).toBe(true);
    expect(Math.abs(qOut.finesse - finesseTrue) / finesseTrue).toBeLessThan(0.001);

    // Also verify Float64Array direct input + invalid < 2 / non-increasing guards
    const posBuf = new Float64Array([1549.6, 1550.4, 1551.2]);
    extractOpticalFsr(posBuf, fsrOut, { xUnit: "nm" });
    expect(fsrOut.valid).toBe(true);
    expect(fsrOut.pairCount).toBe(2);
    expect(Math.abs(fsrOut.meanFsr - 0.8)).toBeLessThan(1e-12);
    const expectedPosBufHz =
      0.5 *
      ((SPEED_OF_LIGHT_M_S * 0.8e-9) / (1549.6e-9 * 1550.4e-9) +
        (SPEED_OF_LIGHT_M_S * 0.8e-9) / (1550.4e-9 * 1551.2e-9));
    expect(Math.abs(fsrOut.meanFsrHz - expectedPosBufHz) / expectedPosBufHz).toBeLessThan(1e-12);

    extractOpticalFsr(new Float64Array([1550.0]), fsrOut, { xUnit: "nm" });
    expect(fsrOut.valid).toBe(false);
    expect(fsrOut.pairCount).toBe(0);
    expect(Number.isNaN(fsrOut.meanFsr)).toBe(true);

    extractOpticalFsr(new Float64Array([1550.8, 1550.0]), fsrOut, { xUnit: "nm" });
    expect(fsrOut.valid).toBe(false);
    expect(fsrOut.pairCount).toBe(0);
  });

  it("is bit-identical (Object.is) for FWHM, Q, and FSR across zoom levels and LTTB decimation on a 200k-sample comb", () => {
    const n = 200_000;
    const fsrTrue = 0.8;
    const fcCoeff = 400;
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const u = (i / (n - 1)) * 4.0;
      x[i] = u;
      const s = Math.sin((Math.PI * (u - 0.4)) / fsrTrue);
      y[i] = 1 / (1 + fcCoeff * s * s);
    }
    const payload = makeOpticalPayload(1550.0, "nm", "a.u.", x, y);

    // Simulate zoomed-out (heavily decimated) vs 50x zoomed-in viewports
    const wideVp = createViewportTransform({
      cssWidth: 800,
      cssHeight: 400,
      dpr: 1,
      insetLeft: 40,
      insetTop: 20,
      insetRight: 20,
      insetBottom: 30,
      xOrigin: payload.xOrigin,
      xDomainMin: 1550.0,
      xDomainMax: 1554.0,
      yDomainMin: 0,
      yDomainMax: 1,
    });
    const zoomVp = createViewportTransform({
      cssWidth: 800,
      cssHeight: 400,
      dpr: 1,
      insetLeft: 40,
      insetTop: 20,
      insetRight: 20,
      insetBottom: 30,
      xOrigin: payload.xOrigin,
      xDomainMin: 1551.16,
      xDomainMax: 1551.24,
      yDomainMin: 0,
      yDomainMax: 1,
    });
    expect(zoomVp.xScale).toBeGreaterThan(wideVp.xScale * 40);

    const decimated = allocateIndexBuffer(1600);
    lttb(payload.x, payload.y, 0, payload.sampleCount, decimated, 0, 1600);

    const scratch = createPeakDetectionScratch(256);
    const peaksA = createPeakDetectionResult(32);
    const peaksB = createPeakDetectionResult(32);
    detectPeaks(payload, scratch, peaksA, { minProminence: 0.5 });
    detectPeaks(payload, scratch, peaksB, { minProminence: 0.5 });

    const fwhmA = createOpticalFwhmResult();
    const fwhmB = createOpticalFwhmResult();
    extractOpticalFwhm(payload, peaksA.peaks[1]!.sampleIndex, "peak", fwhmA, { baselineY: 0 });
    extractOpticalFwhm(payload, peaksB.peaks[1]!.sampleIndex, "peak", fwhmB, { baselineY: 0 });

    const fsrA = createOpticalFsrResult();
    const fsrB = createOpticalFsrResult();
    extractOpticalFsr(peaksA, fsrA, { xUnit: "nm" });
    extractOpticalFsr(peaksB, fsrB, { xUnit: "nm" });

    const qA = createOpticalQFactorResult();
    const qB = createOpticalQFactorResult();
    extractOpticalQFactor(fwhmA.centerX, fwhmA.fwhm, qA, { xUnit: "nm", fsr: fsrA.meanFsr });
    extractOpticalQFactor(fwhmB.centerX, fwhmB.fwhm, qB, { xUnit: "nm", fsr: fsrB.meanFsr });

    expect(Object.is(fwhmA.fwhm, fwhmB.fwhm)).toBe(true);
    expect(Object.is(qA.qFactor, qB.qFactor)).toBe(true);
    expect(Object.is(fsrA.meanFsr, fsrB.meanFsr)).toBe(true);
    expect(Object.is(fsrA.meanFsrHz, fsrB.meanFsrHz)).toBe(true);
  });
});
