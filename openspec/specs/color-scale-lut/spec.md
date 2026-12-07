# Capability: color-scale-lut

> Changes: `wafer-die-map` (initial, Roadmap Step 14 — pure ES2022 scientific color-scale LUT math in `@nmdevs/trace-kit-core` (`packages/core/src/colormap/`) and the shared internal WebGL2 `256×1` `RGBA8` LUT texture + GLSL ES 3.00 sampling seam in `@nmdevs/trace-kit-renderers` (`packages/renderers/src/color-scale-gl/`). Designed as the authoritative shared color-scale contract directly reused by Step 14.5 (`spectral-heatmap-engine`)).

## Requirements

### Requirement: Pure ES2022 Scientific Color-Scale Presets With `ColorScale*` Naming and Zero Top-Level Typed-Array Allocations
`@nmdevs/trace-kit-core` (`packages/core/src/colormap/presets.ts`, re-exported from `@nmdevs/trace-kit-core` root `.`) MUST provide `8` perceptually uniform and diverging scientific color-scale presets identified by `COLOR_SCALE_PRESET_IDS`:
`"viridis"`, `"plasma"`, `"inferno"`, `"magma"`, `"cividis"`, `"turbo"`, `"rdbu"`, and `"coolwarm"`.

1. All preset stop definitions MUST be stored as compact plain literal numeric RGB stop tables (or `/*#__PURE__*/ Object.freeze(...)` over plain literals) with **zero top-level `new Uint8Array(...)` / `new Float32Array(...)` allocations** and **zero mutable module-level caches**, ensuring 100% dead-code elimination when unused.
2. All exported symbols MUST use `ColorScale*` naming (`COLOR_SCALE_LUT_ENTRIES = 256`, `COLOR_SCALE_LUT_BYTES = 1024`, `COLOR_SCALE_PRESET_IDS`, `isColorScalePresetId`, `getColorScalePresetStops`, `DEFAULT_NAN_RGBA`, `DEFAULT_EXCLUDED_RGBA`, `DEFAULT_UNDERFLOW_RGBA`, `DEFAULT_OVERFLOW_RGBA`), MUST export zero `*PALETTE` identifiers (`TRACE_PALETTE`, `DEFAULT_PALETTE`, `COLOR_PALETTE`, `PALETTE`), and MUST keep `DEFAULT_*_RGBA` as frozen 4-number `RgbaTuple` literals (`readonly [number, number, number, number]`).
3. `isColorScalePresetId(value)` MUST narrow strictly to the `8` built-in preset IDs, and `getColorScalePresetStops(presetId)` MUST return a deterministic, strictly ascending stop sequence spanning `[0, 1]` with sRGB channels in `[0, 255]`.

#### Scenario: All 8 scientific presets are pure, deterministic, and free of `*PALETTE` exports
- **GIVEN**: the built `@nmdevs/trace-kit-core` root module in a pure ES2022 Node environment with zero DOM/GL globals
- **WHEN**: `COLOR_SCALE_PRESET_IDS`, `isColorScalePresetId`, `getColorScalePresetStops`, and all `DEFAULT_*_RGBA` constants are inspected
- **THEN**: `COLOR_SCALE_PRESET_IDS` equals `["viridis", "plasma", "inferno", "magma", "cividis", "turbo", "rdbu", "coolwarm"]`, every preset's stops start at `0` and end at `1` with valid `[0, 255]` RGB values, none of `TRACE_PALETTE` / `DEFAULT_PALETTE` / `COLOR_PALETTE` / `PALETTE` is exported, and no `new TypedArray` executes at module evaluation time

#### Scenario: `isColorScalePresetId` rejects unknown or malformed identifiers
- **GIVEN**: strings `"jet"`, `"rainbow"`, `""`, and `"VIRIDIS"`
- **WHEN**: `isColorScalePresetId` is called for each value
- **THEN**: it returns `false` for all four non-canonical inputs and `true` for every member of `COLOR_SCALE_PRESET_IDS`

