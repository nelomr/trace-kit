# Capability: float-texture-upload

> Changes: `spectral-heatmap-engine` (Step 14.5). New capability (`@nmdevs/trace-kit-renderers/heatmap`).

## Requirements

### Requirement: Primary `R32F` Upload With Zero Extensions and Binary64-Origin Narrowing
`WebGL2HeatmapRenderer` (via `packages/renderers/src/heatmap/webgl2-heatmap-texture.ts`) MUST upload dense matrix data to a WebGL2 `TEXTURE_2D` using core WebGL2 `R32F` (`internalformat = gl.R32F`, `format = gl.RED`, `type = gl.FLOAT`, `GL_TEXTURE_MIN_FILTER = GL_NEAREST`, `GL_TEXTURE_MAG_FILTER = GL_NEAREST`, `GL_TEXTURE_WRAP_S = GL_CLAMP_TO_EDGE`, `GL_TEXTURE_WRAP_T = GL_CLAMP_TO_EDGE`, `GL_UNPACK_ALIGNMENT = 1`) requiring zero optional WebGL2 extensions (`OES_texture_float_linear` MUST NOT be required).
- When `payload.values` is a contiguous `Float32Array` (`rowStride === cols && offset === 0`) and dimensions do not exceed `GL_MAX_TEXTURE_SIZE`, the renderer MUST upload `payload.values` directly with zero intermediate copy.
- When `payload.values` has non-zero `offset` or `rowStride > cols`, the renderer MUST pack rows into a reusable staging `Float32Array` without per-frame allocation.
- When `payload.values` is a `Float64Array`, the renderer MUST subtract a binary64 shader origin baseline (e.g., `payload.valueOrigin` / domain baseline) in float64 before narrowing into the reusable staging `Float32Array`, passing the matching origin offset to shader uniforms so narrow dynamic ranges on large baselines (such as `1550.0001..1550.0005`) retain full 24-bit float32 mantissa precision.
- Changing color-scale parameters (`preset`, `domainMin`, `domainMax`, `normMode`, `overflowMode`, sentinel colors) while in `R32F` mode MUST NOT re-upload the matrix data texture (`0` `texImage2D` / `texSubImage2D` calls on the data texture; only uniform and `256×1` LUT updates).

#### Scenario: Contiguous `Float32Array` uploads zero-copy to `R32F` and color-domain rescale triggers zero data-texture re-uploads
- **GIVEN**: a `WebGL2HeatmapRenderer` against a recording fake WebGL2 context and a contiguous `32×64` `MatrixBuffer` payload
- **WHEN**: `render()` is called once, then `render()` is called again with a different `preset` (`"plasma"`) and updated `domainMin`/`domainMax` at the same `payload.revision`
- **THEN**: the first render issues exactly `1` `texImage2D` call with `R32F`/`RED`/`FLOAT` and `UNPACK_ALIGNMENT = 1` passing `payload.values` directly, and the second render issues `0` `texImage2D`/`texSubImage2D` calls on the matrix data texture

#### Scenario: `Float64Array` matrix with large baseline preserves narrow-range precision via binary64 origin subtraction
- **GIVEN**: a `Float64Array` matrix containing values `1550.0001`, `1550.0003`, `1550.0005` (`valueOrigin: 0`)
- **WHEN**: the texture uploader prepares staging floats for `R32F` upload
- **THEN**: the staged `Float32Array` stores distinct relative deltas (not collapsed to identical `1550.0` float32 values) and passes the matching shader baseline offset so normalized values map to distinct LUT entries

### Requirement: Automatic and Forced `RG8` 4-State Normalized Fallback Encoding
`WebGL2HeatmapRenderer` MUST support `texturePrecision: "auto" | "f32" | "u8"` and expose its resolved `activeTexturePrecision: "r32f" | "rg8"`.
- In `"auto"` mode, if `R32F` texture allocation fails (non-zero `gl.getError()` or capability rejection), the renderer MUST automatically fall back to `RG8` (`internalformat = gl.RG8`, `format = gl.RG`, `type = gl.UNSIGNED_BYTE`, `GL_NEAREST`, `GL_CLAMP_TO_EDGE`, `GL_UNPACK_ALIGNMENT = 1`).
- In `"u8"` mode, the renderer MUST deterministically select `RG8` without attempting `R32F`.
- In `RG8` mode, the CPU encoder MUST pack each cell into a reusable `Uint8Array(rows * cols * 2)` using `@nmdevs/trace-kit-core`'s `normalizeColorScaleValue`:
  - `R` channel (`0..255`): exact 256-level LUT index (`0..255`),
  - `G` channel: exact 4-state status code (`0` = valid, `1` = NaN, `2` = underflow, `3` = overflow).
- Because `RG8` bakes domain normalization into texels, changing color-scale domain/norm/overflow in `RG8` mode MUST re-pack and re-upload the `RG8` data texture cleanly, while changing only the `preset` LUT requires only a `256×1` LUT update.

