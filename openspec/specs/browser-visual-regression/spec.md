# Capability: browser-visual-regression

> Governs the browser-mode test project and the visual assertion contract only. Golden storage and
> OS policy belong to `visual-golden-corpus`, scenario identity to `render-scenario-fixtures`, and the
> Vitest upgrade mechanics to `workspace-toolchain`.

## Requirements

### Requirement: The Browser Project Uses a Playwright Provider Factory and Declares No `environment` Key
The browser-mode Vitest project added to `test.projects` MUST configure its provider through a
provider **factory**, not a provider name string, and MUST NOT set `environment` to `"browser"`
or to any other value. Setting `environment` on a browser-mode project is a Vitest v4+ breaking
change (rejected outright); the factory requirement exists because a bare provider string is the
pre-v4 shape this upgrade leaves behind.

#### Scenario: The browser project is configured with a provider factory, not a provider string
- **GIVEN**: the root `vitest.config.ts`'s `test.projects` array
- **WHEN**: the browser-mode entry's `browser.provider` field is inspected
- **THEN**: it is a factory invocation (e.g. `playwright()`), not a bare string literal such as
  `"playwright"`

#### Scenario: The browser project declares no environment key
- **GIVEN**: the same browser-mode project entry
- **WHEN**: its configuration object is inspected
- **THEN**: it has no `environment` field at all — neither `"browser"` nor any other value

### Requirement: Chromium via Playwright Is the Sole Rasterizer of Record
The browser-mode project MUST run its `browser.instances` (or equivalent) against Chromium only.
No other browser engine (WebKit, Firefox) MUST be configured for the visual suite, and no
configuration option MUST override or disable the two determinism controls Playwright applies to
every Chromium launch by default (`--force-color-profile=srgb`, `--enable-unsafe-swiftshader`).
The project MAY add Chromium launch arguments if, and only if, they are measured to be required for `getContext("webgl2")` to succeed in CI; every added argument MUST be listed with its reason in a comment at the point of declaration, and no added argument MUST remove or contradict a default determinism flag. WebGL2
rendering in this project is by software rasterization (SwiftShader/ANGLE) so goldens do not depend
on runner GPU hardware.

#### Scenario: Only Chromium is configured as a browser instance
- **GIVEN**: the browser-mode project's `browser.instances` (or equivalent) configuration
- **WHEN**: the configured browser names are enumerated
- **THEN**: the set contains exactly one entry, and that entry names Chromium

#### Scenario: No launch option disables Playwright's default determinism flags
- **GIVEN**: the browser-mode project's launch configuration, if any is present
- **WHEN**: it is inspected for `args` or `launchOptions` overrides
- **THEN**: no entry removes or contradicts `--force-color-profile=srgb` or
  `--enable-unsafe-swiftshader`

#### Scenario: WebGL2 is available in the project's Chromium
- **GIVEN**: the `visual` project in CI on `ubuntu-latest`
- **WHEN**: a smoke test calls `getContext("webgl2")` on a detached canvas
- **THEN**: the result is non-null, and the test fails (rather than skips) when it is `null`

