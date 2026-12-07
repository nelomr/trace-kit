/**
 * Internal barrel re-exporting all 26 public analytical measurement runtime symbols and their
 * public TypeScript types for `@nmdevs/trace-kit-core`.
 */
export type {
  XUnitKind,
  XUnitClassification,
  YQuantityKind,
  SpectralDeltaResult,
} from "./units.js";
export {
  SPEED_OF_LIGHT_M_S,
  EXACT_HALF_POWER_DB,
  classifyXUnit,
  classifyYUnit,
  resolveDbFactor,
  createSpectralDeltaResult,
  convertSpectralDelta,
} from "./units.js";

export type {
  PeakPolarity,
  IndexRangeOptions,
  InterpolateSampleOptions,
  InterpolatedSample,
  RefinedExtremum,
} from "./interpolation.js";
export {
  createInterpolatedSample,
  interpolateSampleAtX,
  createRefinedExtremum,
  refineExtremumVertex,
} from "./interpolation.js";

export type {
  MarkerKind,
  MarkerInterpolationMode,
  MarkerAnchor,
  CreateMarkerAnchorOptions,
  EvaluateMarkerOptions,
  EvaluatedMarker,
} from "./markers.js";
export {
  createMarkerAnchor,
  createEvaluatedMarker,
  evaluateMarkerAnchor,
  evaluateMarkerAnchorOnCollection,
} from "./markers.js";

export type {
  MarkerDeltaOptions,
  MarkerDeltaResult,
} from "./delta.js";
export {
  createMarkerDeltaResult,
  computeMarkerDelta,
} from "./delta.js";

export type {
  DetectedPeak,
  PeakDetectionScratch,
  PeakDetectionOptions,
  PeakDetectionResult,
} from "./peaks.js";
export {
  createPeakDetectionScratch,
  createPeakDetectionResult,
  detectPeaks,
} from "./peaks.js";

export type {
  FwhmThresholdMode,
  FwhmFailureReason,
  OpticalFwhmOptions,
  OpticalFwhmResult,
  OpticalQFactorOptions,
  OpticalQFactorResult,
  OpticalFsrOptions,
  OpticalFsrResult,
} from "./optical.js";
export {
  createOpticalFwhmResult,
  createOpticalQFactorResult,
  createOpticalFsrResult,
  extractOpticalFwhm,
  extractOpticalQFactor,
  extractOpticalFsr,
} from "./optical.js";
