# Capability: wafer-map-renderer

> Changes: `wafer-die-map` (initial, Roadmap Step 14 — dual-engine Canvas2D and single-draw-call instanced WebGL2 wafer rendering capability shipped on dedicated 7th subpath `@nmdevs/trace-kit-renderers/wafer` (`packages/renderers/src/wafer/`), keeping `.`, `./font`, `./svg`, `./webgl2`, `./controller`, `./fixtures`, and frozen `FigureRenderer` (`11` members) 100% untouched).

## Requirements

### Requirement: Unified `WaferRenderer` Contract and Default Visual Style on `@nmdevs/trace-kit-renderers/wafer`
`@nmdevs/trace-kit-renderers/wafer` (`packages/renderers/src/wafer/types.ts`, `index.ts`) MUST define the `WaferRenderer` interface implemented by both `Canvas2DWaferRenderer` and `WebGL2WaferRenderer`, plus frozen `DEFAULT_WAFER_STYLE`:
- `kind: "canvas2d" | "webgl2"`
- `render(state: WaferRenderState): void`
- `resize(cssWidth: number, cssHeight: number, dpr: number): void`
- `clear(): void`
- `dispose(): void` (idempotent; subsequent `render`/`resize`/`clear` calls are safe no-ops or throw only when contractually disallowed, never leaking GL/2D resources).
- `WaferRenderState` MUST supply `payload: WaferMapPayload`, `viewport: WaferViewportTransform`, `colorScale: WaferColorScaleConfig` (`displayMode: "continuous" | "categorical"`, `lut: Uint8Array`, `domain: ColorScalePreparedDomain`, optional sentinel colors), `hoveredDieIndex: number` (`-1` when none), `selectedIndices: ReadonlySet<number>`, `focusedDieIndex: number` (`-1` when none), `style?: Partial<WaferStyle>`, and `colorBar?: WaferColorBarOptions`.

#### Scenario: Both `Canvas2DWaferRenderer` and `WebGL2WaferRenderer` satisfy `WaferRenderer` and idempotent `dispose()`
- **GIVEN**: instances of `Canvas2DWaferRenderer` and `WebGL2WaferRenderer` (backed by real or recording contexts)
- **WHEN**: `resize(...)`, `render(state)`, `clear()`, and two consecutive `dispose()` calls execute on each
- **THEN**: `kind` equals `"canvas2d"` and `"webgl2"` respectively, neither throws during rendering or repeated `dispose()`, and all owned resources are released exactly once

---

### Requirement: `Canvas2DWaferRenderer` Frustum-Culled Vector Rendering, Anti-Moiré Adaptive Borders, Zoomed Labels, and Color-Bar Legend
`Canvas2DWaferRenderer` (`packages/renderers/src/wafer/canvas2d-wafer-renderer.ts`) MUST render the full wafer figure onto a single 2D canvas (`data-trace-kit-wafer-layer="canvas2d"`) in deterministic paint order:
1. **Background & Wafer Substrate**: Clear viewport, fill background, draw wafer circle at exact isotropic `pxPerMm`, and draw the configured SEMI `notch` or `flat` fiducial at `geometry.orientation` (`"bottom" | "top" | "left" | "right"`).
2. **Pre-Baked LUT Color Strings**: Convert the `256×4` `Uint8Array` LUT into a reusable 256-entry CSS string table rebuilt **only** when LUT identity/revision changes (never per die per frame).
3. **Frustum-Culled Dies**: Iterate only over the visible `[rowMin..rowMax] × [colMin..colMax]` grid range intersecting the viewport (clamped to `[minRow, minRow + gridRows)` and `[minCol, minCol + gridCols)`), projecting each occupied die once and painting its fill color matching `normalizeColorScaleValue` + sentinel colors (`EDGE_EXCLUDED`, `MISSING`/`NaN`, `UNDERFLOW`, `OVERFLOW`, categorical bin).
4. **Anti-Moiré Adaptive Borders**: Draw die stroke borders ONLY when both projected die width and height are `>= 4` device pixels; omit die strokes below `4` device pixels so 50,000–100,000+ die wafers do not wash out into moiré stroke gray.
5. **Overlays, Zoomed Labels, & Color Bar**: Draw dashed `edgeExclusionMm` ring (when `> 0`), hover/focus/selection highlight outlines, die value/bin text labels strictly inside the visible frustum when projected die size `>= 36 × 22` CSS px, and an optional vertical/horizontal color-bar legend with min/mid/max tick labels and `payload.metricUnit`.

