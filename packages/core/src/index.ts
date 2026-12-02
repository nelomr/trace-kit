/**
 * @trace-kit/core
 * High-throughput isomorphic telemetry & decimation engine
 *
 * Public export surface. Deliberately does not export:
 * `MutableSpectrumDataPayload` (the mutation entry point is `commitPayloadRevision`, not a
 * writable type handle), `assertUsableBuffer`/`assertCapacity` (internal boundary validators —
 * exporting them would invite pre-validation before a hot path that validates again), or any
 * bucket-boundary helper (an implementation detail of the decimation algorithms).
 */

export { VERSION } from './version.js';

export type {
  BufferAxis,
  OwnershipClass,
  Branded,
  XBuffer,
  YBuffer,
  IndexBuffer,
  Retained,
  Transit,
  TransitXBuffer,
  TransitYBuffer,
  TransitIndexBuffer,
  TransferableBacking,
} from './buffers/brand.js';
export {
  asXBuffer,
  asYBuffer,
  asIndexBuffer,
  allocateXBuffer,
  allocateYBuffer,
  allocateIndexBuffer,
} from './buffers/brand.js';

export type {
  SpectrumDataPayload,
  DecimationResultCursor,
} from './payload/spectrum-data-payload.js';
export {
  createSpectrumDataPayload,
  commitPayloadRevision,
  isCursorCurrent,
} from './payload/spectrum-data-payload.js';

export type {
  TraceStyle,
  TraceEntry,
  TraceCollection,
  TraceCollectionEntryInput,
} from './payload/trace-collection.js';
export {
  createTraceCollection,
  withTraceAxis,
  withTraceStyle,
  resolveTraceAxisIndices,
} from './payload/trace-collection.js';

/**
 * Out-of-range sentinel shared by every emitted index stream (decimated LTTB output, decimated
 * min-max output, a future decimated buffer): no real sample index is ever negative, so `-1`
 * unambiguously means "no sample here, pen up". Re-exported as a named constant instead of a
 * bare literal so every consumer (renderers, later WebGL2 primitive-restart wiring) references
 * one definition rather than repeating the magic number.
 */
export const BREAK_INDEX = -1;

export { minMaxEnvelope } from './decimation/min-max.js';
export { lttb } from './decimation/lttb.js';
export { minMaxEnvelopeIndices } from './decimation/min-max-indices.js';

export type {
  DecimationAlgorithm,
  DecimationSelection,
  LttbSelection,
  MinMaxSelection,
} from './decimation/selection.js';
export { resolveDecimationParameter } from './decimation/selection.js';

export type {
  ViewportTransform,
  CreateViewportTransformOptions,
  YAxisRegistration,
  SharedViewportOptions,
  SampleSpan,
  SampleWindowOptions,
  AxisMask,
  MutableViewportDomain,
  ViewportDomainBounds,
  ViewportDomainConstraints,
  PanGestureSnapshot,
} from './viewport/index.js';
export {
  createViewportTransform,
  projectX,
  projectAbsoluteX,
  projectY,
  unprojectX,
  unprojectY,
  isInsidePlotArea,
  transformMatchesPayload,
  selectTicks,
  selectLogTicks,
  Y_SCALE_KIND_LINEAR,
  Y_SCALE_KIND_LOG,
  AXIS_SIDE_LEFT,
  createAxisTransforms,
  createSampleSpan,
  resolveSampleWindow,
  AXIS_MASK_NONE,
  AXIS_MASK_X,
  AXIS_MASK_Y,
  AXIS_MASK_XY,
  ULP_MIN_SPAN_FACTOR,
  LOG_EXPONENT_MIN,
  LOG_EXPONENT_MAX,
  DEFAULT_MIN_LOG_DECADES_Y,
  createMutableViewportDomain,
  createPanGestureSnapshot,
  capturePanGestureSnapshot,
  computeUlpMinSpan,
  clampViewportDomain,
  computeZoomDomain,
  computePanDomain,
  computeBoxZoomDomain,
} from './viewport/index.js';

