# Capability: delta-cursor-math

> Changes: `analytical-measurement-markers` (initial, Roadmap Step 13.5 — physical X/Y unit classification, exact SI constants, cancellation-free $\lambda \leftrightarrow \nu$ spectral conversion, and unit-/scale-aware pairwise delta cursor math in `@nmdevs/trace-kit-core`).

## Requirements

### Requirement: Physical X/Y Unit Classification and Exact SI Constants
`@nmdevs/trace-kit-core` MUST export `SPEED_OF_LIGHT_M_S = 299_792_458` (exact SI value in $\text{m/s}$), `EXACT_HALF_POWER_DB = 3.010299956639812` ($10 \log_{10}(2)$ in binary64), `classifyXUnit(xUnit: string): XUnitClassification`, `classifyYUnit(yUnit: string, yScaleKind?: number): YQuantityKind`, `resolveDbFactor(yUnit: string, override?: number): number`, `createSpectralDeltaResult(): SpectralDeltaResult`, and `convertSpectralDelta(x1: number, x2: number, xUnit: string, out: SpectralDeltaResult): SpectralDeltaResult`.

1. `classifyXUnit` MUST perform case-insensitive trimmed recognition and return a frozen singleton `XUnitClassification` (`{ readonly kind: XUnitKind; readonly scaleToSi: number }`, `0` heap allocations per call):
   - Wavelength (`kind: "wavelength"`): `"m"` (`1`), `"mm"` (`1e-3`), `"um"` / `"µm"` (`1e-6`), `"nm"` (`1e-9`), `"pm"` (`1e-12`), `"fm"` (`1e-15`).
   - Frequency (`kind: "frequency"`): `"hz"` (`1`), `"khz"` (`1e3`), `"mhz"` (`1e6`), `"ghz"` (`1e9`), `"thz"` (`1e12`).
   - All other strings: `{ kind: "other", scaleToSi: Number.NaN }`.
2. `classifyYUnit` MUST classify case-insensitive trimmed Y units into `YQuantityKind`:
   - `"log-db"`: `"db"`, `"dbm"`, `"dbw"`, `"dbc"`, `"dbuw"`, `"dbµw"`, `"dbmw"`, `"db/nm"`, `"dbv"`, `"dbuv"`, `"dbµv"`.
   - `"linear-power"`: `"w"`, `"mw"`, `"uw"`, `"µw"`, `"nw"`, `"pw"`, `"fw"`, `"kw"`, `"a.u."`, `"au"`, `"counts"`, `"cps"`, OR any non-`"log-db"` unit when `yScaleKind === Y_SCALE_KIND_LOG`.
   - `"linear"`: all remaining units (e.g., `"rad"`, `"deg"`, `"ps/nm"`, `"v"`, `"a"`, `""`).
3. `resolveDbFactor(yUnit, override)` MUST return `override` when `Number.isFinite(override) && override > 0`; otherwise MUST return `20` for field/voltage dB units (`"dbv"`, `"dbuv"`, `"dbµv"`) and `10` for all power dB and linear-power units.

#### Scenario: X and Y units classify accurately with case-insensitive trimming and `Y_SCALE_KIND_LOG` awareness
- **GIVEN**: X unit strings `" nm "`, `"µm"`, `"THz"`, `"GHz"`, `"s"` and Y unit strings `"dBm"`, `"dBuV"`, `"mW"`, `"a.u."`, `"rad"`
- **WHEN**: `classifyXUnit`, `classifyYUnit`, and `resolveDbFactor` are called
- **THEN**: `classifyXUnit(" nm ")` returns `{ kind: "wavelength", scaleToSi: 1e-9 }`, `classifyXUnit("THz")` returns `{ kind: "frequency", scaleToSi: 1e12 }`, `classifyXUnit("s")` returns `{ kind: "other", scaleToSi: NaN }`; `classifyYUnit("dBm") === "log-db"` with `resolveDbFactor("dBm") === 10`; `classifyYUnit("dBuV") === "log-db"` with `resolveDbFactor("dBuV") === 20`; `classifyYUnit("mW") === "linear-power"`; `classifyYUnit("rad") === "linear"`, while `classifyYUnit("rad", Y_SCALE_KIND_LOG) === "linear-power"`

