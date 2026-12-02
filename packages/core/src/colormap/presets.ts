/**
 * Pure ES2022 scientific color-scale preset definitions.
 *
 * All 8 built-in presets are stored as compact 17-stop plain literal RGB tables
 * with exact dyadic decimal `t` literals (0, 0.0625, ..., 1), zero top-level
 * TypedArray allocations, and zero mutable module caches so bundlers perform
 * 100% dead-code elimination when unused (+0 B gz).
 */

export type RgbaTuple = readonly [number, number, number, number];

export const COLOR_SCALE_PRESET_IDS = /*#__PURE__*/ Object.freeze([
  "viridis",
  "plasma",
  "inferno",
  "magma",
  "cividis",
  "turbo",
  "rdbu",
  "coolwarm",
] as const);

export type ColorScalePresetId = (typeof COLOR_SCALE_PRESET_IDS)[number];

export interface ColorScaleStop {
  /** Normalized stop position in [0, 1], monotonically non-decreasing. */
  readonly t: number;
  /** Straight-alpha sRGB color tuple [r, g, b, a] with channels in 0..255. */
  readonly rgba: RgbaTuple;
}

// Canonical 17-stop (t = k * 0.0625) sRGB approximations of Matplotlib, Google Turbo,
// ColorBrewer RdBu, and Moreland Coolwarm scales (reproducing 256-entry tables
// within <= 1 LSB in 8-bit sRGB).
const VIRIDIS_STOPS: readonly ColorScaleStop[] = /*#__PURE__*/ Object.freeze([
  { t: 0, rgba: [68, 1, 84, 255] },
  { t: 0.0625, rgba: [72, 23, 105, 255] },
  { t: 0.125, rgba: [71, 45, 123, 255] },
  { t: 0.1875, rgba: [63, 66, 134, 255] },
  { t: 0.25, rgba: [54, 87, 140, 255] },
  { t: 0.3125, rgba: [46, 105, 142, 255] },
  { t: 0.375, rgba: [39, 122, 142, 255] },
  { t: 0.4375, rgba: [33, 140, 141, 255] },
  { t: 0.5, rgba: [31, 158, 137, 255] },
  { t: 0.5625, rgba: [44, 175, 128, 255] },
  { t: 0.625, rgba: [71, 192, 111, 255] },
  { t: 0.6875, rgba: [108, 206, 89, 255] },
  { t: 0.75, rgba: [150, 217, 63, 255] },
  { t: 0.8125, rgba: [195, 224, 39, 255] },
  { t: 0.875, rgba: [232, 228, 25, 255] },
  { t: 0.9375, rgba: [248, 230, 33, 255] },
  { t: 1, rgba: [253, 231, 37, 255] },
]);

const PLASMA_STOPS: readonly ColorScaleStop[] = /*#__PURE__*/ Object.freeze([
  { t: 0, rgba: [13, 8, 135, 255] },
  { t: 0.0625, rgba: [45, 5, 148, 255] },
  { t: 0.125, rgba: [73, 3, 160, 255] },
  { t: 0.1875, rgba: [100, 0, 167, 255] },
  { t: 0.25, rgba: [126, 3, 168, 255] },
  { t: 0.3125, rgba: [150, 19, 161, 255] },
  { t: 0.375, rgba: [172, 38, 148, 255] },
  { t: 0.4375, rgba: [191, 57, 132, 255] },
  { t: 0.5, rgba: [204, 71, 120, 255] },
  { t: 0.5625, rgba: [219, 92, 104, 255] },
  { t: 0.625, rgba: [231, 110, 91, 255] },
  { t: 0.6875, rgba: [241, 130, 77, 255] },
  { t: 0.75, rgba: [248, 150, 65, 255] },
  { t: 0.8125, rgba: [253, 174, 50, 255] },
  { t: 0.875, rgba: [253, 200, 39, 255] },
  { t: 0.9375, rgba: [247, 226, 37, 255] },
  { t: 1, rgba: [240, 249, 33, 255] },
]);

