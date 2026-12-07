# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.1](https://github.com/nelomr/trace-kit/releases/tag/v1.1.1) (2026-12-07)

### ⚡ Core Engine (`@nmdevs/trace-kit-core` @ 1.1.1)

**Patch Changes**

- [`64c9345`](https://github.com/nelomr/trace-kit/commit/64c934528a4b817589d95f84b71216ea3955416c) Thanks [@nelomr](https://github.com/nelomr)! - Include package-specific `README.md` documentation inside every published npm tarball (`files` array) and keep StackBlitz starter template versions automatically synchronized during automated releases.

### ⚛️ React Components (`@nmdevs/trace-kit-react` @ 1.0.2)

**Patch Changes**

- [`64c9345`](https://github.com/nelomr/trace-kit/commit/64c934528a4b817589d95f84b71216ea3955416c) Thanks [@nelomr](https://github.com/nelomr)! - Include package-specific `README.md` documentation inside every published npm tarball (`files` array) and keep StackBlitz starter template versions automatically synchronized during automated releases.

- Updated dependencies [[`64c9345`](https://github.com/nelomr/trace-kit/commit/64c934528a4b817589d95f84b71216ea3955416c)]:
  - @nmdevs/trace-kit-core@1.1.1
  - @nmdevs/trace-kit-renderers@1.1.1

### 🎨 Renderers (`@nmdevs/trace-kit-renderers` @ 1.1.1)

**Patch Changes**

- [`64c9345`](https://github.com/nelomr/trace-kit/commit/64c934528a4b817589d95f84b71216ea3955416c) Thanks [@nelomr](https://github.com/nelomr)! - Include package-specific `README.md` documentation inside every published npm tarball (`files` array) and keep StackBlitz starter template versions automatically synchronized during automated releases.

- Updated dependencies [[`64c9345`](https://github.com/nelomr/trace-kit/commit/64c934528a4b817589d95f84b71216ea3955416c)]:
  - @nmdevs/trace-kit-core@1.1.1

### 🖖 Vue Components (`@nmdevs/trace-kit-vue` @ 1.0.2)

**Patch Changes**

- [`64c9345`](https://github.com/nelomr/trace-kit/commit/64c934528a4b817589d95f84b71216ea3955416c) Thanks [@nelomr](https://github.com/nelomr)! - Include package-specific `README.md` documentation inside every published npm tarball (`files` array) and keep StackBlitz starter template versions automatically synchronized during automated releases.

- Updated dependencies [[`64c9345`](https://github.com/nelomr/trace-kit/commit/64c934528a4b817589d95f84b71216ea3955416c)]:
  - @nmdevs/trace-kit-core@1.1.1
  - @nmdevs/trace-kit-renderers@1.1.1

### 📦 Trace Kit Docs (`@nmdevs/trace-kit-docs` @ 1.1.1)

**Patch Changes**

- Updated dependencies [[`64c9345`](https://github.com/nelomr/trace-kit/commit/64c934528a4b817589d95f84b71216ea3955416c)]:
  - @nmdevs/trace-kit-core@1.1.1
  - @nmdevs/trace-kit-renderers@1.1.1
  - @nmdevs/trace-kit-vue@1.0.2
  - @nmdevs/trace-kit-react@1.0.2

### 📦 Trace Kit Playground (`@nmdevs/trace-kit-playground` @ 0.0.19)

**Patch Changes**

- Updated dependencies [[`64c9345`](https://github.com/nelomr/trace-kit/commit/64c934528a4b817589d95f84b71216ea3955416c)]:
  - @nmdevs/trace-kit-core@1.1.1
  - @nmdevs/trace-kit-renderers@1.1.1

### 📦 Trace Kit React Sandbox (`@nmdevs/trace-kit-react-sandbox` @ 0.0.8)

**Patch Changes**

- Updated dependencies [[`64c9345`](https://github.com/nelomr/trace-kit/commit/64c934528a4b817589d95f84b71216ea3955416c)]:
  - @nmdevs/trace-kit-core@1.1.1
  - @nmdevs/trace-kit-renderers@1.1.1
  - @nmdevs/trace-kit-react@1.0.2

### 📦 Trace Kit Vue Sandbox (`@nmdevs/trace-kit-vue-sandbox` @ 0.0.8)

**Patch Changes**

- Updated dependencies [[`64c9345`](https://github.com/nelomr/trace-kit/commit/64c934528a4b817589d95f84b71216ea3955416c)]:
  - @nmdevs/trace-kit-core@1.1.1
  - @nmdevs/trace-kit-renderers@1.1.1
  - @nmdevs/trace-kit-vue@1.0.2


## [1.1.0](https://github.com/nelomr/trace-kit/releases/tag/v1.1.0) (2026-12-02)

### ⚡ Core Engine (`@trace-kit/core` @ 1.1.0)

**Minor Changes**

- [`535e16c`](https://github.com/nelomr/trace-kit/commit/535e16c79563df49f9c0404acf17e8799277ba1d) Thanks [@nelomr](https://github.com/nelomr)! - Add 2D spectral heatmap & waterfall matrix engine (Step 14.5):

  - **`@trace-kit/core`**: Extend `BufferAxis` with `"z"` (`MatrixBuffer`, `TransitMatrixBuffer`, `asMatrixBuffer`, `allocateMatrixBuffer`) and add 6 pure ES2022 modules under `src/heatmap/*` (+20 runtime exports, `68/68` `SIDE_EFFECTS_AUDIT.md`, ESLint hot-path glob, `--expose-gc` 0-GC gate): row-major `MatrixDataPayload` with binary64 `valueOrigin` and circular streaming `appendMatrixRow`, $O(1)$ / $O(\log R + \log C)$ `hitTestMatrixPoint` & `hitTestMatrixCss`, direct 1D cross-section extraction into `SpectrumDataPayload`, single-pass Welford `computeMatrixStats`, and `downsampleMatrix`.
  - **`@trace-kit/renderers/heatmap`**: Add isolated 8th subpath (`splitting: false`, `5` runtime exports, `24` public types, `79/79` `SIDE-EFFECTS.md`, `<= 24,576 B` gz) reusing Step 14's `color-scale-gl/` LUT pipeline and `webgl2/rehydrate.ts` verbatim: `Canvas2DHeatmapRenderer`, `WebGL2HeatmapRenderer` (`R32F` primary + 4-state `RG8` fallback, 4-tap NaN-safe shader bilinear, `texSubImage2D` partial-row streaming, `MAX_TEXTURE_SIZE` downsample guard, `WEBGL_lose_context` recovery), and accessible `createHeatmapController` (independent X/Y pan/zoom, hysteresis, `CrosshairSyncBus` X-cursor sync, keyboard + ARIA live). Preserves zero-touch `+0 B` gz Vue/React runtime adapters and all 12 pre-existing tree-shaking ceilings.

### ⚛️ React Components (`@trace-kit/react` @ 1.0.1)

**Patch Changes**

- Updated dependencies [[`535e16c`](https://github.com/nelomr/trace-kit/commit/535e16c79563df49f9c0404acf17e8799277ba1d)]:
  - @trace-kit/core@1.1.0
  - @trace-kit/renderers@1.1.0

### 🎨 Renderers (`@trace-kit/renderers` @ 1.1.0)

**Minor Changes**

- [`535e16c`](https://github.com/nelomr/trace-kit/commit/535e16c79563df49f9c0404acf17e8799277ba1d) Thanks [@nelomr](https://github.com/nelomr)! - Add 2D spectral heatmap & waterfall matrix engine (Step 14.5):

  - **`@trace-kit/core`**: Extend `BufferAxis` with `"z"` (`MatrixBuffer`, `TransitMatrixBuffer`, `asMatrixBuffer`, `allocateMatrixBuffer`) and add 6 pure ES2022 modules under `src/heatmap/*` (+20 runtime exports, `68/68` `SIDE_EFFECTS_AUDIT.md`, ESLint hot-path glob, `--expose-gc` 0-GC gate): row-major `MatrixDataPayload` with binary64 `valueOrigin` and circular streaming `appendMatrixRow`, $O(1)$ / $O(\log R + \log C)$ `hitTestMatrixPoint` & `hitTestMatrixCss`, direct 1D cross-section extraction into `SpectrumDataPayload`, single-pass Welford `computeMatrixStats`, and `downsampleMatrix`.
  - **`@trace-kit/renderers/heatmap`**: Add isolated 8th subpath (`splitting: false`, `5` runtime exports, `24` public types, `79/79` `SIDE-EFFECTS.md`, `<= 24,576 B` gz) reusing Step 14's `color-scale-gl/` LUT pipeline and `webgl2/rehydrate.ts` verbatim: `Canvas2DHeatmapRenderer`, `WebGL2HeatmapRenderer` (`R32F` primary + 4-state `RG8` fallback, 4-tap NaN-safe shader bilinear, `texSubImage2D` partial-row streaming, `MAX_TEXTURE_SIZE` downsample guard, `WEBGL_lose_context` recovery), and accessible `createHeatmapController` (independent X/Y pan/zoom, hysteresis, `CrosshairSyncBus` X-cursor sync, keyboard + ARIA live). Preserves zero-touch `+0 B` gz Vue/React runtime adapters and all 12 pre-existing tree-shaking ceilings.

**Patch Changes**

- Updated dependencies [[`535e16c`](https://github.com/nelomr/trace-kit/commit/535e16c79563df49f9c0404acf17e8799277ba1d)]:
  - @trace-kit/core@1.1.0

### 🖖 Vue Components (`@trace-kit/vue` @ 1.0.1)

**Patch Changes**

- Updated dependencies [[`535e16c`](https://github.com/nelomr/trace-kit/commit/535e16c79563df49f9c0404acf17e8799277ba1d)]:
  - @trace-kit/core@1.1.0
  - @trace-kit/renderers@1.1.0

### 📦 Playground (`@trace-kit/playground` @ 0.0.18)

**Patch Changes**

- Updated dependencies [[`535e16c`](https://github.com/nelomr/trace-kit/commit/535e16c79563df49f9c0404acf17e8799277ba1d)]:
  - @trace-kit/core@1.1.0
  - @trace-kit/renderers@1.1.0

### 📦 React Sandbox (`@trace-kit/react-sandbox` @ 0.0.7)

**Patch Changes**

- Updated dependencies [[`535e16c`](https://github.com/nelomr/trace-kit/commit/535e16c79563df49f9c0404acf17e8799277ba1d)]:
  - @trace-kit/core@1.1.0
  - @trace-kit/renderers@1.1.0
  - @trace-kit/react@1.0.1

### 📦 Vue Sandbox (`@trace-kit/vue-sandbox` @ 0.0.7)

**Patch Changes**

- Updated dependencies [[`535e16c`](https://github.com/nelomr/trace-kit/commit/535e16c79563df49f9c0404acf17e8799277ba1d)]:
  - @trace-kit/core@1.1.0
  - @trace-kit/renderers@1.1.0
  - @trace-kit/vue@1.0.1


## [1.0.0](https://github.com/nelomr/trace-kit/releases/tag/v1.0.0) (2026-12-02)

### ⚡ Core Engine (`@trace-kit/core` @ 1.0.0)

**Major Changes**

- [`88ddc4b`](https://github.com/nelomr/trace-kit/commit/88ddc4b6b1210189678cfbf7e33b124b005a351d) Thanks [@nelomr](https://github.com/nelomr)! - Release **TraceKit v1.0.0** — first stable release covering the complete Steps 1–14 scientific signal visualization, optical metrology, and semiconductor wafer-mapping platform:

  - **`@trace-kit/core`**: Zero-DOM ES2022 mathematical engine with branded SoA buffers, 0-GC LTTB & Min-Max decimation, zero-copy Web Worker / `SharedArrayBuffer` / `worker_threads` transport, multi-axis linear/log10 viewport projection, lossless CSV & NumPy `.npy` export, WCAG tabular projection, pre-decimation binary64 sub-sample interpolation, marker anchoring, log/dB-aware delta cursors, $O(N)$ streaming prominence peak/valley detection, optical FWHM / Q-factor / finesse / FSR extraction, scientific `ColorScale*` LUTs, and SEMI wafer geometry, $O(1)$ hit-testing, and 0-GC spatial yield analytics.
  - **`@trace-kit/renderers`**: Seven isolated, side-effect-free subpaths (`.`, `/webgl2`, `/controller`, `/wafer`, `/svg`, `/font`, `/fixtures`) delivering Canvas2D & dual-VBO WebGL2 spectrum rendering, hysteresis-stabilized engine switching with `WEBGL_lose_context` recovery, decoupled viewport interaction, multi-chart `CrosshairSyncBus`, compositor-layer range selection & analytical measurement marker overlays, shared `256x1 RGBA8` WebGL2 LUT shaders, and single-draw-call instanced WebGL2 + Canvas2D wafer die mapping.
  - **`@trace-kit/vue` & `@trace-kit/react`**: Zero-proxy Vue 3 and unmanaged-canvas React 18/19 adapters with 0 framework re-renders during 60 Hz Path A streaming, Dual Echo Guard controlled domain sync, pure Node SSR isomorphism, and built-in WCAG 2.1 AA / EN 301 549 accessibility.

### ⚛️ React Components (`@trace-kit/react` @ 1.0.0)

**Major Changes**

- [`88ddc4b`](https://github.com/nelomr/trace-kit/commit/88ddc4b6b1210189678cfbf7e33b124b005a351d) Thanks [@nelomr](https://github.com/nelomr)! - Release **TraceKit v1.0.0** — first stable release covering the complete Steps 1–14 scientific signal visualization, optical metrology, and semiconductor wafer-mapping platform:

  - **`@trace-kit/core`**: Zero-DOM ES2022 mathematical engine with branded SoA buffers, 0-GC LTTB & Min-Max decimation, zero-copy Web Worker / `SharedArrayBuffer` / `worker_threads` transport, multi-axis linear/log10 viewport projection, lossless CSV & NumPy `.npy` export, WCAG tabular projection, pre-decimation binary64 sub-sample interpolation, marker anchoring, log/dB-aware delta cursors, $O(N)$ streaming prominence peak/valley detection, optical FWHM / Q-factor / finesse / FSR extraction, scientific `ColorScale*` LUTs, and SEMI wafer geometry, $O(1)$ hit-testing, and 0-GC spatial yield analytics.
  - **`@trace-kit/renderers`**: Seven isolated, side-effect-free subpaths (`.`, `/webgl2`, `/controller`, `/wafer`, `/svg`, `/font`, `/fixtures`) delivering Canvas2D & dual-VBO WebGL2 spectrum rendering, hysteresis-stabilized engine switching with `WEBGL_lose_context` recovery, decoupled viewport interaction, multi-chart `CrosshairSyncBus`, compositor-layer range selection & analytical measurement marker overlays, shared `256x1 RGBA8` WebGL2 LUT shaders, and single-draw-call instanced WebGL2 + Canvas2D wafer die mapping.
  - **`@trace-kit/vue` & `@trace-kit/react`**: Zero-proxy Vue 3 and unmanaged-canvas React 18/19 adapters with 0 framework re-renders during 60 Hz Path A streaming, Dual Echo Guard controlled domain sync, pure Node SSR isomorphism, and built-in WCAG 2.1 AA / EN 301 549 accessibility.

**Patch Changes**

- Updated dependencies [[`88ddc4b`](https://github.com/nelomr/trace-kit/commit/88ddc4b6b1210189678cfbf7e33b124b005a351d)]:
  - @trace-kit/core@1.0.0
  - @trace-kit/renderers@1.0.0

### 🎨 Renderers (`@trace-kit/renderers` @ 1.0.0)

**Major Changes**

- [`88ddc4b`](https://github.com/nelomr/trace-kit/commit/88ddc4b6b1210189678cfbf7e33b124b005a351d) Thanks [@nelomr](https://github.com/nelomr)! - Release **TraceKit v1.0.0** — first stable release covering the complete Steps 1–14 scientific signal visualization, optical metrology, and semiconductor wafer-mapping platform:

  - **`@trace-kit/core`**: Zero-DOM ES2022 mathematical engine with branded SoA buffers, 0-GC LTTB & Min-Max decimation, zero-copy Web Worker / `SharedArrayBuffer` / `worker_threads` transport, multi-axis linear/log10 viewport projection, lossless CSV & NumPy `.npy` export, WCAG tabular projection, pre-decimation binary64 sub-sample interpolation, marker anchoring, log/dB-aware delta cursors, $O(N)$ streaming prominence peak/valley detection, optical FWHM / Q-factor / finesse / FSR extraction, scientific `ColorScale*` LUTs, and SEMI wafer geometry, $O(1)$ hit-testing, and 0-GC spatial yield analytics.
  - **`@trace-kit/renderers`**: Seven isolated, side-effect-free subpaths (`.`, `/webgl2`, `/controller`, `/wafer`, `/svg`, `/font`, `/fixtures`) delivering Canvas2D & dual-VBO WebGL2 spectrum rendering, hysteresis-stabilized engine switching with `WEBGL_lose_context` recovery, decoupled viewport interaction, multi-chart `CrosshairSyncBus`, compositor-layer range selection & analytical measurement marker overlays, shared `256x1 RGBA8` WebGL2 LUT shaders, and single-draw-call instanced WebGL2 + Canvas2D wafer die mapping.
  - **`@trace-kit/vue` & `@trace-kit/react`**: Zero-proxy Vue 3 and unmanaged-canvas React 18/19 adapters with 0 framework re-renders during 60 Hz Path A streaming, Dual Echo Guard controlled domain sync, pure Node SSR isomorphism, and built-in WCAG 2.1 AA / EN 301 549 accessibility.

**Patch Changes**

- Updated dependencies [[`88ddc4b`](https://github.com/nelomr/trace-kit/commit/88ddc4b6b1210189678cfbf7e33b124b005a351d)]:
  - @trace-kit/core@1.0.0

### 🖖 Vue Components (`@trace-kit/vue` @ 1.0.0)

**Major Changes**

- [`88ddc4b`](https://github.com/nelomr/trace-kit/commit/88ddc4b6b1210189678cfbf7e33b124b005a351d) Thanks [@nelomr](https://github.com/nelomr)! - Release **TraceKit v1.0.0** — first stable release covering the complete Steps 1–14 scientific signal visualization, optical metrology, and semiconductor wafer-mapping platform:

  - **`@trace-kit/core`**: Zero-DOM ES2022 mathematical engine with branded SoA buffers, 0-GC LTTB & Min-Max decimation, zero-copy Web Worker / `SharedArrayBuffer` / `worker_threads` transport, multi-axis linear/log10 viewport projection, lossless CSV & NumPy `.npy` export, WCAG tabular projection, pre-decimation binary64 sub-sample interpolation, marker anchoring, log/dB-aware delta cursors, $O(N)$ streaming prominence peak/valley detection, optical FWHM / Q-factor / finesse / FSR extraction, scientific `ColorScale*` LUTs, and SEMI wafer geometry, $O(1)$ hit-testing, and 0-GC spatial yield analytics.
  - **`@trace-kit/renderers`**: Seven isolated, side-effect-free subpaths (`.`, `/webgl2`, `/controller`, `/wafer`, `/svg`, `/font`, `/fixtures`) delivering Canvas2D & dual-VBO WebGL2 spectrum rendering, hysteresis-stabilized engine switching with `WEBGL_lose_context` recovery, decoupled viewport interaction, multi-chart `CrosshairSyncBus`, compositor-layer range selection & analytical measurement marker overlays, shared `256x1 RGBA8` WebGL2 LUT shaders, and single-draw-call instanced WebGL2 + Canvas2D wafer die mapping.
  - **`@trace-kit/vue` & `@trace-kit/react`**: Zero-proxy Vue 3 and unmanaged-canvas React 18/19 adapters with 0 framework re-renders during 60 Hz Path A streaming, Dual Echo Guard controlled domain sync, pure Node SSR isomorphism, and built-in WCAG 2.1 AA / EN 301 549 accessibility.

**Patch Changes**

- Updated dependencies [[`88ddc4b`](https://github.com/nelomr/trace-kit/commit/88ddc4b6b1210189678cfbf7e33b124b005a351d)]:
  - @trace-kit/core@1.0.0
  - @trace-kit/renderers@1.0.0

### 📦 Playground (`@trace-kit/playground` @ 0.0.17)

**Patch Changes**

- Updated dependencies [[`88ddc4b`](https://github.com/nelomr/trace-kit/commit/88ddc4b6b1210189678cfbf7e33b124b005a351d)]:
  - @trace-kit/core@1.0.0
  - @trace-kit/renderers@1.0.0

### 📦 React Sandbox (`@trace-kit/react-sandbox` @ 0.0.6)

**Patch Changes**

- Updated dependencies [[`88ddc4b`](https://github.com/nelomr/trace-kit/commit/88ddc4b6b1210189678cfbf7e33b124b005a351d)]:
  - @trace-kit/core@1.0.0
  - @trace-kit/renderers@1.0.0
  - @trace-kit/react@1.0.0

### 📦 Vue Sandbox (`@trace-kit/vue-sandbox` @ 0.0.6)

**Patch Changes**

- Updated dependencies [[`88ddc4b`](https://github.com/nelomr/trace-kit/commit/88ddc4b6b1210189678cfbf7e33b124b005a351d)]:
  - @trace-kit/core@1.0.0
  - @trace-kit/renderers@1.0.0
  - @trace-kit/vue@1.0.0


## [0.0.17](https://github.com/nelomr/trace-kit/releases/tag/v0.0.17) (2026-12-02)

### ⚡ Core Engine (`@trace-kit/core` @ 0.0.17)

**Patch Changes**

- [`59f0dd8`](https://github.com/nelomr/trace-kit/commit/59f0dd84430c8bac72ee7514a008ef64eaa71e4c) Thanks [@nelomr](https://github.com/nelomr)! - Add wafer/die spatial mapping, shared scientific color-scale LUTs, and dual-engine instanced WebGL2/Canvas2D rendering (Step 14):

  - **`@trace-kit/core`**: Add pure ES2022, zero-allocation `src/colormap/*` (+27 runtime exports, +11 types) and `src/wafer/*` (+29 runtime exports, +18 types) modules on root `.` (`62/62` `SIDE_EFFECTS_AUDIT.md`, ESLint hot-path globs, `--expose-gc` 0-GC gate, zero `*PALETTE` exports, zero top-level `new TypedArray`): 8 perceptually uniform/diverging presets (`viridis`, `plasma`, `inferno`, `magma`, `cividis`, `turbo`, `rdbu`, `coolwarm`), `256×4` continuous & categorical bin LUT builders, linear/log/symmetric-diverging/categorical normalization with sentinels, SEMI 100/150/200/300 mm wafer geometry, flat SoA `WaferMapPayload` with binary64 `valueOrigin` and dense `occupancyGrid`, $O(1)$/$O(\log N)$ hit-testing, 1:1 mm isotropic viewport math, and 5 zero-GC analytics kernels (yield/Welford stats, histogram, bin summary, radial ring profile, wafer-to-wafer delta).
  - **`@trace-kit/renderers`**: Add internal shared `src/color-scale-gl/*` (`256×1 RGBA8` non-mipmap `CLAMP_TO_EDGE` LUT texture + GLSL ES 3.00 `floatBitsToUint` NaN-safe texel-center sampler reused directly by Step 14.5 `spectral-heatmap-engine`) and dedicated 7th subpath `@trace-kit/renderers/wafer` (`splitting: false`, `5` runtime exports, `21` types, `71/71` `SIDE-EFFECTS.md`, `16,608 B` gz <= `24,576 B` ceiling) providing `Canvas2DWaferRenderer`, single-draw-call instanced `WebGL2WaferRenderer` with anti-moiré `<4px` border fade and `WEBGL_lose_context` recovery, and accessible interactive `createWaferMapController` (hysteresis, fallback latch, pan/zoom, multi-die selection, keyboard grid nav + ARIA live region). Preserves `+0 B` gz across all 11 pre-existing tree-shaking slices and zero-touch `@trace-kit/vue` / `@trace-kit/react` runtime adapters.

### ⚛️ React Components (`@trace-kit/react` @ 0.0.7)

**Patch Changes**

- Updated dependencies [[`59f0dd8`](https://github.com/nelomr/trace-kit/commit/59f0dd84430c8bac72ee7514a008ef64eaa71e4c)]:
  - @trace-kit/core@0.0.17
  - @trace-kit/renderers@0.0.15

### 🎨 Renderers (`@trace-kit/renderers` @ 0.0.15)

**Patch Changes**

- [`59f0dd8`](https://github.com/nelomr/trace-kit/commit/59f0dd84430c8bac72ee7514a008ef64eaa71e4c) Thanks [@nelomr](https://github.com/nelomr)! - Add wafer/die spatial mapping, shared scientific color-scale LUTs, and dual-engine instanced WebGL2/Canvas2D rendering (Step 14):

  - **`@trace-kit/core`**: Add pure ES2022, zero-allocation `src/colormap/*` (+27 runtime exports, +11 types) and `src/wafer/*` (+29 runtime exports, +18 types) modules on root `.` (`62/62` `SIDE_EFFECTS_AUDIT.md`, ESLint hot-path globs, `--expose-gc` 0-GC gate, zero `*PALETTE` exports, zero top-level `new TypedArray`): 8 perceptually uniform/diverging presets (`viridis`, `plasma`, `inferno`, `magma`, `cividis`, `turbo`, `rdbu`, `coolwarm`), `256×4` continuous & categorical bin LUT builders, linear/log/symmetric-diverging/categorical normalization with sentinels, SEMI 100/150/200/300 mm wafer geometry, flat SoA `WaferMapPayload` with binary64 `valueOrigin` and dense `occupancyGrid`, $O(1)$/$O(\log N)$ hit-testing, 1:1 mm isotropic viewport math, and 5 zero-GC analytics kernels (yield/Welford stats, histogram, bin summary, radial ring profile, wafer-to-wafer delta).
  - **`@trace-kit/renderers`**: Add internal shared `src/color-scale-gl/*` (`256×1 RGBA8` non-mipmap `CLAMP_TO_EDGE` LUT texture + GLSL ES 3.00 `floatBitsToUint` NaN-safe texel-center sampler reused directly by Step 14.5 `spectral-heatmap-engine`) and dedicated 7th subpath `@trace-kit/renderers/wafer` (`splitting: false`, `5` runtime exports, `21` types, `71/71` `SIDE-EFFECTS.md`, `16,608 B` gz <= `24,576 B` ceiling) providing `Canvas2DWaferRenderer`, single-draw-call instanced `WebGL2WaferRenderer` with anti-moiré `<4px` border fade and `WEBGL_lose_context` recovery, and accessible interactive `createWaferMapController` (hysteresis, fallback latch, pan/zoom, multi-die selection, keyboard grid nav + ARIA live region). Preserves `+0 B` gz across all 11 pre-existing tree-shaking slices and zero-touch `@trace-kit/vue` / `@trace-kit/react` runtime adapters.

- Updated dependencies [[`59f0dd8`](https://github.com/nelomr/trace-kit/commit/59f0dd84430c8bac72ee7514a008ef64eaa71e4c)]:
  - @trace-kit/core@0.0.17

### 🖖 Vue Components (`@trace-kit/vue` @ 0.0.5)

**Patch Changes**

- Updated dependencies [[`59f0dd8`](https://github.com/nelomr/trace-kit/commit/59f0dd84430c8bac72ee7514a008ef64eaa71e4c)]:
  - @trace-kit/core@0.0.17
  - @trace-kit/renderers@0.0.15

### 📦 Playground (`@trace-kit/playground` @ 0.0.16)

**Patch Changes**

- Updated dependencies [[`59f0dd8`](https://github.com/nelomr/trace-kit/commit/59f0dd84430c8bac72ee7514a008ef64eaa71e4c)]:
  - @trace-kit/core@0.0.17
  - @trace-kit/renderers@0.0.15

### 📦 React Sandbox (`@trace-kit/react-sandbox` @ 0.0.5)

**Patch Changes**

- Updated dependencies [[`59f0dd8`](https://github.com/nelomr/trace-kit/commit/59f0dd84430c8bac72ee7514a008ef64eaa71e4c)]:
  - @trace-kit/core@0.0.17
  - @trace-kit/renderers@0.0.15
  - @trace-kit/react@0.0.7

### 📦 Vue Sandbox (`@trace-kit/vue-sandbox` @ 0.0.5)

**Patch Changes**

- Updated dependencies [[`59f0dd8`](https://github.com/nelomr/trace-kit/commit/59f0dd84430c8bac72ee7514a008ef64eaa71e4c)]:
  - @trace-kit/core@0.0.17
  - @trace-kit/renderers@0.0.15
  - @trace-kit/vue@0.0.5


## [0.0.16](https://github.com/nelomr/trace-kit/releases/tag/v0.0.16) (2026-12-02)

### ⚡ Core Engine (`@trace-kit/core` @ 0.0.16)

**Patch Changes**

- [`e850c93`](https://github.com/nelomr/trace-kit/commit/e850c938183fad3f3d7560554538fe8dbb0a63a3) Thanks [@nelomr](https://github.com/nelomr)! - Add analytical measurement markers, peak/valley prominence detection, and optical metrology (Step 13.5):

  - **`@trace-kit/core`**: Add pure ES2022, zero-allocation analysis modules (`src/analysis/*`, +26 runtime exports, +29 public types) for physical SI unit classification, cancellation-free wavelength↔frequency spectral deltas, pre-decimation binary64 sub-sample interpolation and 3-point Lagrange vertex refinement, domain-pinned marker anchoring, unit/scale-aware pairwise delta cursor math, single-pass $O(N)$ streaming monotonic-stack peak & valley prominence detection with `NaN` gap isolation and in-place iterative heapsort distance suppression, and unit-aware optical FWHM (exact linear-power-midpoint in dB/linear), Q-factor, finesse, and FSR extraction. Enforced by ESLint hot-path rules and a `--expose-gc` 0-GC gate.
  - **`@trace-kit/renderers/controller`**: Notify layout subscribers once on discrete in-place `commitPayloadRevision` updates in `SpectrumEngineController` (zero steady-state overhead) and add opt-in compositor-layer `MeasurementMarkerOverlay` (`zIndex: 25`, `translate3d`, zero canvas repaints) and `MeasurementMarkerController` (`+3` runtime exports, `+11` public types) with pin drag arbitration, focus-scoped `[`/`]`/`Delete` keyboard stepping, dual-Y projection, and `CrosshairSyncBus` range integration. Preserves zero-touch `+0 B` gz runtime adapters in `@trace-kit/vue` and `@trace-kit/react` and all 11 Step 12 tree-shaking gzipped ceilings.

### ⚛️ React Components (`@trace-kit/react` @ 0.0.6)

**Patch Changes**

- Updated dependencies [[`e850c93`](https://github.com/nelomr/trace-kit/commit/e850c938183fad3f3d7560554538fe8dbb0a63a3)]:
  - @trace-kit/core@0.0.16
  - @trace-kit/renderers@0.0.14

### 🎨 Renderers (`@trace-kit/renderers` @ 0.0.14)

**Patch Changes**

- [`e850c93`](https://github.com/nelomr/trace-kit/commit/e850c938183fad3f3d7560554538fe8dbb0a63a3) Thanks [@nelomr](https://github.com/nelomr)! - Add analytical measurement markers, peak/valley prominence detection, and optical metrology (Step 13.5):

  - **`@trace-kit/core`**: Add pure ES2022, zero-allocation analysis modules (`src/analysis/*`, +26 runtime exports, +29 public types) for physical SI unit classification, cancellation-free wavelength↔frequency spectral deltas, pre-decimation binary64 sub-sample interpolation and 3-point Lagrange vertex refinement, domain-pinned marker anchoring, unit/scale-aware pairwise delta cursor math, single-pass $O(N)$ streaming monotonic-stack peak & valley prominence detection with `NaN` gap isolation and in-place iterative heapsort distance suppression, and unit-aware optical FWHM (exact linear-power-midpoint in dB/linear), Q-factor, finesse, and FSR extraction. Enforced by ESLint hot-path rules and a `--expose-gc` 0-GC gate.
  - **`@trace-kit/renderers/controller`**: Notify layout subscribers once on discrete in-place `commitPayloadRevision` updates in `SpectrumEngineController` (zero steady-state overhead) and add opt-in compositor-layer `MeasurementMarkerOverlay` (`zIndex: 25`, `translate3d`, zero canvas repaints) and `MeasurementMarkerController` (`+3` runtime exports, `+11` public types) with pin drag arbitration, focus-scoped `[`/`]`/`Delete` keyboard stepping, dual-Y projection, and `CrosshairSyncBus` range integration. Preserves zero-touch `+0 B` gz runtime adapters in `@trace-kit/vue` and `@trace-kit/react` and all 11 Step 12 tree-shaking gzipped ceilings.

- Updated dependencies [[`e850c93`](https://github.com/nelomr/trace-kit/commit/e850c938183fad3f3d7560554538fe8dbb0a63a3)]:
  - @trace-kit/core@0.0.16

### 🖖 Vue Components (`@trace-kit/vue` @ 0.0.4)

**Patch Changes**

- Updated dependencies [[`e850c93`](https://github.com/nelomr/trace-kit/commit/e850c938183fad3f3d7560554538fe8dbb0a63a3)]:
  - @trace-kit/core@0.0.16
  - @trace-kit/renderers@0.0.14

### 📦 Playground (`@trace-kit/playground` @ 0.0.15)

**Patch Changes**

- Updated dependencies [[`e850c93`](https://github.com/nelomr/trace-kit/commit/e850c938183fad3f3d7560554538fe8dbb0a63a3)]:
  - @trace-kit/core@0.0.16
  - @trace-kit/renderers@0.0.14

### 📦 React Sandbox (`@trace-kit/react-sandbox` @ 0.0.4)

**Patch Changes**

- Updated dependencies [[`e850c93`](https://github.com/nelomr/trace-kit/commit/e850c938183fad3f3d7560554538fe8dbb0a63a3)]:
  - @trace-kit/core@0.0.16
  - @trace-kit/renderers@0.0.14
  - @trace-kit/react@0.0.6

### 📦 Vue Sandbox (`@trace-kit/vue-sandbox` @ 0.0.4)

**Patch Changes**

- Updated dependencies [[`e850c93`](https://github.com/nelomr/trace-kit/commit/e850c938183fad3f3d7560554538fe8dbb0a63a3)]:
  - @trace-kit/core@0.0.16
  - @trace-kit/renderers@0.0.14
  - @trace-kit/vue@0.0.4


## [0.0.15](https://github.com/nelomr/trace-kit/releases/tag/v0.0.15) (2026-12-01)

### ⚡ Core Engine (`@trace-kit/core` @ 0.0.15)

**Patch Changes**

- [`139e61b`](https://github.com/nelomr/trace-kit/commit/139e61b5e83c1150f832ed5d7f1fa0779b8cfbc4) Thanks [@nelomr](https://github.com/nelomr)! - Implement zero-GC range selection events, 5-state brush controller, compositor selection overlay, and 1:1 Vue/React opt-in integration (Step 13.3: `range-selection-events`):

  - **`@trace-kit/core` additive zero-GC `"range"` channel and `RangeWireEnvelope`**: Extended `CrosshairSyncBus` with independent range-selection state (`rangeListenerCount`, `getRangeState`, `publishRange`, `clearRange`, `subscribeRange`, `snapshotRangeState`, and dual-channel `dispose()`) preserving positional-scalar zero-GC guarantees (`0` GC events across `200,000` steady-state calls) and automatic `xMin < xMax` / `yMin < yMax` normalization; extended `attachBroadcastSync` with `RangeWireEnvelope` (`kind: "range"`) and independent `crosshairDirty`/`rangeDirty` coalesced flush without channel starvation.
  - **`@trace-kit/renderers/controller` 5-state `BrushState` machine, gesture arbitration, and compositor selection overlay**: Added `InteractionDragMode = "brush"` and `yieldAltDrag` arbitration on `ViewportInteractionController`; added `createRangeSelectionOverlay`, `DEFAULT_RANGE_SELECTION_STYLE` (`zIndex: 15`, `translate3d` positioning, zero canvas repaints), and `createRangeSelectionController` implementing the explicit 5-state `BrushState` machine (`idle`, `armed`, `brushing`, `selected`, `cancelled`), all 9 `BrushCancelReason` codes, `computeBoxZoomDomain` linear/log10 unprojection, deep-zoom domain pre-clamping, and Canvas2D <-> WebGL2 engine-swap survival (`30` runtime exports / `51` public types).
  - **`@trace-kit/vue` and `@trace-kit/react` 1:1 opt-in integration**: Added opt-in `rangeSelection`, `onRangeChange` / `@rangeChange`, and `TraceRangeSelectionOptions` across `useSpectrumEngine` and `<TraceSpectrumViewer>` with zero `pointermove`/sync component re-renders, strict 4-stage `rangeSelection -> crosshair -> interaction -> controller` teardown order, React `<StrictMode>` idempotency, SSR/hydration safety, and unchanged 3-symbol runtime export surfaces (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`).

### ⚛️ React Components (`@trace-kit/react` @ 0.0.5)

**Patch Changes**

- [`139e61b`](https://github.com/nelomr/trace-kit/commit/139e61b5e83c1150f832ed5d7f1fa0779b8cfbc4) Thanks [@nelomr](https://github.com/nelomr)! - Implement zero-GC range selection events, 5-state brush controller, compositor selection overlay, and 1:1 Vue/React opt-in integration (Step 13.3: `range-selection-events`):

  - **`@trace-kit/core` additive zero-GC `"range"` channel and `RangeWireEnvelope`**: Extended `CrosshairSyncBus` with independent range-selection state (`rangeListenerCount`, `getRangeState`, `publishRange`, `clearRange`, `subscribeRange`, `snapshotRangeState`, and dual-channel `dispose()`) preserving positional-scalar zero-GC guarantees (`0` GC events across `200,000` steady-state calls) and automatic `xMin < xMax` / `yMin < yMax` normalization; extended `attachBroadcastSync` with `RangeWireEnvelope` (`kind: "range"`) and independent `crosshairDirty`/`rangeDirty` coalesced flush without channel starvation.
  - **`@trace-kit/renderers/controller` 5-state `BrushState` machine, gesture arbitration, and compositor selection overlay**: Added `InteractionDragMode = "brush"` and `yieldAltDrag` arbitration on `ViewportInteractionController`; added `createRangeSelectionOverlay`, `DEFAULT_RANGE_SELECTION_STYLE` (`zIndex: 15`, `translate3d` positioning, zero canvas repaints), and `createRangeSelectionController` implementing the explicit 5-state `BrushState` machine (`idle`, `armed`, `brushing`, `selected`, `cancelled`), all 9 `BrushCancelReason` codes, `computeBoxZoomDomain` linear/log10 unprojection, deep-zoom domain pre-clamping, and Canvas2D <-> WebGL2 engine-swap survival (`30` runtime exports / `51` public types).
  - **`@trace-kit/vue` and `@trace-kit/react` 1:1 opt-in integration**: Added opt-in `rangeSelection`, `onRangeChange` / `@rangeChange`, and `TraceRangeSelectionOptions` across `useSpectrumEngine` and `<TraceSpectrumViewer>` with zero `pointermove`/sync component re-renders, strict 4-stage `rangeSelection -> crosshair -> interaction -> controller` teardown order, React `<StrictMode>` idempotency, SSR/hydration safety, and unchanged 3-symbol runtime export surfaces (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`).

- Updated dependencies [[`139e61b`](https://github.com/nelomr/trace-kit/commit/139e61b5e83c1150f832ed5d7f1fa0779b8cfbc4)]:
  - @trace-kit/core@0.0.15
  - @trace-kit/renderers@0.0.13

### 🎨 Renderers (`@trace-kit/renderers` @ 0.0.13)

**Patch Changes**

- [`139e61b`](https://github.com/nelomr/trace-kit/commit/139e61b5e83c1150f832ed5d7f1fa0779b8cfbc4) Thanks [@nelomr](https://github.com/nelomr)! - Implement zero-GC range selection events, 5-state brush controller, compositor selection overlay, and 1:1 Vue/React opt-in integration (Step 13.3: `range-selection-events`):

  - **`@trace-kit/core` additive zero-GC `"range"` channel and `RangeWireEnvelope`**: Extended `CrosshairSyncBus` with independent range-selection state (`rangeListenerCount`, `getRangeState`, `publishRange`, `clearRange`, `subscribeRange`, `snapshotRangeState`, and dual-channel `dispose()`) preserving positional-scalar zero-GC guarantees (`0` GC events across `200,000` steady-state calls) and automatic `xMin < xMax` / `yMin < yMax` normalization; extended `attachBroadcastSync` with `RangeWireEnvelope` (`kind: "range"`) and independent `crosshairDirty`/`rangeDirty` coalesced flush without channel starvation.
  - **`@trace-kit/renderers/controller` 5-state `BrushState` machine, gesture arbitration, and compositor selection overlay**: Added `InteractionDragMode = "brush"` and `yieldAltDrag` arbitration on `ViewportInteractionController`; added `createRangeSelectionOverlay`, `DEFAULT_RANGE_SELECTION_STYLE` (`zIndex: 15`, `translate3d` positioning, zero canvas repaints), and `createRangeSelectionController` implementing the explicit 5-state `BrushState` machine (`idle`, `armed`, `brushing`, `selected`, `cancelled`), all 9 `BrushCancelReason` codes, `computeBoxZoomDomain` linear/log10 unprojection, deep-zoom domain pre-clamping, and Canvas2D <-> WebGL2 engine-swap survival (`30` runtime exports / `51` public types).
  - **`@trace-kit/vue` and `@trace-kit/react` 1:1 opt-in integration**: Added opt-in `rangeSelection`, `onRangeChange` / `@rangeChange`, and `TraceRangeSelectionOptions` across `useSpectrumEngine` and `<TraceSpectrumViewer>` with zero `pointermove`/sync component re-renders, strict 4-stage `rangeSelection -> crosshair -> interaction -> controller` teardown order, React `<StrictMode>` idempotency, SSR/hydration safety, and unchanged 3-symbol runtime export surfaces (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`).

- Updated dependencies [[`139e61b`](https://github.com/nelomr/trace-kit/commit/139e61b5e83c1150f832ed5d7f1fa0779b8cfbc4)]:
  - @trace-kit/core@0.0.15

### 🖖 Vue Components (`@trace-kit/vue` @ 0.0.3)

**Patch Changes**

- [`139e61b`](https://github.com/nelomr/trace-kit/commit/139e61b5e83c1150f832ed5d7f1fa0779b8cfbc4) Thanks [@nelomr](https://github.com/nelomr)! - Implement zero-GC range selection events, 5-state brush controller, compositor selection overlay, and 1:1 Vue/React opt-in integration (Step 13.3: `range-selection-events`):

  - **`@trace-kit/core` additive zero-GC `"range"` channel and `RangeWireEnvelope`**: Extended `CrosshairSyncBus` with independent range-selection state (`rangeListenerCount`, `getRangeState`, `publishRange`, `clearRange`, `subscribeRange`, `snapshotRangeState`, and dual-channel `dispose()`) preserving positional-scalar zero-GC guarantees (`0` GC events across `200,000` steady-state calls) and automatic `xMin < xMax` / `yMin < yMax` normalization; extended `attachBroadcastSync` with `RangeWireEnvelope` (`kind: "range"`) and independent `crosshairDirty`/`rangeDirty` coalesced flush without channel starvation.
  - **`@trace-kit/renderers/controller` 5-state `BrushState` machine, gesture arbitration, and compositor selection overlay**: Added `InteractionDragMode = "brush"` and `yieldAltDrag` arbitration on `ViewportInteractionController`; added `createRangeSelectionOverlay`, `DEFAULT_RANGE_SELECTION_STYLE` (`zIndex: 15`, `translate3d` positioning, zero canvas repaints), and `createRangeSelectionController` implementing the explicit 5-state `BrushState` machine (`idle`, `armed`, `brushing`, `selected`, `cancelled`), all 9 `BrushCancelReason` codes, `computeBoxZoomDomain` linear/log10 unprojection, deep-zoom domain pre-clamping, and Canvas2D <-> WebGL2 engine-swap survival (`30` runtime exports / `51` public types).
  - **`@trace-kit/vue` and `@trace-kit/react` 1:1 opt-in integration**: Added opt-in `rangeSelection`, `onRangeChange` / `@rangeChange`, and `TraceRangeSelectionOptions` across `useSpectrumEngine` and `<TraceSpectrumViewer>` with zero `pointermove`/sync component re-renders, strict 4-stage `rangeSelection -> crosshair -> interaction -> controller` teardown order, React `<StrictMode>` idempotency, SSR/hydration safety, and unchanged 3-symbol runtime export surfaces (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`).

- Updated dependencies [[`139e61b`](https://github.com/nelomr/trace-kit/commit/139e61b5e83c1150f832ed5d7f1fa0779b8cfbc4)]:
  - @trace-kit/core@0.0.15
  - @trace-kit/renderers@0.0.13

### 📦 Playground (`@trace-kit/playground` @ 0.0.14)

**Patch Changes**

- Updated dependencies [[`139e61b`](https://github.com/nelomr/trace-kit/commit/139e61b5e83c1150f832ed5d7f1fa0779b8cfbc4)]:
  - @trace-kit/core@0.0.15
  - @trace-kit/renderers@0.0.13

### 📦 React Sandbox (`@trace-kit/react-sandbox` @ 0.0.3)

**Patch Changes**

- Updated dependencies [[`139e61b`](https://github.com/nelomr/trace-kit/commit/139e61b5e83c1150f832ed5d7f1fa0779b8cfbc4)]:
  - @trace-kit/core@0.0.15
  - @trace-kit/renderers@0.0.13
  - @trace-kit/react@0.0.5

### 📦 Vue Sandbox (`@trace-kit/vue-sandbox` @ 0.0.3)

**Patch Changes**

- Updated dependencies [[`139e61b`](https://github.com/nelomr/trace-kit/commit/139e61b5e83c1150f832ed5d7f1fa0779b8cfbc4)]:
  - @trace-kit/core@0.0.15
  - @trace-kit/renderers@0.0.13
  - @trace-kit/vue@0.0.3


## [0.0.14](https://github.com/nelomr/trace-kit/releases/tag/v0.0.14) (2026-12-01)

### ⚡ Core Engine (`@trace-kit/core` @ 0.0.14)

**Patch Changes**

- [`943f434`](https://github.com/nelomr/trace-kit/commit/943f434ce0e0071665b9bd5aadd21bc83c60d8a3) Thanks [@nelomr](https://github.com/nelomr)! - Implement zero-GC multi-chart crosshair synchronization, pre-decimation nearest-sample lookup, compositor overlay controller, and 1:1 Vue/React opt-in integration (Step 13: `crosshair-sync-bus`):

  - **`@trace-kit/core` zero-GC sync bus, BroadcastChannelLike bridge, and $O(\log N)$ f64 nearest-sample lookup**: Added `createCrosshairSyncBus`, `snapshotCrosshairState`, `allocateSourceId`, and `attachBroadcastSync` (pure structural `BroadcastChannelLike` with `originId` echo suppression and coalesced outbound flush) alongside `projectAbsoluteX`, `createSampleReadout`, `createTraceSampleReadout`, `resolveNearestSample`, and `resolveTraceCollectionReadout` (binary64 `xOrigin + x[i]` precision, deterministic lower-index tie-breaking, and `NaN` gap-sentinel preservation without cross-gap interpolation). Extended ESLint hot-path rules and `PerformanceObserver` zero-GC gates to cover `packages/core/src/sync/**/*.ts`.
  - **`@trace-kit/renderers/controller` compositor crosshair overlay, controller, and authoritative access seam**: Exposed readonly `data`, `traces`, `yAxes`, and `subscribeLayoutChange` on `SpectrumEngineController` (keeping `FigureRenderer` frozen at 11 members); added `createCrosshairOverlay`, `DEFAULT_CROSSHAIR_STYLE`, `createCrosshairController`, and lazy `createBrowserBroadcastBridge` driving plot-clipped `translate3d(...)` hairlines and pooled snap dots with zero canvas repaints, reflow-free cached `DOMRect`, `hideDuringGesture` suppression, and Canvas2D <-> WebGL2 engine-swap survival.
  - **`@trace-kit/vue` and `@trace-kit/react` 1:1 opt-in integration**: Added opt-in `syncBus`, `crosshair`, `syncId`, and `onCrosshairChange` / `@crosshairChange` across `useSpectrumEngine` and `<TraceSpectrumViewer>` with zero hover/sync component re-renders, strict `crosshair -> interaction -> controller` teardown order, React `<StrictMode>` idempotency, SSR/hydration safety, and unchanged 3-symbol runtime export surfaces (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`).

- [`732927e`](https://github.com/nelomr/trace-kit/commit/732927eb11ead1cc11446b3411ba085f24ed10c7) Thanks [@nelomr](https://github.com/nelomr)! - Implement Step 11.5 DOM Accessibility Layer (`dom-a11y-layer`):

  - `@trace-kit/core`: Add pure, zero-DOM `projectA11yTable` and `formatA11yDomainSummary` (`packages/core/src/a11y/`) with authoritative `f64` window resolution (`resolveSampleWindow`), single-pass point-pair envelope bucketing preserving narrow optical features and partial `NaN` gaps, bounded row cap (`default 32`, hard cap `256`), and deterministic locale-independent number formatting.
  - `@trace-kit/renderers`: Extend `ViewportInteractionController` with focus-scoped `keyboardTarget` navigation (`Arrow*` 10% pan, `Shift+Arrow*` 2% fine pan, `+`/`=`/`-`/`_` center-anchored zoom, `Home`/`0` reset, `Escape` gesture cancel), explicit `"keyboard"` `ViewportMutationReason`, modifier and interactive-descendant safety guards, and balanced listener teardown.
  - `@trace-kit/vue` & `@trace-kit/react`: Add 1:1 parity `a11y` prop (`SpectrumA11yOptions` type-only export, preserving the 3-symbol runtime export surface), outer `role="region"` ARIA semantics with WCAG 2.4.3 `tabIndex` gating, `aria-hidden="true"` unmanaged canvas surface shielding, debounced `aria-live="polite"` announcements, and isolated frozen inline `sr-only` semantic `<table>` subtrees (`<A11yRegion>` / `<A11yHost>`) with byte-identical SSR, zero-warning client hydration, and zero outer re-renders during 60 Hz Path A streaming.

- [`81c8eeb`](https://github.com/nelomr/trace-kit/commit/81c8eeb52c8d7a23b15ebcccab039e1292158d21) Thanks [@nelomr](https://github.com/nelomr)! - Harden npm packaging, Node16 `exports` resolution, tarball whitelists, and ESM tree-shaking verification gates (Step 12: `package-exports-and-treeshaking-gates`):

  - **Nested Node16 `exports` across all 11 entrypoints**: Upgraded `exports` in `@trace-kit/core` (`.`, `./worker`, `./node`), `@trace-kit/renderers` (`.`, `./font`, `./svg`, `./webgl2`, `./controller`, `./fixtures`), `@trace-kit/vue` (`.`), and `@trace-kit/react` (`.`) to nested `{ "import": { "types": "...d.ts", "default": "...js" }, "require": { "types": "...d.cts", "default": "...cjs" } }` conditions, eliminating `FalseESM` under TypeScript `moduleResolution: "node16"` / `"nodenext"` while retaining top-level `main`/`module`/`types` fallbacks.
  - **Lean `"files"` tarball whitelists, licenses, and public npm metadata**: Added uniform `"files": ["dist", "LICENSE"]`, per-package MIT `LICENSE` files, standardized `publishConfig.access: "public"` / `repository` / `homepage` / `bugs` / `author` / `keywords`, and `.changeset/config.json` `"access": "public"`. Configured `@trace-kit/renderers` `tsup` `onSuccess` to copy `src/font/LICENSE-Inter.txt` into `dist/font/LICENSE-Inter.txt` so SIL OFL 1.1 attribution ships with zero `src/` leakage.
  - **Complete `.d.ts.map` emission, React `"use client"`, and zero bare ESM chunk imports**: Expanded `packages/core/tsconfig.dts.json` and `packages/renderers/tsconfig.svg-dts.json` so all `11/11` entrypoints emit `.d.ts.map`; set `splitting: false` on `@trace-kit/renderers` to eliminate bare relative chunk imports and downstream `esbuild` `[ignored-bare-import]` warnings; added byte-0 `"use client";` banner to `@trace-kit/react` (`dist/index.js` and `dist/index.cjs`) while preserving `/*#__PURE__*/ forwardRef`; completed `50/50` bidirectional `packages/renderers/SIDE-EFFECTS.md` audit.
  - **Blocking `publint`, `attw`, consumer smoke, and `esbuild` tree-shaking CI gates**: Added `pnpm run verify:exports` (`publint --strict`, `@arethetypeswrong/core` `node16` profile, tarball hygiene, and isolated ESM/CJS/`tsc`/zero-DOM SSR smoke) and `pnpm run verify:treeshaking` (11 consumer slices, zero warnings, positive liveness, strict DCE isolation, and gzipped byte ceilings) to `.github/workflows/ci.yml` and the `DEP0169`-only deprecation scan.

### ⚛️ React Components (`@trace-kit/react` @ 0.0.4)

**Patch Changes**

- [`943f434`](https://github.com/nelomr/trace-kit/commit/943f434ce0e0071665b9bd5aadd21bc83c60d8a3) Thanks [@nelomr](https://github.com/nelomr)! - Implement zero-GC multi-chart crosshair synchronization, pre-decimation nearest-sample lookup, compositor overlay controller, and 1:1 Vue/React opt-in integration (Step 13: `crosshair-sync-bus`):

  - **`@trace-kit/core` zero-GC sync bus, BroadcastChannelLike bridge, and $O(\log N)$ f64 nearest-sample lookup**: Added `createCrosshairSyncBus`, `snapshotCrosshairState`, `allocateSourceId`, and `attachBroadcastSync` (pure structural `BroadcastChannelLike` with `originId` echo suppression and coalesced outbound flush) alongside `projectAbsoluteX`, `createSampleReadout`, `createTraceSampleReadout`, `resolveNearestSample`, and `resolveTraceCollectionReadout` (binary64 `xOrigin + x[i]` precision, deterministic lower-index tie-breaking, and `NaN` gap-sentinel preservation without cross-gap interpolation). Extended ESLint hot-path rules and `PerformanceObserver` zero-GC gates to cover `packages/core/src/sync/**/*.ts`.
  - **`@trace-kit/renderers/controller` compositor crosshair overlay, controller, and authoritative access seam**: Exposed readonly `data`, `traces`, `yAxes`, and `subscribeLayoutChange` on `SpectrumEngineController` (keeping `FigureRenderer` frozen at 11 members); added `createCrosshairOverlay`, `DEFAULT_CROSSHAIR_STYLE`, `createCrosshairController`, and lazy `createBrowserBroadcastBridge` driving plot-clipped `translate3d(...)` hairlines and pooled snap dots with zero canvas repaints, reflow-free cached `DOMRect`, `hideDuringGesture` suppression, and Canvas2D <-> WebGL2 engine-swap survival.
  - **`@trace-kit/vue` and `@trace-kit/react` 1:1 opt-in integration**: Added opt-in `syncBus`, `crosshair`, `syncId`, and `onCrosshairChange` / `@crosshairChange` across `useSpectrumEngine` and `<TraceSpectrumViewer>` with zero hover/sync component re-renders, strict `crosshair -> interaction -> controller` teardown order, React `<StrictMode>` idempotency, SSR/hydration safety, and unchanged 3-symbol runtime export surfaces (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`).

- [`732927e`](https://github.com/nelomr/trace-kit/commit/732927eb11ead1cc11446b3411ba085f24ed10c7) Thanks [@nelomr](https://github.com/nelomr)! - Implement Step 11.5 DOM Accessibility Layer (`dom-a11y-layer`):

  - `@trace-kit/core`: Add pure, zero-DOM `projectA11yTable` and `formatA11yDomainSummary` (`packages/core/src/a11y/`) with authoritative `f64` window resolution (`resolveSampleWindow`), single-pass point-pair envelope bucketing preserving narrow optical features and partial `NaN` gaps, bounded row cap (`default 32`, hard cap `256`), and deterministic locale-independent number formatting.
  - `@trace-kit/renderers`: Extend `ViewportInteractionController` with focus-scoped `keyboardTarget` navigation (`Arrow*` 10% pan, `Shift+Arrow*` 2% fine pan, `+`/`=`/`-`/`_` center-anchored zoom, `Home`/`0` reset, `Escape` gesture cancel), explicit `"keyboard"` `ViewportMutationReason`, modifier and interactive-descendant safety guards, and balanced listener teardown.
  - `@trace-kit/vue` & `@trace-kit/react`: Add 1:1 parity `a11y` prop (`SpectrumA11yOptions` type-only export, preserving the 3-symbol runtime export surface), outer `role="region"` ARIA semantics with WCAG 2.4.3 `tabIndex` gating, `aria-hidden="true"` unmanaged canvas surface shielding, debounced `aria-live="polite"` announcements, and isolated frozen inline `sr-only` semantic `<table>` subtrees (`<A11yRegion>` / `<A11yHost>`) with byte-identical SSR, zero-warning client hydration, and zero outer re-renders during 60 Hz Path A streaming.

- [`81c8eeb`](https://github.com/nelomr/trace-kit/commit/81c8eeb52c8d7a23b15ebcccab039e1292158d21) Thanks [@nelomr](https://github.com/nelomr)! - Harden npm packaging, Node16 `exports` resolution, tarball whitelists, and ESM tree-shaking verification gates (Step 12: `package-exports-and-treeshaking-gates`):

  - **Nested Node16 `exports` across all 11 entrypoints**: Upgraded `exports` in `@trace-kit/core` (`.`, `./worker`, `./node`), `@trace-kit/renderers` (`.`, `./font`, `./svg`, `./webgl2`, `./controller`, `./fixtures`), `@trace-kit/vue` (`.`), and `@trace-kit/react` (`.`) to nested `{ "import": { "types": "...d.ts", "default": "...js" }, "require": { "types": "...d.cts", "default": "...cjs" } }` conditions, eliminating `FalseESM` under TypeScript `moduleResolution: "node16"` / `"nodenext"` while retaining top-level `main`/`module`/`types` fallbacks.
  - **Lean `"files"` tarball whitelists, licenses, and public npm metadata**: Added uniform `"files": ["dist", "LICENSE"]`, per-package MIT `LICENSE` files, standardized `publishConfig.access: "public"` / `repository` / `homepage` / `bugs` / `author` / `keywords`, and `.changeset/config.json` `"access": "public"`. Configured `@trace-kit/renderers` `tsup` `onSuccess` to copy `src/font/LICENSE-Inter.txt` into `dist/font/LICENSE-Inter.txt` so SIL OFL 1.1 attribution ships with zero `src/` leakage.
  - **Complete `.d.ts.map` emission, React `"use client"`, and zero bare ESM chunk imports**: Expanded `packages/core/tsconfig.dts.json` and `packages/renderers/tsconfig.svg-dts.json` so all `11/11` entrypoints emit `.d.ts.map`; set `splitting: false` on `@trace-kit/renderers` to eliminate bare relative chunk imports and downstream `esbuild` `[ignored-bare-import]` warnings; added byte-0 `"use client";` banner to `@trace-kit/react` (`dist/index.js` and `dist/index.cjs`) while preserving `/*#__PURE__*/ forwardRef`; completed `50/50` bidirectional `packages/renderers/SIDE-EFFECTS.md` audit.
  - **Blocking `publint`, `attw`, consumer smoke, and `esbuild` tree-shaking CI gates**: Added `pnpm run verify:exports` (`publint --strict`, `@arethetypeswrong/core` `node16` profile, tarball hygiene, and isolated ESM/CJS/`tsc`/zero-DOM SSR smoke) and `pnpm run verify:treeshaking` (11 consumer slices, zero warnings, positive liveness, strict DCE isolation, and gzipped byte ceilings) to `.github/workflows/ci.yml` and the `DEP0169`-only deprecation scan.

- Updated dependencies [[`943f434`](https://github.com/nelomr/trace-kit/commit/943f434ce0e0071665b9bd5aadd21bc83c60d8a3), [`732927e`](https://github.com/nelomr/trace-kit/commit/732927eb11ead1cc11446b3411ba085f24ed10c7), [`81c8eeb`](https://github.com/nelomr/trace-kit/commit/81c8eeb52c8d7a23b15ebcccab039e1292158d21)]:
  - @trace-kit/core@0.0.14
  - @trace-kit/renderers@0.0.12

### 🎨 Renderers (`@trace-kit/renderers` @ 0.0.12)

**Patch Changes**

- [`943f434`](https://github.com/nelomr/trace-kit/commit/943f434ce0e0071665b9bd5aadd21bc83c60d8a3) Thanks [@nelomr](https://github.com/nelomr)! - Implement zero-GC multi-chart crosshair synchronization, pre-decimation nearest-sample lookup, compositor overlay controller, and 1:1 Vue/React opt-in integration (Step 13: `crosshair-sync-bus`):

  - **`@trace-kit/core` zero-GC sync bus, BroadcastChannelLike bridge, and $O(\log N)$ f64 nearest-sample lookup**: Added `createCrosshairSyncBus`, `snapshotCrosshairState`, `allocateSourceId`, and `attachBroadcastSync` (pure structural `BroadcastChannelLike` with `originId` echo suppression and coalesced outbound flush) alongside `projectAbsoluteX`, `createSampleReadout`, `createTraceSampleReadout`, `resolveNearestSample`, and `resolveTraceCollectionReadout` (binary64 `xOrigin + x[i]` precision, deterministic lower-index tie-breaking, and `NaN` gap-sentinel preservation without cross-gap interpolation). Extended ESLint hot-path rules and `PerformanceObserver` zero-GC gates to cover `packages/core/src/sync/**/*.ts`.
  - **`@trace-kit/renderers/controller` compositor crosshair overlay, controller, and authoritative access seam**: Exposed readonly `data`, `traces`, `yAxes`, and `subscribeLayoutChange` on `SpectrumEngineController` (keeping `FigureRenderer` frozen at 11 members); added `createCrosshairOverlay`, `DEFAULT_CROSSHAIR_STYLE`, `createCrosshairController`, and lazy `createBrowserBroadcastBridge` driving plot-clipped `translate3d(...)` hairlines and pooled snap dots with zero canvas repaints, reflow-free cached `DOMRect`, `hideDuringGesture` suppression, and Canvas2D <-> WebGL2 engine-swap survival.
  - **`@trace-kit/vue` and `@trace-kit/react` 1:1 opt-in integration**: Added opt-in `syncBus`, `crosshair`, `syncId`, and `onCrosshairChange` / `@crosshairChange` across `useSpectrumEngine` and `<TraceSpectrumViewer>` with zero hover/sync component re-renders, strict `crosshair -> interaction -> controller` teardown order, React `<StrictMode>` idempotency, SSR/hydration safety, and unchanged 3-symbol runtime export surfaces (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`).

- [`732927e`](https://github.com/nelomr/trace-kit/commit/732927eb11ead1cc11446b3411ba085f24ed10c7) Thanks [@nelomr](https://github.com/nelomr)! - Implement Step 11.5 DOM Accessibility Layer (`dom-a11y-layer`):

  - `@trace-kit/core`: Add pure, zero-DOM `projectA11yTable` and `formatA11yDomainSummary` (`packages/core/src/a11y/`) with authoritative `f64` window resolution (`resolveSampleWindow`), single-pass point-pair envelope bucketing preserving narrow optical features and partial `NaN` gaps, bounded row cap (`default 32`, hard cap `256`), and deterministic locale-independent number formatting.
  - `@trace-kit/renderers`: Extend `ViewportInteractionController` with focus-scoped `keyboardTarget` navigation (`Arrow*` 10% pan, `Shift+Arrow*` 2% fine pan, `+`/`=`/`-`/`_` center-anchored zoom, `Home`/`0` reset, `Escape` gesture cancel), explicit `"keyboard"` `ViewportMutationReason`, modifier and interactive-descendant safety guards, and balanced listener teardown.
  - `@trace-kit/vue` & `@trace-kit/react`: Add 1:1 parity `a11y` prop (`SpectrumA11yOptions` type-only export, preserving the 3-symbol runtime export surface), outer `role="region"` ARIA semantics with WCAG 2.4.3 `tabIndex` gating, `aria-hidden="true"` unmanaged canvas surface shielding, debounced `aria-live="polite"` announcements, and isolated frozen inline `sr-only` semantic `<table>` subtrees (`<A11yRegion>` / `<A11yHost>`) with byte-identical SSR, zero-warning client hydration, and zero outer re-renders during 60 Hz Path A streaming.

- [`81c8eeb`](https://github.com/nelomr/trace-kit/commit/81c8eeb52c8d7a23b15ebcccab039e1292158d21) Thanks [@nelomr](https://github.com/nelomr)! - Harden npm packaging, Node16 `exports` resolution, tarball whitelists, and ESM tree-shaking verification gates (Step 12: `package-exports-and-treeshaking-gates`):

  - **Nested Node16 `exports` across all 11 entrypoints**: Upgraded `exports` in `@trace-kit/core` (`.`, `./worker`, `./node`), `@trace-kit/renderers` (`.`, `./font`, `./svg`, `./webgl2`, `./controller`, `./fixtures`), `@trace-kit/vue` (`.`), and `@trace-kit/react` (`.`) to nested `{ "import": { "types": "...d.ts", "default": "...js" }, "require": { "types": "...d.cts", "default": "...cjs" } }` conditions, eliminating `FalseESM` under TypeScript `moduleResolution: "node16"` / `"nodenext"` while retaining top-level `main`/`module`/`types` fallbacks.
  - **Lean `"files"` tarball whitelists, licenses, and public npm metadata**: Added uniform `"files": ["dist", "LICENSE"]`, per-package MIT `LICENSE` files, standardized `publishConfig.access: "public"` / `repository` / `homepage` / `bugs` / `author` / `keywords`, and `.changeset/config.json` `"access": "public"`. Configured `@trace-kit/renderers` `tsup` `onSuccess` to copy `src/font/LICENSE-Inter.txt` into `dist/font/LICENSE-Inter.txt` so SIL OFL 1.1 attribution ships with zero `src/` leakage.
  - **Complete `.d.ts.map` emission, React `"use client"`, and zero bare ESM chunk imports**: Expanded `packages/core/tsconfig.dts.json` and `packages/renderers/tsconfig.svg-dts.json` so all `11/11` entrypoints emit `.d.ts.map`; set `splitting: false` on `@trace-kit/renderers` to eliminate bare relative chunk imports and downstream `esbuild` `[ignored-bare-import]` warnings; added byte-0 `"use client";` banner to `@trace-kit/react` (`dist/index.js` and `dist/index.cjs`) while preserving `/*#__PURE__*/ forwardRef`; completed `50/50` bidirectional `packages/renderers/SIDE-EFFECTS.md` audit.
  - **Blocking `publint`, `attw`, consumer smoke, and `esbuild` tree-shaking CI gates**: Added `pnpm run verify:exports` (`publint --strict`, `@arethetypeswrong/core` `node16` profile, tarball hygiene, and isolated ESM/CJS/`tsc`/zero-DOM SSR smoke) and `pnpm run verify:treeshaking` (11 consumer slices, zero warnings, positive liveness, strict DCE isolation, and gzipped byte ceilings) to `.github/workflows/ci.yml` and the `DEP0169`-only deprecation scan.

- Updated dependencies [[`943f434`](https://github.com/nelomr/trace-kit/commit/943f434ce0e0071665b9bd5aadd21bc83c60d8a3), [`732927e`](https://github.com/nelomr/trace-kit/commit/732927eb11ead1cc11446b3411ba085f24ed10c7), [`81c8eeb`](https://github.com/nelomr/trace-kit/commit/81c8eeb52c8d7a23b15ebcccab039e1292158d21)]:
  - @trace-kit/core@0.0.14

### 🖖 Vue Components (`@trace-kit/vue` @ 0.0.2)

**Patch Changes**

- [`943f434`](https://github.com/nelomr/trace-kit/commit/943f434ce0e0071665b9bd5aadd21bc83c60d8a3) Thanks [@nelomr](https://github.com/nelomr)! - Implement zero-GC multi-chart crosshair synchronization, pre-decimation nearest-sample lookup, compositor overlay controller, and 1:1 Vue/React opt-in integration (Step 13: `crosshair-sync-bus`):

  - **`@trace-kit/core` zero-GC sync bus, BroadcastChannelLike bridge, and $O(\log N)$ f64 nearest-sample lookup**: Added `createCrosshairSyncBus`, `snapshotCrosshairState`, `allocateSourceId`, and `attachBroadcastSync` (pure structural `BroadcastChannelLike` with `originId` echo suppression and coalesced outbound flush) alongside `projectAbsoluteX`, `createSampleReadout`, `createTraceSampleReadout`, `resolveNearestSample`, and `resolveTraceCollectionReadout` (binary64 `xOrigin + x[i]` precision, deterministic lower-index tie-breaking, and `NaN` gap-sentinel preservation without cross-gap interpolation). Extended ESLint hot-path rules and `PerformanceObserver` zero-GC gates to cover `packages/core/src/sync/**/*.ts`.
  - **`@trace-kit/renderers/controller` compositor crosshair overlay, controller, and authoritative access seam**: Exposed readonly `data`, `traces`, `yAxes`, and `subscribeLayoutChange` on `SpectrumEngineController` (keeping `FigureRenderer` frozen at 11 members); added `createCrosshairOverlay`, `DEFAULT_CROSSHAIR_STYLE`, `createCrosshairController`, and lazy `createBrowserBroadcastBridge` driving plot-clipped `translate3d(...)` hairlines and pooled snap dots with zero canvas repaints, reflow-free cached `DOMRect`, `hideDuringGesture` suppression, and Canvas2D <-> WebGL2 engine-swap survival.
  - **`@trace-kit/vue` and `@trace-kit/react` 1:1 opt-in integration**: Added opt-in `syncBus`, `crosshair`, `syncId`, and `onCrosshairChange` / `@crosshairChange` across `useSpectrumEngine` and `<TraceSpectrumViewer>` with zero hover/sync component re-renders, strict `crosshair -> interaction -> controller` teardown order, React `<StrictMode>` idempotency, SSR/hydration safety, and unchanged 3-symbol runtime export surfaces (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`).

- [`732927e`](https://github.com/nelomr/trace-kit/commit/732927eb11ead1cc11446b3411ba085f24ed10c7) Thanks [@nelomr](https://github.com/nelomr)! - Implement Step 11.5 DOM Accessibility Layer (`dom-a11y-layer`):

  - `@trace-kit/core`: Add pure, zero-DOM `projectA11yTable` and `formatA11yDomainSummary` (`packages/core/src/a11y/`) with authoritative `f64` window resolution (`resolveSampleWindow`), single-pass point-pair envelope bucketing preserving narrow optical features and partial `NaN` gaps, bounded row cap (`default 32`, hard cap `256`), and deterministic locale-independent number formatting.
  - `@trace-kit/renderers`: Extend `ViewportInteractionController` with focus-scoped `keyboardTarget` navigation (`Arrow*` 10% pan, `Shift+Arrow*` 2% fine pan, `+`/`=`/`-`/`_` center-anchored zoom, `Home`/`0` reset, `Escape` gesture cancel), explicit `"keyboard"` `ViewportMutationReason`, modifier and interactive-descendant safety guards, and balanced listener teardown.
  - `@trace-kit/vue` & `@trace-kit/react`: Add 1:1 parity `a11y` prop (`SpectrumA11yOptions` type-only export, preserving the 3-symbol runtime export surface), outer `role="region"` ARIA semantics with WCAG 2.4.3 `tabIndex` gating, `aria-hidden="true"` unmanaged canvas surface shielding, debounced `aria-live="polite"` announcements, and isolated frozen inline `sr-only` semantic `<table>` subtrees (`<A11yRegion>` / `<A11yHost>`) with byte-identical SSR, zero-warning client hydration, and zero outer re-renders during 60 Hz Path A streaming.

- [`81c8eeb`](https://github.com/nelomr/trace-kit/commit/81c8eeb52c8d7a23b15ebcccab039e1292158d21) Thanks [@nelomr](https://github.com/nelomr)! - Harden npm packaging, Node16 `exports` resolution, tarball whitelists, and ESM tree-shaking verification gates (Step 12: `package-exports-and-treeshaking-gates`):

  - **Nested Node16 `exports` across all 11 entrypoints**: Upgraded `exports` in `@trace-kit/core` (`.`, `./worker`, `./node`), `@trace-kit/renderers` (`.`, `./font`, `./svg`, `./webgl2`, `./controller`, `./fixtures`), `@trace-kit/vue` (`.`), and `@trace-kit/react` (`.`) to nested `{ "import": { "types": "...d.ts", "default": "...js" }, "require": { "types": "...d.cts", "default": "...cjs" } }` conditions, eliminating `FalseESM` under TypeScript `moduleResolution: "node16"` / `"nodenext"` while retaining top-level `main`/`module`/`types` fallbacks.
  - **Lean `"files"` tarball whitelists, licenses, and public npm metadata**: Added uniform `"files": ["dist", "LICENSE"]`, per-package MIT `LICENSE` files, standardized `publishConfig.access: "public"` / `repository` / `homepage` / `bugs` / `author` / `keywords`, and `.changeset/config.json` `"access": "public"`. Configured `@trace-kit/renderers` `tsup` `onSuccess` to copy `src/font/LICENSE-Inter.txt` into `dist/font/LICENSE-Inter.txt` so SIL OFL 1.1 attribution ships with zero `src/` leakage.
  - **Complete `.d.ts.map` emission, React `"use client"`, and zero bare ESM chunk imports**: Expanded `packages/core/tsconfig.dts.json` and `packages/renderers/tsconfig.svg-dts.json` so all `11/11` entrypoints emit `.d.ts.map`; set `splitting: false` on `@trace-kit/renderers` to eliminate bare relative chunk imports and downstream `esbuild` `[ignored-bare-import]` warnings; added byte-0 `"use client";` banner to `@trace-kit/react` (`dist/index.js` and `dist/index.cjs`) while preserving `/*#__PURE__*/ forwardRef`; completed `50/50` bidirectional `packages/renderers/SIDE-EFFECTS.md` audit.
  - **Blocking `publint`, `attw`, consumer smoke, and `esbuild` tree-shaking CI gates**: Added `pnpm run verify:exports` (`publint --strict`, `@arethetypeswrong/core` `node16` profile, tarball hygiene, and isolated ESM/CJS/`tsc`/zero-DOM SSR smoke) and `pnpm run verify:treeshaking` (11 consumer slices, zero warnings, positive liveness, strict DCE isolation, and gzipped byte ceilings) to `.github/workflows/ci.yml` and the `DEP0169`-only deprecation scan.

- Updated dependencies [[`943f434`](https://github.com/nelomr/trace-kit/commit/943f434ce0e0071665b9bd5aadd21bc83c60d8a3), [`732927e`](https://github.com/nelomr/trace-kit/commit/732927eb11ead1cc11446b3411ba085f24ed10c7), [`81c8eeb`](https://github.com/nelomr/trace-kit/commit/81c8eeb52c8d7a23b15ebcccab039e1292158d21)]:
  - @trace-kit/core@0.0.14
  - @trace-kit/renderers@0.0.12

### 📦 Playground (`@trace-kit/playground` @ 0.0.13)

**Patch Changes**

- Updated dependencies [[`943f434`](https://github.com/nelomr/trace-kit/commit/943f434ce0e0071665b9bd5aadd21bc83c60d8a3), [`732927e`](https://github.com/nelomr/trace-kit/commit/732927eb11ead1cc11446b3411ba085f24ed10c7), [`81c8eeb`](https://github.com/nelomr/trace-kit/commit/81c8eeb52c8d7a23b15ebcccab039e1292158d21)]:
  - @trace-kit/core@0.0.14
  - @trace-kit/renderers@0.0.12

### 📦 React Sandbox (`@trace-kit/react-sandbox` @ 0.0.2)

**Patch Changes**

- Updated dependencies [[`943f434`](https://github.com/nelomr/trace-kit/commit/943f434ce0e0071665b9bd5aadd21bc83c60d8a3), [`732927e`](https://github.com/nelomr/trace-kit/commit/732927eb11ead1cc11446b3411ba085f24ed10c7), [`81c8eeb`](https://github.com/nelomr/trace-kit/commit/81c8eeb52c8d7a23b15ebcccab039e1292158d21)]:
  - @trace-kit/core@0.0.14
  - @trace-kit/renderers@0.0.12
  - @trace-kit/react@0.0.4

### 📦 Vue Sandbox (`@trace-kit/vue-sandbox` @ 0.0.2)

**Patch Changes**

- Updated dependencies [[`943f434`](https://github.com/nelomr/trace-kit/commit/943f434ce0e0071665b9bd5aadd21bc83c60d8a3), [`732927e`](https://github.com/nelomr/trace-kit/commit/732927eb11ead1cc11446b3411ba085f24ed10c7), [`81c8eeb`](https://github.com/nelomr/trace-kit/commit/81c8eeb52c8d7a23b15ebcccab039e1292158d21)]:
  - @trace-kit/core@0.0.14
  - @trace-kit/renderers@0.0.12
  - @trace-kit/vue@0.0.2


## [0.0.13](https://github.com/nelomr/trace-kit/releases/tag/v0.0.13) (2026-11-25)

### ⚛️ React Components (`@trace-kit/react` @ 0.0.3)

**Patch Changes**

- [`d22963e`](https://github.com/nelomr/trace-kit/commit/d22963ec282e6943039484ab7a7a1d15e8595e71) Thanks [@nelomr](https://github.com/nelomr)! - Harden `@trace-kit/react` lifecycle, reactivity isolation, and tree-shaking: remove top-level `.displayName` side effect to preserve `/*#__PURE__*/` tree-shaking, reconcile dynamic `containerRef.current` transitions without leaks, declare `useSyncExternalStore` before passive effects for zero wasted mount renders under `subscribeState: false`, stabilize forwarded `useImperativeHandle` callback refs, batch prop-sync store notifications, and expand the parity test suite to 63 tests with `SIDE-EFFECTS.md`.


## [0.0.13](https://github.com/nelomr/trace-kit/releases/tag/v0.0.13) (2026-11-25)

### ⚛️ React Components (`@trace-kit/react` @ 0.0.2)

**Patch Changes**

- [`15d761b`](https://github.com/nelomr/trace-kit/commit/15d761b40a7b9b1241e61c216765a7a4cc4665e7) Thanks [@nelomr](https://github.com/nelomr)! - Add `@trace-kit/react` (Step 11 `react-adapter`): unmanaged-canvas `useSpectrumEngine` hook, pure-TypeScript `forwardRef` `<TraceSpectrumViewer>` with isolated `<OverlayHost>`, `snapshotDomain`, selective `useSyncExternalStore` reactivity isolation (0 React re-renders during 60 Hz Path A streaming), dual echo guard for controlled `domain`, `<React.StrictMode>` double-invoke safety, and Node SSR `renderToString` isomorphism.


## [0.0.13](https://github.com/nelomr/trace-kit/releases/tag/v0.0.13) (2026-11-25)

### 🖖 Vue Components (`@trace-kit/vue` @ 0.0.1)

**Patch Changes**

- [`dd9467f`](https://github.com/nelomr/trace-kit/commit/dd9467f42b447faee29e23593e197ac747063014) Thanks [@nelomr](https://github.com/nelomr)! - Implement `@trace-kit/vue` zero-proxy, SSR-safe Vue 3 adapter for TraceKit spectrum visualization:
  - Export canonical `useSpectrumEngine` composable and `TraceSpectrumViewer` component (`/*#__PURE__*/ defineComponent`) alongside `snapshotDomain` helper.
  - Enforce defense-in-depth reactivity isolation with `markRaw()` on `SpectrumEngineController` and `ViewportInteractionController`, `shallowRef()` / `shallowReadonly(shallowRef)` state, defensive `toRaw()` unwrapping at adapter boundaries, and zero deep watchers.
  - Support dual 60 Hz streaming seam via zero-VDOM imperative `requestRender()` hot path and declarative scalar `:revision` trigger for in-place `commitPayloadRevision()` mutations.
  - Implement bidirectional `v-model:domain` synchronization using plain `snapshotDomain` objects and dual echo guard (emitted-reference identity via `WeakSet<ViewportDomain>` / reference check and 4-scalar coordinate equality) to eliminate 60 FPS drag snap-back and cloned-object render loops.
  - Deliver two-layer DOM topology with outer `<div data-trace-kit-viewer>` receiving attributes, style, and class, inner childless `<div data-trace-kit-surface>` owned exclusively by engine and interaction controllers, optional `#overlay` slot with `pointer-events: none` container, and trailing `#default` slot.
  - Provide non-colliding `figureStyle` prop (`Partial<FigureStyle>`) avoiding collisions with native HTML `style` fallthrough.
  - Ensure strict SSR isomorphism with zero DOM access at module evaluation or setup time, deterministic `renderToString` markup, zero-warning client hydration, and deterministic teardown ordering (`interaction.dispose()` before `controller.dispose()`).
  - Declare `"peerDependencies": { "vue": "^3.4.0" }` with catalog discipline peer dependency exemption.


## [0.0.13](https://github.com/nelomr/trace-kit/releases/tag/v0.0.13) (2026-11-24)

### 🎨 Renderers (`@trace-kit/renderers` @ 0.0.11)

**Patch Changes**

- [`78434d7`](https://github.com/nelomr/trace-kit/commit/78434d7839ed78ac854a784d75ed53061e98b792) Thanks [@nelomr](https://github.com/nelomr)! - Implement WebGL2 context loss lifecycle management and in-place GPU resource rehydration in `SpectrumEngineController` and `WebGL2FigureRenderer`.

  - Add controller-owned lifecycle management for `webglcontextlost` and `webglcontextrestored` on the active WebGL2 plot canvas with mandatory `event.preventDefault()`, render-loop suspension (`requestAnimationFrame` cancellation, idle wakeup suppression, safe `clear()`), `DecimationPort.poll(settlementSink)` buffer drainage preservation, and `contextLost` / `onContextLost` / `onContextRestored` observables (`WebGL2ContextLostEvent`, `WebGL2ContextRestoredEvent`).
  - Implement package-internal in-place WebGL2 GPU resource rehydration seam via `Symbol.for("trace-kit.webgl2.recovery")` in `src/webgl2/rehydrate.ts` without expanding the frozen 11-member `FigureRenderer` interface or `@trace-kit/renderers/webgl2` export surface.
  - Rebuild shader programs, re-query uniform locations, reconstruct VAOs/VBOs, and perform revision-aware GPU buffer re-upload via `slot.gpuDirty` directly from retained CPU data or scratch buffers without re-running decimation.
  - Guard `WebGL2FigureRenderer.render()`, `clear()`, and `dispose()` with `Gl2Context.isContextLost()` to eliminate GL errors, Chromium `INVALID_OPERATION` warnings, and revision stamp poisoning on lost contexts.
  - Harden the 5-step atomic swap with swap-scoped context-loss listener and post-Step-4 verification aborting into deterministic Canvas2D fallback before DOM mutation on mid-switch context loss.
  - Add cross-platform Chromium Playwright visual regression probe for `WEBGL_lose_context` recovery alongside Node and DOM test suites.

### 📦 Playground (`@trace-kit/playground` @ 0.0.12)

**Patch Changes**

- Updated dependencies [[`78434d7`](https://github.com/nelomr/trace-kit/commit/78434d7839ed78ac854a784d75ed53061e98b792)]:
  - @trace-kit/renderers@0.0.11


## [0.0.13](https://github.com/nelomr/trace-kit/releases/tag/v0.0.13) (2026-11-24)

### ⚡ Core Engine (`@trace-kit/core` @ 0.0.13)

**Patch Changes**

- [`91bb692`](https://github.com/nelomr/trace-kit/commit/91bb6926d4349f149bbc6667e27d19d2755967d1) Thanks [@nelomr](https://github.com/nelomr)! - - Implement pure, DOM-free, allocation-free viewport interaction math (`computeZoomDomain`, `computePanDomain`, `computeBoxZoomDomain`, `clampViewportDomain`, `createPanGestureSnapshot`, `capturePanGestureSnapshot`, `computeUlpMinSpan`, `createMutableViewportDomain`) and decimation-invalidation bridge helpers (`createStreamingInvalidationAdapter`, `createWindowDecimationAdapter`) in `@trace-kit/core`.
  - Implement Option 2A single-axis `yAxes.length === 1` `setDomain` support in `Canvas2DRenderer` and `WebGL2FigureRenderer`, preserving the frozen 11-member `FigureRenderer` contract and multi-axis registrations.
  - Implement framework-agnostic `createViewportInteractionController` composing over `SpectrumEngineController` under `@trace-kit/renderers/controller` with pointer/wheel input normalization (`classifyPointerRegion`, `normalizeWheelDeltaPx`, `resolveWheelAxisMask`), CSS-composited sibling box-zoom overlay (`<div data-trace-kit-overlay="box-zoom">`) with 5-state machine, and frame-budget-debounced invalidation scheduler coordinating `gesture`/`settled` phases with `setGestureActive` hysteresis deferral.
  - Add `/viewport-interaction` view to `@trace-kit/playground` demonstrating pan, cursor-anchored wheel zoom, axis-gutter gestures, Shift+drag box-zoom, deep zoom near 1550.0001 nm, single-axis log-Y interaction, live debounced re-decimation, and telemetry HUD.

### 🎨 Renderers (`@trace-kit/renderers` @ 0.0.10)

**Patch Changes**

- [`91bb692`](https://github.com/nelomr/trace-kit/commit/91bb6926d4349f149bbc6667e27d19d2755967d1) Thanks [@nelomr](https://github.com/nelomr)! - - Implement pure, DOM-free, allocation-free viewport interaction math (`computeZoomDomain`, `computePanDomain`, `computeBoxZoomDomain`, `clampViewportDomain`, `createPanGestureSnapshot`, `capturePanGestureSnapshot`, `computeUlpMinSpan`, `createMutableViewportDomain`) and decimation-invalidation bridge helpers (`createStreamingInvalidationAdapter`, `createWindowDecimationAdapter`) in `@trace-kit/core`.
  - Implement Option 2A single-axis `yAxes.length === 1` `setDomain` support in `Canvas2DRenderer` and `WebGL2FigureRenderer`, preserving the frozen 11-member `FigureRenderer` contract and multi-axis registrations.
  - Implement framework-agnostic `createViewportInteractionController` composing over `SpectrumEngineController` under `@trace-kit/renderers/controller` with pointer/wheel input normalization (`classifyPointerRegion`, `normalizeWheelDeltaPx`, `resolveWheelAxisMask`), CSS-composited sibling box-zoom overlay (`<div data-trace-kit-overlay="box-zoom">`) with 5-state machine, and frame-budget-debounced invalidation scheduler coordinating `gesture`/`settled` phases with `setGestureActive` hysteresis deferral.
  - Add `/viewport-interaction` view to `@trace-kit/playground` demonstrating pan, cursor-anchored wheel zoom, axis-gutter gestures, Shift+drag box-zoom, deep zoom near 1550.0001 nm, single-axis log-Y interaction, live debounced re-decimation, and telemetry HUD.
- Updated dependencies [[`91bb692`](https://github.com/nelomr/trace-kit/commit/91bb6926d4349f149bbc6667e27d19d2755967d1)]:
  - @trace-kit/core@0.0.13

### 📦 Playground (`@trace-kit/playground` @ 0.0.11)

**Patch Changes**

- [`91bb692`](https://github.com/nelomr/trace-kit/commit/91bb6926d4349f149bbc6667e27d19d2755967d1) Thanks [@nelomr](https://github.com/nelomr)! - - Implement pure, DOM-free, allocation-free viewport interaction math (`computeZoomDomain`, `computePanDomain`, `computeBoxZoomDomain`, `clampViewportDomain`, `createPanGestureSnapshot`, `capturePanGestureSnapshot`, `computeUlpMinSpan`, `createMutableViewportDomain`) and decimation-invalidation bridge helpers (`createStreamingInvalidationAdapter`, `createWindowDecimationAdapter`) in `@trace-kit/core`.
  - Implement Option 2A single-axis `yAxes.length === 1` `setDomain` support in `Canvas2DRenderer` and `WebGL2FigureRenderer`, preserving the frozen 11-member `FigureRenderer` contract and multi-axis registrations.
  - Implement framework-agnostic `createViewportInteractionController` composing over `SpectrumEngineController` under `@trace-kit/renderers/controller` with pointer/wheel input normalization (`classifyPointerRegion`, `normalizeWheelDeltaPx`, `resolveWheelAxisMask`), CSS-composited sibling box-zoom overlay (`<div data-trace-kit-overlay="box-zoom">`) with 5-state machine, and frame-budget-debounced invalidation scheduler coordinating `gesture`/`settled` phases with `setGestureActive` hysteresis deferral.
  - Add `/viewport-interaction` view to `@trace-kit/playground` demonstrating pan, cursor-anchored wheel zoom, axis-gutter gestures, Shift+drag box-zoom, deep zoom near 1550.0001 nm, single-axis log-Y interaction, live debounced re-decimation, and telemetry HUD.
- Updated dependencies [[`91bb692`](https://github.com/nelomr/trace-kit/commit/91bb6926d4349f149bbc6667e27d19d2755967d1)]:
  - @trace-kit/core@0.0.13
  - @trace-kit/renderers@0.0.10


## [0.0.12](https://github.com/nelomr/trace-kit/releases/tag/v0.0.12) (2026-11-24)

### 🎨 Renderers (`@trace-kit/renderers` @ 0.0.9)

**Patch Changes**

- [`d0bc2a8`](https://github.com/nelomr/trace-kit/commit/d0bc2a8c2c761d0ec5d5fb659032ea0a38852536) Thanks [@nelomr](https://github.com/nelomr)! - Implement the dual-engine controller (`@trace-kit/renderers/controller`) and the `/engine-controller` interactive view in `@trace-kit/playground`.

  **Renderers (`@trace-kit/renderers`).**

  - **Controller subpath & lifecycle management:** Add `SpectrumEngineController` and `createSpectrumEngineController` in a dedicated, tree-shakable `@trace-kit/renderers/controller` entry point (keeping root `"."` free of WebGL2 and `./controller` free of `./svg` and `./font` bundles), supporting `"auto" | "canvas2d" | "webgl2"` modes, `setData` / `setTraces` with in-place `payload.revision` tracking and `xOrigin` reconciliation, zero-allocation `setDomain`, `setDecimation(undefined)` backend-default preservation, optional `DecimationPort.poll(settlementSink)` drainage, `ResizeObserver` auto-resizing, `requestAnimationFrame` coalescing, and idempotent `dispose()`.
  - **Hysteresis policy & gesture deferral:** Export pure hysteresis helpers (`DEFAULT_HYSTERESIS_CONFIG`, `resolveHysteresisConfig`, `classifyHysteresisBand`, `evaluateHysteresisTarget`, `computePayloadSampleCount`, `computeTracesSampleCount`) with configurable two-threshold deadband (`upThreshold = 80_000`, `downThreshold = 64_000`, `0 < downThreshold < upThreshold`) and `setGestureActive(boolean)` mid-gesture switch deferral.
  - **Zero-flicker atomic DOM swap & leak-free WebGL2 fallback:** Stage incoming 1-canvas (`Canvas2DRenderer`) or 3-stacked-canvas (`WebGL2FigureRenderer`) surfaces off-DOM, replay authoritative state (`resize` -> `setData`/`setTraces` -> `setDomain` -> `setDecimation`), pre-render synchronously, swap DOM nodes preserving sibling overlay z-order via `insertBefore`, and dispose the outgoing renderer synchronously; on WebGL2 construction, replay, or pre-render failure, dispose any partial incoming renderer, latch `webgl2Fallback`, mount `Canvas2DRenderer`, and notify `onWebGL2Fallback` / `onEngineChange`.

  **Playground (`@trace-kit/playground`).**

  - **Interactive `/engine-controller` view:** Register `/engine-controller` via the additive route registry with sample-count presets (`10k`–`250k`) and slider across the `64k ↔ 80k` hysteresis deadband, mode override (`auto` / `canvas2d` / `webgl2`), decimation controls, gesture-lock deferral toggle, simulated WebGL2 failure fallback toggle, and a live 9-field telemetry HUD.

### 📦 Playground (`@trace-kit/playground` @ 0.0.10)

**Patch Changes**

- [`d0bc2a8`](https://github.com/nelomr/trace-kit/commit/d0bc2a8c2c761d0ec5d5fb659032ea0a38852536) Thanks [@nelomr](https://github.com/nelomr)! - Implement the dual-engine controller (`@trace-kit/renderers/controller`) and the `/engine-controller` interactive view in `@trace-kit/playground`.

  **Renderers (`@trace-kit/renderers`).**

  - **Controller subpath & lifecycle management:** Add `SpectrumEngineController` and `createSpectrumEngineController` in a dedicated, tree-shakable `@trace-kit/renderers/controller` entry point (keeping root `"."` free of WebGL2 and `./controller` free of `./svg` and `./font` bundles), supporting `"auto" | "canvas2d" | "webgl2"` modes, `setData` / `setTraces` with in-place `payload.revision` tracking and `xOrigin` reconciliation, zero-allocation `setDomain`, `setDecimation(undefined)` backend-default preservation, optional `DecimationPort.poll(settlementSink)` drainage, `ResizeObserver` auto-resizing, `requestAnimationFrame` coalescing, and idempotent `dispose()`.
  - **Hysteresis policy & gesture deferral:** Export pure hysteresis helpers (`DEFAULT_HYSTERESIS_CONFIG`, `resolveHysteresisConfig`, `classifyHysteresisBand`, `evaluateHysteresisTarget`, `computePayloadSampleCount`, `computeTracesSampleCount`) with configurable two-threshold deadband (`upThreshold = 80_000`, `downThreshold = 64_000`, `0 < downThreshold < upThreshold`) and `setGestureActive(boolean)` mid-gesture switch deferral.
  - **Zero-flicker atomic DOM swap & leak-free WebGL2 fallback:** Stage incoming 1-canvas (`Canvas2DRenderer`) or 3-stacked-canvas (`WebGL2FigureRenderer`) surfaces off-DOM, replay authoritative state (`resize` -> `setData`/`setTraces` -> `setDomain` -> `setDecimation`), pre-render synchronously, swap DOM nodes preserving sibling overlay z-order via `insertBefore`, and dispose the outgoing renderer synchronously; on WebGL2 construction, replay, or pre-render failure, dispose any partial incoming renderer, latch `webgl2Fallback`, mount `Canvas2DRenderer`, and notify `onWebGL2Fallback` / `onEngineChange`.

  **Playground (`@trace-kit/playground`).**

  - **Interactive `/engine-controller` view:** Register `/engine-controller` via the additive route registry with sample-count presets (`10k`–`250k`) and slider across the `64k ↔ 80k` hysteresis deadband, mode override (`auto` / `canvas2d` / `webgl2`), decimation controls, gesture-lock deferral toggle, simulated WebGL2 failure fallback toggle, and a live 9-field telemetry HUD.

- Updated dependencies [[`d0bc2a8`](https://github.com/nelomr/trace-kit/commit/d0bc2a8c2c761d0ec5d5fb659032ea0a38852536)]:
  - @trace-kit/renderers@0.0.9


## [0.0.12](https://github.com/nelomr/trace-kit/releases/tag/v0.0.12) (2026-11-23)

### ⚡ Core Engine (`@trace-kit/core` @ 0.0.12)

**Patch Changes**

- [`c764e9c`](https://github.com/nelomr/trace-kit/commit/c764e9cc427367a52353e441637b3910fa0b7d61) Thanks [@nelomr](https://github.com/nelomr)! - Implement the asynchronous off-thread worker decimation transport (`Transfer` and optional `SharedArrayBuffer` + `Atomics` SPSC fast path) and the incremental `O(new samples)` streaming pipeline.

  **Core (`@trace-kit/core`).**

  - **Worker decimation port & subpaths:** Add `createWorkerDecimationPort`, DOM-free `WorkerLike`/`WorkerFactory`/`WorkerMessageEndpoint` contracts, the effect-free `@trace-kit/core/worker` subpath (`handleDecimationMessage`, `attachDecimationWorker`, `attachCurrentDecimationWorker`), and the isolated `@trace-kit/core/node` `node:worker_threads` adapter (`adaptNodeWorker`, `createNodeParentPortEndpoint`) with compile-time Node type isolation (`tsconfig.node.json`) and zero `node:*` leakage into browser bundles.
  - **Dual backing (`Transfer` + optional `Shared` SPSC):** Add realm-aware `crossOriginIsolated` gating in `selectBufferBacking()` with defensive `DataCloneError` fallback to `Transfer` (zero COOP/COEP requirement for consumers), kind-specific 3-vs-4 buffer Transfer round-trips, and an internal 704-byte cache-line-separated Control SAB + 64-byte-aligned Data SAB SPSC ring with bounded 50 ms `Atomics.wait` teardown, cross-epoch `sabEpoch` safety, unified timeout/crash termination + bounded lazy respawn up to `maxRemintEvents`, and terminal idempotent `dispose()`.
  - **Pool & telemetry updates:** Add `DecimationKind.MinMaxEnvelopeIndices = 2`, enlarge `BufferPool.viewIndices` to `MAX_BUCKETS * 2` (`16,384`), enforce terminal `SATURATED` on `acquire()` after `TransportHealth.Degraded` across all `poolPairs`, track live `LeasesOutstanding` and `OldestInFlightMs`, and convert public transport enums from `const enum` to `enum` (`/* @__PURE__ */`) for `isolatedModules: true` consumers.
  - **Incremental streaming pipeline:** Implement `ingestSample`, `ingestBatch`, Tier 1/2/3 invalidation (`rebuildDomain`, `applyDomainChange`, `projectTier3`), sticky `NaN` gap poisoning (`count[s] = -1`), `xOrigin` offset alignment, and allocation-free `materializeBucketsToPayload` / `materializeTier3ToPayload`.
  - **Dual browser & Node verification:** Add Node `worker_threads` (`--expose-gc` 0-GC) suites plus two headless Playwright Chromium projects (`core-worker-transfer` non-isolated and `core-worker-shared` test-only COOP/COEP) wired into Turborepo and CI.

  **Playground (`@trace-kit/playground`).**

  - Add the interactive `/streaming-transport` view backed by a real ES module Web Worker (`attachCurrentDecimationWorker`), incremental streaming + `Canvas2DRenderer`, reused `TransportStatsView` HUD, Tier 1/2/3 controls, and stall/crash fault injection, lifting the temporary Change 4 ban on transport imports and `new Worker(`.

### 🎨 Renderers (`@trace-kit/renderers` @ 0.0.8)

**Patch Changes**

- Updated dependencies [[`c764e9c`](https://github.com/nelomr/trace-kit/commit/c764e9cc427367a52353e441637b3910fa0b7d61)]:
  - @trace-kit/core@0.0.12

### 📦 Playground (`@trace-kit/playground` @ 0.0.9)

**Patch Changes**

- [`c764e9c`](https://github.com/nelomr/trace-kit/commit/c764e9cc427367a52353e441637b3910fa0b7d61) Thanks [@nelomr](https://github.com/nelomr)! - Implement the asynchronous off-thread worker decimation transport (`Transfer` and optional `SharedArrayBuffer` + `Atomics` SPSC fast path) and the incremental `O(new samples)` streaming pipeline.

  **Core (`@trace-kit/core`).**

  - **Worker decimation port & subpaths:** Add `createWorkerDecimationPort`, DOM-free `WorkerLike`/`WorkerFactory`/`WorkerMessageEndpoint` contracts, the effect-free `@trace-kit/core/worker` subpath (`handleDecimationMessage`, `attachDecimationWorker`, `attachCurrentDecimationWorker`), and the isolated `@trace-kit/core/node` `node:worker_threads` adapter (`adaptNodeWorker`, `createNodeParentPortEndpoint`) with compile-time Node type isolation (`tsconfig.node.json`) and zero `node:*` leakage into browser bundles.
  - **Dual backing (`Transfer` + optional `Shared` SPSC):** Add realm-aware `crossOriginIsolated` gating in `selectBufferBacking()` with defensive `DataCloneError` fallback to `Transfer` (zero COOP/COEP requirement for consumers), kind-specific 3-vs-4 buffer Transfer round-trips, and an internal 704-byte cache-line-separated Control SAB + 64-byte-aligned Data SAB SPSC ring with bounded 50 ms `Atomics.wait` teardown, cross-epoch `sabEpoch` safety, unified timeout/crash termination + bounded lazy respawn up to `maxRemintEvents`, and terminal idempotent `dispose()`.
  - **Pool & telemetry updates:** Add `DecimationKind.MinMaxEnvelopeIndices = 2`, enlarge `BufferPool.viewIndices` to `MAX_BUCKETS * 2` (`16,384`), enforce terminal `SATURATED` on `acquire()` after `TransportHealth.Degraded` across all `poolPairs`, track live `LeasesOutstanding` and `OldestInFlightMs`, and convert public transport enums from `const enum` to `enum` (`/* @__PURE__ */`) for `isolatedModules: true` consumers.
  - **Incremental streaming pipeline:** Implement `ingestSample`, `ingestBatch`, Tier 1/2/3 invalidation (`rebuildDomain`, `applyDomainChange`, `projectTier3`), sticky `NaN` gap poisoning (`count[s] = -1`), `xOrigin` offset alignment, and allocation-free `materializeBucketsToPayload` / `materializeTier3ToPayload`.
  - **Dual browser & Node verification:** Add Node `worker_threads` (`--expose-gc` 0-GC) suites plus two headless Playwright Chromium projects (`core-worker-transfer` non-isolated and `core-worker-shared` test-only COOP/COEP) wired into Turborepo and CI.

  **Playground (`@trace-kit/playground`).**

  - Add the interactive `/streaming-transport` view backed by a real ES module Web Worker (`attachCurrentDecimationWorker`), incremental streaming + `Canvas2DRenderer`, reused `TransportStatsView` HUD, Tier 1/2/3 controls, and stall/crash fault injection, lifting the temporary Change 4 ban on transport imports and `new Worker(`.

- Updated dependencies [[`c764e9c`](https://github.com/nelomr/trace-kit/commit/c764e9cc427367a52353e441637b3910fa0b7d61)]:
  - @trace-kit/core@0.0.12
  - @trace-kit/renderers@0.0.8


## [0.0.11](https://github.com/nelomr/trace-kit/releases/tag/v0.0.11) (2026-11-06)

### 🎨 Renderers (`@trace-kit/renderers` @ 0.0.7)

**Patch Changes**

- [`cce4290`](https://github.com/nelomr/trace-kit/commit/cce429069f73ad214ba3ade0d99919917be97c10) Thanks [@nelomr](https://github.com/nelomr)! - Canvas2D, SVG export and WebGL2 now agree on traces that leave the plot, on infinite samples and on
  log-axis samples that cannot be drawn. Canvas2D no longer paints trace ink outside the plot
  rectangle, and the three backends share one rule for each of these cases.

  **Canvas2D: plot clipping.** Traces and isolated-sample markers are clipped to the plot rectangle,
  so a payload that extends past the visible X domain (or below a log axis) no longer paints into the
  axis gutters. The axes, tick marks and labels are drawn afterwards and stay unclipped. The clip is
  one `save` / `clip` / `restore` bracket per frame with no extra allocation.

  **Canvas2D and SVG: `±Infinity`.** A `+Infinity` or `-Infinity` Y sample is drawn to the plot edge
  (top for `+Infinity`, bottom for `-Infinity` on an ascending axis, mirrored on an inverted one)
  instead of being bridged on Canvas2D. SVG used to write the non-finite coordinate as `0`, which put
  a linear `-Infinity` at the top of the document; it now reaches the plot edge too. Coordinates are
  clamped to a guard band so no non-finite number reaches the path.

  **All engines: log-axis `y <= 0`.** On a logarithmic Y axis a sample that is `0` or negative lifts
  the pen like a gap on Canvas2D and SVG (WebGL2 already collapsed it), and a sample isolated by such
  a gap now gets an isolated-sample marker on every engine. Marker output on WebGL2 and in exported
  SVG therefore changes for log-axis input that contains non-positive samples; linear axes and
  positive log samples are unchanged, and no committed golden needs regenerating.

  **Canvas2D: single-payload decimation.** `setData` now goes through the same decimation rule as the
  trace-collection path, so when LTTB is infeasible for a fragmented payload it falls back to the
  min-max envelope, as WebGL2 and SVG already did.

  **Migration.** `TraceDrawingContext` gains `save()`, `restore()`, `rect(x, y, w, h)` and `clip()`.
  A custom context passed to `Canvas2DRenderer` must provide them; `CanvasRenderingContext2D` and
  `OffscreenCanvasRenderingContext2D` already do. The only recorded divergence left between Canvas2D
  and WebGL2 is that a trace `dash` style is ignored on WebGL2.

### 📦 Playground (`@trace-kit/playground` @ 0.0.8)

**Patch Changes**

- Updated dependencies [[`cce4290`](https://github.com/nelomr/trace-kit/commit/cce429069f73ad214ba3ade0d99919917be97c10)]:
  - @trace-kit/renderers@0.0.7


## [0.0.11](https://github.com/nelomr/trace-kit/releases/tag/v0.0.11) (2026-11-06)

### ⚡ Core Engine (`@trace-kit/core` @ 0.0.11)

**Patch Changes**

- [`e5cb27e`](https://github.com/nelomr/trace-kit/commit/e5cb27e78ac9ca7bb322df9124e5c0cd23f0e1d1) Thanks [@nelomr](https://github.com/nelomr)! - The X domain now lives in one space everywhere: absolute physical X (`xOrigin + x[i]`). Before,
  the projection, ticks and GPU path read it as payload offsets while the export window, CSV and
  `.npy` read it as absolute X, so a payload with a non-zero `xOrigin` was drawn over one range and
  exported from another.

  **Migration.** Payloads with `xOrigin = 0` are unaffected: projection, ticks, gridlines, uniforms
  and exports are bit-identical. If you passed offsets as the domain for a payload with a non-zero
  `xOrigin`, add `xOrigin` to both bounds.

  **Core.**

  - `ViewportTransform` gains `xOffsetMin` (`xDomainMin - xOrigin`, binary64, computed once at
    construction; construction throws if it overflows). It now has 19 fields.
  - `projectX(t, xOffset)` keeps its signature and its payload-offset input, and now subtracts
    `xOffsetMin`, so the hot loop stays one subtraction and one multiplication.
  - `unprojectX` returns absolute X, the same space as `xDomainMin`.
  - `TraceCollection.xDomainMin`/`xDomainMax` are documented as absolute X, shared by entries with
    different `xOrigin`.

  **Renderers.**

  - `setDomain` bounds and `TraceCollection` X bounds are absolute X. X tick labels show absolute
    values, and traces with different `xOrigin` in one collection are placed at their physical X.
  - Gridlines and tick marks are computed once in the shared layout from the absolute domain and
    no longer depend on any trace's origin.
  - WebGL2: the uniform `u_xOrigin` is renamed `u_xOffsetMin` and carries the hi/lo split of
    `xOffsetMin`, so deep zooms keep their float32 precision under a non-zero origin.
  - `setTraces` resets the origin remembered from a previous `setData`, so a collection never
    inherits a stale single-payload origin.
  - The `overlay-two-axis` fixture's log trace keeps `xOrigin = 1000` with offsets `-1000..-701`,
    so its absolute X matches the linear trace and its CSV/`.npy` are no longer empty for the
    default window. No golden changes.

### 🎨 Renderers (`@trace-kit/renderers` @ 0.0.6)

**Patch Changes**

- [`e5cb27e`](https://github.com/nelomr/trace-kit/commit/e5cb27e78ac9ca7bb322df9124e5c0cd23f0e1d1) Thanks [@nelomr](https://github.com/nelomr)! - The X domain now lives in one space everywhere: absolute physical X (`xOrigin + x[i]`). Before,
  the projection, ticks and GPU path read it as payload offsets while the export window, CSV and
  `.npy` read it as absolute X, so a payload with a non-zero `xOrigin` was drawn over one range and
  exported from another.

  **Migration.** Payloads with `xOrigin = 0` are unaffected: projection, ticks, gridlines, uniforms
  and exports are bit-identical. If you passed offsets as the domain for a payload with a non-zero
  `xOrigin`, add `xOrigin` to both bounds.

  **Core.**

  - `ViewportTransform` gains `xOffsetMin` (`xDomainMin - xOrigin`, binary64, computed once at
    construction; construction throws if it overflows). It now has 19 fields.
  - `projectX(t, xOffset)` keeps its signature and its payload-offset input, and now subtracts
    `xOffsetMin`, so the hot loop stays one subtraction and one multiplication.
  - `unprojectX` returns absolute X, the same space as `xDomainMin`.
  - `TraceCollection.xDomainMin`/`xDomainMax` are documented as absolute X, shared by entries with
    different `xOrigin`.

  **Renderers.**

  - `setDomain` bounds and `TraceCollection` X bounds are absolute X. X tick labels show absolute
    values, and traces with different `xOrigin` in one collection are placed at their physical X.
  - Gridlines and tick marks are computed once in the shared layout from the absolute domain and
    no longer depend on any trace's origin.
  - WebGL2: the uniform `u_xOrigin` is renamed `u_xOffsetMin` and carries the hi/lo split of
    `xOffsetMin`, so deep zooms keep their float32 precision under a non-zero origin.
  - `setTraces` resets the origin remembered from a previous `setData`, so a collection never
    inherits a stale single-payload origin.
  - The `overlay-two-axis` fixture's log trace keeps `xOrigin = 1000` with offsets `-1000..-701`,
    so its absolute X matches the linear trace and its CSV/`.npy` are no longer empty for the
    default window. No golden changes.

- Updated dependencies [[`e5cb27e`](https://github.com/nelomr/trace-kit/commit/e5cb27e78ac9ca7bb322df9124e5c0cd23f0e1d1)]:
  - @trace-kit/core@0.0.11

### 📦 Playground (`@trace-kit/playground` @ 0.0.7)

**Patch Changes**

- Updated dependencies [[`e5cb27e`](https://github.com/nelomr/trace-kit/commit/e5cb27e78ac9ca7bb322df9124e5c0cd23f0e1d1)]:
  - @trace-kit/core@0.0.11
  - @trace-kit/renderers@0.0.6


## [0.0.10](https://github.com/nelomr/trace-kit/releases/tag/v0.0.10) (2026-10-13)

### ⚡ Core Engine (`@trace-kit/core` @ 0.0.10)

**Patch Changes**

- [`45a6308`](https://github.com/nelomr/trace-kit/commit/45a63087a6a1af55f110c1ec23809935559dc385) Thanks [@nelomr](https://github.com/nelomr)! - Adds SVG export, raw-data viewport export and a WebGL2 renderer.

  **Renderers: SVG export.** `exportToSvg(scene, options?)` behind the new `@trace-kit/renderers/svg`
  subpath is a pure, DOM-free function that returns a standalone, byte-deterministic SVG document
  (paths built from `M`/`L` only, gaps never bridged, isolated samples as filled squares, labels as
  real `<text>`, plot area clipped). Axes, ticks, labels, the decimation budget, trace style and the
  isolated-sample rule come from the same shared layout and rules modules Canvas2D now uses, so the
  backends cannot drift. Font embedding is opt-in through `embedFont`, with
  `TRACEKIT_INTER_EMBEDDED_FONT` exported from `@trace-kit/renderers/font`. `SCENARIO_FIXTURES`
  becomes a discriminated union (`kind: "payload" | "collection"`) and gains
  `PARITY_SCENARIO_FIXTURES` and `SVG_EXTENDED_SCENARIO_FIXTURES`.

  **Renderers: Canvas2D output changes in three declared ways.**

  - Each registered Y axis is drawn in its own stacked column instead of all of them overlapping at
    the innermost one.
  - Axis lines and tick marks are stroked at the new `AxisLayout.axisLineWidthCss` (default `1.5`)
    instead of inheriting the width the last trace left on the context; the last trace's dash no
    longer leaks onto the axes.
  - A single payload paints isolated-sample markers, as a collection trace already did, and axis
    label fonts are scaled by the device pixel ratio.

  **Core: raw-data viewport export.** X windows are read from the authoritative samples and never
  decimated.

  - `resolveSampleWindow(payload, xMin, xMax, out, options?)` and `createSampleSpan()` map a domain
    range to the half-open index span `[start, end)` of one payload, decided on the f64 absolute X
    (`xOrigin + x[i]`) by lower/upper-bound binary search, with an opt-in one-sample neighbour
    extension. It is allocation-free, never throws and always returns
    `0 <= start <= end <= sampleCount`; ascending X is a documented precondition.
  - `exportCsv(source, xMin, xMax, options?)` is a lazy synchronous generator of string chunks of a
    tidy `trace_id,x,y` document: absolute X, shortest round-trip numbers, `NaN` for gaps,
    `Infinity` / `-Infinity` literals, RFC 4180 quoting of ids, locale-independent.
  - `BinaryArrayExport` is the format-agnostic contract of a binary export: a synchronous generator of
    `Uint8Array` chunks, each valid only until the next `next()`. `exportNpy(payload, "x" | "y", xMin,
xMax, options?)` writes a NumPy `.npy` v1.0 file per array (X as `<f8` absolute, Y as stored
    `<f4`), little-endian on any host. HDF5, `.npz`, `.mat` and Parquet are deferred.

  **Renderers: WebGL2.** `WebGL2FigureRenderer` behind the new `@trace-kit/renderers/webgl2` subpath
  draws every sample on the GPU as instanced line quads (edges anti-aliased by coverage, gaps and
  isolated samples preserved, linear and log Y, multi-trace and multi-axis). It takes three
  caller-supplied, distinct canvases stacked in one CSS box (`surfaces: { underlay, plot, overlay }`):
  an opaque 2D underlay for background and gridlines, a transparent WebGL2 plot canvas and a
  transparent 2D overlay for axes and labels. The X origin is passed to the shader as a hi/lo float32
  pair derived in Float64, so deep zooms stay within 0.01 device pixels of the Float64 projection.

  `setDecimation(undefined)` now restores the backend's own default: Canvas2D still decimates with
  LTTB to a plot-width budget, WebGL2 draws the full payload. An explicit selection runs the same core
  decimators on both. Recorded divergences from Canvas2D: a trace `dash` is ignored on WebGL2, traces
  are scissored to the plot rectangle, and a `+-Infinity` Y sample reaches the plot edge through a
  guard band.

  **Playground.** The SVG export view gains CSV and `.npy` downloads of the current window, and a new
  `/engine-parity` route draws one shared fixture on Canvas2D and WebGL2 side by side with each
  engine's vertex count.

### 🎨 Renderers (`@trace-kit/renderers` @ 0.0.5)

**Patch Changes**

- [`45a6308`](https://github.com/nelomr/trace-kit/commit/45a63087a6a1af55f110c1ec23809935559dc385) Thanks [@nelomr](https://github.com/nelomr)! - Adds SVG export, raw-data viewport export and a WebGL2 renderer.

  **Renderers: SVG export.** `exportToSvg(scene, options?)` behind the new `@trace-kit/renderers/svg`
  subpath is a pure, DOM-free function that returns a standalone, byte-deterministic SVG document
  (paths built from `M`/`L` only, gaps never bridged, isolated samples as filled squares, labels as
  real `<text>`, plot area clipped). Axes, ticks, labels, the decimation budget, trace style and the
  isolated-sample rule come from the same shared layout and rules modules Canvas2D now uses, so the
  backends cannot drift. Font embedding is opt-in through `embedFont`, with
  `TRACEKIT_INTER_EMBEDDED_FONT` exported from `@trace-kit/renderers/font`. `SCENARIO_FIXTURES`
  becomes a discriminated union (`kind: "payload" | "collection"`) and gains
  `PARITY_SCENARIO_FIXTURES` and `SVG_EXTENDED_SCENARIO_FIXTURES`.

  **Renderers: Canvas2D output changes in three declared ways.**

  - Each registered Y axis is drawn in its own stacked column instead of all of them overlapping at
    the innermost one.
  - Axis lines and tick marks are stroked at the new `AxisLayout.axisLineWidthCss` (default `1.5`)
    instead of inheriting the width the last trace left on the context; the last trace's dash no
    longer leaks onto the axes.
  - A single payload paints isolated-sample markers, as a collection trace already did, and axis
    label fonts are scaled by the device pixel ratio.

  **Core: raw-data viewport export.** X windows are read from the authoritative samples and never
  decimated.

  - `resolveSampleWindow(payload, xMin, xMax, out, options?)` and `createSampleSpan()` map a domain
    range to the half-open index span `[start, end)` of one payload, decided on the f64 absolute X
    (`xOrigin + x[i]`) by lower/upper-bound binary search, with an opt-in one-sample neighbour
    extension. It is allocation-free, never throws and always returns
    `0 <= start <= end <= sampleCount`; ascending X is a documented precondition.
  - `exportCsv(source, xMin, xMax, options?)` is a lazy synchronous generator of string chunks of a
    tidy `trace_id,x,y` document: absolute X, shortest round-trip numbers, `NaN` for gaps,
    `Infinity` / `-Infinity` literals, RFC 4180 quoting of ids, locale-independent.
  - `BinaryArrayExport` is the format-agnostic contract of a binary export: a synchronous generator of
    `Uint8Array` chunks, each valid only until the next `next()`. `exportNpy(payload, "x" | "y", xMin,
xMax, options?)` writes a NumPy `.npy` v1.0 file per array (X as `<f8` absolute, Y as stored
    `<f4`), little-endian on any host. HDF5, `.npz`, `.mat` and Parquet are deferred.

  **Renderers: WebGL2.** `WebGL2FigureRenderer` behind the new `@trace-kit/renderers/webgl2` subpath
  draws every sample on the GPU as instanced line quads (edges anti-aliased by coverage, gaps and
  isolated samples preserved, linear and log Y, multi-trace and multi-axis). It takes three
  caller-supplied, distinct canvases stacked in one CSS box (`surfaces: { underlay, plot, overlay }`):
  an opaque 2D underlay for background and gridlines, a transparent WebGL2 plot canvas and a
  transparent 2D overlay for axes and labels. The X origin is passed to the shader as a hi/lo float32
  pair derived in Float64, so deep zooms stay within 0.01 device pixels of the Float64 projection.

  `setDecimation(undefined)` now restores the backend's own default: Canvas2D still decimates with
  LTTB to a plot-width budget, WebGL2 draws the full payload. An explicit selection runs the same core
  decimators on both. Recorded divergences from Canvas2D: a trace `dash` is ignored on WebGL2, traces
  are scissored to the plot rectangle, and a `+-Infinity` Y sample reaches the plot edge through a
  guard band.

  **Playground.** The SVG export view gains CSV and `.npy` downloads of the current window, and a new
  `/engine-parity` route draws one shared fixture on Canvas2D and WebGL2 side by side with each
  engine's vertex count.

- Updated dependencies [[`45a6308`](https://github.com/nelomr/trace-kit/commit/45a63087a6a1af55f110c1ec23809935559dc385)]:
  - @trace-kit/core@0.0.10

### 📦 Playground (`@trace-kit/playground` @ 0.0.6)

**Patch Changes**

- [`45a6308`](https://github.com/nelomr/trace-kit/commit/45a63087a6a1af55f110c1ec23809935559dc385) Thanks [@nelomr](https://github.com/nelomr)! - Adds SVG export, raw-data viewport export and a WebGL2 renderer.

  **Renderers: SVG export.** `exportToSvg(scene, options?)` behind the new `@trace-kit/renderers/svg`
  subpath is a pure, DOM-free function that returns a standalone, byte-deterministic SVG document
  (paths built from `M`/`L` only, gaps never bridged, isolated samples as filled squares, labels as
  real `<text>`, plot area clipped). Axes, ticks, labels, the decimation budget, trace style and the
  isolated-sample rule come from the same shared layout and rules modules Canvas2D now uses, so the
  backends cannot drift. Font embedding is opt-in through `embedFont`, with
  `TRACEKIT_INTER_EMBEDDED_FONT` exported from `@trace-kit/renderers/font`. `SCENARIO_FIXTURES`
  becomes a discriminated union (`kind: "payload" | "collection"`) and gains
  `PARITY_SCENARIO_FIXTURES` and `SVG_EXTENDED_SCENARIO_FIXTURES`.

  **Renderers: Canvas2D output changes in three declared ways.**

  - Each registered Y axis is drawn in its own stacked column instead of all of them overlapping at
    the innermost one.
  - Axis lines and tick marks are stroked at the new `AxisLayout.axisLineWidthCss` (default `1.5`)
    instead of inheriting the width the last trace left on the context; the last trace's dash no
    longer leaks onto the axes.
  - A single payload paints isolated-sample markers, as a collection trace already did, and axis
    label fonts are scaled by the device pixel ratio.

  **Core: raw-data viewport export.** X windows are read from the authoritative samples and never
  decimated.

  - `resolveSampleWindow(payload, xMin, xMax, out, options?)` and `createSampleSpan()` map a domain
    range to the half-open index span `[start, end)` of one payload, decided on the f64 absolute X
    (`xOrigin + x[i]`) by lower/upper-bound binary search, with an opt-in one-sample neighbour
    extension. It is allocation-free, never throws and always returns
    `0 <= start <= end <= sampleCount`; ascending X is a documented precondition.
  - `exportCsv(source, xMin, xMax, options?)` is a lazy synchronous generator of string chunks of a
    tidy `trace_id,x,y` document: absolute X, shortest round-trip numbers, `NaN` for gaps,
    `Infinity` / `-Infinity` literals, RFC 4180 quoting of ids, locale-independent.
  - `BinaryArrayExport` is the format-agnostic contract of a binary export: a synchronous generator of
    `Uint8Array` chunks, each valid only until the next `next()`. `exportNpy(payload, "x" | "y", xMin,
xMax, options?)` writes a NumPy `.npy` v1.0 file per array (X as `<f8` absolute, Y as stored
    `<f4`), little-endian on any host. HDF5, `.npz`, `.mat` and Parquet are deferred.

  **Renderers: WebGL2.** `WebGL2FigureRenderer` behind the new `@trace-kit/renderers/webgl2` subpath
  draws every sample on the GPU as instanced line quads (edges anti-aliased by coverage, gaps and
  isolated samples preserved, linear and log Y, multi-trace and multi-axis). It takes three
  caller-supplied, distinct canvases stacked in one CSS box (`surfaces: { underlay, plot, overlay }`):
  an opaque 2D underlay for background and gridlines, a transparent WebGL2 plot canvas and a
  transparent 2D overlay for axes and labels. The X origin is passed to the shader as a hi/lo float32
  pair derived in Float64, so deep zooms stay within 0.01 device pixels of the Float64 projection.

  `setDecimation(undefined)` now restores the backend's own default: Canvas2D still decimates with
  LTTB to a plot-width budget, WebGL2 draws the full payload. An explicit selection runs the same core
  decimators on both. Recorded divergences from Canvas2D: a trace `dash` is ignored on WebGL2, traces
  are scissored to the plot rectangle, and a `+-Infinity` Y sample reaches the plot edge through a
  guard band.

  **Playground.** The SVG export view gains CSV and `.npy` downloads of the current window, and a new
  `/engine-parity` route draws one shared fixture on Canvas2D and WebGL2 side by side with each
  engine's vertex count.

- Updated dependencies [[`45a6308`](https://github.com/nelomr/trace-kit/commit/45a63087a6a1af55f110c1ec23809935559dc385)]:
  - @trace-kit/core@0.0.10
  - @trace-kit/renderers@0.0.5


## [0.0.9](https://github.com/nelomr/trace-kit/releases/tag/v0.0.9) (2026-09-28)

### ⚡ Core Engine (`@trace-kit/core` @ 0.0.9)

**Patch Changes**

- [`2f9de6d`](https://github.com/nelomr/trace-kit/commit/2f9de6dbabdc8faa56b8dee8d771036cd6a2c0bf) Thanks [@nelomr](https://github.com/nelomr)! - Define `NaN` in a Y buffer as a gap sentinel that no decimator or renderer may bridge:
  `lttb` and `minMaxEnvelope`/`minMaxEnvelopeIndices` now preserve a gap through decimation
  instead of silently absorbing it into a neighbouring bucket, emitting `-1`/`NaN` break markers
  consumers can detect without re-scanning the source buffer. Gap-free input is unchanged —
  `lttb`'s single-traversal path and both min-max functions' output are byte-identical to before
  this change.

  Adds `TraceCollection` to `@trace-kit/core`: an ordered, frozen set of `SpectrumDataPayload`
  entries sharing one X domain, each bound to a `YAxisRegistration.id` with its own style.

  `Canvas2DRenderer` gains `setTraces(collection)`, drawing one `Path2D` per trace against its
  own resolved transform and style, with per-trace decimation memoization (a revision bump on one
  trace never re-decimates its siblings) and a `minMaxEnvelopeIndices` fallback when `lttb` cannot
  represent a trace's gaps within its threshold. `setData(payload)` keeps its existing single-trace
  behavior unchanged. A finite segment that resolves to exactly one source sample (an isolated
  sample between two gaps) is painted as a filled square marker by default, so a real measured
  sample is never silently invisible; opt out per trace via `TraceStyle.markIsolatedSamples`.

### 🎨 Renderers (`@trace-kit/renderers` @ 0.0.4)

**Patch Changes**

- [`2f9de6d`](https://github.com/nelomr/trace-kit/commit/2f9de6dbabdc8faa56b8dee8d771036cd6a2c0bf) Thanks [@nelomr](https://github.com/nelomr)! - Define `NaN` in a Y buffer as a gap sentinel that no decimator or renderer may bridge:
  `lttb` and `minMaxEnvelope`/`minMaxEnvelopeIndices` now preserve a gap through decimation
  instead of silently absorbing it into a neighbouring bucket, emitting `-1`/`NaN` break markers
  consumers can detect without re-scanning the source buffer. Gap-free input is unchanged —
  `lttb`'s single-traversal path and both min-max functions' output are byte-identical to before
  this change.

  Adds `TraceCollection` to `@trace-kit/core`: an ordered, frozen set of `SpectrumDataPayload`
  entries sharing one X domain, each bound to a `YAxisRegistration.id` with its own style.

  `Canvas2DRenderer` gains `setTraces(collection)`, drawing one `Path2D` per trace against its
  own resolved transform and style, with per-trace decimation memoization (a revision bump on one
  trace never re-decimates its siblings) and a `minMaxEnvelopeIndices` fallback when `lttb` cannot
  represent a trace's gaps within its threshold. `setData(payload)` keeps its existing single-trace
  behavior unchanged. A finite segment that resolves to exactly one source sample (an isolated
  sample between two gaps) is painted as a filled square marker by default, so a real measured
  sample is never silently invisible; opt out per trace via `TraceStyle.markIsolatedSamples`.

- Updated dependencies [[`2f9de6d`](https://github.com/nelomr/trace-kit/commit/2f9de6dbabdc8faa56b8dee8d771036cd6a2c0bf)]:
  - @trace-kit/core@0.0.9

### 📦 Playground (`@trace-kit/playground` @ 0.0.5)

**Patch Changes**

- Updated dependencies [[`2f9de6d`](https://github.com/nelomr/trace-kit/commit/2f9de6dbabdc8faa56b8dee8d771036cd6a2c0bf)]:
  - @trace-kit/core@0.0.9
  - @trace-kit/renderers@0.0.4


## [0.0.8](https://github.com/nelomr/trace-kit/releases/tag/v0.0.8) (2026-09-21)

### ⚡ Core Engine (`@trace-kit/core` @ 0.0.8)

**Patch Changes**

- [`b14d389`](https://github.com/nelomr/trace-kit/commit/b14d389546e316ba2487db7253c30fa8f21cef3c) Thanks [@nelomr](https://github.com/nelomr)! - Generalize the viewport transform to support a base-10 logarithmic Y scale
  (`Y_SCALE_KIND_LOG`) with a total, finite inverse, and N independent Y axes sharing one X
  domain (`createAxisTransforms`, `YAxisRegistration`). Adds `selectLogTicks`, a fully
  transcendental-free decade tick selector with a non-empty-result guarantee. The existing
  linear, single-axis path is unchanged — every field, coefficient and rendered pixel stays
  byte-identical.

  `@trace-kit/renderers`'s `Canvas2DRenderer` gains an optional `yAxes` registration list
  (`computeAxisInsets` now takes a `yAxisCount`), painting N left-stacked axes with decade
  gridlines for a log-kind axis, dispatching to `selectLogTicks` or `selectTicks` per axis.

### 🎨 Renderers (`@trace-kit/renderers` @ 0.0.3)

**Patch Changes**

- [`b14d389`](https://github.com/nelomr/trace-kit/commit/b14d389546e316ba2487db7253c30fa8f21cef3c) Thanks [@nelomr](https://github.com/nelomr)! - Generalize the viewport transform to support a base-10 logarithmic Y scale
  (`Y_SCALE_KIND_LOG`) with a total, finite inverse, and N independent Y axes sharing one X
  domain (`createAxisTransforms`, `YAxisRegistration`). Adds `selectLogTicks`, a fully
  transcendental-free decade tick selector with a non-empty-result guarantee. The existing
  linear, single-axis path is unchanged — every field, coefficient and rendered pixel stays
  byte-identical.

  `@trace-kit/renderers`'s `Canvas2DRenderer` gains an optional `yAxes` registration list
  (`computeAxisInsets` now takes a `yAxisCount`), painting N left-stacked axes with decade
  gridlines for a log-kind axis, dispatching to `selectLogTicks` or `selectTicks` per axis.

- Updated dependencies [[`b14d389`](https://github.com/nelomr/trace-kit/commit/b14d389546e316ba2487db7253c30fa8f21cef3c)]:
  - @trace-kit/core@0.0.8

### 📦 Playground (`@trace-kit/playground` @ 0.0.4)

**Patch Changes**

- Updated dependencies [[`b14d389`](https://github.com/nelomr/trace-kit/commit/b14d389546e316ba2487db7253c30fa8f21cef3c)]:
  - @trace-kit/core@0.0.8
  - @trace-kit/renderers@0.0.3


## [0.0.7](https://github.com/nelomr/trace-kit/releases/tag/v0.0.7) (2026-09-17)

### 🎨 Renderers (`@trace-kit/renderers` @ 0.0.2)

**Patch Changes**

- [`8b0b8d8`](https://github.com/nelomr/trace-kit/commit/8b0b8d861032e176e96ea11085bbe96b88af8d7b) Thanks [@nelomr](https://github.com/nelomr)! - `DEFAULT_FIGURE_STYLE.font` no longer requests the generic `sans-serif` family — it requests `"TraceKit Inter"`, a self-hosted subset of Inter Regular (SIL OFL 1.1) shipped and embedded in the package itself.

  **This changes the default rendered output for every consumer who does not already override `style.font`.** Axis-label glyph shapes will look different after this upgrade, since they now come from a fixed embedded font instead of whatever `sans-serif` resolves to on the host operating system. A consumer who wants the previous behaviour back can set `style: { ...DEFAULT_FIGURE_STYLE, font: '10px sans-serif' }` explicitly.

  `TRACEKIT_INTER_FAMILY` is exported from the package root. The font subset itself, and the `ensureDefaultFont()` helper that registers it with `document.fonts` for a DOM-attached consumer, are exported from the new `@trace-kit/renderers/font` subpath — the renderer itself never imports or calls either, since it stays DOM-free and paints on `OffscreenCanvas` in a worker.

### 📦 Playground (`@trace-kit/playground` @ 0.0.3)

**Patch Changes**

- Updated dependencies [[`8b0b8d8`](https://github.com/nelomr/trace-kit/commit/8b0b8d861032e176e96ea11085bbe96b88af8d7b)]:
  - @trace-kit/renderers@0.0.2


## [0.0.7](https://github.com/nelomr/trace-kit/releases/tag/v0.0.7) (2026-09-16)

### ⚡ Core Engine (`@trace-kit/core` @ 0.0.7)

**Patch Changes**

- [`6865e69`](https://github.com/nelomr/trace-kit/commit/6865e6983d1c812279c86e97fe36bfdee7459a85) Thanks [@nelomr](https://github.com/nelomr)! - Add `ViewportTransform` and `selectTicks` to `@trace-kit/core`, and introduce `@trace-kit/renderers`: a headless Canvas2D `FigureRenderer` (trace, grid, and axes) that draws from a `SpectrumDataPayload` without assuming a specific DOM host.

  Add `DecimationSelection`/`resolveDecimationParameter`/`minMaxEnvelopeIndices` to `@trace-kit/core`, and widen `FigureRenderer`/`Canvas2DRenderer` with `setDecimation` so a caller can choose LTTB or min-max decimation (and its own threshold/bucketCount) at runtime instead of always defaulting to LTTB.

### 🎨 Renderers (`@trace-kit/renderers` @ 0.0.1)

**Patch Changes**

- [`6865e69`](https://github.com/nelomr/trace-kit/commit/6865e6983d1c812279c86e97fe36bfdee7459a85) Thanks [@nelomr](https://github.com/nelomr)! - Add `ViewportTransform` and `selectTicks` to `@trace-kit/core`, and introduce `@trace-kit/renderers`: a headless Canvas2D `FigureRenderer` (trace, grid, and axes) that draws from a `SpectrumDataPayload` without assuming a specific DOM host.

  Add `DecimationSelection`/`resolveDecimationParameter`/`minMaxEnvelopeIndices` to `@trace-kit/core`, and widen `FigureRenderer`/`Canvas2DRenderer` with `setDecimation` so a caller can choose LTTB or min-max decimation (and its own threshold/bucketCount) at runtime instead of always defaulting to LTTB.

- Updated dependencies [[`6865e69`](https://github.com/nelomr/trace-kit/commit/6865e6983d1c812279c86e97fe36bfdee7459a85)]:
  - @trace-kit/core@0.0.7

### 📦 Playground (`@trace-kit/playground` @ 0.0.2)

**Patch Changes**

- Updated dependencies [[`6865e69`](https://github.com/nelomr/trace-kit/commit/6865e6983d1c812279c86e97fe36bfdee7459a85)]:
  - @trace-kit/core@0.0.7
  - @trace-kit/renderers@0.0.1


## [0.0.6](https://github.com/nelomr/trace-kit/releases/tag/v0.0.6) (2026-09-15)

### ⚡ Core Engine (`@trace-kit/core` @ 0.0.6)

**Patch Changes**

- [`e31a3bb`](https://github.com/nelomr/trace-kit/commit/e31a3bb21e73f162a034e7e5f08c98076142809e) Thanks [@nelomr](https://github.com/nelomr)! - Fix `minMaxEnvelope`'s missing `out.length` boundary check (it now throws `RangeError` on an undersized output buffer, matching `lttb`) and split `bench/runner.ts` into an isomorphic `bench/runner-core.ts` half (no `node:*` import) plus the existing Node-coupled reporting half, so the shared benchmark harness is reachable from a browser bundle.

### 📦 Playground (`@trace-kit/playground` @ 0.0.1)

**Patch Changes**

- Updated dependencies [[`e31a3bb`](https://github.com/nelomr/trace-kit/commit/e31a3bb21e73f162a034e7e5f08c98076142809e)]:
  - @trace-kit/core@0.0.6


## [0.0.5](https://github.com/nelomr/trace-kit/releases/tag/v0.0.5) (2026-09-14)

### ⚡ Core Engine (`@trace-kit/core` @ 0.0.5)

**Patch Changes**

- [`923f5a4`](https://github.com/nelomr/trace-kit/commit/923f5a402f816380b1c35a954a0be763742ccd28) Thanks [@nelomr](https://github.com/nelomr)! - Add the `DecimationPort` transport contract: a pooled single-ownership buffer round trip with a synchronous in-thread default implementation, drop-and-count backpressure, bounded failure recovery, and the frozen streaming-contract types for incremental decimation.


## [0.0.4](https://github.com/nelomr/trace-kit/releases/tag/v0.0.4) (2026-09-11)

### ⚡ Core Engine (`@trace-kit/core` @ 0.0.4)

**Patch Changes**

- [`3b83a2d`](https://github.com/nelomr/trace-kit/commit/3b83a2da297b0cceb8384a914b0d70d8ff146c9f) Thanks [@nelomr](https://github.com/nelomr)! - Add `minMaxEnvelope` and `lttb` decimation algorithms, a branded typed-buffer vocabulary, and `SpectrumDataPayload`, each allocation-free on the hot path and enforced by a loop-scoped lint rule and a GC-event gate.


## [0.0.3](https://github.com/nelomr/trace-kit/releases/tag/v0.0.3) (2026-09-11)

### ⚡ Core Engine (`@trace-kit/core` @ 0.0.3)

**Patch Changes**

- [`c254f5a`](https://github.com/nelomr/trace-kit/commit/c254f5acbad2c8616308bd7e36f203f3e18aa6d4) Thanks [@nelomr](https://github.com/nelomr)! - chore(scripts): migrate catalog-discipline/no-root-exports guards to Vitest, fix JSONC fail-open, derive changelog package list from workspace globs, require add-changeset message


## [0.0.2](https://github.com/nelomr/trace-kit/releases/tag/v0.0.2) (2026-09-10)

### ⚡ Core Engine (`@trace-kit/core` @ 0.0.2)

**Patch Changes**

- [`4fd9a13`](https://github.com/nelomr/trace-kit/commit/4fd9a13ea1db037e5b3d4b6cc5ac48a27c6b602e) Thanks [@nelomr](https://github.com/nelomr)! - Add the workspace test harness: Vitest, ESLint, tsup dual-format build, benchmark harness, and CI wiring for @trace-kit/core


## [0.0.1](https://github.com/nelomr/trace-kit/releases/tag/v0.0.1) (2026-09-10)

### ⚡ Core Engine (`@trace-kit/core` @ 0.0.1)

**Patch Changes**

- [`1cd3f44`](https://github.com/nelomr/trace-kit/commit/1cd3f441df5d5f5d1478ff9c05554ee95ed5e8bb) Thanks [@nelomr](https://github.com/nelomr)! - setup automated changeset workflow and initialize core package

