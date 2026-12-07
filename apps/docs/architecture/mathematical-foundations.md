# Mathematical Foundations

`@nmdevs/trace-kit-core` implements pure ES2022, zero-DOM numerical algorithms engineered for deterministic accuracy and zero heap allocation on hot paths. Every kernel writes into caller-owned typed buffers or reusable result structures.

## Decimation Kernels & Gap Sentinels

When rendering $10^5$–$10^6$ samples onto a ~1,000 CSS pixel viewport, TraceKit provides two complementary `O(N)` decimation kernels plus an index-preserving variant:

| Function | Output | Best Use Case | Visual Invariant |
|---|---|---|---|
| `lttb(x, y, length, threshold, outIndices)` | `IndexBuffer` (`Int32Array`) | Smooth physical curves, low-noise spectra | Maximizes triangle area per bucket to preserve visual shape |
| `minMaxEnvelope(x, y, length, buckets, outX, outY)` | `XBuffer`, `YBuffer` | High-frequency noise, narrow spikes/notches | Preserves exact minimum and maximum sample per pixel column |
| `minMaxEnvelopeIndices(x, y, length, buckets, outIndices)` | `IndexBuffer` (`Int32Array`) | Index-addressed pipelines & renderer parity | Emits chronological min/max sample indices per bucket |

Use `resolveDecimationParameter(selection, plotWidthCss)` to translate a `DecimationSelection` (`LttbSelection | MinMaxSelection`) into an exact bucket or point threshold for the active plot width.

### Gap Sentinels (`BREAK_INDEX`)

Non-finite samples (`NaN`, `±Infinity`) represent sensor dropouts or out-of-range measurements. Rather than fabricating connecting lines across missing data, TraceKit's index-emitting kernels write the exported constant `BREAK_INDEX` (`-1`) into the `IndexBuffer`:

```ts
import {
  BREAK_INDEX,
  allocateIndexBuffer,
  lttb,
  minMaxEnvelopeIndices,
} from "@nmdevs/trace-kit-core";

const outIndices = allocateIndexBuffer(2048);
const written = minMaxEnvelopeIndices(payload.x, payload.y, payload.length, 1024, outIndices);

for (let i = 0; i < written; i++) {
  const sampleIdx = outIndices[i]!;
  if (sampleIdx === BREAK_INDEX) {
    // Pen up: start a new polyline segment on the next valid sample
    continue;
  }
  const sx = payload.x[sampleIdx]!;
  const sy = payload.y[sampleIdx]!;
}
```

Both `Canvas2DRenderer` (`buildTracePath`) and `WebGL2FigureRenderer` respect `BREAK_INDEX` uniformly so gapped traces match pixel-for-pixel across backends.

## Logarithmic & Multi-Axis Viewport Transforms

`ViewportTransform` maps between physical signal domains (`xOrigin + x`, `y`) and CSS pixel coordinates across both linear (`Y_SCALE_KIND_LINEAR`) and base-10 logarithmic (`Y_SCALE_KIND_LOG`) Y scales:

- **`createViewportTransform(options)`**: Constructs a single-axis transform with `projectX`, `projectAbsoluteX`, `projectY`, `unprojectX`, `unprojectY`, `isInsidePlotArea`, and `transformMatchesPayload`.
- **`createAxisTransforms(shared, yAxes)`**: Constructs a synchronized array of `ViewportTransform` instances for multi-axis `TraceCollection` overlays (left-stacked `AXIS_SIDE_LEFT` axes, mixing linear `dBm` and log `mW` traces).
- **`selectTicks` / `selectLogTicks`**: Generates human-readable major tick arrays for linear and logarithmic axes without allocating per-frame intermediate arrays when cached by domain.
- **Domain Arithmetic & Constraints**: `computeZoomDomain`, `computePanDomain`, `computeBoxZoomDomain`, `clampViewportDomain`, and `computeUlpMinSpan` prevent IEEE-754 binary64 precision collapse (bounded by `ULP_MIN_SPAN_FACTOR`, `LOG_EXPONENT_MIN`, `LOG_EXPONENT_MAX`, and `DEFAULT_MIN_LOG_DECADES_Y`).

```ts
import {
  AXIS_SIDE_LEFT,
  Y_SCALE_KIND_LINEAR,
  Y_SCALE_KIND_LOG,
  createAxisTransforms,
  projectAbsoluteX,
  projectY,
} from "@nmdevs/trace-kit-core";

const transforms = createAxisTransforms(
  {
    xOrigin: 1550,
    xMin: 1545,
    xMax: 1555,
    plotLeft: 64,
    plotTop: 16,
    plotWidth: 720,
    plotHeight: 340,
  },
  [
    { id: "power-dbm", side: AXIS_SIDE_LEFT, scaleKind: Y_SCALE_KIND_LINEAR, yMin: -80, yMax: 0, unit: "dBm" },
    { id: "power-mw", side: AXIS_SIDE_LEFT, scaleKind: Y_SCALE_KIND_LOG, yMin: 1e-8, yMax: 1, unit: "mW" },
  ],
);

const px = projectAbsoluteX(transforms[0]!, 1550.0001);
const py = projectY(transforms[0]!, -18.5);
```

