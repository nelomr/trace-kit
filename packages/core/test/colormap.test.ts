import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  COLOR_SCALE_LUT_BYTES,
  COLOR_SCALE_LUT_ENTRIES,
  COLOR_SCALE_NORM_CATEGORICAL,
  COLOR_SCALE_NORM_LINEAR,
  COLOR_SCALE_NORM_LOG,
  COLOR_SCALE_NORM_SYMMETRIC,
  COLOR_SCALE_OVERFLOW_CLAMP,
  COLOR_SCALE_OVERFLOW_CLIP,
  COLOR_SCALE_PRESET_IDS,
  COLOR_SCALE_STATUS_EXCLUDED,
  COLOR_SCALE_STATUS_NAN,
  COLOR_SCALE_STATUS_OVERFLOW,
  COLOR_SCALE_STATUS_UNDERFLOW,
  COLOR_SCALE_STATUS_VALID,
  DEFAULT_EXCLUDED_RGBA,
  DEFAULT_NAN_RGBA,
  DEFAULT_OVERFLOW_RGBA,
  DEFAULT_UNDERFLOW_RGBA,
  createColorScaleLut,
  createColorScaleSampleResult,
  fillCategoricalBinLut,
  fillColorScaleLut,
  getColorScalePresetStops,
  isColorScalePresetId,
  normalizeColorScaleValue,
  prepareColorScaleDomain,
  sampleColorScaleLutRgba,
  type CategoricalBinColor,
  type ColorScalePresetId,
  type ColorScaleStop,
  type RgbaTuple,
} from "../src/colormap/index.js";

const coreRoot = path.resolve(fileURLToPath(import.meta.url), "../..");

describe("color-scale presets and constants", () => {
  it("exposes all 8 canonical scientific presets and frozen sentinel RGBA tuples", () => {
    expect(COLOR_SCALE_LUT_ENTRIES).toBe(256);
    expect(COLOR_SCALE_LUT_BYTES).toBe(1024);
    expect(COLOR_SCALE_PRESET_IDS).toEqual([
      "viridis",
      "plasma",
      "inferno",
      "magma",
      "cividis",
      "turbo",
      "rdbu",
      "coolwarm",
    ]);
    expect(Object.isFrozen(COLOR_SCALE_PRESET_IDS)).toBe(true);

    for (const tuple of [
      DEFAULT_NAN_RGBA,
      DEFAULT_EXCLUDED_RGBA,
      DEFAULT_UNDERFLOW_RGBA,
      DEFAULT_OVERFLOW_RGBA,
    ]) {
      expect(Object.isFrozen(tuple)).toBe(true);
      expect(tuple).toHaveLength(4);
      for (const channel of tuple) {
        expect(Number.isInteger(channel)).toBe(true);
        expect(channel).toBeGreaterThanOrEqual(0);
        expect(channel).toBeLessThanOrEqual(255);
      }
    }
  });

  it("narrows strictly to the 8 built-in preset IDs and rejects unknown identifiers", () => {
    for (const id of COLOR_SCALE_PRESET_IDS) {
      expect(isColorScalePresetId(id)).toBe(true);
    }
    for (const bad of ["jet", "rainbow", "", "VIRIDIS", "Viridis", "turbo "]) {
      expect(isColorScalePresetId(bad)).toBe(false);
    }
  });

  it("provides deterministic strictly ascending [0, 1] stops with valid [0, 255] channels for every preset", () => {
    for (const id of COLOR_SCALE_PRESET_IDS) {
      const stops = getColorScalePresetStops(id);
      expect(stops.length).toBeGreaterThanOrEqual(2);
      expect(Object.isFrozen(stops)).toBe(true);
      expect(stops[0]!.t).toBe(0);
      expect(stops[stops.length - 1]!.t).toBe(1);

      for (let i = 0; i < stops.length; i += 1) {
        const stop = stops[i]!;
        expect(Number.isFinite(stop.t)).toBe(true);
        if (i > 0) {
          expect(stop.t).toBeGreaterThan(stops[i - 1]!.t);
        }
        expect(stop.rgba).toHaveLength(4);
        for (const ch of stop.rgba) {
          expect(Number.isInteger(ch)).toBe(true);
          expect(ch).toBeGreaterThanOrEqual(0);
          expect(ch).toBeLessThanOrEqual(255);
        }
      }
    }
  });

  it("contains zero top-level new TypedArray allocations in src/colormap/presets.ts", () => {
    const source = readFileSync(path.join(coreRoot, "src/colormap/presets.ts"), "utf8");
    expect(source).not.toMatch(/new\s+(Uint8|Uint16|Uint32|Int8|Int16|Int32|Float32|Float64)Array/);
  });
});

