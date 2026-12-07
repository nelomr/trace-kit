# `@nmdevs/trace-kit-core` API Reference

`@nmdevs/trace-kit-core` is a 100% isomorphic ES2022 package with zero DOM dependencies. It exposes three entrypoints: `@nmdevs/trace-kit-core`, `@nmdevs/trace-kit-core/worker`, and `@nmdevs/trace-kit-core/node`.

## `@nmdevs/trace-kit-core`

### Runtime Exports

| Symbol | Category | Description |
|---|---|---|
| `VERSION` | Metadata | Published package version string |
| `allocateXBuffer` | Buffers | Allocates a branded `Float32Array` `XBuffer` |
| `allocateYBuffer` | Buffers | Allocates a branded `Float32Array` `YBuffer` |
| `allocateIndexBuffer` | Buffers | Allocates a branded `Int32Array` `IndexBuffer` |
| `allocateMatrixBuffer` | Buffers | Allocates a branded `Float32Array` `MatrixBuffer` |
| `asXBuffer` | Buffers | Brands an existing `Float32Array` as `XBuffer` |
| `asYBuffer` | Buffers | Brands an existing `Float32Array` as `YBuffer` |
| `asIndexBuffer` | Buffers | Brands an existing `Int32Array` as `IndexBuffer` |
| `asMatrixBuffer` | Buffers | Brands an existing `Float32Array` as `MatrixBuffer` |
| `createSpectrumDataPayload` | Payload | Creates a revision-stamped `SpectrumDataPayload` with `xOrigin`, `xUnit`, `yUnit` |
| `commitPayloadRevision` | Payload | Updates active sample `length` and increments monotonic `revision` in place |
| `isCursorCurrent` | Payload | Checks whether a `DecimationResultCursor` matches the payload's current `revision` |
| `createTraceCollection` | Payload | Creates an immutable multi-trace `TraceCollection` |
| `withTraceAxis` | Payload | Associates a trace entry with a specific Y-axis registration |
| `withTraceStyle` | Payload | Overrides per-trace visual style metadata |
| `resolveTraceAxisIndices` | Payload | Resolves axis index mappings for a `TraceCollection` |
| `BREAK_INDEX` | Decimation | Gap sentinel constant (`-1`) emitted on non-finite sample breaks |
| `lttb` | Decimation | Largest-Triangle-Three-Buckets `O(N)` decimation into caller `IndexBuffer` |
| `minMaxEnvelope` | Decimation | Min-Max envelope decimation into caller `XBuffer` and `YBuffer` |
| `minMaxEnvelopeIndices` | Decimation | Min-Max envelope decimation emitting chronological indices into `IndexBuffer` |
| `resolveDecimationParameter` | Decimation | Resolves `DecimationSelection` into bucket/point count for plot width |
| `createViewportTransform` | Viewport | Builds a linear or log10 `ViewportTransform` |
| `createAxisTransforms` | Viewport | Builds synchronized multi-axis transforms for left-stacked Y axes |
| `projectX` | Viewport | Projects relative `x` offset to CSS pixel X |
| `projectAbsoluteX` | Viewport | Projects absolute binary64 `x` to CSS pixel X |
| `projectY` | Viewport | Projects `y` value to CSS pixel Y (linear or log10) |
| `unprojectX` | Viewport | Unprojects CSS pixel X to absolute physical X |
| `unprojectY` | Viewport | Unprojects CSS pixel Y to physical Y |
| `isInsidePlotArea` | Viewport | Tests whether CSS `(px, py)` lies inside the plot rectangle |
| `transformMatchesPayload` | Viewport | Verifies transform `xOrigin` consistency against a payload |
| `selectTicks` | Viewport | Selects linear axis major tick values |
| `selectLogTicks` | Viewport | Selects base-10 logarithmic major tick values |
| `Y_SCALE_KIND_LINEAR` | Viewport | Linear Y-scale discriminant constant |
| `Y_SCALE_KIND_LOG` | Viewport | Base-10 logarithmic Y-scale discriminant constant |
| `AXIS_SIDE_LEFT` | Viewport | Left-stacked Y-axis side constant |
| `createSampleSpan` | Viewport | Allocates reusable `SampleSpan` struct for binary search bounds |
| `resolveSampleWindow` | Viewport | Computes `[start, end)` sample indices for a visible X domain in `O(log N)` |
| `AXIS_MASK_NONE` | Viewport | Axis bitmask: no axis |
| `AXIS_MASK_X` | Viewport | Axis bitmask: X axis only |
| `AXIS_MASK_Y` | Viewport | Axis bitmask: Y axis only |
| `AXIS_MASK_XY` | Viewport | Axis bitmask: both X and Y axes |
| `ULP_MIN_SPAN_FACTOR` | Viewport | Minimum binary64 ULP zoom span guard factor |
| `LOG_EXPONENT_MIN` | Viewport | Minimum supported log10 exponent |
| `LOG_EXPONENT_MAX` | Viewport | Maximum supported log10 exponent |
| `DEFAULT_MIN_LOG_DECADES_Y` | Viewport | Minimum logarithmic Y zoom span in decades |
| `createMutableViewportDomain` | Viewport | Creates a reusable mutable viewport domain struct |
| `createPanGestureSnapshot` | Viewport | Allocates reusable pan gesture anchor snapshot |
| `capturePanGestureSnapshot` | Viewport | Captures domain + pointer state at pan start |
| `computeUlpMinSpan` | Viewport | Computes safe minimum zoom span around a physical coordinate |
| `clampViewportDomain` | Viewport | Clamps domain against configured min/max and ULP constraints |
| `computeZoomDomain` | Viewport | Computes anchored zoom domain mutation |
| `computePanDomain` | Viewport | Computes pan domain delta from pixel displacement |
| `computeBoxZoomDomain` | Viewport | Computes domain from CSS box-selection rectangle |
| `SATURATED` | Transport | Sentinel returned when all worker transport pool slots are in flight |
| `SlotState` | Transport | Enum describing pooled buffer ownership states |
| `collectTransferList` | Transport | Collects unique transferable `ArrayBuffer` instances for `postMessage` |
| `TRANSPORT_STAT_COUNT_I32` | Transport | Count of `Int32` transport telemetry counters |
| `TRANSPORT_STAT_COUNT_F64` | Transport | Count of `Float64` transport telemetry gauges |
| `StatCounter` | Transport | Counter index enum for `TransportStatsView` |
| `StatGauge` | Transport | Gauge index enum for `TransportStatsView` |
| `TransportHealth` | Transport | Transport health status enum |
| `createTransportStatsView` | Transport | Creates typed zero-GC view over transport telemetry buffers |
| `detectTransportCapabilities` | Transport | Detects `SharedArrayBuffer`, `Atomics`, and `crossOriginIsolated` availability |
| `DecimationKind` | Transport | Wire enum selecting LTTB vs. Min-Max in worker requests |
| `PortMode` | Transport | Transport execution mode enum (Sync, Transferable, SharedArrayBuffer) |
| `FailureReason` | Transport | Structured worker failure reason enum |
| `createSyncDecimationPort` | Transport | Synchronous in-thread implementation of `DecimationPort` |
| `createWorkerDecimationPort` | Transport | Pooled Transferable / optional SAB worker `DecimationPort` |
| `handleDecimationMessage` | Transport | Pure worker message dispatcher |
| `createDecimationWorkerHandler` | Transport | Stateful decimation worker handler factory |
| `attachDecimationWorker` | Transport | Attaches handler to a `WorkerMessageEndpoint` |
| `attachCurrentDecimationWorker` | Transport | Attaches handler to `globalThis` inside a browser DedicatedWorker |
| `MAX_BUCKETS` | Streaming | Upper bound on incremental bucket accumulator slots |
| `BUCKET_OVERSAMPLE_DEFAULT` | Streaming | Default bucket oversampling factor |
| `computeBucketCount` | Streaming | Computes bucket count for viewport width and oversample factor |
| `createRawSampleRing` | Streaming | Allocates fixed-capacity circular raw sample buffer |
| `createBucketAccumulator` | Streaming | Allocates `O(1)` incremental min/max bucket accumulator |
| `selectTier` | Streaming | Selects optimal streaming materialization tier (Tier 1 / 2 / 3) |
| `rotateBucketOrigin` | Streaming | Rotates bucket origin for scrolling live streams |
| `ingestSample` | Streaming | Appends a single `(x, y)` sample into ring + accumulator |
| `ingestBatch` | Streaming | Appends a typed batch of samples into ring + accumulator |
| `applyDomainChange` | Streaming | Updates accumulator state when viewport domain changes |
| `rebuildDomain` | Streaming | Rebuilds buckets from ring history for a new domain |
| `projectTier3` | Streaming | Projects windowed Tier 3 decimation into target buffers |
| `materializeBucketsToPayload` | Streaming | Writes Tier 2 bucket envelopes into a `SpectrumDataPayload` |
| `materializeTier3ToPayload` | Streaming | Writes Tier 3 projection into a `SpectrumDataPayload` |
| `createStreamingInvalidationAdapter` | Streaming | Coordinates streaming invalidation phases with render controllers |
| `createWindowDecimationAdapter` | Streaming | Coordinates async windowed decimation requests |
| `exportCsv` | Export | Streaming pre-decimation UTF-8 CSV chunk generator |
| `CSV_DEFAULT_ROWS_PER_CHUNK` | Export | Default rows yielded per CSV chunk |
| `exportNpy` | Export | Streaming pre-decimation NumPy `.npy` v1.0 binary generator |
| `NPY_DEFAULT_CHUNK_BYTES` | Export | Default byte size per `.npy` chunk |
| `DEFAULT_A11Y_MAX_ROWS` | A11y | Default maximum rows projected into the `sr-only` table |
| `MIN_A11Y_ROWS` | A11y | Minimum row count for `projectA11yTable` |
| `MAX_A11Y_ROWS` | A11y | Maximum row count for `projectA11yTable` |
| `formatA11yNumber` | A11y | Formats physical values for screen-reader announcements |
| `projectA11yTable` | A11y | Projects full-resolution visible window into extremum-preserving table rows |
| `formatA11yDomainSummary` | A11y | Formats concise spoken domain summary for `aria-live` |
| `createCrosshairSyncBus` | Sync | Creates multi-chart crosshair and range synchronization bus |
| `snapshotCrosshairState` | Sync | Clones a plain immutable snapshot of crosshair state |
| `snapshotRangeState` | Sync | Clones a plain immutable snapshot of range selection state |
| `allocateSourceId` | Sync | Allocates a unique chart source identifier for echo suppression |
| `attachBroadcastSync` | Sync | Bridges a `CrosshairSyncBus` to a `BroadcastChannelLike` transport |
| `createSampleReadout` | Sync | Allocates reusable `SampleReadout` struct |
| `createTraceSampleReadout` | Sync | Allocates reusable `TraceSampleReadout` struct |
| `resolveNearestSample` | Sync | Resolves nearest full-resolution sample at physical `x` |
| `resolveTraceCollectionReadout` | Sync | Resolves synchronized readouts across all traces in a collection |
| `SPEED_OF_LIGHT_M_S` | Analysis | Exact vacuum speed of light (`299_792_458 m/s`) |
| `EXACT_HALF_POWER_DB` | Analysis | Exact half-power attenuation (`10 * log10(2) ≈ 3.0103 dB`) |
| `classifyXUnit` | Analysis | Classifies wavelength/frequency X unit strings |
| `classifyYUnit` | Analysis | Classifies dB/linear power Y unit strings |
| `resolveDbFactor` | Analysis | Resolves `10` (power) vs. `20` (field) dB factor |
| `createSpectralDeltaResult` | Analysis | Allocates reusable `SpectralDeltaResult` struct |
| `convertSpectralDelta` | Analysis | Converts Δλ to Δν (Hz) and vice versa |
| `createInterpolatedSample` | Analysis | Allocates reusable `InterpolatedSample` struct |
| `interpolateSampleAtX` | Analysis | Binary64 sub-sample linear interpolation on full-resolution payload |
| `createRefinedExtremum` | Analysis | Allocates reusable `RefinedExtremum` struct |
| `refineExtremumVertex` | Analysis | 3-point Lagrange quadratic vertex refinement around an extremum |
| `createMarkerAnchor` | Analysis | Creates a domain-anchored `MarkerAnchor` |
| `createEvaluatedMarker` | Analysis | Allocates reusable `EvaluatedMarker` struct |
| `evaluateMarkerAnchor` | Analysis | Evaluates a `MarkerAnchor` against a `SpectrumDataPayload` |
| `evaluateMarkerAnchorOnCollection` | Analysis | Evaluates a `MarkerAnchor` against a `TraceCollection` |
| `createMarkerDeltaResult` | Analysis | Allocates reusable `MarkerDeltaResult` struct |
| `computeMarkerDelta` | Analysis | Computes log/dB-aware Δx, Δν, Δy, and linear ratio between two markers |
| `createPeakDetectionScratch` | Analysis | Allocates reusable scratch buffer for `detectPeaks` |
| `createPeakDetectionResult` | Analysis | Allocates reusable output buffer for `detectPeaks` |
| `detectPeaks` | Analysis | Streaming `O(N)` topographic prominence peak/valley detector |
| `createOpticalFwhmResult` | Analysis | Allocates reusable `OpticalFwhmResult` struct |
| `createOpticalQFactorResult` | Analysis | Allocates reusable `OpticalQFactorResult` struct |
| `createOpticalFsrResult` | Analysis | Allocates reusable `OpticalFsrResult` struct |
| `extractOpticalFwhm` | Analysis | Extracts exact half-power FWHM width Δλ and crossing coordinates |
| `extractOpticalQFactor` | Analysis | Extracts loaded optical quality factor `Q = λ₀ / Δλ` and `fwhmHz` |
| `extractOpticalFsr` | Analysis | Extracts Free Spectral Range (wavelength & frequency) and finesse |
| `COLOR_SCALE_LUT_ENTRIES` | Colormap | Number of entries in a color scale LUT (`256`) |
| `COLOR_SCALE_LUT_BYTES` | Colormap | Byte length of a `256×1 RGBA8` LUT (`1024`) |
| `COLOR_SCALE_PRESET_IDS` | Colormap | Readonly tuple of built-in perceptually uniform preset IDs |
| `COLOR_SCALE_NORM_LINEAR` | Colormap | Linear normalization mode constant |
| `COLOR_SCALE_NORM_LOG` | Colormap | Logarithmic normalization mode constant |
| `COLOR_SCALE_NORM_SYMMETRIC` | Colormap | Symmetric diverging normalization mode constant |
| `COLOR_SCALE_NORM_CATEGORICAL` | Colormap | Categorical bin lookup normalization mode constant |
| `COLOR_SCALE_OVERFLOW_CLAMP` | Colormap | Clamp out-of-range values to boundary LUT entries |
| `COLOR_SCALE_OVERFLOW_CLIP` | Colormap | Map out-of-range values to explicit underflow/overflow RGBA |
| `COLOR_SCALE_STATUS_VALID` | Colormap | Sample status: finite in-range value |
| `COLOR_SCALE_STATUS_NAN` | Colormap | Sample status: NaN / missing value |
| `COLOR_SCALE_STATUS_UNDERFLOW` | Colormap | Sample status: below minimum bound |
| `COLOR_SCALE_STATUS_OVERFLOW` | Colormap | Sample status: above maximum bound |
| `COLOR_SCALE_STATUS_EXCLUDED` | Colormap | Sample status: explicitly masked/excluded |
| `DEFAULT_NAN_RGBA` | Colormap | Default RGBA tuple for NaN values |
| `DEFAULT_EXCLUDED_RGBA` | Colormap | Default RGBA tuple for excluded cells/dies |
| `DEFAULT_UNDERFLOW_RGBA` | Colormap | Default RGBA tuple for clipped underflow values |
| `DEFAULT_OVERFLOW_RGBA` | Colormap | Default RGBA tuple for clipped overflow values |
| `isColorScalePresetId` | Colormap | Type guard checking built-in preset identifiers |
| `getColorScalePresetStops` | Colormap | Returns color stops for a preset ID |
| `createColorScaleLut` | Colormap | Allocates a `1024`-byte `Uint8Array` LUT |
| `fillColorScaleLut` | Colormap | Fills a LUT from continuous color stops |
| `fillCategoricalBinLut` | Colormap | Fills a LUT from categorical bin color mappings |
| `createColorScaleSampleResult` | Colormap | Allocates reusable `ColorScaleSampleResult` struct |
| `prepareColorScaleDomain` | Colormap | Precomputes reciprocals for zero-GC scalar normalization |
| `normalizeColorScaleValue` | Colormap | Normalizes a scalar into `[0, 1]` with status classification |
| `sampleColorScaleLutRgba` | Colormap | Samples RGBA tuple + status from a prepared LUT |
| `SEMI_WAFER_DIAMETERS_MM` | Wafer | Standard SEMI wafer diameters (`100`, `150`, `200`, `300`, `450`) |
| `WAFER_DIE_STATUS_VALID` | Wafer | Die status: passing / valid measurement |
| `WAFER_DIE_STATUS_FAIL` | Wafer | Die status: failed die |
| `WAFER_DIE_STATUS_EDGE_EXCLUDED` | Wafer | Die status: outside edge exclusion ring |
| `WAFER_DIE_STATUS_MISSING` | Wafer | Die status: unmeasured / missing |
| `WAFER_DIE_STATUS_REFERENCE` | Wafer | Die status: reference / alignment die |
| `WAFER_HIT_NONE` | Wafer | Sentinel (`-1`) returned when no die is hit |
| `createWaferGeometry` | Wafer | Constructs SEMI wafer geometry metadata |
| `createWaferMapPayload` | Wafer | Creates a SoA `WaferMapPayload` from caller arrays |
| `generateWaferGridPayload` | Wafer | Generates a full SEMI die grid payload from `WaferGeometry` |
| `commitWaferMapRevision` | Wafer | Increments `WaferMapPayload` revision in place |
| `hitTestWaferGrid` | Wafer | `O(1)` uniform grid die hit-test |
| `hitTestWaferMm` | Wafer | `O(1)` / `O(log N)` physical millimeter die hit-test |
| `createWaferViewportTransform` | Wafer | Creates aspect-preserving wafer mm-to-CSS transform |
| `projectWaferMmToCss` | Wafer | Projects wafer `(xMm, yMm)` to CSS pixels |
| `unprojectWaferCssToMm` | Wafer | Unprojects CSS pixels to wafer `(xMm, yMm)` |
| `createMutableWaferViewportState` | Wafer | Allocates mutable wafer pan/zoom state |
| `zoomWaferViewportAtCss` | Wafer | Zooms wafer viewport anchored at CSS cursor |
| `panWaferViewportByCss` | Wafer | Pans wafer viewport by CSS delta |
| `createWaferYieldSummary` | Wafer | Allocates reusable `WaferYieldSummary` struct |
| `computeWaferYieldSummary` | Wafer | Computes pass/fail/yield statistics with 0 GC |
| `createWaferHistogramMeta` | Wafer | Allocates reusable wafer histogram metadata |
| `computeWaferHistogram` | Wafer | Computes parametric value histogram into caller counts array |
| `createWaferBinSummaryMeta` | Wafer | Allocates reusable bin summary metadata |
| `computeWaferBinSummary` | Wafer | Aggregates counts per categorical bin code |
| `createWaferRadialProfile` | Wafer | Allocates reusable radial ring profile struct |
| `computeWaferRadialProfile` | Wafer | Computes concentric ring mean/variance from wafer center to edge |
| `createWaferDeltaStats` | Wafer | Allocates reusable wafer-to-wafer delta stats struct |
| `computeWaferDelta` | Wafer | Computes differential statistics between two wafer payloads |
| `MATRIX_AXIS_UNIFORM` | Heatmap | Uniform-step axis kind constant (`0`) |
| `MATRIX_AXIS_MONOTONIC` | Heatmap | Non-uniform monotonic coordinate array axis kind constant (`1`) |
| `MATRIX_HIT_NONE` | Heatmap | Sentinel (`-1`) when a point falls outside matrix bounds |
| `createMatrixDataPayload` | Heatmap | Creates a row-major `MatrixDataPayload` |
| `commitMatrixRevision` | Heatmap | Increments `MatrixDataPayload` revision in place |
| `appendMatrixRow` | Heatmap | Appends a streaming waterfall row in place |
| `getMatrixXAt` | Heatmap | Evaluates physical X coordinate at column index |
| `getMatrixYAt` | Heatmap | Evaluates physical Y coordinate at row index |
| `createMatrixHitResult` | Heatmap | Allocates reusable `MatrixHitResult` struct |
| `hitTestMatrixPoint` | Heatmap | Resolves `(row, col)` from physical `(x, y)` coordinates |
| `hitTestMatrixCss` | Heatmap | Resolves `(row, col)` from CSS pixel coordinates |
| `extractMatrixRowSlice` | Heatmap | Extracts a 1D row slice into a caller `Float32Array` |
| `extractMatrixColSlice` | Heatmap | Extracts a 1D column slice into a caller `Float32Array` |
| `extractMatrixRowToPayload` | Heatmap | Projects a matrix row into a 1D `SpectrumDataPayload` |
| `extractMatrixColToPayload` | Heatmap | Projects a matrix column into a 1D `SpectrumDataPayload` |
| `createMatrixStats` | Heatmap | Allocates reusable `MatrixStats` struct |
| `computeMatrixStats` | Heatmap | Computes finite min/max/mean/NaN counts over a matrix with 0 GC |
| `downsampleMatrix` | Heatmap | Downsamples a 2D matrix into a caller destination buffer |