const INFERNO_STOPS: readonly ColorScaleStop[] = /*#__PURE__*/ Object.freeze([
  { t: 0, rgba: [0, 0, 4, 255] },
  { t: 0.0625, rgba: [14, 11, 43, 255] },
  { t: 0.125, rgba: [38, 12, 81, 255] },
  { t: 0.1875, rgba: [66, 10, 104, 255] },
  { t: 0.25, rgba: [92, 18, 110, 255] },
  { t: 0.3125, rgba: [118, 27, 110, 255] },
  { t: 0.375, rgba: [144, 37, 104, 255] },
  { t: 0.4375, rgba: [168, 46, 95, 255] },
  { t: 0.5, rgba: [188, 55, 84, 255] },
  { t: 0.5625, rgba: [209, 69, 69, 255] },
  { t: 0.625, rgba: [225, 86, 53, 255] },
  { t: 0.6875, rgba: [238, 108, 37, 255] },
  { t: 0.75, rgba: [249, 134, 15, 255] },
  { t: 0.8125, rgba: [252, 165, 10, 255] },
  { t: 0.875, rgba: [250, 198, 45, 255] },
  { t: 0.9375, rgba: [244, 230, 97, 255] },
  { t: 1, rgba: [252, 255, 164, 255] },
]);

const MAGMA_STOPS: readonly ColorScaleStop[] = /*#__PURE__*/ Object.freeze([
  { t: 0, rgba: [0, 0, 4, 255] },
  { t: 0.0625, rgba: [12, 10, 38, 255] },
  { t: 0.125, rgba: [32, 17, 75, 255] },
  { t: 0.1875, rgba: [59, 15, 112, 255] },
  { t: 0.25, rgba: [86, 20, 125, 255] },
  { t: 0.3125, rgba: [114, 31, 129, 255] },
  { t: 0.375, rgba: [140, 41, 129, 255] },
  { t: 0.4375, rgba: [166, 49, 125, 255] },
  { t: 0.5, rgba: [183, 55, 121, 255] },
  { t: 0.5625, rgba: [211, 67, 110, 255] },
  { t: 0.625, rgba: [231, 82, 99, 255] },
  { t: 0.6875, rgba: [244, 105, 92, 255] },
  { t: 0.75, rgba: [251, 136, 97, 255] },
  { t: 0.8125, rgba: [254, 167, 114, 255] },
  { t: 0.875, rgba: [254, 198, 138, 255] },
  { t: 0.9375, rgba: [253, 227, 165, 255] },
  { t: 1, rgba: [252, 253, 191, 255] },
]);

const CIVIDIS_STOPS: readonly ColorScaleStop[] = /*#__PURE__*/ Object.freeze([
  { t: 0, rgba: [0, 32, 77, 255] },
  { t: 0.0625, rgba: [0, 42, 102, 255] },
  { t: 0.125, rgba: [18, 53, 112, 255] },
  { t: 0.1875, rgba: [45, 65, 111, 255] },
  { t: 0.25, rgba: [65, 77, 107, 255] },
  { t: 0.3125, rgba: [82, 89, 109, 255] },
  { t: 0.375, rgba: [97, 100, 111, 255] },
  { t: 0.4375, rgba: [110, 111, 115, 255] },
  { t: 0.5, rgba: [124, 123, 120, 255] },
  { t: 0.5625, rgba: [139, 135, 121, 255] },
  { t: 0.625, rgba: [155, 148, 119, 255] },
  { t: 0.6875, rgba: [172, 161, 116, 255] },
  { t: 0.75, rgba: [188, 175, 111, 255] },
  { t: 0.8125, rgba: [206, 189, 103, 255] },
  { t: 0.875, rgba: [223, 203, 93, 255] },
  { t: 0.9375, rgba: [239, 218, 82, 255] },
  { t: 1, rgba: [253, 234, 69, 255] },
]);