describe("continuous and categorical LUT builders", () => {
  it("fills viridis endpoints within +/-1 LSB and reverses cleanly across all 256 entries", () => {
    const out = createColorScaleLut();
    const outReversed = createColorScaleLut();

    expect(out).toBeInstanceOf(Uint8Array);
    expect(out.byteLength).toBe(COLOR_SCALE_LUT_BYTES);

    const returned = fillColorScaleLut({ preset: "viridis" }, out);
    expect(returned).toBe(out);

    // Index 0: viridis dark purple [68, 1, 84, 255]
    expect(Math.abs(out[0]! - 68)).toBeLessThanOrEqual(1);
    expect(Math.abs(out[1]! - 1)).toBeLessThanOrEqual(1);
    expect(Math.abs(out[2]! - 84)).toBeLessThanOrEqual(1);
    expect(out[3]).toBe(255);

    // Index 255: viridis yellow [253, 231, 37, 255]
    const last = 255 * 4;
    expect(Math.abs(out[last]! - 253)).toBeLessThanOrEqual(1);
    expect(Math.abs(out[last + 1]! - 231)).toBeLessThanOrEqual(1);
    expect(Math.abs(out[last + 2]! - 37)).toBeLessThanOrEqual(1);
    expect(out[last + 3]).toBe(255);

    // String preset shorthand produces identical bytes
    const shorthand = createColorScaleLut();
    fillColorScaleLut("viridis", shorthand);
    expect(shorthand).toEqual(out);

    // Exact reverse symmetry
    fillColorScaleLut({ preset: "viridis", reverse: true }, outReversed);
    for (let i = 0; i < COLOR_SCALE_LUT_ENTRIES; i += 1) {
      const fwd = i * 4;
      const rev = (255 - i) * 4;
      expect(outReversed[fwd]).toBe(out[rev]);
      expect(outReversed[fwd + 1]).toBe(out[rev + 1]);
      expect(outReversed[fwd + 2]).toBe(out[rev + 2]);
      expect(outReversed[fwd + 3]).toBe(out[rev + 3]);
    }
  });

  it("interpolates custom stops linearly and fills categorical bin LUTs with exact fallback", () => {
    const customStops: readonly ColorScaleStop[] = [
      { t: 0, rgba: [0, 0, 0, 255] },
      { t: 1, rgba: [255, 255, 255, 255] },
    ];
    const lut = createColorScaleLut();
    fillColorScaleLut({ stops: customStops }, lut);
    for (let i = 0; i < 256; i += 1) {
      const base = i * 4;
      expect(lut[base]).toBe(i);
      expect(lut[base + 1]).toBe(i);
      expect(lut[base + 2]).toBe(i);
      expect(lut[base + 3]).toBe(255);
    }

    const catEntries: readonly CategoricalBinColor[] = [
      { bin: 1, rgba: [0, 200, 80, 255] },
      { bin: 7, rgba: [220, 40, 40, 255] },
    ];
    const fallback: RgbaTuple = [120, 120, 120, 255];
    const catLut = createColorScaleLut();
    const ret = fillCategoricalBinLut(catEntries, fallback, catLut);
    expect(ret).toBe(catLut);

    // Bin 1: green
    expect([catLut[4], catLut[5], catLut[6], catLut[7]]).toEqual([0, 200, 80, 255]);
    // Bin 7: red
    expect([catLut[28], catLut[29], catLut[30], catLut[31]]).toEqual([220, 40, 40, 255]);
    // Unmapped bin 2: fallback
    expect([catLut[8], catLut[9], catLut[10], catLut[11]]).toEqual([120, 120, 120, 255]);
    // Unmapped bin 255: fallback
    expect([catLut[1020], catLut[1021], catLut[1022], catLut[1023]]).toEqual([120, 120, 120, 255]);
  });

  it("throws RangeError on undersized buffers, invalid stops, or out-of-range categorical bins", () => {
    const undersized = new Uint8Array(512);
    expect(() => fillColorScaleLut({ preset: "viridis" }, undersized)).toThrow(RangeError);
    expect(() => fillCategoricalBinLut([], DEFAULT_NAN_RGBA, undersized)).toThrow(RangeError);

    const validOut = createColorScaleLut();
    // Fewer than 2 stops
    expect(() =>
      fillColorScaleLut({ stops: [{ t: 0, rgba: [0, 0, 0, 255] }] }, validOut),
    ).toThrow(RangeError);
    // Non-monotonic stops
    expect(() =>
      fillColorScaleLut(
        {
          stops: [
            { t: 0, rgba: [0, 0, 0, 255] },
            { t: 0.7, rgba: [128, 128, 128, 255] },
            { t: 0.5, rgba: [255, 255, 255, 255] },
          ],
        },
        validOut,
      ),
    ).toThrow(RangeError);
    // Out-of-range stop t
    expect(() =>
      fillColorScaleLut(
        {
          stops: [
            { t: -0.1, rgba: [0, 0, 0, 255] },
            { t: 1, rgba: [255, 255, 255, 255] },
          ],
        },
        validOut,
      ),
    ).toThrow(RangeError);
    // Out-of-range categorical bins
    expect(() =>
      fillCategoricalBinLut([{ bin: -1, rgba: [1, 2, 3, 255] }], DEFAULT_NAN_RGBA, validOut),
    ).toThrow(RangeError);
    expect(() =>
      fillCategoricalBinLut([{ bin: 256, rgba: [1, 2, 3, 255] }], DEFAULT_NAN_RGBA, validOut),
    ).toThrow(RangeError);
    expect(() =>
      fillCategoricalBinLut([{ bin: 1.5, rgba: [1, 2, 3, 255] }], DEFAULT_NAN_RGBA, validOut),
    ).toThrow(RangeError);
  });

  it("property: every preset fills valid bytes and reverses identically", () => {
    const out = createColorScaleLut();
    const rev = createColorScaleLut();
    fc.assert(
      fc.property(
        fc.constantFrom<ColorScalePresetId>(...COLOR_SCALE_PRESET_IDS),
        (preset) => {
          fillColorScaleLut({ preset }, out);
          fillColorScaleLut({ preset, reverse: true }, rev);
          for (let i = 0; i < 256; i += 1) {
            for (let c = 0; c < 4; c += 1) {
              expect(rev[i * 4 + c]).toBe(out[(255 - i) * 4 + c]);
            }
          }
        },
      ),
    );
  });
});

