# Capability: optical-parameter-extraction

> Changes: `analytical-measurement-markers` (initial, Roadmap Step 13.5 — unit-aware optical FWHM extraction for peaks and transmission notches via exact linear-power-midpoint math, binary64 absolute-coordinate Q-factor/finesse extraction, and native-X / optical-frequency FSR extraction in `@nmdevs/trace-kit-core`).

## Requirements

### Requirement: Unit-Aware Optical FWHM Extraction for Peaks and Transmission Notches
`@nmdevs/trace-kit-core` MUST export `createOpticalFwhmResult(): OpticalFwhmResult` and `extractOpticalFwhm(payload: SpectrumDataPayload, sampleIndex: number, polarity: PeakPolarity, out: OpticalFwhmResult, options?: OpticalFwhmOptions): OpticalFwhmResult` writing into caller-owned `out` with `0` heap allocations and zero transcendental `Math.*` calls inside loops.

1. `OpticalFwhmResult` MUST expose `valid: boolean`, `reason: FwhmFailureReason` (`"none" | "invalid-index" | "non-finite-extremum" | "invalid-baseline" | "gap-before-crossing" | "left-crossing-not-found" | "right-crossing-not-found" | "zero-width"`), `fwhm: number`, `leftX: number`, `rightX: number`, `centerX: number`, `extremumX: number`, `extremumY: number`, `halfLevelY: number`, `baselineY: number`, and `yQuantity: YQuantityKind`.
2. When `options.refineExtremum !== false` (default `true`), `extractOpticalFwhm` MUST refine the vertex via `refineExtremumVertex` (in local stack/scratch scalars) to obtain `extremumX` and `extremumY`; otherwise it MUST use the discrete sample `(xOrigin + x[sampleIndex], y[sampleIndex])`.
3. **Half-level calculation (Option A locked default `thresholdMode: "half-power"`)**:
   - Let `d = resolveDbFactor(options?.yUnit ?? payload.yUnit, options?.dbFactor)` (default `10` for power) and `yQuantity = options?.yQuantity ?? classifyYUnit(options?.yUnit ?? payload.yUnit, options?.yScaleKind)`.
   - For `thresholdMode === "half-power"`:
     - When `yQuantity === "log-db"`: MUST compute the exact linear-power-midpoint level in dB strictly outside loops:
       $$y_{\text{half}} = \max(y_{\text{ext}}, y_{\text{base}}) + d \cdot \log_{10}\!\left(\frac{1 + 10^{-\lvert y_{\text{ext}} - y_{\text{base}} \rvert / d}}{2}\right)$$
       When `polarity === "peak"` and no finite `baselineY` is provided, `baselineY` defaults to `-Infinity` so $y_{\text{half}} = y_{\text{ext}} - d \log_{10}(2)$ (exact $-3.0103\text{ dB}$). When `polarity === "valley"`, a finite `baselineY > extremumY` MUST be provided (or derived from `baseLevelY`); if missing or `baselineY <= extremumY`, `extractOpticalFwhm` MUST return `valid: false, reason: "invalid-baseline"`.
     - When `yQuantity === "linear-power"` or `"linear"`: MUST compute $y_{\text{half}} = (y_{\text{ext}} + y_{\text{base}}) \cdot 0.5$ (defaulting `baselineY` to `0` for positive `"peak"` when omitted; requiring finite `baselineY > extremumY` for `"valley"`).
   - For `thresholdMode === "drop-db"`: MUST compute `yHalf = polarity === "peak" ? extremumY - dropDb : baselineY - dropDb` where `dropDb = options?.dropDb ?? EXACT_HALF_POWER_DB` (enabling configurable `3 dB`, `10 dB`, and `20 dB` OSA bandwidths).
   - For `thresholdMode === "half-prominence"`: MUST compute `yHalf = (extremumY + baselineY) * 0.5` in native Y coordinates (requiring finite `baselineY` strictly on the opposite side of `extremumY`).