## Pre-Decimation Optical Metrology

Every analytical measurement in TraceKit executes on the **full-resolution `SpectrumDataPayload`** — never on decimated screen coordinates — so narrow optical features (such as a `4.0 pm` π-phase-shifted FBG notch inside a 120,000-sample sweep) retain full binary64 precision.

### Sub-Sample Interpolation & Vertex Refinement

- **`interpolateSampleAtX(payload, xAbs, out, options)`**: Binary-searches the monotonic X axis and computes exact sub-sample binary64 linear interpolation into a reusable `createInterpolatedSample()` struct.
- **`refineExtremumVertex(payload, sampleIndex, out)`**: Applies 3-point Lagrange quadratic interpolation around a discrete extremum to resolve sub-sample peak or notch center wavelengths into a `createRefinedExtremum()` struct.

### Streaming O(N) Peak & Valley Prominence Detection

`detectPeaks(payload, options, scratch, out)` identifies peaks (`polarity: "peak"`) or notches (`polarity: "valley"`) in a single `O(N)` pass using a caller-owned `createPeakDetectionScratch(capacity)` buffer and `createPeakDetectionResult(maxPeaks)` output struct, ranking extrema by topographic prominence (`minProminence`) and enforcing `minDistance`.

### Optical Parameter Extraction (FWHM, Q-Factor, Finesse, FSR)

| Function | Formula / Definition | Reusable Output Factory |
|---|---|---|
| `extractOpticalFwhm` | Half-power crossing width Δλ (`EXACT_HALF_POWER_DB ≈ 3.0103 dB` or 50% linear power) with sub-sample linear crossing interpolation | `createOpticalFwhmResult()` |
| `extractOpticalQFactor` | Loaded quality factor `Q = λ₀ / Δλ`, frequency bandwidth `Δν = (c / λ₀²) · Δλ` (`SPEED_OF_LIGHT_M_S = 299_792_458 m/s`) | `createOpticalQFactorResult()` |
| `extractOpticalFsr` | Free Spectral Range `FSR = |λ₂ − λ₁|` (wavelength and optical frequency Δν) plus cavity finesse `F = FSR / Δλ` | `createOpticalFsrResult()` |

Unit conversion helpers (`classifyXUnit`, `classifyYUnit`, `resolveDbFactor`, `convertSpectralDelta`) automatically handle `nm`, `pm`, `µm`, `THz`, `GHz`, `MHz`, `dBm`, `dB`, `mW`, and `W`.

## Scientific Color Scales & 256-Entry LUTs

TraceKit's 2D spatial engines (Wafer Die Maps and Spectral Heatmaps) share a single zero-allocation colormap subsystem in `@nmdevs/trace-kit-core`:

- **Presets (`COLOR_SCALE_PRESET_IDS`)**: Perceptually uniform sequential and diverging scales (`viridis`, `plasma`, `inferno`, `magma`, `cividis`, `turbo`, `coolwarm`, `rdbu`, `grayscale`, `thermal`), queryable via `isColorScalePresetId` and `getColorScalePresetStops`.
- **256×1 RGBA8 LUT (`COLOR_SCALE_LUT_ENTRIES = 256`, `COLOR_SCALE_LUT_BYTES = 1024`)**: Allocated once with `createColorScaleLut()` and populated via `fillColorScaleLut(lut, stops)` or `fillCategoricalBinLut(lut, bins)`.
- **Normalization Modes**: `COLOR_SCALE_NORM_LINEAR`, `COLOR_SCALE_NORM_LOG`, `COLOR_SCALE_NORM_SYMMETRIC`, and `COLOR_SCALE_NORM_CATEGORICAL`, with `COLOR_SCALE_OVERFLOW_CLAMP` or `COLOR_SCALE_OVERFLOW_CLIP`.
- **Zero-GC Sampling**: `prepareColorScaleDomain` precomputes scale reciprocals; `normalizeColorScaleValue` and `sampleColorScaleLutRgba` map any scalar into an RGBA tuple + status (`COLOR_SCALE_STATUS_VALID`, `COLOR_SCALE_STATUS_NAN`, `COLOR_SCALE_STATUS_UNDERFLOW`, `COLOR_SCALE_STATUS_OVERFLOW`, `COLOR_SCALE_STATUS_EXCLUDED`) with zero heap allocation.
