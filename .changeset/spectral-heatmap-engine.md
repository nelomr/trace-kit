---
"@trace-kit/core": minor
"@trace-kit/renderers": minor
---

Add 2D spectral heatmap & waterfall matrix engine (Step 14.5):

- **`@trace-kit/core`**: Extend `BufferAxis` with `"z"` (`MatrixBuffer`, `TransitMatrixBuffer`, `asMatrixBuffer`, `allocateMatrixBuffer`) and add 6 pure ES2022 modules under `src/heatmap/*` (+20 runtime exports, `68/68` `SIDE_EFFECTS_AUDIT.md`, ESLint hot-path glob, `--expose-gc` 0-GC gate): row-major `MatrixDataPayload` with binary64 `valueOrigin` and circular streaming `appendMatrixRow`, $O(1)$ / $O(\log R + \log C)$ `hitTestMatrixPoint` & `hitTestMatrixCss`, direct 1D cross-section extraction into `SpectrumDataPayload`, single-pass Welford `computeMatrixStats`, and `downsampleMatrix`.
- **`@trace-kit/renderers/heatmap`**: Add isolated 8th subpath (`splitting: false`, `5` runtime exports, `24` public types, `79/79` `SIDE-EFFECTS.md`, `<= 24,576 B` gz) reusing Step 14's `color-scale-gl/` LUT pipeline and `webgl2/rehydrate.ts` verbatim: `Canvas2DHeatmapRenderer`, `WebGL2HeatmapRenderer` (`R32F` primary + 4-state `RG8` fallback, 4-tap NaN-safe shader bilinear, `texSubImage2D` partial-row streaming, `MAX_TEXTURE_SIZE` downsample guard, `WEBGL_lose_context` recovery), and accessible `createHeatmapController` (independent X/Y pan/zoom, hysteresis, `CrosshairSyncBus` X-cursor sync, keyboard + ARIA live). Preserves zero-touch `+0 B` gz Vue/React runtime adapters and all 12 pre-existing tree-shaking ceilings.