export type {
  Lease,
  LeasePhase,
  Saturated,
  TransportStatsView,
  TransportCapabilities,
  DecimationPort,
  DecimationRequestWriter,
  SettlementSink,
  SyncDecimationPortConfig,
  WorkerMessageEventLike,
  WorkerLike,
  WorkerFactory,
  WorkerMessageEndpoint,
  WorkerWorkMessage,
  WorkerInitSabMessage,
  WorkerDisposeMessage,
  WorkerReadyMessage,
  WorkerResultMessage,
  WorkerErrorMessage,
  WorkerInboundMessage,
  WorkerOutboundMessage,
  DecimationWorkerHandler,
  WorkerDecimationPortConfig,
  RawSampleRing,
  BucketAccumulator,
  TierResult,
  Tier1Result,
  Tier2Result,
  Tier3Result,
  TierSelectionRequest,
  Tier3ProjectionTarget,
  InvalidationPhase,
  StreamingInvalidationAdapterOptions,
  StreamingInvalidationAdapter,
  WindowDecimationAcceptedCallback,
  WindowDecimationAdapterOptions,
  WindowDecimationAdapter,
} from './transport/index.js';
export {
  SATURATED,
  SlotState,
  collectTransferList,
  TRANSPORT_STAT_COUNT_I32,
  TRANSPORT_STAT_COUNT_F64,
  StatCounter,
  StatGauge,
  TransportHealth,
  createTransportStatsView,
  detectTransportCapabilities,
  DecimationKind,
  PortMode,
  FailureReason,
  createSyncDecimationPort,
  handleDecimationMessage,
  createDecimationWorkerHandler,
  attachDecimationWorker,
  attachCurrentDecimationWorker,
  createWorkerDecimationPort,
  MAX_BUCKETS,
  BUCKET_OVERSAMPLE_DEFAULT,
  computeBucketCount,
  createRawSampleRing,
  createBucketAccumulator,
  selectTier,
  rotateBucketOrigin,
  ingestSample,
  ingestBatch,
  applyDomainChange,
  rebuildDomain,
  projectTier3,
  materializeBucketsToPayload,
  materializeTier3ToPayload,
  createStreamingInvalidationAdapter,
  createWindowDecimationAdapter,
} from './transport/index.js';

export type {
  CsvTraceSource,
  CsvExportOptions,
  BinaryArrayExport,
  NpyArrayKind,
  NpyExportOptions,
} from './export/index.js';
export {
  exportCsv,
  CSV_DEFAULT_ROWS_PER_CHUNK,
  exportNpy,
  NPY_DEFAULT_CHUNK_BYTES,
} from './export/index.js';

export type {
  A11yTableSource,
  A11yDomainWindow,
  A11yRowKind,
  A11yTableOptions,
  A11yTableRow,
  A11yTraceSummary,
  A11yTableSummary,
  A11yTableProjection,
  A11yLiveStatus,
} from './a11y/index.js';
export {
  DEFAULT_A11Y_MAX_ROWS,
  MIN_A11Y_ROWS,
  MAX_A11Y_ROWS,
  formatA11yNumber,
  projectA11yTable,
  formatA11yDomainSummary,
} from './a11y/index.js';

export type {
  SyncChannelKind,
  CrosshairSyncState,
  CrosshairSyncListener,
  RangeSyncPhase,
  RangeSyncState,
  RangeSyncListener,
  CrosshairSyncBusOptions,
  CrosshairSyncBus,
  BroadcastMessageEventLike,
  BroadcastChannelLike,
  CrosshairWireEnvelope,
  RangeWireEnvelope,
  SyncWireEnvelope,
  BroadcastSyncOptions,
  BroadcastSyncBridge,
  SampleReadout,
  TraceSampleReadout,
  NearestSampleOptions,
} from './sync/index.js';
export {
  createCrosshairSyncBus,
  snapshotCrosshairState,
  snapshotRangeState,
  allocateSourceId,
  attachBroadcastSync,
  createSampleReadout,
  createTraceSampleReadout,
  resolveNearestSample,
  resolveTraceCollectionReadout,
} from './sync/index.js';

export type {
  XUnitKind,
  XUnitClassification,
  YQuantityKind,
  SpectralDeltaResult,
  PeakPolarity,
  IndexRangeOptions,
  InterpolateSampleOptions,
  InterpolatedSample,
  RefinedExtremum,
  MarkerKind,
  MarkerInterpolationMode,
  MarkerAnchor,
  CreateMarkerAnchorOptions,
  EvaluateMarkerOptions,
  EvaluatedMarker,
  MarkerDeltaOptions,
  MarkerDeltaResult,
  DetectedPeak,
  PeakDetectionScratch,
  PeakDetectionOptions,
  PeakDetectionResult,
  FwhmThresholdMode,
  FwhmFailureReason,
  OpticalFwhmOptions,
  OpticalFwhmResult,
  OpticalQFactorOptions,
  OpticalQFactorResult,
  OpticalFsrOptions,
  OpticalFsrResult,
} from './analysis/index.js';
export {
  SPEED_OF_LIGHT_M_S,
  EXACT_HALF_POWER_DB,
  classifyXUnit,
  classifyYUnit,
  resolveDbFactor,
  createSpectralDeltaResult,
  convertSpectralDelta,
  createInterpolatedSample,
  interpolateSampleAtX,
  createRefinedExtremum,
  refineExtremumVertex,
  createMarkerAnchor,
  createEvaluatedMarker,
  evaluateMarkerAnchor,
  evaluateMarkerAnchorOnCollection,
  createMarkerDeltaResult,
  computeMarkerDelta,
  createPeakDetectionScratch,
  createPeakDetectionResult,
  detectPeaks,
  createOpticalFwhmResult,
  createOpticalQFactorResult,
  createOpticalFsrResult,
  extractOpticalFwhm,
  extractOpticalQFactor,
  extractOpticalFsr,
} from './analysis/index.js';