---

### Requirement: Caller-Owned `256×4` `Uint8Array` Continuous and Categorical LUT Builders
`@nmdevs/trace-kit-core` (`packages/core/src/colormap/lut.ts`) MUST provide deterministic `256`-entry straight-alpha `RGBA8` LUT builders:
- `createColorScaleLut()`: allocates and returns a `Uint8Array(1024)` (`COLOR_SCALE_LUT_BYTES`).
- `fillColorScaleLut(spec, out)`: populates a caller-owned `Uint8Array` of length `>= 1024` from either a `ColorScalePresetId` or custom `readonly ColorScaleStop[]` (`>= 2` finite stops sorted monotonically in `[0, 1]`, optional `reverse?: boolean`), linearly interpolating RGBA channels across all `256` entries (`i = 0..255`, `t = i / 255`), rounding and clamping each byte to `[0, 255]`, and returning `out`.
- `fillCategoricalBinLut(entries, fallbackRgba, out)`: populates a caller-owned `Uint8Array(1024)` for up to `256` integer bin codes (`0..255`), filling every unmapped bin index with `fallbackRgba` and writing each declared `CategoricalBinColor` entry `{ bin, rgba }` into slot `bin * 4` without mutating unrelated slots.
- Invalid inputs (`out.length < 1024`, fewer than `2` custom stops, non-monotonic or non-finite stop positions, or out-of-range bin indices outside `[0, 255]`) MUST throw a descriptive `RangeError` at the function boundary before entering any loop.

#### Scenario: Continuous preset LUT fill writes exact endpoint colors and reverses cleanly
- **GIVEN**: a caller-owned `out = createColorScaleLut()` (`Uint8Array(1024)`)
- **WHEN**: `fillColorScaleLut({ preset: "viridis" }, out)` is called, followed by `fillColorScaleLut({ preset: "viridis", reverse: true }, outReversed)`
- **THEN**: `out` has `byteLength === 1024`, index `0` (`[0..3]`) matches viridis dark purple (`[68, 1, 84, 255]` within `±1` LSB), index `255` (`[1020..1023]`) matches viridis yellow (`[253, 231, 37, 255]` within `±1` LSB), and for every `i in 0..255`, `outReversed[i*4 .. i*4+3]` equals `out[(255-i)*4 .. (255-i)*4+3]`

#### Scenario: Custom stop interpolation and categorical bin LUT fill enforce exact slots and boundary validation
- **GIVEN**: a 2-stop custom grayscale ramp `[{ t: 0, rgba: [0, 0, 0, 255] }, { t: 1, rgba: [255, 255, 255, 255] }]`, a categorical table `[{ bin: 1, rgba: [0, 200, 80, 255] }, { bin: 7, rgba: [220, 40, 40, 255] }]` with fallback `[120, 120, 120, 255]`, and an undersized `new Uint8Array(512)`
- **WHEN**: `fillColorScaleLut` and `fillCategoricalBinLut` run on valid `Uint8Array(1024)` buffers and on the undersized buffer
- **THEN**: the custom ramp maps entry `0 -> [0, 0, 0, 255]` and `255 -> [255, 255, 255, 255]`, the categorical LUT maps bin `1` to green, bin `7` to red, and bin `2` to `[120, 120, 120, 255]`, and the undersized buffer throws `RangeError`

---