#### Scenario: `Canvas2DWaferRenderer` skips die borders below `4` device pixels and renders labels only at `>= 36×22` CSS px
- **GIVEN**: a `Canvas2DWaferRenderer` with a recording 2D context rendering a high-density 300 mm wafer at `zoom = 1` (projected die size `2.2` device px) and then zoomed in so projected die size is `48 × 30` CSS px
- **WHEN**: `render(state)` executes at both zoom levels
- **THEN**: at `zoom = 1`, zero per-die `strokeRect` border calls and zero die `fillText` label calls occur; at the zoomed-in state, visible dies emit both borders and `fillText` labels while off-screen dies outside the visible frustum are culled

#### Scenario: `Canvas2DWaferRenderer` paints fiducial notch/flat, edge-exclusion ring, selection highlights, and color-bar legend
- **GIVEN**: a `Canvas2DWaferRenderer` configured with `edgeExclusionMm = 3`, `fiducialKind = "notch"`, `hoveredDieIndex = 5`, `selectedIndices = new Set([10, 11])`, and `colorBar.visible = true`
- **WHEN**: `render(state)` runs
- **THEN**: the 2D context receives substrate arc/notch geometry, dashed edge-exclusion ring, distinct hover and selection highlight strokes for indices `5`, `10`, and `11`, and color-bar gradient/tick draw calls

---

### Requirement: `WebGL2WaferRenderer` 3-Canvas Stack, Single-Draw-Call Instancing, Zero-Copy Revision VBOs, and Anti-Moiré Shader
`WebGL2WaferRenderer` (`packages/renderers/src/wafer/webgl2-wafer-renderer.ts`, `webgl2-wafer-shaders.ts`, `webgl2-wafer-frame.ts`) MUST render high-density wafers (`50,000–100,000+` dies) over a 3-canvas layered stack (`underlay` 2D substrate, `plot` WebGL2 die plane, `overlay` 2D non-interactive HUD):

1. **Single-Draw-Call Instanced Rendering**: Every frame with `dieCount > 0` MUST draw all dies in **exactly one** `gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, payload.dieCount)` call (quad corners derived from `gl_VertexID`, zero quad VBO).
2. **Zero-Copy Per-Instance Attribute Layout**:
   - Location `0`: `a_xMm` (`Float32Array`, `vertexAttribPointer(0, 1, GL_FLOAT, false, 0, 0)`, `divisor = 1`)
   - Location `1`: `a_yMm` (`Float32Array`, `vertexAttribPointer(1, 1, GL_FLOAT, false, 0, 0)`, `divisor = 1`)
   - Location `2`: `a_value` (`Float32Array`, `vertexAttribPointer(2, 1, GL_FLOAT, false, 0, 0)`, `divisor = 1`)
   - Location `3`: `a_bin` (`Uint16Array`, **`vertexAttribIPointer(3, 1, GL_UNSIGNED_SHORT, 0, 0)`**, `divisor = 1`)
   - Location `4`: `a_status` (`Uint8Array`, **`vertexAttribIPointer(4, 1, GL_UNSIGNED_BYTE, 0, 0)`**, `divisor = 1`)