---

## `@nmdevs/trace-kit-core/worker`

Pure, side-effect-free worker runtime entry point excluding viewport, export, wafer, heatmap, and Node-only code.

### Runtime Exports

| Symbol | Description |
|---|---|
| `lttb` | Largest-Triangle-Three-Buckets decimation kernel |
| `minMaxEnvelope` | Min-Max envelope decimation kernel |
| `minMaxEnvelopeIndices` | Index-emitting Min-Max envelope decimation kernel |
| `DecimationKind` | Wire enum selecting LTTB vs. Min-Max |
| `handleDecimationMessage` | Pure message dispatcher for worker requests |
| `createDecimationWorkerHandler` | Stateful decimation worker handler factory |
| `attachDecimationWorker` | Attaches handler to a `WorkerMessageEndpoint` |
| `attachCurrentDecimationWorker` | Attaches handler to `globalThis` in a DedicatedWorker |

---

## `@nmdevs/trace-kit-core/node`

Isolated Node.js `node:worker_threads` adapter subpath.

### Runtime Exports

| Symbol | Description |
|---|---|
| `adaptNodeWorker` | Adapts a `node:worker_threads` `Worker` to `WorkerLike` with reusable event shell |
| `createNodeWorkerFactory` | Creates a `WorkerFactory` spawning adapted Node worker threads |
| `createNodeParentPortEndpoint` | Adapts `parentPort` (`MessagePort`) to `WorkerMessageEndpoint` |
| `attachNodeDecimationWorker` | Attaches the decimation worker handler to Node `parentPort` |