describe("normalization and sentinel sampling", () => {
  it("normalizes linear, log, symmetric, and categorical modes with clamp and clip policies", () => {
    const sample = createColorScaleSampleResult();

    // Linear [10, 20] CLAMP
    const linClamp = prepareColorScaleDomain({
      mode: COLOR_SCALE_NORM_LINEAR,
      min: 10,
      max: 20,
      overflow: COLOR_SCALE_OVERFLOW_CLAMP,
    });
    expect(normalizeColorScaleValue(15, linClamp, sample)).toBe(sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_VALID);
    expect(sample.t).toBeCloseTo(0.5, 12);
    expect(sample.lutIndex).toBe(128);

    normalizeColorScaleValue(5, linClamp, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_VALID);
    expect(sample.lutIndex).toBe(0);

    normalizeColorScaleValue(25, linClamp, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_VALID);
    expect(sample.lutIndex).toBe(255);

    normalizeColorScaleValue(Number.NaN, linClamp, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_NAN);
    expect(sample.lutIndex).toBe(-1);

    // Linear [10, 20] CLIP
    const linClip = prepareColorScaleDomain({
      mode: COLOR_SCALE_NORM_LINEAR,
      min: 10,
      max: 20,
      overflow: COLOR_SCALE_OVERFLOW_CLIP,
    });
    normalizeColorScaleValue(9.9, linClip, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_UNDERFLOW);
    expect(sample.lutIndex).toBe(-1);
    normalizeColorScaleValue(20.1, linClip, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_OVERFLOW);
    expect(sample.lutIndex).toBe(-1);

    // Log [1, 1000]
    const logClip = prepareColorScaleDomain({
      mode: COLOR_SCALE_NORM_LOG,
      min: 1,
      max: 1000,
      overflow: COLOR_SCALE_OVERFLOW_CLIP,
    });
    normalizeColorScaleValue(10, logClip, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_VALID);
    expect(sample.t).toBeCloseTo(1 / 3, 12);
    expect(sample.lutIndex).toBe(85);

    normalizeColorScaleValue(0, logClip, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_NAN);
    normalizeColorScaleValue(-1, logClip, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_NAN);
    normalizeColorScaleValue(0.5, logClip, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_UNDERFLOW);
    normalizeColorScaleValue(2000, logClip, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_OVERFLOW);

    // Symmetric { center: 0, halfSpan: 5 }
    const symClip = prepareColorScaleDomain({
      mode: COLOR_SCALE_NORM_SYMMETRIC,
      center: 0,
      halfSpan: 5,
      overflow: COLOR_SCALE_OVERFLOW_CLIP,
    });
    normalizeColorScaleValue(0, symClip, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_VALID);
    expect(sample.t).toBe(0.5);
    normalizeColorScaleValue(5, symClip, sample);
    expect(sample.t).toBe(1);
    expect(sample.lutIndex).toBe(255);
    normalizeColorScaleValue(-5, symClip, sample);
    expect(sample.t).toBe(0);
    expect(sample.lutIndex).toBe(0);
    normalizeColorScaleValue(-6, symClip, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_UNDERFLOW);
    normalizeColorScaleValue(6, symClip, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_OVERFLOW);

    // Categorical 0..255
    const catDomain = prepareColorScaleDomain({ mode: COLOR_SCALE_NORM_CATEGORICAL });
    normalizeColorScaleValue(7, catDomain, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_VALID);
    expect(sample.lutIndex).toBe(7);
    normalizeColorScaleValue(-1, catDomain, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_NAN);
    normalizeColorScaleValue(256, catDomain, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_NAN);
    normalizeColorScaleValue(2.5, catDomain, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_NAN);
  });

  it("guards degenerate zero-span domains without producing NaN or Infinity", () => {
    const sample = createColorScaleSampleResult();
    const zeroLin = prepareColorScaleDomain({
      mode: COLOR_SCALE_NORM_LINEAR,
      min: 42,
      max: 42,
    });
    normalizeColorScaleValue(42, zeroLin, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_VALID);
    expect(sample.t).toBe(0.5);
    expect(sample.lutIndex).toBe(128);

    const zeroLog = prepareColorScaleDomain({
      mode: COLOR_SCALE_NORM_LOG,
      min: 10,
      max: 10,
    });
    normalizeColorScaleValue(10, zeroLog, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_VALID);
    expect(sample.t).toBe(0.5);

    const zeroSym = prepareColorScaleDomain({
      mode: COLOR_SCALE_NORM_SYMMETRIC,
      center: 3,
      halfSpan: 0,
    });
    normalizeColorScaleValue(3, zeroSym, sample);
    expect(sample.status).toBe(COLOR_SCALE_STATUS_VALID);
    expect(sample.t).toBe(0.5);
  });

  it("sampleColorScaleLutRgba resolves all 5 statuses cleanly without touching LUT bytes for sentinels", () => {
    const lut = createColorScaleLut();
    fillColorScaleLut("viridis", lut);
    const nanRgba: RgbaTuple = [11, 12, 13, 255];
    const excludedRgba: RgbaTuple = [21, 22, 23, 180];
    const underflowRgba: RgbaTuple = [31, 32, 33, 255];
    const overflowRgba: RgbaTuple = [41, 42, 43, 255];
    const out = new Uint8Array(4);
    const sample = createColorScaleSampleResult();

    sample.status = COLOR_SCALE_STATUS_VALID;
    sample.lutIndex = 0;
    sample.t = 0;
    sampleColorScaleLutRgba(lut, sample, nanRgba, excludedRgba, underflowRgba, overflowRgba, out);
    expect(Array.from(out)).toEqual([lut[0], lut[1], lut[2], lut[3]]);

    sample.status = COLOR_SCALE_STATUS_NAN;
    sample.lutIndex = -1;
    sampleColorScaleLutRgba(lut, sample, nanRgba, excludedRgba, underflowRgba, overflowRgba, out);
    expect(Array.from(out)).toEqual([11, 12, 13, 255]);

    sample.status = COLOR_SCALE_STATUS_EXCLUDED;
    sampleColorScaleLutRgba(lut, sample, nanRgba, excludedRgba, underflowRgba, overflowRgba, out);
    expect(Array.from(out)).toEqual([21, 22, 23, 180]);

    sample.status = COLOR_SCALE_STATUS_UNDERFLOW;
    sampleColorScaleLutRgba(lut, sample, nanRgba, excludedRgba, underflowRgba, overflowRgba, out);
    expect(Array.from(out)).toEqual([31, 32, 33, 255]);

    sample.status = COLOR_SCALE_STATUS_OVERFLOW;
    sampleColorScaleLutRgba(lut, sample, nanRgba, excludedRgba, underflowRgba, overflowRgba, out);
    expect(Array.from(out)).toEqual([41, 42, 43, 255]);
  });

  it("property: linear clamp always maps finite values to VALID lutIndex in [0, 255]", () => {
    const sample = createColorScaleSampleResult();
    fc.assert(
      fc.property(
        fc.double({ min: -1e6, max: 1e6, noNaN: true }),
        fc.double({ min: -1e6, max: 1e6, noNaN: true }),
        fc.double({ min: -1e6, max: 1e6, noNaN: true }),
        (a, b, value) => {
          const min = Math.min(a, b);
          const max = Math.max(a, b);
          const domain = prepareColorScaleDomain({
            mode: COLOR_SCALE_NORM_LINEAR,
            min,
            max,
            overflow: COLOR_SCALE_OVERFLOW_CLAMP,
          });
          normalizeColorScaleValue(value, domain, sample);
          expect(sample.status).toBe(COLOR_SCALE_STATUS_VALID);
          expect(sample.t).toBeGreaterThanOrEqual(0);
          expect(sample.t).toBeLessThanOrEqual(1);
          expect(sample.lutIndex).toBeGreaterThanOrEqual(0);
          expect(sample.lutIndex).toBeLessThanOrEqual(255);
        },
      ),
    );
  });
});
