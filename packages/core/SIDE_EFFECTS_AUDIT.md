# Side-Effects Audit — `@nmdevs/trace-kit-core`

`package.json` declares `"sideEffects": false`. That is a **correctness assertion**, not a
formality: a false claim here produces silently broken consumer builds once a bundler
tree-shakes modules on the assumption that importing them for side effects alone is safe to
elide. This file is the audit backing that assertion.

**Rule**: every file listed below must perform no top-level side effect — no code that runs
at module-evaluation time and has an externally observable effect (mutating a global, writing
to `console`, registering a listener, touching `process`, throwing, etc.) outside of defining
and exporting bindings.

`packages/core/test/side-effects-audit.test.ts` asserts **set equality in both directions**
between the file list below and the actual files under `src/`: a file removed from `src` but
left listed here fails the check, exactly as a file added to `src` but missing from this list
does. The audit cannot silently go stale in either direction.

## Audited files

| File | Side-effect-free? | Notes |
|---|---|---|
| `src/index.ts` | Yes | Pure public re-export barrel — every binding is `export … from './…js'`. No code runs at module-evaluation time. |
| `src/worker.ts` | Yes | Pure `@nmdevs/trace-kit-core/worker` subpath re-export barrel — exports worker handler functions, wire types, `DecimationKind`, and decimation kernels only. No code runs at module-evaluation time. |
| `src/node/index.ts` | Yes | Isolated `@nmdevs/trace-kit-core/node` adapter exporting `adaptNodeWorker`, `createNodeWorkerFactory`, `createNodeParentPortEndpoint`, and `attachNodeDecimationWorker` only; no worker is spawned at import time. |
| `src/version.ts` | Yes | Declares and exports the `VERSION` constant only. No side effect at module scope. |
| `src/buffers/brand.ts` | Yes | `declare const … : unique symbol` brand tags plus pure functions (assert/narrow/allocate). No code runs at module-evaluation time. |
| `src/decimation/min-max.ts` | Yes | Exports the `minMaxEnvelope` function only. No code runs at module-evaluation time. |
| `src/decimation/lttb.ts` | Yes | Exports the `lttb` function only. No code runs at module-evaluation time. |
| `src/decimation/min-max-indices.ts` | Yes | Exports the `minMaxEnvelopeIndices` function only. No code runs at module-evaluation time. |
| `src/decimation/selection.ts` | Yes | Exports the `DecimationAlgorithm`/`DecimationSelection`/`LttbSelection`/`MinMaxSelection` types and the `resolveDecimationParameter` function only. No code runs at module-evaluation time. |
| `src/decimation/index.ts` | Yes | Internal re-export barrel for the decimation algorithms and selection types only. No code runs at module-evaluation time. |
| `src/payload/spectrum-data-payload.ts` | Yes | Exports the `SpectrumDataPayload` type and the `commitPayloadRevision`/`isCursorCurrent` functions. No code runs at module-evaluation time. |
| `src/payload/trace-collection.ts` | Yes | Exports the `TraceStyle`/`TraceEntry`/`TraceCollection` types and the `createTraceCollection`/`withTraceAxis`/`withTraceStyle`/`resolveTraceAxisIndices` functions only. No code runs at module-evaluation time. |
| `src/transport/ownership.ts` | Yes | Exports lease pack/unpack functions and phantom-typed lease/enum declarations only. No code runs at module-evaluation time. |
| `src/transport/backpressure.ts` | Yes | Exports the stats-contract types, enums and pure functions (`createTransportStats`, `readStatsInto`, `deriveHealth`) only. No code runs at module-evaluation time. |
| `src/transport/capabilities.ts` | Yes | Exports `detectTransportCapabilities`/`selectBufferBacking` functions and the `BufferBacking` enum; every global reference lives inside a function body. No code runs at module-evaluation time. |
| `src/transport/decimation-port.ts` | Yes | Exports the `DecimationPort` interface family and enums only. No code runs at module-evaluation time. |
| `src/transport/buffer-pool.ts` | Yes | Exports the `createBufferPool` factory and its types only; all state lives inside the factory's closure, constructed on call. No code runs at module-evaluation time. |
| `src/transport/sync-port.ts` | Yes | Exports the `createSyncDecimationPort` factory only. No code runs at module-evaluation time. |
| `src/transport/streaming-contract.ts` | Yes | Exports streaming types, constants, pure factories, and allocation-free incremental ingest/invalidation functions; module-level `TierResult` constants are immutable literals only. No side effect runs at module-evaluation time. |
| `src/transport/materialize.ts` | Yes | Exports allocation-free `materializeBucketsToPayload` and `materializeTier3ToPayload` functions only. No code runs at module-evaluation time. |
| `src/transport/window-invalidation.ts` | Yes | Exports the `createStreamingInvalidationAdapter` and `createWindowDecimationAdapter` factories and their option/handle types only; all mutable adapter state is constructed inside each factory on call. No code runs at module-evaluation time. |
| `src/transport/worker-channel.ts` | Yes | Exports DOM-free structural worker contracts and wire-protocol discriminated union types only; emits zero runtime code. |
| `src/transport/sab-channel.ts` | Yes | Exports numeric layout constants and SPSC SAB channel functions only; all `SharedArrayBuffer` allocations happen inside `createSabChannel` on call. No side effect runs at module-evaluation time. |
| `src/transport/worker-handler.ts` | Yes | Exports pure `handleDecimationMessage`, `createDecimationWorkerHandler`, `attachDecimationWorker`, and `attachCurrentDecimationWorker` functions only; never registers listeners or accesses globals at module scope. |
| `src/transport/worker-port.ts` | Yes | Exports the `createWorkerDecimationPort` factory and its config type only; the module-level `DISPOSE_MESSAGE` object is a static immutable literal. All worker and pool state is constructed inside the factory on call. |
| `src/transport/index.ts` | Yes | Pure public re-export barrel for the transport surface — every binding is `export … from './…js'`. No code runs at module-evaluation time. |
| `src/viewport/transform.ts` | Yes | Exports the `ViewportTransform`/`CreateViewportTransformOptions` types and the `createViewportTransform`/`projectX`/`projectAbsoluteX`/`projectY`/`unprojectX`/`unprojectY`/`isInsidePlotArea`/`transformMatchesPayload` functions only. No code runs at module-evaluation time. |
| `src/viewport/ticks.ts` | Yes | Exports the `selectTicks`/`selectLogTicks` functions only; the module-level `NICE_STEPS` array is a frozen-by-convention constant read, never mutated. No code runs at module-evaluation time beyond that literal's construction. |
| `src/viewport/axes.ts` | Yes | Exports the `YAxisRegistration`/`SharedViewportOptions` types, the `AXIS_SIDE_LEFT` constant, and the `createAxisTransforms` function only. No code runs at module-evaluation time. |
| `src/viewport/index.ts` | Yes | Internal re-export barrel for the viewport module only. No code runs at module-evaluation time. |
| `src/viewport/window.ts` | Yes | Exports the `SampleSpan`/`SampleWindowOptions` types and the `createSampleSpan`/`resolveSampleWindow` functions only. No code runs at module-evaluation time. |
| `src/viewport/interaction.ts` | Yes | Exports numeric constants, viewport interaction types, and pure zero-allocation scalar functions (`createMutableViewportDomain`, `createPanGestureSnapshot`, `capturePanGestureSnapshot`, `computeUlpMinSpan`, `clampViewportDomain`, `computeZoomDomain`, `computePanDomain`, `computeBoxZoomDomain`) only. No code runs at module-evaluation time. |
| `src/export/number-format.ts` | Yes | Exports the internal `formatExportNumber` function only (not part of the root entry). No code runs at module-evaluation time. |
| `src/export/csv.ts` | Yes | Exports the `CsvTraceSource`/`CsvExportOptions` types, the `CSV_DEFAULT_ROWS_PER_CHUNK` constant and the `exportCsv` function; the module-level `NEEDS_QUOTING` regular expression has no `g`/`y` flag and so carries no state. No code runs at module-evaluation time beyond that literal. |
| `src/export/binary-export.ts` | Yes | Exports the `BinaryArrayExport` type only; it emits no runtime code. |
| `src/export/npy.ts` | Yes | Exports the `NpyArrayKind`/`NpyExportOptions` types, the `NPY_DEFAULT_CHUNK_BYTES` constant and the `exportNpy`/`buildNpyHeader` functions; the scratch buffer is allocated per export inside the generator, never at module level. No code runs at module-evaluation time. |
| `src/export/index.ts` | Yes | Internal re-export barrel for the export module only. No code runs at module-evaluation time. |
| `src/a11y/types.ts` | Yes | Exports DOM-free accessibility projection interfaces and union types only; emits zero runtime code. |
| `src/a11y/number-format.ts` | Yes | Exports pure, locale-independent formatting functions (`formatA11yNumber` and internal precision helpers) only. No code runs at module-evaluation time. |
| `src/a11y/project-table.ts` | Yes | Exports numeric row-budget constants (`DEFAULT_A11Y_MAX_ROWS`, `MIN_A11Y_ROWS`, `MAX_A11Y_ROWS`) and pure functions (`projectA11yTable`, `formatA11yDomainSummary`) only. No code runs at module-evaluation time beyond primitive constant bindings. |
| `src/a11y/index.ts` | Yes | Internal re-export barrel for the accessibility projection module only. No code runs at module-evaluation time. |
| `src/sync/sync-bus.ts` | Yes | Exports pure ES2022 zero-DOM crosshair and range sync bus types and `createCrosshairSyncBus`/`snapshotCrosshairState`/`snapshotRangeState`/`allocateSourceId` functions only; the module-level `EMPTY_LISTENERS` and `EMPTY_RANGE_LISTENERS` arrays are immutable literals and `nextSourceCounter` is incremented strictly on call. No side effect runs at module-evaluation time. |
| `src/sync/nearest-sample.ts` | Yes | Exports pre-decimation binary64 nearest-sample readout types and `createSampleReadout`/`createTraceSampleReadout`/`resolveNearestSample`/`resolveTraceCollectionReadout` functions only. No side effect runs at module-evaluation time. |
| `src/sync/broadcast-bridge.ts` | Yes | Exports pure structural `BroadcastChannelLike` dual-channel wire types (`CrosshairWireEnvelope`, `RangeWireEnvelope`, `SyncWireEnvelope`) and `attachBroadcastSync` function only; never accesses global `BroadcastChannel` or `globalThis`. No side effect runs at module-evaluation time. |
| `src/sync/index.ts` | Yes | Internal re-export barrel for the sync module only. No code runs at module-evaluation time. |
| `src/analysis/units.ts` | Yes | Exports physical constants (`SPEED_OF_LIGHT_M_S`, `EXACT_HALF_POWER_DB`), frozen singleton `XUnitClassification` records, and pure unit classification / spectral delta conversion functions (`classifyXUnit`, `classifyYUnit`, `resolveDbFactor`, `createSpectralDeltaResult`, `convertSpectralDelta`) only. No externally observable side effect runs at module-evaluation time. |
| `src/analysis/interpolation.ts` | Yes | Exports pre-decimation O(log N) binary64 linear interpolation and 3-point non-uniform Lagrange vertex refinement types and pure functions (`createInterpolatedSample`, `interpolateSampleAtX`, `createRefinedExtremum`, `refineExtremumVertex`) only. No code runs at module-evaluation time. |
| `src/analysis/markers.ts` | Yes | Exports pure domain `MarkerAnchor` types and zero-allocation evaluation functions (`createMarkerAnchor`, `createEvaluatedMarker`, `evaluateMarkerAnchor`, `evaluateMarkerAnchorOnCollection`) only; zero hidden module scratch or global access. No code runs at module-evaluation time. |
| `src/analysis/delta.ts` | Yes | Exports unit/scale-aware pairwise delta types and pure functions (`createMarkerDeltaResult`, `computeMarkerDelta`) only. No code runs at module-evaluation time. |
| `src/analysis/peaks.ts` | Yes | Exports O(N) streaming monotonic-stack prominence peak/valley detection types and pure functions (`createPeakDetectionScratch`, `createPeakDetectionResult`, `detectPeaks`) only; all scratch buffers are allocated on call. No code runs at module-evaluation time. |
| `src/analysis/optical.ts` | Yes | Exports unit-aware optical FWHM, Q-factor, and FSR types and pure functions (`createOpticalFwhmResult`, `createOpticalQFactorResult`, `createOpticalFsrResult`, `extractOpticalFwhm`, `extractOpticalQFactor`, `extractOpticalFsr`) only. No code runs at module-evaluation time. |
| `src/analysis/index.ts` | Yes | Internal re-export barrel for the analysis module only. No code runs at module-evaluation time. |
| `src/colormap/presets.ts` | Yes | Exports `COLOR_SCALE_PRESET_IDS`, `isColorScalePresetId`, `getColorScalePresetStops`, and 8 scientific preset stop tables as `/*#__PURE__*/ Object.freeze` plain literal RGB arrays with zero top-level `new TypedArray` allocations and zero mutable module caches. |
| `src/colormap/normalize.ts` | Yes | Exports color-scale normalization/overflow/status constants, `/*#__PURE__*/ Object.freeze` `DEFAULT_*_RGBA` literal tuples, and pure loop-free scalar functions (`createColorScaleSampleResult`, `prepareColorScaleDomain`, `normalizeColorScaleValue`) only. No side effect runs at module-evaluation time. |
| `src/colormap/lut.ts` | Yes | Exports `COLOR_SCALE_LUT_ENTRIES`, `COLOR_SCALE_LUT_BYTES`, and pure caller-owned LUT builder/sampler functions (`createColorScaleLut`, `fillColorScaleLut`, `fillCategoricalBinLut`, `sampleColorScaleLutRgba`) only; all `Uint8Array` buffers are allocated strictly on call. |
| `src/colormap/index.ts` | Yes | Internal re-export barrel for the colormap module only. No code runs at module-evaluation time. |
| `src/wafer/geometry.ts` | Yes | Exports `SEMI_WAFER_DIAMETERS_MM` (`/*#__PURE__*/ Object.freeze` literal tuple) and pure `createWaferGeometry` validator/factory only. No side effect runs at module-evaluation time. |
| `src/wafer/payload.ts` | Yes | Exports wafer die status constants, `WAFER_HIT_NONE`, and pure SoA payload builders (`createWaferMapPayload`, `generateWaferGridPayload`, `commitWaferMapRevision`) only; all typed arrays are allocated strictly on call. |
| `src/wafer/hit-test.ts` | Yes | Exports `WAFER_HIT_NONE` and zero-allocation $O(1)$ / $O(\log C + \log R)$ spatial hit-testing functions (`hitTestWaferGrid`, `hitTestWaferMm`) only. No code runs at module-evaluation time. |
| `src/wafer/viewport.ts` | Yes | Exports 1:1 mm isotropic wafer viewport types and pure allocation-free projection/pan/zoom functions (`createWaferViewportTransform`, `projectWaferMmToCss`, `unprojectWaferCssToMm`, `createMutableWaferViewportState`, `zoomWaferViewportAtCss`, `panWaferViewportByCss`) only. No code runs at module-evaluation time. |
| `src/wafer/analytics.ts` | Yes | Exports caller-owned result factories and zero-allocation wafer spatial analytics kernels (`computeWaferYieldSummary`, `computeWaferHistogram`, `computeWaferBinSummary`, `computeWaferRadialProfile`, `computeWaferDelta`) only; all buffers are allocated strictly on call. |
| `src/wafer/index.ts` | Yes | Internal re-export barrel for the wafer module only. No code runs at module-evaluation time. |
| `src/heatmap/payload.ts` | Yes | Exports `MATRIX_AXIS_UNIFORM`, `MATRIX_AXIS_MONOTONIC`, `MATRIX_HIT_NONE`, and pure matrix payload/coordinate/revision functions (`createMatrixDataPayload`, `commitMatrixRevision`, `appendMatrixRow`, `getMatrixXAt`, `getMatrixYAt`) only; zero top-level `new TypedArray` allocations. |
| `src/heatmap/hit-test.ts` | Yes | Exports `createMatrixHitResult` and zero-allocation `hitTestMatrixPoint`/`hitTestMatrixCss` functions only. No code runs at module-evaluation time. |
| `src/heatmap/slice.ts` | Yes | Exports zero-allocation cross-section slice extractors (`extractMatrixRowSlice`, `extractMatrixColSlice`, `extractMatrixRowToPayload`, `extractMatrixColToPayload`) only. No code runs at module-evaluation time. |
| `src/heatmap/stats.ts` | Yes | Exports `createMatrixStats` and single-pass Welford `computeMatrixStats` only. No code runs at module-evaluation time. |
| `src/heatmap/downsample.ts` | Yes | Exports deterministic zero-allocation block reducer `downsampleMatrix` only. No code runs at module-evaluation time. |
| `src/heatmap/index.ts` | Yes | Internal re-export barrel for the heatmap module only. No code runs at module-evaluation time. |