### Requirement: Deterministic Linear, Logarithmic, Symmetric-Diverging, and Categorical Normalization With Sentinel & Overflow Policies
`@nmdevs/trace-kit-core` (`packages/core/src/colormap/normalize.ts`) MUST expose pure, loop-free scalar normalization and LUT sampling matching the WebGL2 GLSL shader bit-for-bit within floating-point tolerance:
- Mode constants: `COLOR_SCALE_NORM_LINEAR = 0`, `COLOR_SCALE_NORM_LOG = 1`, `COLOR_SCALE_NORM_SYMMETRIC = 2`, `COLOR_SCALE_NORM_CATEGORICAL = 3`.
- Overflow policy constants: `COLOR_SCALE_OVERFLOW_CLAMP = 0`, `COLOR_SCALE_OVERFLOW_CLIP = 1`.
- Status constants: `COLOR_SCALE_STATUS_VALID = 0`, `COLOR_SCALE_STATUS_NAN = 1`, `COLOR_SCALE_STATUS_UNDERFLOW = 2`, `COLOR_SCALE_STATUS_OVERFLOW = 3`, `COLOR_SCALE_STATUS_EXCLUDED = 4`.
- `prepareColorScaleDomain(config)`: precomputes immutable inverse spans and log-domain bounds (`domainMin`, `domainMax`, `invSpan`, `logDomainMin`, `invLogSpan`, `center`, `invHalfSpan`, `normMode`, `overflowMode`) outside any hot loop, guarding degenerate zero-span domains without producing `NaN`/`Infinity`.
- `createColorScaleSampleResult()` & `normalizeColorScaleValue(value, preparedDomain, out)` (writing into caller-owned `ColorScaleSampleResult`):
  1. `NaN` (or non-finite `±Infinity` in linear/log/symmetric when invalid) classifies `status = COLOR_SCALE_STATUS_NAN`.
  2. `COLOR_SCALE_NORM_LINEAR`: `t = (value - domainMin) * invSpan`.
  3. `COLOR_SCALE_NORM_LOG`: `value <= 0` classifies `status = COLOR_SCALE_STATUS_NAN` (never silent `NaN` propagation into LUT index `0`); positive values compute `t = (Math.log10(value) - logDomainMin) * invLogSpan`.
  4. `COLOR_SCALE_NORM_SYMMETRIC`: `t = 0.5 + 0.5 * (value - center) * invHalfSpan`, guaranteeing `value === center` yields exact `t === 0.5`.
  5. `COLOR_SCALE_NORM_CATEGORICAL`: integer bin index `0..255` maps directly to `lutIndex = bin`, out-of-range or negative bins classify as `COLOR_SCALE_STATUS_NAN`.
  6. Under `COLOR_SCALE_OVERFLOW_CLAMP`, `t < 0` clamps to `0` (`lutIndex = 0`) and `t > 1` clamps to `1` (`lutIndex = 255`) with `status = COLOR_SCALE_STATUS_VALID`. Under `COLOR_SCALE_OVERFLOW_CLIP`, `t < 0` classifies `status = COLOR_SCALE_STATUS_UNDERFLOW` and `t > 1` classifies `status = COLOR_SCALE_STATUS_OVERFLOW`.
- `sampleColorScaleLutRgba(lut, sample, nanRgba, excludedRgba, underflowRgba, overflowRgba, outRgba)` MUST write the exact 4-byte RGBA result into caller-owned `outRgba` with zero heap allocation.

#### Scenario: Linear, log, symmetric-diverging, and categorical modes normalize accurately with clamp and clip policies
- **GIVEN**: prepared domains for linear `[10, 20]`, log `[1, 1000]`, symmetric `{ center: 0, halfSpan: 5 }`, and categorical mode, each tested under both `COLOR_SCALE_OVERFLOW_CLAMP` and `COLOR_SCALE_OVERFLOW_CLIP`
- **WHEN**: `normalizeColorScaleValue` evaluates midpoint, boundary, out-of-range, `0`, `-1`, and `NaN` inputs into a reused `ColorScaleSampleResult`
- **THEN**: linear `15 -> t = 0.5`, log `10 -> t = 1/3` and log `0 / -1 -> COLOR_SCALE_STATUS_NAN`, symmetric `0 -> t = 0.5` and `+5 -> t = 1.0` and `-5 -> t = 0.0`, `COLOR_SCALE_OVERFLOW_CLAMP` saturates out-of-range values to `lutIndex` `0` or `255` with `COLOR_SCALE_STATUS_VALID`, and `COLOR_SCALE_OVERFLOW_CLIP` reports `COLOR_SCALE_STATUS_UNDERFLOW` / `COLOR_SCALE_STATUS_OVERFLOW`