### Requirement: Visual Comparison Is a Mismatch Ratio Against a Declared Threshold, Never Byte Equality
Every visual assertion MUST compare rendered output to its golden using a mismatch **ratio** (the
comparator's `threshold` and/or `allowedMismatchedPixelRatio` axes) against an explicitly
declared, non-zero threshold. Canvas2D assertions use the project-level options; WebGL2 assertions
MUST pass their own declared options (`webgl2-golden-parity`) because GL and Skia anti-aliasing
differ and a tolerance meant for one engine's goldens is not a statement about the other's. No
visual assertion MUST rely on byte-for-byte image equality, and no visual assertion MUST omit a
threshold and thereby fall back to an implicit strict default that behaves as byte equality in
practice. A cross-engine comparison (Canvas2D against WebGL2 of the same fixture) MUST NOT use a
pixel comparator at all; it uses the structural metric of `webgl2-golden-parity`.

#### Scenario: A pixel-identical render still passes through the ratio comparison
- **GIVEN**: a rendered PNG identical byte-for-byte to its golden
- **WHEN**: the visual assertion runs
- **THEN**: it passes, and the assertion's configuration shows a declared, non-zero threshold was
  evaluated (not skipped because the images happened to match exactly)

#### Scenario: A render within threshold passes despite non-identical bytes
- **GIVEN**: a rendered PNG whose mismatch ratio against its golden is below the declared
  threshold, but whose bytes differ from the golden's bytes
- **WHEN**: the visual assertion runs
- **THEN**: it passes

#### Scenario: A render exceeding threshold fails
- **GIVEN**: a rendered PNG whose mismatch ratio against its golden exceeds the declared
  threshold
- **WHEN**: the visual assertion runs
- **THEN**: it fails, and the failure reports the computed mismatch ratio and the configured
  threshold

#### Scenario: WebGL2 assertions carry their own options
- **GIVEN**: the WebGL2 visual test sources
- **WHEN**: each `toMatchScreenshot` call is inspected
- **THEN**: it passes the WebGL2 tolerance constant explicitly, and no cross-engine assertion
  calls `toMatchScreenshot`

### Requirement: A Failing Visual Comparison Emits a Diff Artifact
When a visual assertion fails, the test run MUST produce a diff artifact (an image or
comparator-produced output) locating the mismatch, in addition to the pass/fail result. The
artifact MUST be discoverable from the test run's output (e.g. a reported file path) without
requiring a developer to re-run the comparator manually.

#### Scenario: A failing visual assertion writes a locatable diff artifact
- **GIVEN**: a rendered PNG deliberately altered to exceed its golden's threshold
- **WHEN**: the visual assertion runs and fails
- **THEN**: the test run's output names a file path to a diff artifact, and that file exists on
  disk after the run completes

### Requirement: Existing Call-Sequence and DOM-Shape Assertions Are Not Replaced
The `renderers` (Node, fake-`TraceDrawingContext`) and `renderers-dom` (`happy-dom`) Vitest
projects, and the call-sequence and DOM-shape assertions they carry, remain the projects
responsible for those concerns. The browser-mode visual project MUST NOT duplicate or replace
call-sequence assertions against a fake context, and MUST NOT be treated as a superset that makes
the `renderers`/`renderers-dom` projects redundant. Every assertion in the visual project MUST be
one of: a `toMatchScreenshot` comparison, a structural cross-engine check, the WebGL2 availability
smoke test, or a behaviour probe reading pixels of a real render.

#### Scenario: Existing fake-context and DOM-shape tests keep running in pnpm run test
- **GIVEN**: the existing Canvas2D fake-`TraceDrawingContext` call-sequence tests (e.g. the
  `canvas2d-axes-grid` paint-order scenarios) in the `renderers` project, and the DOM-shape tests in
  `renderers-dom`
- **WHEN**: `pnpm run test` runs
- **THEN**: those tests still execute inside their own projects, unmodified in mechanism, and
  still pass

#### Scenario: No visual test asserts call sequence against a fake context
- **GIVEN**: the browser-mode visual project's test files
- **WHEN**: their imports and assertions are inspected
- **THEN**: none constructs or asserts against a fake `TraceDrawingContext`; every assertion in
  that project is a `toMatchScreenshot` comparison, a structural cross-engine check, the WebGL2
  smoke test, or a behaviour probe reading pixels of a real render

### Requirement: The `visual` Project Hosts Both Engines' Pixel Suites With Disjoint Goldens
The `visual` project MUST run the existing Canvas2D suite and the WebGL2 suite in the same browser
instance, with golden names that cannot collide: Canvas2D goldens keep their fixture-id names;
WebGL2 goldens are `webgl2-<fixture id>` (`webgl2-golden-parity`). The `resolveScreenshotPath` and
`resolveDiffPath` functions MUST keep the flat layout (no platform or engine directory). A failing
WebGL2 comparison MUST emit a diff artifact like any other.

#### Scenario: Names are disjoint
- **GIVEN**: the golden directory
- **WHEN**: file stems are partitioned by the `webgl2-` prefix
- **THEN**: the two partitions share no stem, and the resolver functions are unchanged in shape

#### Scenario: A failing WebGL2 comparison writes a diff
- **GIVEN**: a WebGL2 render altered to exceed its tolerance
- **WHEN**: the assertion fails
- **THEN**: a diff file exists under `__screenshots__/__diffs__/` named `webgl2-<fixture id>`

### Requirement: WebGL2 Call-Sequence Tests Live in the Node Project, Not the Visual Project
Assertions over the sequence of GL calls (including `R32F` / `RG8` `texImage2D`, partial-row `texSubImage2D`, `MAX_TEXTURE_SIZE` downsampling, `256×1` LUT setup, and in-place rehydration sequences) MUST run in the `renderers` (Node) project against recording fake GL contexts, while the `visual` project MUST NOT construct or assert against fake GL or fake 2D contexts. Its behaviour probes (zero goldens, zero `toMatchScreenshot` calls) MUST now additionally include:
- Spectral heatmap probes (`spectral-heatmap.visual.test.ts`): pixel reads of real `HeatmapController`, `Canvas2DHeatmapRenderer`, and `WebGL2HeatmapRenderer` renders verifying `R32F` vs. Canvas2D parity, forced `RG8` (`"u8"`) parity and `NaN`/underflow/overflow sentinels, 4-tap bilinear zero NaN bleed, `texSubImage2D` partial-row streaming updates, and genuine `WEBGL_lose_context` recovery.

#### Scenario: Behaviour probes including `spectral-heatmap.visual.test.ts` run in the visual project without goldens or fake contexts
- **GIVEN**: `packages/renderers/test/visual/spectral-heatmap.visual.test.ts` alongside the existing probe files under `packages/renderers/test/visual/`
- **WHEN**: they are inspected and run with `pnpm --filter @nmdevs/trace-kit-renderers test:visual`
- **THEN**: `spectral-heatmap.visual.test.ts` constructs real heatmap renderers/controllers on real canvases, reads pixels via `getImageData` / `readPixels`, contains zero `toMatchScreenshot` calls and zero fake-context imports, preserves exact `12` Vitest projects, and leaves `__screenshots__/` unchanged

### Requirement: Cross-Platform Chromium `WEBGL_lose_context` Visual Recovery Probe
`packages/renderers/test/visual/context-recovery.visual.test.ts` MUST run in the `visual` Chromium Playwright project on **both macOS and Linux CI** against real `SpectrumEngineController` and real `WebGL2FigureRenderer` instances (with zero injected renderer fakes, zero fake GL contexts, zero `toMatchScreenshot` calls, and zero modifications to `__screenshots__/` or `@nmdevs/trace-kit-renderers/fixtures`).

The probe MUST drive genuine browser context loss and restoration via `plotCanvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!` (`loseContext()` / `restoreContext()`), reading rendered pixels synchronously via `getImageData` on both the composited 3-canvas stack and the WebGL2 `plot` layer, and MUST verify:
1. Pre-loss rendering paints non-blank trace pixels for a rich optical signal (resonance peak, ripple, `NaN` gap, and isolated sample marker).
2. `ext.loseContext()` delivers `webglcontextlost` with `event.defaultPrevented === true`, sets `controller.contextLost === true`, `gl.isContextLost() === true`, and fires `onContextLost` once.
3. Suspended `render()`, `requestRender()`, and `clear()` calls while lost execute without throwing and leave `controller.contextLost === true`.
4. `ext.restoreContext()` delivers `onContextRestored`, resets `controller.contextLost === false` and `gl.isContextLost() === false`, preserves the exact `plot` `<canvas>` DOM node identity (`postPlot === prePlot`, proving in-place rehydration), and renders post-restore composited and `plot`-layer `ImageData` pixel-identical (`0` mismatched pixels) to the pre-loss `ImageData` captured in the same Chromium session.
5. Repeated `loseContext() -> restoreContext() -> loseContext() -> restoreContext()` cycles preserve `0` mismatched pixels against `preLoss` and increment `restoreCount` (`1`, `2`).
6. Explicit decimation (`{ algorithm: "lttb" }` and `{ algorithm: "min-max" }`) preserves `0` mismatched pixels between pre-loss and post-restore renders.
7. State mutations applied while `contextLost === true` (`setDomain(...)` or updated `commitPayloadRevision(...)`) produce post-restore pixels matching a fresh reference controller rendered with the same mutated state (`0` mismatched pixels).
8. Calling `controller.setMode("canvas2d")` while `contextLost === true` exits suspended state (`contextLost === false`, `activeKind === "canvas2d"`) and paints non-blank live Canvas2D trace pixels.
9. Calling `controller.dispose()` both while healthy and while `contextLost === true` completes with zero throws and zero spurious `onContextLost` callbacks.

#### Scenario: Single WEBGL_lose_context lose-and-restore cycle reproduces pixel-identical composited and plot-layer frames in place
- **GIVEN**: a real `SpectrumEngineController` (`mode: "webgl2"`) in Chromium Playwright rendering a test-local optical signal (resonance peak, ripple, `NaN` gap, isolated marker) whose pre-loss composited and `plot`-layer `ImageData` (`preLoss`) are captured
- **WHEN**: `ext.loseContext()` fires, `onContextLost` settles, suspended `render()`/`requestRender()`/`clear()` calls run, `ext.restoreContext()` fires, and `onContextRestored` settles
- **THEN**: `event.defaultPrevented === true`, `controller.contextLost` transitioned `false -> true -> false`, `controller.canvases[1]` is the exact same `HTMLCanvasElement` reference, `onContextRestored` reports `restoreCount: 1`, and post-restore composited and `plot`-layer `ImageData` have `0` mismatched pixels compared to `preLoss`

#### Scenario: Repeated lose-restore cycles preserve pixel identity and increment restoreCount
- **GIVEN**: the same Chromium Playwright `SpectrumEngineController` (`mode: "webgl2"`) after capturing `preLoss`
- **WHEN**: two consecutive `ext.loseContext()` -> await `onContextLost` -> `ext.restoreContext()` -> await `onContextRestored` cycles execute
- **THEN**: `onContextRestored` receives `restoreCount: 1` then `restoreCount: 2`, `controller.canvases[1]` identity stays unchanged across both cycles, and post-restore `ImageData` after cycle 2 has `0` mismatched pixels compared to `preLoss`

#### Scenario: Explicit lttb and min-max decimation preserve exact pixel identity across context loss and restore
- **GIVEN**: real Chromium `SpectrumEngineController` (`mode: "webgl2"`) instances configured with `{ algorithm: "lttb", threshold: 256 }` and `{ algorithm: "min-max", bucketCount: 128 }`
- **WHEN**: each captures `preLoss` `ImageData`, runs `ext.loseContext()` -> `ext.restoreContext()`, and captures `postRestore` `ImageData`
- **THEN**: both decimation configurations produce `0` mismatched pixels between `postRestore` and `preLoss`

#### Scenario: Domain and payload mutations made while lost render accurately after restore
- **GIVEN**: a real Chromium `SpectrumEngineController` (`mode: "webgl2"`) paused in `contextLost === true`
- **WHEN**: `setDomain(...)` and a new `commitPayloadRevision(...)` are applied while `contextLost === true`, followed by `ext.restoreContext()` and `onContextRestored`
- **THEN**: the post-restore composited `ImageData` has `0` mismatched pixels compared to a fresh reference `SpectrumEngineController` rendered directly with the mutated domain and payload

#### Scenario: Switching to Canvas2D while lost exits suspended state and paints live pixels
- **GIVEN**: a real Chromium `SpectrumEngineController` (`mode: "webgl2"`) paused in `contextLost === true` after `ext.loseContext()`
- **WHEN**: `controller.setMode("canvas2d")` is invoked and the Canvas2D surface is read via `getImageData`
- **THEN**: `controller.activeKind === "canvas2d"`, `controller.contextLost === false`, `controller.canvases` has length `1`, and the Canvas2D plot region contains non-background trace pixels

#### Scenario: Clean disposal while healthy and while context-lost emits zero spurious onContextLost callbacks
- **GIVEN**: two real Chromium `SpectrumEngineController` (`mode: "webgl2"`) instances with `onContextLost` spies: controller A healthy, and controller B already in `contextLost === true` after `ext.loseContext()`
- **WHEN**: `dispose()` is called on both controllers and a microtask/animation-frame tick elapses
- **THEN**: controller A records `0` `onContextLost` invocations, controller B records exactly `1` (the pre-dispose loss only), both report `disposed === true` and `contextLost === false`, and zero uncaught errors occur

### Requirement: Cross-Platform Chromium Wafer Die Map LUT Fidelity, Anti-Moiré, Fallback, and `WEBGL_lose_context` Recovery Probe
`packages/renderers/test/visual/wafer-die-map.visual.test.ts` MUST run inside the existing `visual` Chromium Playwright project on both macOS and Linux CI against real `WaferMapController`, `Canvas2DWaferRenderer`, and `WebGL2WaferRenderer` instances (zero fake contexts, zero `toMatchScreenshot` calls, zero modifications to `__screenshots__/` or `@nmdevs/trace-kit-renderers/fixtures`), and MUST verify via live pixel readback:

1. **Continuous & Categorical `256×1` `RGBA8` LUT Fidelity (Anti-Black-Texture Proof)**: Rendering a test-local wafer with known low/mid/high continuous values (`"viridis"`), `NaN` missing die, `EDGE_EXCLUDED` die, and categorical bins on **both** `Canvas2DWaferRenderer` and `WebGL2WaferRenderer` MUST produce sampled die-center RGB pixels matching the expected CPU `fillColorScaleLut` / sentinel RGBA values within `±4` channel units (proving the non-mipmap `256×1` `RGBA8` LUT texture never samples opaque black `(0, 0, 0, 255)`).
2. **High-Density Anti-Moiré `< 4` Device Px Behavior**: Rendering a high-density (`~10,000+` die) uniform-value bright-LUT wafer where projected die width is `< 4` device px MUST produce wafer-interior pixels whose mean luminance matches the bright LUT fill rather than washing out toward dark border stroke color.
3. **WebGL2 Unavailability Fallback**: When `getContext("webgl2")` is stubbed to return `null` on a test-local canvas container, `createWaferMapController({ mode: "webgl2" })` MUST latch `webgl2Fallback === true`, fall back to `activeKind === "canvas2d"`, and paint non-background colored die pixels on the Canvas2D surface.
4. **Genuine `WEBGL_lose_context` Recovery**: Calling `ext.loseContext()` and `ext.restoreContext()` on the real WebGL2 `plot` canvas MUST preserve the exact `plot` `<canvas>` DOM node reference, transition `contextLost` `false -> true -> false`, fire `onContextLost` and `onContextRestored` (`restoreCount: 1`), and render post-restore pixels pixel-identical (`0` mismatched pixels) to pre-loss pixels captured in the same Chromium session.

#### Scenario: Real Chromium Canvas2D and WebGL2 wafer renders match expected LUT and sentinel RGB colors with zero black-texture artifacts
- **GIVEN**: a real `Canvas2DWaferRenderer` and a real `WebGL2WaferRenderer` in Chromium Playwright rendering a test-local wafer with known viridis endpoints (`0.0`, `0.5`, `1.0`), a `NaN` die, an `EDGE_EXCLUDED` die, and a categorical bin map
- **WHEN**: die-center pixels are read from both engines' canvases
- **THEN**: every sampled continuous, categorical, `NaN`, and `EDGE_EXCLUDED` die matches its expected RGBA color within `±4` channel units on both Canvas2D and WebGL2, proving non-mipmap `256×1` `RGBA8` LUT sampling works accurately in real WebGL2

#### Scenario: High-density wafer below `4` device px per die preserves LUT fill luminance without moiré border washout
- **GIVEN**: a real `WebGL2WaferRenderer` in Chromium Playwright rendering a uniform-high-value `"viridis"` yellow (`[253, 231, 37]`) high-density wafer where each die spans `< 3` device px with dark die borders configured
- **WHEN**: interior wafer pixels are sampled from the `plot` layer
- **THEN**: sampled interior RGB channels stay within the bright viridis yellow band rather than collapsing to dark border gray

#### Scenario: Real Chromium `WEBGL_lose_context` cycle restores pixel-identical wafer rendering in place and unavailability falls back to Canvas2D
- **GIVEN**: a real `WaferMapController` (`mode: "webgl2"`) in Chromium Playwright capturing `preLoss` `ImageData` on its `plot` canvas, plus a second controller mounted on a container whose `getContext("webgl2")` returns `null`
- **WHEN**: `ext.loseContext()` -> await `onContextLost` -> `ext.restoreContext()` -> await `onContextRestored` runs on the first controller, and the second controller renders
- **THEN**: the first controller preserves the exact `plot` `<canvas>` element identity, reports `restoreCount === 1`, and renders `postRestore` `ImageData` with `0` mismatched pixels vs `preLoss`; the second controller reports `activeKind === "canvas2d"`, `webgl2Fallback === true`, and paints non-background colored die pixels

### Requirement: Cross-Platform Chromium Spectral Heatmap `R32F`/`RG8` Parity, NaN-Safe Bilinear, `texSubImage2D` Streaming, and `WEBGL_lose_context` Recovery Probe
`packages/renderers/test/visual/spectral-heatmap.visual.test.ts` MUST run inside the existing `visual` Chromium Playwright project on both macOS and Linux CI against real `HeatmapController`, `Canvas2DHeatmapRenderer`, and `WebGL2HeatmapRenderer` instances (zero fake contexts, zero `toMatchScreenshot` calls, zero PNG goldens, zero modifications to `__screenshots__/` or `@nmdevs/trace-kit-renderers/fixtures`), and MUST verify via live pixel readback:
1. **`R32F` vs. Canvas2D Pixel Parity**: Rendering a known multi-cell `"viridis"` gradient matrix on both `Canvas2DHeatmapRenderer` and `WebGL2HeatmapRenderer` (`texturePrecision: "f32"`) MUST produce interior cell-center RGB pixels matching both expected CPU LUT values and each other within `±4` RGB channel units.
2. **Forced `RG8` (`"u8"`) Parity & Sentinel Fidelity**: Rendering a test-local matrix containing valid, `NaN`, underflow, and overflow cells (`overflowMode: "clip"`) with `texturePrecision: "u8"` MUST report `activeTexturePrecision === "rg8"` and paint distinct expected LUT / `NaN` / underflow / overflow sentinel RGB colors within `±4` channel units.
3. **4-Tap Bilinear Zero NaN Bleed**: Rendering a matrix with adjacent valid high-value cells and a `NaN` cell using `interpolation: "bilinear"` MUST preserve valid neighbor luminance on the valid side without bleeding the `NaN` sentinel color across the valid boundary, while painting the `NaN` cell center with the `NaN` sentinel color.
4. **`texSubImage2D` Partial-Row Streaming Update**: Appending a distinct-value row via `appendMatrixRow` and re-rendering MUST update the rendered pixels in that newly appended row on the real WebGL2 `plot` canvas while leaving unmodified rows intact.
5. **Genuine `WEBGL_lose_context` Recovery**: Calling `ext.loseContext()` and `ext.restoreContext()` on the real WebGL2 `plot` canvas MUST preserve the exact `plot` `<canvas>` DOM node identity, transition `contextLost` `false -> true -> false`, fire `onContextLost` and `onContextRestored` (`restoreCount: 1`), and render post-restore `ImageData` pixel-identical (`0` mismatched pixels) to pre-loss `ImageData` captured in the same Chromium session.

#### Scenario: Real Chromium `R32F`, forced `RG8`, 4-tap bilinear, `texSubImage2D` streaming, and `WEBGL_lose_context` probes all pass via live pixel readback
- **GIVEN**: real `Canvas2DHeatmapRenderer`, `WebGL2HeatmapRenderer`, and `HeatmapController` instances mounted in Chromium Playwright
- **WHEN**: all five pixel probes in `packages/renderers/test/visual/spectral-heatmap.visual.test.ts` execute
- **THEN**: `R32F` and `RG8` cell centers match expected LUT/sentinel RGB within `±4` units, bilinear interpolation exhibits zero NaN bleed across valid neighbors, `appendMatrixRow` visibly updates only the streamed row, and `WEBGL_lose_context` restores pixel-identical (`0` mismatched pixels) output in place on the exact same `plot` canvas element