### Requirement: Cancellation-Free Exact Spectral $\lambda \leftrightarrow \nu$ Delta Conversion
`convertSpectralDelta(x1, x2, xUnit, out)` MUST compute exact binary64 spectral conversions without catastrophic cancellation (never computing `c0 / l2 - c0 / l1`):
1. When `classifyXUnit(xUnit).kind === "wavelength"` and `Number.isFinite(x1) && Number.isFinite(x2) && x1 > 0 && x2 > 0`:
   - Convert to SI meters $\lambda_1 = x_1 \cdot s$, $\lambda_2 = x_2 \cdot s$ and compute:
     $$\Delta\lambda_{\text{m}} = \lambda_2 - \lambda_1, \qquad \Delta\nu_{\text{Hz}} = \frac{c_0 \cdot (\lambda_1 - \lambda_2)}{\lambda_1 \cdot \lambda_2}$$
     where $c_0 = \text{SPEED\_OF\_LIGHT\_M\_S}$, setting `out.valid = true`.
2. When `classifyXUnit(xUnit).kind === "frequency"` and `Number.isFinite(x1) && Number.isFinite(x2) && x1 > 0 && x2 > 0`:
   - Convert to SI Hertz $\nu_1 = x_1 \cdot s$, $\nu_2 = x_2 \cdot s$ and compute:
     $$\Delta\nu_{\text{Hz}} = \nu_2 - \nu_1, \qquad \Delta\lambda_{\text{m}} = \frac{c_0 \cdot (\nu_1 - \nu_2)}{\nu_1 \cdot \nu_2}$$
     setting `out.valid = true`.
3. When `kind === "other"`, either coordinate is non-finite, or either coordinate is $\le 0$, `convertSpectralDelta` MUST set `out.valid = false`, `out.deltaFrequencyHz = Number.NaN`, and `out.deltaWavelengthM = Number.NaN`.

#### Scenario: Narrow wavelength spacing at `1550 nm` preserves full binary64 precision without cancellation
- **GIVEN**: $\lambda_1 = 1550.0000\text{ nm}$ and $\lambda_2 = 1550.0001\text{ nm}$ (`xUnit = "nm"`, `out = createSpectralDeltaResult()`)
- **WHEN**: `convertSpectralDelta(1550.0, 1550.0001, "nm", out)` is called
- **THEN**: `out.valid === true`, `out.deltaWavelengthM` is within `1e-22` of `1e-13`, and `out.deltaFrequencyHz` agrees with the exact analytical value $-\frac{299792458 \times 10^{-13}}{1.55 \times 10^{-6} \times 1.5500001 \times 10^{-6}} \approx -12\,478\,353.307\text{ Hz}$ within `1e-7` relative error

#### Scenario: Frequency-to-wavelength conversion and non-positive coordinates handle sign and validity cleanly
- **GIVEN**: $\nu_1 = 193.40\text{ THz}$, $\nu_2 = 193.50\text{ THz}$ (`xUnit = "THz"`), and an invalid pair `x1 = 0, x2 = 1550` (`xUnit = "nm"`)
- **WHEN**: `convertSpectralDelta` is called for each pair
- **THEN**: the THz pair returns `out.valid === true`, `out.deltaFrequencyHz` within `1e-3` of `1e11`, and `out.deltaWavelengthM` matching $\frac{c_0(\nu_1 - \nu_2)}{\nu_1 \nu_2} < 0$; the `x1 = 0` pair returns `out.valid === false` with `NaN` deltas

### Requirement: Unit- and Scale-Aware Pairwise `computeMarkerDelta`
`@nmdevs/trace-kit-core` MUST export `createMarkerDeltaResult(): MarkerDeltaResult` and `computeMarkerDelta(x1: number, y1: number, x2: number, y2: number, out: MarkerDeltaResult, options?: MarkerDeltaOptions): MarkerDeltaResult`, mutating and returning `out` with `0` heap allocations and scalar-only transcendental math (strictly outside loops):