#### Scenario: Forced `texturePrecision: "u8"` packs exact `RG8` 4-state status bytes for valid, `NaN`, underflow, and overflow cells
- **GIVEN**: a `1×4` matrix `[0.5, NaN, -10, 10]` with domain `[0, 1]` and `overflowMode: "clip"`, rendered with `texturePrecision: "u8"`
- **WHEN**: `WebGL2HeatmapRenderer.render()` uploads the data texture
- **THEN**: `activeTexturePrecision === "rg8"`, `texImage2D` uses `RG8`/`RG`/`UNSIGNED_BYTE`, and the 4 packed texels carry `G` status codes `[0, 1, 2, 3]` respectively with `R = 128` (within `±1`) for the `0.5` valid cell

#### Scenario: `R32F` GL error in `"auto"` mode triggers seamless fallback to `RG8`
- **GIVEN**: a fake WebGL2 context configured to report `GL_INVALID_ENUM` on `R32F` `texImage2D` calls while succeeding on `RG8`
- **WHEN**: `WebGL2HeatmapRenderer` (`texturePrecision: "auto"`) executes `render()`
- **THEN**: the renderer transitions cleanly to `activeTexturePrecision === "rg8"`, uploads the `RG8` texture, completes the draw call without throwing, and remains in `RG8` mode on subsequent frames

### Requirement: Incremental Partial-Row `texSubImage2D` Waterfall Streaming
When `payload.revision !== uploadedRevision`, the allocated texture dimensions match `(payload.rows, payload.cols)` (no downsampling active), and `payload.dirtyRowCount > 0 && payload.dirtyRowCount < payload.rows`, `WebGL2HeatmapRenderer` MUST upload only the dirty row span `[dirtyRowStart, dirtyRowStart + dirtyRowCount)` via `gl.texSubImage2D` rather than reallocating the full texture via `gl.texImage2D`.
- If `dirtyRowStart + dirtyRowCount > payload.rows` (ring-buffer wrap-around), the uploader MUST split the update into at most `2` `gl.texSubImage2D` calls: `[dirtyRowStart, rows)` and `[0, (dirtyRowStart + dirtyRowCount) - rows)`.

#### Scenario: Appending rows issues `texSubImage2D` for only the dirty span and splits ring-wrapped ranges into two calls
- **GIVEN**: a `16×32` `MatrixDataPayload` already uploaded to `WebGL2HeatmapRenderer`
- **WHEN**: `appendMatrixRow` updates row `15` and then row `0` before the next `render()` (a wrapped 2-row dirty window starting at row `15`)
- **THEN**: the renderer issues `0` `texImage2D` calls and exactly `2` `texSubImage2D` calls (1 row at `yoffset = 15`, 1 row at `yoffset = 0`)

### Requirement: `GL_MAX_TEXTURE_SIZE` Automatic Downsampling Guard
At WebGL2 initialization (and after context restoration), `WebGL2HeatmapRenderer` MUST query `gl.getParameter(GL_MAX_TEXTURE_SIZE)`. Whenever `payload.cols > maxTexSize || payload.rows > maxTexSize`, the uploader MUST compute clamped target dimensions `<= maxTexSize`, downsample the matrix into a reusable staging `Float32Array` via `@nmdevs/trace-kit-core`'s `downsampleMatrix`, and upload the downsampled texture so WebGL2 never receives an oversized dimension or emits `GL_INVALID_VALUE`.

#### Scenario: Oversized matrix exceeding `GL_MAX_TEXTURE_SIZE` is automatically downsampled before `texImage2D`
- **GIVEN**: a fake WebGL2 context reporting `GL_MAX_TEXTURE_SIZE = 64` and a `128×16` `MatrixDataPayload`
- **WHEN**: `WebGL2HeatmapRenderer.render()` runs
- **THEN**: `texImage2D` is called with `width <= 64` and `height <= 64` (specifically `height = 64, width = 16`), with zero oversized GL calls

### Requirement: In-Place `WEBGL_lose_context` Rehydration via `webgl2/rehydrate.ts`
`WebGL2HeatmapRenderer` MUST attach a recovery handle via `attachRecoveryHandle` (`packages/renderers/src/webgl2/rehydrate.ts`) using the existing `Symbol.for("trace-kit.webgl2.recovery")` protocol. When `rehydrate()` is invoked after `webglcontextrestored`, the renderer MUST recompile shaders, recreate the VAO, recreate the `256×1` `RGBA8` LUT texture via `createColorScaleLutTexture`, clear cached upload revision state, and re-upload the full matrix data texture from the retained CPU `MatrixDataPayload` onto the exact same `plot` `<canvas>` element.

#### Scenario: `rehydrate()` rebuilds all GPU resources and re-uploads the retained matrix payload in place
- **GIVEN**: a `WebGL2HeatmapRenderer` after an initial `render()` whose recovery handle is retrieved via `getRecoveryHandle(renderer)`
- **WHEN**: `handle.rehydrate()` is invoked followed by `render()`
- **THEN**: the shader program, VAO, `256×1` LUT texture, and full matrix data texture are recreated and re-uploaded from the retained `MatrixDataPayload` without replacing the `plot` canvas
