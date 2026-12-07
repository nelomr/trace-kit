import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { commitPayloadRevision, projectA11yTable } from "@nmdevs/trace-kit-core";
import { describe, expect, it } from "vitest";
import {
  C_NM_THZ,
  ITU_G694_1_C_BAND_100GHZ,
  LOG_SIGNAL_Y_AXES,
  LOG_Y_AXES,
  buildDwdmCollection,
  computeWindowOpticalMetrics,
  createSignalPool,
  mwToDbm,
  populateFbgScenario,
  populateLiveGridX,
  populateLogPowerScenario,
  stepLiveSpectrum,
} from "../src/signals.ts";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const SIGNALS_SOURCE_PATH = path.resolve(TEST_DIR, "../src/signals.ts");

describe("OSA-1550 optical physics, a11y projection, and Vue-free guard", () => {
  it("contains zero vue or markRaw imports in src/signals.ts", () => {
    const source = readFileSync(SIGNALS_SOURCE_PATH, "utf8");
    expect(source).not.toMatch(/from\s+["']vue["']/);
    expect(source).not.toMatch(/\bmarkRaw\b/);
  });

  it("computes the exact ITU-T G.694.1 100 GHz C-band grid anchored at 193.10 THz", () => {
    expect(ITU_G694_1_C_BAND_100GHZ).toHaveLength(40);
    const ch21 = ITU_G694_1_C_BAND_100GHZ[0]!;
    const ch31 = ITU_G694_1_C_BAND_100GHZ.find((c) => c.channel === 31)!;
    const ch60 = ITU_G694_1_C_BAND_100GHZ[39]!;

    expect(ch21.channel).toBe(21);
    expect(ch21.freqThz).toBe(192.1);
    expect(ch21.lambdaNm).toBeCloseTo(C_NM_THZ / 192.1, 6);

    // Official ITU anchor: Ch 31 = 193.10 THz -> 1552.5244 nm
    expect(ch31.freqThz).toBe(193.1);
    expect(ch31.lambdaNm).toBeCloseTo(1552.5244, 4);

    expect(ch60.channel).toBe(60);
    expect(ch60.freqThz).toBe(196.0);
    expect(ch60.lambdaNm).toBeCloseTo(1529.5534, 4);

    // Non-uniform wavelength spacing (Δλ = λ²/c * Δf increases with λ)
    const spacingLowLambda =
      ITU_G694_1_C_BAND_100GHZ[38]!.lambdaNm - ITU_G694_1_C_BAND_100GHZ[39]!.lambdaNm;
    const spacingHighLambda =
      ITU_G694_1_C_BAND_100GHZ[0]!.lambdaNm - ITU_G694_1_C_BAND_100GHZ[1]!.lambdaNm;
    expect(spacingHighLambda).toBeGreaterThan(spacingLowLambda + 0.025);
  });

  it("models a 4.0 pm π-FBG notch at 1550.000100 nm with f64 xOrigin and dBm ↔ mW consistency", () => {
    const pool = createSignalPool();
    populateFbgScenario(pool.fbgDbm, 120_000, "dbm");
    populateFbgScenario(pool.fbgMw, 120_000, "mw-log");

    expect(pool.fbgDbm.xOrigin).toBeCloseTo(1549.74, 6);
    expect(pool.fbgDbm.yUnit).toBe("dBm");
    expect(pool.fbgMw.yUnit).toBe("mW");

    const notchWindowDbm = computeWindowOpticalMetrics(pool.fbgDbm, 1549.984, 1550.016, false);
    const notchWindowMw = computeWindowOpticalMetrics(pool.fbgMw, 1549.984, 1550.016, true);

    expect(notchWindowDbm.peakY).toBeGreaterThan(-3.0);
    expect(notchWindowDbm.peakY).toBeLessThan(-1.0);
    expect(notchWindowDbm.dynamicRangeDb).toBeGreaterThan(25);
    expect(mwToDbm(notchWindowMw.peakY)).toBeCloseTo(notchWindowDbm.peakY, 2);

    // Locate the exact notch minimum inside [1549.99, 1550.01] nm and confirm 4.0 pm resolution
    let minIdx = -1;
    let minVal = Number.POSITIVE_INFINITY;
    for (let i = 0; i < pool.fbgDbm.sampleCount; i += 1) {
      const lambda = pool.fbgDbm.xOrigin + pool.fbgDbm.x[i]!;
      if (lambda < 1549.99 || lambda > 1550.01) continue;
      const yv = pool.fbgDbm.y[i]!;
      if (yv < minVal) {
        minVal = yv;
        minIdx = i;
      }
    }
    expect(minIdx).toBeGreaterThan(0);
    const notchCenterNm = pool.fbgDbm.xOrigin + pool.fbgDbm.x[minIdx]!;
    expect(Math.abs(notchCenterNm - 1550.0001)).toBeLessThan(0.0002);
    expect(minVal).toBeLessThan(-30);

    let nonFiniteCount = 0;
    let nonPositiveCount = 0;
    for (let i = 0; i < pool.fbgDbm.sampleCount; i += 1) {
      if (!Number.isFinite(pool.fbgDbm.y[i]!)) nonFiniteCount += 1;
      if (!(pool.fbgMw.y[i]! > 0)) nonPositiveCount += 1;
    }
    expect(nonFiniteCount).toBe(0);
    expect(nonPositiveCount).toBe(0);
  });

  it("models DWDM ITU Ch 34 (−10 dB fault) and Ch 48 (+12 GHz drift) across a 2-trace TraceCollection", () => {
    const pool = createSignalPool();
    const colDbm = buildDwdmCollection(pool, 72_000, "dark", "dbm");
    const colMw = buildDwdmCollection(pool, 72_000, "dark", "mw-log");

    expect(colDbm.entries).toHaveLength(2);
    expect(colMw.entries).toHaveLength(2);

    const ch34Lambda = C_NM_THZ / 193.4;
    const refCh34 = computeWindowOpticalMetrics(
      pool.dwdmRefDbm,
      ch34Lambda - 0.05,
      ch34Lambda + 0.05,
      false,
    );
    const actCh34 = computeWindowOpticalMetrics(
      pool.dwdmActiveDbm,
      ch34Lambda - 0.05,
      ch34Lambda + 0.05,
      false,
    );
    expect(refCh34.peakY - actCh34.peakY).toBeGreaterThan(8.5);
    expect(refCh34.peakY - actCh34.peakY).toBeLessThan(12.5);

    const ch48Lambda = C_NM_THZ / 194.8;
    const refCh48 = computeWindowOpticalMetrics(
      pool.dwdmRefDbm,
      ch48Lambda - 0.25,
      ch48Lambda + 0.25,
      false,
    );
    const actCh48 = computeWindowOpticalMetrics(
      pool.dwdmActiveDbm,
      ch48Lambda - 0.25,
      ch48Lambda + 0.25,
      false,
    );
    expect(refCh48.peakXNm - actCh48.peakXNm).toBeGreaterThan(0.07);
    expect(refCh48.peakXNm - actCh48.peakXNm).toBeLessThan(0.12);
  });

  it("streams Live 60 Hz in place with zero ArrayBuffer reallocation and monotonic revisions", () => {
    const pool = createSignalPool();
    const initialXBuf = pool.liveDbm.x.buffer;
    const initialYBuf = pool.liveDbm.y.buffer;
    populateLiveGridX(pool.liveDbm, 64_000);

    stepLiveSpectrum(pool.liveDbm, 64_000, 0.1, 1, "dbm");
    const rev1 = pool.liveDbm.revision;
    stepLiveSpectrum(pool.liveDbm, 64_000, 0.2, 2, "dbm");
    const rev2 = pool.liveDbm.revision;

    expect(rev2).toBeGreaterThan(rev1);
    expect(pool.liveDbm.x.buffer).toBe(initialXBuf);
    expect(pool.liveDbm.y.buffer).toBe(initialYBuf);

    const metrics = computeWindowOpticalMetrics(pool.liveDbm, 1549.8, 1554.2, false);
    expect(metrics.visibleSamples).toBe(64_000);
    expect(metrics.dynamicRangeDb).toBeGreaterThan(40);
  });

  it("keeps Log-Y (mW) strictly positive in 0.001–100 mW consistent with 10 * log10(mW) === dBm", () => {
    const pool = createSignalPool();
    populateLogPowerScenario(pool.logMw, 48_000, "mw-log");
    populateLogPowerScenario(pool.logDbm, 48_000, "dbm");

    const mwMetrics = computeWindowOpticalMetrics(pool.logMw, 1549.6, 1570.4, true);
    const dbmMetrics = computeWindowOpticalMetrics(pool.logDbm, 1549.6, 1570.4, false);

    expect(mwMetrics.minY).toBeGreaterThanOrEqual(0.001);
    expect(mwMetrics.peakY).toBeLessThanOrEqual(100);
    expect(10 * Math.log10(mwMetrics.peakY)).toBeCloseTo(dbmMetrics.peakY, 2);
    expect(10 * Math.log10(mwMetrics.minY)).toBeCloseTo(dbmMetrics.minY, 2);

    // Sample-by-sample equivalence across strided indices
    for (let i = 0; i < pool.logMw.sampleCount; i += 250) {
      const mw = pool.logMw.y[i]!;
      const dbm = pool.logDbm.y[i]!;
      expect(mw).toBeGreaterThan(0);
      expect(10 * Math.log10(mw)).toBeCloseTo(dbm, 3);
    }

    for (const axes of [LOG_Y_AXES, LOG_SIGNAL_Y_AXES]) {
      const axis = axes[0]!;
      for (
        let exp = Math.ceil(Math.log10(axis.domainMin));
        exp <= Math.floor(Math.log10(axis.domainMax));
        exp += 1
      ) {
        const tick = Math.pow(10, exp);
        expect(Math.round(tick * 1000) / 1000).toBeGreaterThan(0);
      }
    }
  });

  it("preserves the 4.0 pm π-FBG notch in projectA11yTable over 120k samples and retains extrema across partial NaN gaps", () => {
    const pool = createSignalPool();
    populateFbgScenario(pool.fbgDbm, 120_000, "dbm");

    const notchProjection = projectA11yTable(
      pool.fbgDbm,
      { xMin: 1549.984, xMax: 1550.016 },
      { maxRows: 32, xLabel: "Wavelength", yLabel: "Power" },
    );

    expect(notchProjection.rows.length).toBeLessThanOrEqual(32);
    expect(notchProjection.rows.length).toBeGreaterThan(0);

    const notchRow = notchProjection.rows.find(
      (row) => !row.isGap && row.y !== null && row.y < -30 && Math.abs(row.x - 1550.0001) < 0.002,
    );
    expect(notchRow).toBeDefined();

    // Inject 5 NaN gap samples inside a single bucket and confirm partial-gap preservation
    const gapStart = 60_200;
    for (let i = gapStart; i < gapStart + 5; i += 1) {
      pool.fbgDbm.y[i] = Number.NaN;
    }
    commitPayloadRevision(pool.fbgDbm, 120_000);

    const partialGapProjection = projectA11yTable(
      pool.fbgDbm,
      { xMin: 1549.74, xMax: 1550.26 },
      { maxRows: 32, xLabel: "Wavelength", yLabel: "Power" },
    );

    const partialGapRow = partialGapProjection.rows.find(
      (row) => !row.isGap && row.hasGap && row.gapCount === 5,
    );
    expect(partialGapRow).toBeDefined();
    expect(partialGapRow?.y).not.toBeNull();
    expect(partialGapRow?.note).toContain("5");
  });
});