1. `MarkerDeltaResult` MUST expose `valid`, `hasXDelta`, `hasYDelta`, `dx`, `absDx`, `dy`, `absDy`, `slope`, `deltaDb`, `linearRatio`, `deltaFrequencyHz`, `deltaWavelengthM`, `yQuantity`, and `dbFactor`.
2. **X delta**: When `Number.isFinite(x1) && Number.isFinite(x2)`, `hasXDelta = true`, `dx = x2 - x1`, `absDx = Math.abs(dx)`, and spectral deltas are populated via `convertSpectralDelta(x1, x2, options?.xUnit ?? "", ...)`. Otherwise `hasXDelta = false` and `dx`, `absDx`, `deltaFrequencyHz`, `deltaWavelengthM` are `NaN`.
3. **Y delta & unit-aware ratio**: When `Number.isFinite(y1) && Number.isFinite(y2)`, `hasYDelta = true`, `dy = y2 - y1`, `absDy = Math.abs(dy)`, `slope = (hasXDelta && dx !== 0) ? dy / dx : Number.NaN`:
   - `yQuantity === "log-db"`: MUST set `deltaDb = dy` (NEVER `10 * Math.log10(y2 / y1)`) and `linearRatio = 10 ** (dy / dbFactor)`.
   - `yQuantity === "linear-power"`: when `y1 > 0 && y2 > 0`, MUST set `linearRatio = y2 / y1` and `deltaDb = dbFactor * Math.log10(linearRatio)`; when `y1 <= 0 || y2 <= 0`, MUST set `linearRatio = Number.NaN` and `deltaDb = Number.NaN` without tainting `dx` or `dy`.
   - `yQuantity === "linear"`: MUST set `linearRatio = y1 !== 0 ? y2 / y1 : Number.NaN` and `deltaDb = Number.NaN`.
4. **Gap partial-validity semantics**: `out.valid` MUST be `hasXDelta && hasYDelta`. If one marker sits on a `NaN` Y-gap while both `x1, x2` are finite, `hasXDelta` MUST remain `true` with valid `dx`, `absDx`, and spectral conversion, while `hasYDelta = false`, `valid = false`, and `dy`, `absDy`, `slope`, `deltaDb`, `linearRatio` MUST all be `NaN`.

#### Scenario: `dBm` delta treats `y2 - y1` directly as dB and derives exact linear power ratio
- **GIVEN**: Marker 1 at `(1550.0 nm, -10.0 dBm)` and Marker 2 at `(1550.8 nm, -13.010299956639812 dBm)` with `options = { xUnit: "nm", yUnit: "dBm" }`
- **WHEN**: `computeMarkerDelta(1550.0, -10.0, 1550.8, -13.010299956639812, out, options)` is called
- **THEN**: `out.valid === true`, `out.yQuantity === "log-db"`, `out.dbFactor === 10`, `out.dx` is `0.8`, `out.dy` is within `1e-12` of `-3.010299956639812`, `out.deltaDb === out.dy`, `out.linearRatio` is within `1e-12` of `0.5`, and `out.deltaFrequencyHz` is negative and within `1e-6` relative error of $-99.83037\text{ GHz}$

#### Scenario: Linear power `mW` delta computes `10 * log10(y2 / y1)` and guards non-positive power safely
- **GIVEN**: Marker 1 at `(1550.0 nm, 4.0 mW)` and Marker 2 at `(1550.5 nm, 1.0 mW)` (and a second pair with `y2 = 0 mW`) with `options = { xUnit: "nm", yUnit: "mW" }`
- **WHEN**: `computeMarkerDelta` is called on both pairs
- **THEN**: the positive pair yields `out.yQuantity === "linear-power"`, `out.linearRatio === 0.25`, and `out.deltaDb` within `1e-12` of `-6.020599913279624`; the `y2 = 0` pair yields `out.valid === true`, `out.dy === -4.0`, `Number.isNaN(out.linearRatio) === true`, and `Number.isNaN(out.deltaDb) === true`

#### Scenario: `NaN` Y-gap preserves X and spectral delta while marking Y delta invalid
- **GIVEN**: Marker 1 at `(1550.0 nm, -10.0 dBm)` and Marker 2 on a gap at `(1550.4 nm, Number.NaN)` with `options = { xUnit: "nm", yUnit: "dBm" }`
- **WHEN**: `computeMarkerDelta(1550.0, -10.0, 1550.4, Number.NaN, out, options)` is called
- **THEN**: `out.hasXDelta === true`, `out.hasYDelta === false`, `out.valid === false`, `out.dx` is `0.4`, `Number.isFinite(out.deltaFrequencyHz) === true`, and `out.dy`, `out.absDy`, `out.slope`, `out.deltaDb`, `out.linearRatio` are all `NaN`
