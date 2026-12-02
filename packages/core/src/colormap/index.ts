export type {
  RgbaTuple,
  ColorScalePresetId,
  ColorScaleStop,
} from "./presets.js";
export {
  COLOR_SCALE_PRESET_IDS,
  isColorScalePresetId,
  getColorScalePresetStops,
} from "./presets.js";

export type {
  ColorScaleNormMode,
  ColorScaleOverflowMode,
  ColorScaleSampleStatus,
  ColorScaleDomainConfig,
  ColorScalePreparedDomain,
  ColorScaleSampleResult,
} from "./normalize.js";
export {
  COLOR_SCALE_NORM_LINEAR,
  COLOR_SCALE_NORM_LOG,
  COLOR_SCALE_NORM_SYMMETRIC,
  COLOR_SCALE_NORM_CATEGORICAL,
  COLOR_SCALE_OVERFLOW_CLAMP,
  COLOR_SCALE_OVERFLOW_CLIP,
  COLOR_SCALE_STATUS_VALID,
  COLOR_SCALE_STATUS_NAN,
  COLOR_SCALE_STATUS_UNDERFLOW,
  COLOR_SCALE_STATUS_OVERFLOW,
  COLOR_SCALE_STATUS_EXCLUDED,
  DEFAULT_NAN_RGBA,
  DEFAULT_EXCLUDED_RGBA,
  DEFAULT_UNDERFLOW_RGBA,
  DEFAULT_OVERFLOW_RGBA,
  createColorScaleSampleResult,
  prepareColorScaleDomain,
  normalizeColorScaleValue,
} from "./normalize.js";

export type {
  CategoricalBinColor,
  ColorScaleSpec,
} from "./lut.js";
export {
  COLOR_SCALE_LUT_ENTRIES,
  COLOR_SCALE_LUT_BYTES,
  createColorScaleLut,
  fillColorScaleLut,
  fillCategoricalBinLut,
  sampleColorScaleLutRgba,
} from "./lut.js";