#### Scenario: `sampleColorScaleLutRgba` resolves sentinel colors without touching LUT bytes for non-valid statuses
- **GIVEN**: a viridis `Uint8Array(1024)` LUT and distinct sentinel tuples for `nanRgba`, `excludedRgba`, `underflowRgba`, and `overflowRgba`
- **WHEN**: `sampleColorScaleLutRgba` is invoked for each of the five `ColorScaleSampleStatus` codes into a caller-owned 4-byte `Uint8Array`
- **THEN**: `VALID` writes the indexed LUT RGBA entry, while `NAN`, `EXCLUDED`, `UNDERFLOW`, and `OVERFLOW` write their respective sentinel RGBA tuples identically

---

### Requirement: Shared Internal WebGL2 `256×1` `RGBA8` Non-Mipmap LUT Texture & GLSL ES 3.00 Seam (Step 14 + Step 14.5)
`packages/renderers/src/color-scale-gl/` (`gl-lut-context.ts`, `lut-texture.ts`, `color-scale-glsl.ts`, `index.ts`) MUST provide an internal, die-agnostic GPU color-scale LUT pipeline directly reusable by Step 14 (`WebGL2WaferRenderer`) and Step 14.5 (`spectral-heatmap-engine`) without being imported by `.`, `./font`, `./svg`, `./webgl2`, `./controller`, or `./fixtures`:

1. **`Gl2LutContext`**: narrow structural subset of `WebGL2RenderingContext` declaring only the texture, pixel-store, and uniform calls required by the LUT pipeline (`createTexture`, `deleteTexture`, `activeTexture`, `bindTexture`, `texParameteri`, `pixelStorei`, `texImage2D`, `texSubImage2D`, `getUniformLocation`, `uniform1i`, `uniform1f`, `uniform4fv`, and required GL numeric constants).
2. **`createColorScaleLutTexture(gl, initialLut, filterMode?)` and `uploadColorScaleLutTexture(gl, handle, lut, filterMode?)`**:
   - MUST validate `lut.byteLength === 1024`.
   - MUST set `gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)`.
   - MUST allocate a `256 × 1` `GL_RGBA8` `GL_TEXTURE_2D` texture via `texImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, 256, 1, 0, GL_RGBA, GL_UNSIGNED_BYTE, initialLut)`.
   - MUST explicitly configure **non-mipmap** filtering — `GL_TEXTURE_MIN_FILTER` and `GL_TEXTURE_MAG_FILTER` set to `GL_LINEAR` for `"linear"` (continuous) or `GL_NEAREST` for `"nearest"` (categorical) — and MUST explicitly set `GL_TEXTURE_WRAP_S = GL_CLAMP_TO_EDGE` and `GL_TEXTURE_WRAP_T = GL_CLAMP_TO_EDGE` so WebGL2 never treats the `256×1` texture as mipmap-incomplete and never samples opaque black `(0, 0, 0, 1)`.
   - Subsequent LUT updates via `handle.upload(lut, filterMode?)` / `uploadColorScaleLutTexture(...)` MUST use `gl.texSubImage2D(GL_TEXTURE_2D, 0, 0, 0, 256, 1, GL_RGBA, GL_UNSIGNED_BYTE, lut)` (updating `TEXTURE_MIN_FILTER`/`TEXTURE_MAG_FILTER` only when `filterMode` changes) without reallocating texture storage.
   - `handle.bind(textureUnit)` MUST activate `gl.TEXTURE0 + textureUnit` and bind `handle.texture`; `handle.dispose()` MUST delete the texture idempotently.
