/**
 * Pure internal barrel for `@nmdevs/trace-kit-core` 2D spectral heatmap primitives.
 */
export type {
  MatrixAxisKind,
  MatrixValuesBacking,
  MatrixAxisValues,
  MatrixDataPayloadOptions,
  MatrixDataPayload,
} from "./payload.js";
export {
  MATRIX_AXIS_UNIFORM,
  MATRIX_AXIS_MONOTONIC,
  MATRIX_HIT_NONE,
  createMatrixDataPayload,
  commitMatrixRevision,
  appendMatrixRow,
  getMatrixXAt,
  getMatrixYAt,
} from "./payload.js";

export type { MatrixHitResult } from "./hit-test.js";
export {
  createMatrixHitResult,
  hitTestMatrixPoint,
  hitTestMatrixCss,
} from "./hit-test.js";

export {
  extractMatrixRowSlice,
  extractMatrixColSlice,
  extractMatrixRowToPayload,
  extractMatrixColToPayload,
} from "./slice.js";

export type { MatrixStats } from "./stats.js";
export { createMatrixStats, computeMatrixStats } from "./stats.js";

export type { MatrixDownsampleMode } from "./downsample.js";
export { downsampleMatrix } from "./downsample.js";
