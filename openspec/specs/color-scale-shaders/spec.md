# Capability: color-scale-shaders

> Changes: `spectral-heatmap-engine` (Step 14.5). New capability (`@nmdevs/trace-kit-renderers/heatmap` reusing `packages/renderers/src/color-scale-gl/*`).

## Requirements

### Requirement: Verbatim Reuse of `packages/renderers/src/color-scale-gl/*` With Zero Duplication
`WebGL2HeatmapRenderer` and `packages/renderers/src/heatmap/webgl2-heatmap-shaders.ts` MUST reuse `packages/renderers/src/color-scale-gl/*` (`createColorScaleLutTexture`, `uploadColorScaleLutTexture`, `COLOR_SCALE_UNIFORMS_GLSL`, `COLOR_SCALE_LUT_GLSL`, `getColorScaleUniformLocations`, `bindColorScaleUniforms`) verbatim. The `src/heatmap/` directory MUST NOT duplicate LUT texture creation, IEEE-754 `isColorScaleNanBits` bit-testing, or `sampleColorScaleLut` GLSL code.

#### Scenario: Heatmap WebGL2 shader and renderer consume `color-scale-gl` directly with zero duplicated LUT logic
- **GIVEN**: `packages/renderers/src/heatmap/webgl2-heatmap-shaders.ts` and `packages/renderers/src/heatmap/webgl2-heatmap-renderer.ts`
- **WHEN**: their imports and generated fragment shader source are inspected
- **THEN**: both import from `../color-scale-gl/index.js`, the fragment shader embeds `COLOR_SCALE_UNIFORMS_GLSL` and `COLOR_SCALE_LUT_GLSL` directly, and no duplicate `isColorScaleNanBits` or `256×1` LUT creation helper exists under `src/heatmap/`

### Requirement: Dual-Mode `R32F` / `RG8` Fragment Shader With 4-Tap NaN-Safe Bilinear Interpolation
The heatmap fragment shader (`webgl2-heatmap-shaders.ts`) MUST support:
1. **Texture mode branching (`uniform int u_hmTextureMode`)**:
   - `0` (`R32F`): fetches float32 sample from `uniform sampler2D u_hmDataTex`, adds `uniform float u_hmValueOriginOffset`, and evaluates `sampleColorScaleLut(val, 0u, 0u)`.
   - `1` (`RG8`): fetches normalized `(R, G)` from `u_hmDataTex`, decodes 4-state status `int(floor(texel.g * 255.0 + 0.5))` (`0` = valid -> sample `u_lutTex` at `(texel.r * 255.0 + 0.5) / 256.0`; `1` = `u_csNanColor`; `2` = `u_csUnderflowColor`; `3` = `u_csOverflowColor`).
2. **Interpolation mode (`uniform int u_hmInterpMode`)**:
   - `0` (`"nearest"`): single `texelFetch` at nearest texel `(col, row)` for crisp scientific pixels.
   - `1` (`"bilinear"`): 4-tap `texelFetch` weighted blend over the 4 surrounding texels without requiring `OES_texture_float_linear`. Any tap that is non-finite (in `R32F` via `isColorScaleNanBits`) or has status `!== 0` (in `RG8`) MUST contribute weight `0.0` (renormalizing remaining valid weights); if all 4 taps are invalid/NaN, the fragment outputs `u_csNanColor` (zero NaN bleed across valid boundaries).
3. **Optional 1D `R32F` monotonic-axis coordinate lookup**:
   - When `xAxisKind === 1` or `yAxisKind === 1`, the renderer MUST bind a compact `N×1` `R32F` 1D coordinate texture and perform a bounded shader binary search to map physical plot coordinates to fractional texel indices without CPU resampling distortion.

#### Scenario: 4-tap shader bilinear interpolation blends valid neighbors and never bleeds `NaN` into valid cells
- **GIVEN**: a `2×2` matrix `[[0.0, NaN], [1.0, 1.0]]` rendered with `interpolation: "bilinear"` on `WebGL2HeatmapRenderer` (in both `R32F` and `RG8` modes)
- **WHEN**: fragments between valid cell `(0, 0)` and `NaN` cell `(0, 1)` are evaluated
- **THEN**: valid-side fragments exclude the `NaN` tap (`weight = 0`) and blend only valid neighbors rather than outputting `u_csNanColor` or dark artifacts, while the center of cell `(0, 1)` outputs `u_csNanColor`

### Requirement: 3-Canvas `WebGL2HeatmapRenderer` Stack and `Canvas2DHeatmapRenderer` Rendering Parity
`@nmdevs/trace-kit-renderers/heatmap` MUST export `WebGL2HeatmapRenderer` and `Canvas2DHeatmapRenderer` implementing `HeatmapRenderer`:
- `WebGL2HeatmapRenderer` MUST render across a 3-canvas stack (`underlay` 2D: background, plot border, X/Y ticks via `@nmdevs/trace-kit-core`'s `selectTicks`, tick labels, axis titles, vertical color-bar legend; `plot` WebGL2: single 4-vertex `TRIANGLE_STRIP` scissored to the exact plot rectangle with UV domain mapping so pan/zoom performs `0` data-texture re-uploads; `overlay` 2D: hover crosshair, selected row/col slice guides, active cell highlight, remote `CrosshairSyncBus` cursor, focus indicator).
- `Canvas2DHeatmapRenderer` MUST render the identical layout onto a single `Canvas2DSurface`, baking the matrix into a reusable offscreen `ImageData` canvas via `normalizeColorScaleValue` + `sampleColorScaleLutRgba` (re-baking only when `payload.revision` or color-scale config changes) and blitting the visible UV sub-rectangle via `drawImage` with `imageSmoothingEnabled = (interpolation === "bilinear")` so pan/zoom is $O(1)$.
- Both renderers MUST produce matching pixel colors (within `±4` RGB channel units on interior cell centers) for identical `MatrixDataPayload` and `HeatmapColorScaleConfig`.

#### Scenario: Pan/zoom domain change triggers zero matrix re-upload on WebGL2 and zero offscreen re-bake on Canvas2D
- **GIVEN**: initialized `WebGL2HeatmapRenderer` and `Canvas2DHeatmapRenderer` instances that have completed an initial `render()`
- **WHEN**: `render()` is called a second time with a zoomed `HeatmapDomain` at the same `payload.revision` and unchanged `colorScale`
- **THEN**: `WebGL2HeatmapRenderer` issues `0` `texImage2D`/`texSubImage2D` calls (updating only UV/viewport uniforms) and `Canvas2DHeatmapRenderer` issues `0` `putImageData` re-bakes (blitting the cropped UV sub-rectangle via `drawImage`)