3. **Reusable GLSL ES 3.00 Contract (`COLOR_SCALE_UNIFORMS_GLSL`, `COLOR_SCALE_LUT_GLSL`, `getColorScaleUniformLocations`, `bindColorScaleUniforms`)**:
   - `COLOR_SCALE_UNIFORMS_GLSL` MUST declare `uniform sampler2D u_lutTex;`, normalization/domain uniforms (`u_csNormMode`, `u_csOverflowMode`, `u_csDomainMin`, `u_csInvSpan`, `u_csLogDomainMin`, `u_csInvLogSpan`, `u_csCenter`, `u_csInvHalfSpan`), and sentinel `vec4` uniforms (`u_csNanColor`, `u_csExcludedColor`, `u_csUnderflowColor`, `u_csOverflowColor`).
   - `COLOR_SCALE_LUT_GLSL` MUST implement `bool isColorScaleNanBits(float v)` using IEEE-754 bit-pattern inspection (`(floatBitsToUint(v) & 0x7F800000u) == 0x7F800000u && (floatBitsToUint(v) & 0x007FFFFFu) != 0u`, **never** calling GLSL `isnan()`), compute log normalization via `log2(v) * LOG10_2`, and expose `vec4 sampleColorScaleLut(float rawValue, uint rawBin, uint statusFlag)` using exact texel-center UV addressing `u = (0.5 + clamp(t, 0.0, 1.0) * 255.0) / 256.0` (continuous) and `u = (float(rawBin) + 0.5) / 256.0` (categorical).
   - `bindColorScaleUniforms(gl, locations, domain, lutTextureUnit, sentinels, scratchFloat4)` MUST bind all uniforms writing normalized `[0, 1]` sentinel floats into caller-owned `scratchFloat4` (`Float32Array(4)`) with zero heap allocations.

#### Scenario: `createColorScaleLutTexture` enforces non-mipmap `256×1` `RGBA8` `CLAMP_TO_EDGE` parameters and uses `texSubImage2D` on updates
- **GIVEN**: a recording fake `Gl2LutContext` and a `Uint8Array(1024)` viridis LUT
- **WHEN**: `const handle = createColorScaleLutTexture(gl, viridisLut, "linear")` runs, followed by `handle.upload(plasmaLut, "nearest")` and `handle.dispose()`
- **THEN**: initial creation records `pixelStorei(UNPACK_ALIGNMENT, 1)`, `texParameteri(TEXTURE_2D, TEXTURE_MIN_FILTER, LINEAR)`, `texParameteri(TEXTURE_2D, TEXTURE_MAG_FILTER, LINEAR)`, `texParameteri(TEXTURE_2D, TEXTURE_WRAP_S, CLAMP_TO_EDGE)`, `texParameteri(TEXTURE_2D, TEXTURE_WRAP_T, CLAMP_TO_EDGE)`, and `texImage2D(..., RGBA8, 256, 1, 0, RGBA, UNSIGNED_BYTE, viridisLut)`; update calls `texSubImage2D` (zero second `texImage2D`) and switches filters to `NEAREST`; and calling `dispose()` twice deletes the texture exactly once

#### Scenario: `COLOR_SCALE_LUT_GLSL` uses `floatBitsToUint` NaN classification and exact texel-center UV addressing without `isnan()`
- **GIVEN**: `COLOR_SCALE_UNIFORMS_GLSL` and `COLOR_SCALE_LUT_GLSL` exported from `packages/renderers/src/color-scale-gl/`
- **WHEN**: their GLSL ES 3.00 source strings are inspected and compiled in a WebGL2 shader program
- **THEN**: `COLOR_SCALE_LUT_GLSL` contains `isColorScaleNanBits`, `floatBitsToUint`, `sampleColorScaleLut`, `0.5 + clamp(`, `/ 256.0`, and `LOG10_2`, contains zero occurrences of `isnan(`, and compiles/links cleanly inside a WebGL2 ES 3.00 fragment shader