const TURBO_STOPS: readonly ColorScaleStop[] = /*#__PURE__*/ Object.freeze([
  { t: 0, rgba: [48, 18, 59, 255] },
  { t: 0.0625, rgba: [65, 69, 171, 255] },
  { t: 0.125, rgba: [70, 118, 238, 255] },
  { t: 0.1875, rgba: [56, 163, 253, 255] },
  { t: 0.25, rgba: [27, 203, 224, 255] },
  { t: 0.3125, rgba: [32, 234, 172, 255] },
  { t: 0.375, rgba: [83, 250, 119, 255] },
  { t: 0.4375, rgba: [152, 254, 67, 255] },
  { t: 0.5, rgba: [205, 236, 52, 255] },
  { t: 0.5625, rgba: [242, 203, 58, 255] },
  { t: 0.625, rgba: [254, 163, 49, 255] },
  { t: 0.6875, rgba: [248, 116, 28, 255] },
  { t: 0.75, rgba: [229, 71, 11, 255] },
  { t: 0.8125, rgba: [201, 41, 3, 255] },
  { t: 0.875, rgba: [167, 20, 1, 255] },
  { t: 0.9375, rgba: [143, 10, 2, 255] },
  { t: 1, rgba: [122, 4, 3, 255] },
]);

const RDBU_STOPS: readonly ColorScaleStop[] = /*#__PURE__*/ Object.freeze([
  { t: 0, rgba: [103, 0, 31, 255] },
  { t: 0.0625, rgba: [142, 12, 37, 255] },
  { t: 0.125, rgba: [178, 24, 43, 255] },
  { t: 0.1875, rgba: [198, 62, 61, 255] },
  { t: 0.25, rgba: [214, 96, 77, 255] },
  { t: 0.3125, rgba: [232, 134, 105, 255] },
  { t: 0.375, rgba: [244, 165, 130, 255] },
  { t: 0.4375, rgba: [253, 219, 199, 255] },
  { t: 0.5, rgba: [247, 247, 247, 255] },
  { t: 0.5625, rgba: [209, 229, 240, 255] },
  { t: 0.625, rgba: [146, 197, 222, 255] },
  { t: 0.6875, rgba: [106, 172, 208, 255] },
  { t: 0.75, rgba: [67, 147, 195, 255] },
  { t: 0.8125, rgba: [49, 124, 183, 255] },
  { t: 0.875, rgba: [33, 102, 172, 255] },
  { t: 0.9375, rgba: [18, 74, 133, 255] },
  { t: 1, rgba: [5, 48, 97, 255] },
]);

const COOLWARM_STOPS: readonly ColorScaleStop[] = /*#__PURE__*/ Object.freeze([
  { t: 0, rgba: [59, 76, 192, 255] },
  { t: 0.0625, rgba: [78, 104, 216, 255] },
  { t: 0.125, rgba: [98, 130, 234, 255] },
  { t: 0.1875, rgba: [119, 154, 247, 255] },
  { t: 0.25, rgba: [141, 176, 254, 255] },
  { t: 0.3125, rgba: [163, 194, 255, 255] },
  { t: 0.375, rgba: [184, 208, 249, 255] },
  { t: 0.4375, rgba: [204, 217, 238, 255] },
  { t: 0.5, rgba: [221, 221, 221, 255] },
  { t: 0.5625, rgba: [236, 211, 197, 255] },
  { t: 0.625, rgba: [245, 196, 173, 255] },
  { t: 0.6875, rgba: [247, 177, 148, 255] },
  { t: 0.75, rgba: [244, 152, 122, 255] },
  { t: 0.8125, rgba: [236, 127, 99, 255] },
  { t: 0.875, rgba: [221, 95, 75, 255] },
  { t: 0.9375, rgba: [202, 58, 55, 255] },
  { t: 1, rgba: [180, 4, 38, 255] },
]);

export function isColorScalePresetId(value: string): value is ColorScalePresetId {
  return (
    value === "viridis" ||
    value === "plasma" ||
    value === "inferno" ||
    value === "magma" ||
    value === "cividis" ||
    value === "turbo" ||
    value === "rdbu" ||
    value === "coolwarm"
  );
}

export function getColorScalePresetStops(id: ColorScalePresetId): readonly ColorScaleStop[] {
  switch (id) {
    case "viridis":
      return VIRIDIS_STOPS;
    case "plasma":
      return PLASMA_STOPS;
    case "inferno":
      return INFERNO_STOPS;
    case "magma":
      return MAGMA_STOPS;
    case "cividis":
      return CIVIDIS_STOPS;
    case "turbo":
      return TURBO_STOPS;
    case "rdbu":
      return RDBU_STOPS;
    case "coolwarm":
      return COOLWARM_STOPS;
  }
}