3. **Revision-Keyed VBO Uploads (`0` Uploads on View/Style/Palette Changes)**: `gl.bufferData` MUST upload die attribute buffers only when `payload` identity or `payload.revision` changes (or after context rehydration). Panning, zooming, hovering, changing selection, or switching color-scale presets MUST execute **zero** `gl.bufferData` calls (switching presets MUST update the `256×1` LUT texture via `texSubImage2D` only).
4. **Shared `color-scale-gl/` LUT & Anti-Moiré Fragment Shader**: The fragment shader MUST interpolate `COLOR_SCALE_UNIFORMS_GLSL` and `COLOR_SCALE_LUT_GLSL` from `packages/renderers/src/color-scale-gl/`, evaluate `sampleColorScaleLut(v_value, v_bin, v_status)` (using `floatBitsToUint` NaN classification and exact texel-center UV addressing), and fade die borders smoothly below `4` device pixels via `smoothstep(3.0, 5.0, minDiePx)` to eliminate sub-pixel moiré washout.
5. **Overlay Layer Separation**: The `underlay` 2D canvas paints background + wafer circle + notch/flat; the `overlay` 2D canvas (`pointer-events: none`) paints the dashed edge-exclusion ring, hover/focus/selection outlines, zoomed die labels (`>= 36 × 22` CSS px), and color-bar legend.

#### Scenario: `WebGL2WaferRenderer` renders 100,000 dies in a single `drawArraysInstanced` call with `vertexAttribIPointer` and zero `bufferData` on pan/zoom/palette updates
- **GIVEN**: a `WebGL2WaferRenderer` backed by a recording `WebGL2RenderingContext` and a `100,000`-die `WaferMapPayload` (`revision = 1`)
- **WHEN**: frame 1 renders, frame 2 pans and zooms with updated hover/selection, and frame 3 switches the LUT from `"viridis"` to `"plasma"`
- **THEN**: each frame executes exact `1` `drawArraysInstanced(TRIANGLE_STRIP, 0, 4, 100000)` call; attributes `3` (`a_bin`, `UNSIGNED_SHORT`) and `4` (`a_status`, `UNSIGNED_BYTE`) are configured via `vertexAttribIPointer` with divisor `1`; frame 1 uploads the `5` attribute VBOs once; frames 2 and 3 execute `0` `bufferData` calls; and frame 3 executes `1` `texSubImage2D` LUT update

#### Scenario: `WebGL2WaferRenderer` re-uploads VBOs when `commitWaferMapRevision` increments `payload.revision`
- **GIVEN**: a `WebGL2WaferRenderer` that has already rendered `payload` at `revision = 1`
- **WHEN**: die values are updated, `commitWaferMapRevision(payload)` increments `revision` to `2`, and `render(state)` runs
- **THEN**: the renderer uploads the updated typed-array buffers (`bufferData` count increments) and draws with the new data

---

### Requirement: In-Place WebGL2 Context Loss Suspension and Resource Rehydration
`WebGL2WaferRenderer` MUST attach a package-internal `WebGL2RecoveryHandle` via `attachRecoveryHandle` (`packages/renderers/src/webgl2/rehydrate.ts`) without widening the public `WaferRenderer` interface:
- When `gl.isContextLost() === true`, `render()` and `clear()` MUST return immediately without throwing or issuing GL errors.
- Invoking `handle.rehydrate()` after `webglcontextrestored` MUST rebuild the WebGL2 shader program, VAO, all 5 instance VBOs, and the `256×1` `RGBA8` non-mipmap LUT texture on the **same** `plot` `<canvas>` element, reset cached revision/LUT dirty flags so the next `render()` re-uploads live payload and LUT data cleanly, and never invoke `delete*` on invalidated handles from the lost context.

#### Scenario: `WebGL2WaferRenderer` suspends cleanly during context loss and rehydrates all GL resources in place on restore
- **GIVEN**: a `WebGL2WaferRenderer` backed by a recording GL2 context whose `isContextLost()` toggles `false -> true -> false`
- **WHEN**: `render(state)` executes while lost, then `getRecoveryHandle(renderer)!.rehydrate()` runs after context restoration, followed by `render(state)`
- **THEN**: `render()` while lost issues `0` draw calls and throws `0` errors; `rehydrate()` recompiles the shader program, recreates the VAO, VBOs, and `256×1` `RGBA8` non-mipmap LUT texture without deleting stale pre-loss handles; and the subsequent `render(state)` re-uploads all `5` attribute buffers and issues `1` `drawArraysInstanced` call