4. **Gap-safe sub-sample linear skirt crossings**:
   - Scanning left from `sampleIndex` down to `searchStart` and right from `sampleIndex` up to `searchEnd - 1`:
     - Encountering any `!Number.isFinite(y[i])` before crossing `halfLevelY` MUST abort immediately with `valid = false`, `reason = "gap-before-crossing"`.
     - Failing to cross before hitting `searchStart` or `searchEnd - 1` MUST set `valid = false` with `reason = "left-crossing-not-found"` or `"right-crossing-not-found"`.
     - At each crossing bracket `(i, i + 1)`, MUST compute binary64 linear crossing $x_c = x_i + \frac{y_{\text{half}} - y_i}{y_{i+1} - y_i} (x_{i+1} - x_i)$, setting `fwhm = rightX - leftX` and `centerX = (leftX + rightX) * 0.5`.

#### Scenario: Linear and `dBm` Lorentzian peaks and Gaussian peak recover analytical FWHM within `< 0.1%`
- **GIVEN**: closed-form analytical payloads sampled at `xOrigin = 1550.0 nm`:
  1. Linear Lorentzian peak ($\lambda_0 = 1550.0\text{ nm}$, $\gamma = 0.050\text{ nm}$, `yUnit = "mW"`)
  2. Logarithmic Lorentzian peak ($\lambda_0 = 1550.123\text{ nm}$, $\gamma = 0.020\text{ nm}$, $-10\text{ dBm}$ on $-70\text{ dBm}$ floor, `yUnit = "dBm"`)
  3. Gaussian peak ($\sigma = 0.040\text{ nm}$, theoretical $\text{FWHM} = 2\sqrt{2\ln 2}\,\sigma \approx 0.0941928\text{ nm}$, `yUnit = "mW"`)
- **WHEN**: `extractOpticalFwhm` is called on each peak with default `thresholdMode: "half-power"`
- **THEN**: all three return `valid === true`, `reason === "none"`, and `Math.abs(out.fwhm - theoreticalFwhm) / theoreticalFwhm < 0.001` (`< 0.1%`)

#### Scenario: Deep (`-20 dB`) and shallow (`-3.01 dB`) optical transmission notches recover exact Lorentzian FWHM within `< 0.1%`
- **GIVEN**: ring-resonator / $\pi$-FBG transmission notch payloads $T(\lambda) = 1 - \frac{E}{1 + (2(\lambda - \lambda_0)/\gamma)^2}$ expressed in both linear $T$ (`"a.u."`) and logarithmic $10\log_{10}(T)$ (`"dB"`, `baselineY = 0`) for both a deep notch ($E = 0.99$, `-20 dB`) and a shallow notch ($E = 0.50$, `-3.01 dB`) with $\gamma = 0.040\text{ nm}$
- **WHEN**: `extractOpticalFwhm(payload, notchIdx, "valley", out, { baselineY })` is called on all four fixtures
- **THEN**: every fixture returns `valid === true`, `reason === "none"`, and recovers `out.fwhm` within `< 0.1%` of `0.040 nm` (proving exact linear-power-midpoint math eliminates the `30x` error of naive `yNotch + 3 dB` and handles shallow notches cleanly)

#### Scenario: `"drop-db"` (e.g. `10 dB` / `20 dB` OSA bandwidth) and `"half-prominence"` modes compute their exact specified thresholds
- **GIVEN**: a `dBm` Lorentzian peak (`yPeak = 0 dBm`, `baselineY = -40 dBm`, $\gamma = 0.050\text{ nm}$)
- **WHEN**: `extractOpticalFwhm` is called with `{ thresholdMode: "drop-db", dropDb: 10 }` (theoretical width $3\gamma = 0.150\text{ nm}$) and with `{ thresholdMode: "half-prominence", baselineY: -40 }` (`halfLevelY = -20 dBm`, theoretical width $\sqrt{99}\,\gamma$)
- **THEN**: both return `valid === true` with `out.halfLevelY` matching `-10` and `-20` respectively and `out.fwhm` within `< 0.5%` of their respective analytical widths

