---
"@trace-kit/core": patch
"@trace-kit/renderers": patch
---

Add analytical measurement markers, peak/valley prominence detection, and optical metrology (Step 13.5):

- **`@trace-kit/core`**: Add pure ES2022, zero-allocation analysis modules (`src/analysis/*`, +26 runtime exports, +29 public types) for physical SI unit classification, cancellation-free wavelength↔frequency spectral deltas, pre-decimation binary64 sub-sample interpolation and 3-point Lagrange vertex refinement, domain-pinned marker anchoring, unit/scale-aware pairwise delta cursor math, single-pass $O(N)$ streaming monotonic-stack peak & valley prominence detection with `NaN` gap isolation and in-place iterative heapsort distance suppression, and unit-aware optical FWHM (exact linear-power-midpoint in dB/linear), Q-factor, finesse, and FSR extraction. Enforced by ESLint hot-path rules and a `--expose-gc` 0-GC gate.
- **`@trace-kit/renderers/controller`**: Notify layout subscribers once on discrete in-place `commitPayloadRevision` updates in `SpectrumEngineController` (zero steady-state overhead) and add opt-in compositor-layer `MeasurementMarkerOverlay` (`zIndex: 25`, `translate3d`, zero canvas repaints) and `MeasurementMarkerController` (`+3` runtime exports, `+11` public types) with pin drag arbitration, focus-scoped `[`/`]`/`Delete` keyboard stepping, dual-Y projection, and `CrosshairSyncBus` range integration. Preserves zero-touch `+0 B` gz runtime adapters in `@trace-kit/vue` and `@trace-kit/react` and all 11 Step 12 tree-shaking gzipped ceilings.