#### Scenario: `NaN` gap before crossing aborts cleanly with `"gap-before-crossing"`
- **GIVEN**: a Lorentzian peak payload where a `NaN` gap interrupts the right skirt before reaching `halfLevelY`
- **WHEN**: `extractOpticalFwhm` is called on the peak
- **THEN**: `out.valid === false`, `out.reason === "gap-before-crossing"`, and `Number.isNaN(out.fwhm) === true`

### Requirement: Binary64 Absolute-Coordinate Optical Q-Factor Extraction
`@nmdevs/trace-kit-core` MUST export `createOpticalQFactorResult(): OpticalQFactorResult` and `extractOpticalQFactor(centerX: number, fwhm: number, out: OpticalQFactorResult, options?: OpticalQFactorOptions): OpticalQFactorResult` writing into caller-owned `out` with `0` heap allocations:
1. `OpticalQFactorResult` MUST expose `valid: boolean`, `qFactor: number`, `centerX: number`, `fwhm: number`, `unitConsistent: boolean`, `fwhmHz: number`, and `finesse: number`.
2. `extractOpticalQFactor` MUST require `Number.isFinite(centerX) && centerX > 0 && Number.isFinite(fwhm) && fwhm > 0`, computing $Q = \text{centerX} / \text{fwhm}$ strictly in binary64 absolute physical coordinates (never offset-relative X).
3. `unitConsistent` MUST be `true` when `options?.xUnit` is omitted/empty or classifies as `"wavelength"` or `"frequency"` via `classifyXUnit`.
4. When `classifyXUnit(xUnit).kind === "wavelength"`, `fwhmHz` MUST be computed using the exact cancellation-free spectral delta across `[centerX - fwhm * 0.5, centerX + fwhm * 0.5]` (`Math.abs(deltaFrequencyHz)`); when `kind === "frequency"`, `fwhmHz = fwhm * scaleToSi`; otherwise `fwhmHz = Number.NaN`.
5. When `options?.fsr` is finite and `> 0`, `finesse` MUST equal `options.fsr / fwhm`; otherwise `finesse = Number.NaN`.

#### Scenario: Q-factor, optical frequency linewidth, and cavity finesse match theoretical Lorentzian and Fabry-Pérot values
- **GIVEN**: a Lorentzian resonance at `centerX = 1550.0 nm` with `fwhm = 0.050 nm` (`xUnit = "nm"`, `fsr = 0.800 nm`)
- **WHEN**: `extractOpticalQFactor(1550.0, 0.050, out, { xUnit: "nm", fsr: 0.800 })` is called
- **THEN**: `out.valid === true`, `out.unitConsistent === true`, `out.qFactor === 31_000`, `out.finesse === 16`, and `out.fwhmHz` agrees with $\frac{c_0 \cdot \text{FWHM}}{\lambda_0^2 - (\text{FWHM}/2)^2} \approx 6.23917\text{ GHz}$ within `1e-6` relative error

#### Scenario: Non-positive `centerX` or `fwhm` yields `valid: false` and `NaN` outputs
- **GIVEN**: invalid inputs `(0, 0.05)`, `(1550, 0)`, and `(1550, Number.NaN)`
- **WHEN**: `extractOpticalQFactor` is called for each pair
- **THEN**: every call sets `out.valid === false`, `Number.isNaN(out.qFactor) === true`, `Number.isNaN(out.fwhmHz) === true`, and `Number.isNaN(out.finesse) === true`

### Requirement: Free Spectral Range (FSR) Extraction in Native X Units and Optical Frequency (Hz)
`@nmdevs/trace-kit-core` MUST export `createOpticalFsrResult(): OpticalFsrResult` and `extractOpticalFsr(positions: PeakDetectionResult | ArrayLike<number>, out: OpticalFsrResult, options?: OpticalFsrOptions): OpticalFsrResult` writing into caller-owned `out` with `0` heap allocations and zero transcendental `Math.*` calls inside loops:
1. `OpticalFsrResult` MUST expose `valid: boolean`, `pairCount: number`, `meanFsr: number`, `minFsr: number`, `maxFsr: number`, `stdDevFsr: number`, and `meanFsrHz: number`.
2. When given a `PeakDetectionResult`, `extractOpticalFsr` MUST read `peaks[j].refinedX` (when `options?.useRefined !== false`, else `peaks[j].x`) for `0 <= j < result.count`; when given an `ArrayLike<number>` (e.g., `Float64Array`), it MUST read indices `[0, options?.count ?? positions.length)`.
3. For `count >= 2` with all finite positions in strictly increasing order (`x[j + 1] > x[j]`):
   - Compute adjacent spacings $\Delta x_j = x_{j+1} - x_j$ (writing into optional caller-owned `options.spacingsOut` when provided, up to `spacingsOut.length`, with `0` allocations).
   - Compute `pairCount = count - 1`, `meanFsr`, `minFsr`, `maxFsr`, and two-pass population standard deviation `stdDevFsr = Math.sqrt(sumSqDev / pairCount)` (calling `Math.sqrt` strictly outside loops).
   - When `classifyXUnit(xUnit).kind === "wavelength"` and all $x_j > 0$, compute `meanFsrHz` as the mean of exact cancellation-free adjacent optical frequency spacings $\frac{c_0 \cdot (x_{j+1} - x_j) \cdot s}{(x_j \cdot s) \cdot (x_{j+1} \cdot s)} = \frac{c_0 \cdot (x_{j+1} - x_j)}{s \cdot x_j \cdot x_{j+1}}$; when `kind === "frequency"`, `meanFsrHz = meanFsr * scaleToSi`; otherwise `meanFsrHz = Number.NaN`.
4. When `count < 2`, any position is non-finite, or positions are not strictly increasing, `extractOpticalFsr` MUST set `out.valid = false`, `out.pairCount = 0`, and all numeric statistics to `Number.NaN`.

#### Scenario: Fabry-Pérot Airy comb recovers analytical FSR (nm & GHz), FWHM, and finesse within `< 0.1%`
- **GIVEN**: a closed-form Fabry-Pérot Airy transmission comb $T(\lambda) = \frac{1}{1 + F_c \sin^2(\pi (\lambda - \lambda_0) / \text{FSR})}$ with `xOrigin = 1550.0 nm`, $\text{FSR} = 0.800\text{ nm}$, $F_c = 400$ (theoretical $\text{FWHM} = \frac{2\,\text{FSR}}{\pi}\arcsin(1/\sqrt{F_c}) \approx 0.025468\text{ nm}$, finesse $F \approx 31.41$, $\text{FSR}_\nu \approx 99.83\text{ GHz}$)
- **WHEN**: `detectPeaks`, `extractOpticalFwhm`, `extractOpticalQFactor`, and `extractOpticalFsr` run end-to-end on the payload
- **THEN**: `fsrOut.valid === true`, `fsrOut.meanFsr` is within `< 0.1%` of `0.800 nm`, `fsrOut.meanFsrHz` is within `< 0.1%` of `99.83 GHz`, `fsrOut.stdDevFsr < 1e-4`, `fwhmOut.fwhm` is within `< 0.1%` of `0.025468 nm`, and `qOut.finesse` is within `< 0.1%` of `31.41`

#### Scenario: Zoom and engine invariance produces bit-identical FWHM, Q, and FSR across Canvas2D and WebGL2
- **GIVEN**: a `200_000`-sample optical comb payload rendered on Canvas2D (zoomed in 50x) and WebGL2 (zoomed out to full span, heavily decimated)
- **WHEN**: `detectPeaks`, `extractOpticalFwhm`, `extractOpticalQFactor`, and `extractOpticalFsr` run against the authoritative controller payload in both engine/zoom states
- **THEN**: `Object.is` holds for every reported `fwhm`, `qFactor`, `meanFsr`, and `meanFsrHz` across both states
