# API Reference — Packages & 13 Entrypoints

TraceKit ships **4 publishable packages** exposing **13 isolated, tree-shakeable entrypoints** (`"sideEffects": false`, dual ESM/CJS, strict `.d.ts` / `.d.cts` verified by `publint` and `attw --profile node16`).

## Complete Entrypoint Matrix

| Entrypoint | Package | Runtime | Primary Role | Documentation |
|---|---|---|---|---|
| `@nmdevs/trace-kit-core` | `@nmdevs/trace-kit-core` | Isomorphic ES2022 | Branded buffers, decimation, viewport math, metrology, LUTs, wafer & matrix models, CSV/NPY export, A11y projection | [Core API](/api/core) |
| `@nmdevs/trace-kit-core/worker` | `@nmdevs/trace-kit-core` | Browser / Node Worker | Minimal worker decimation handler + kernels (`< 3 KB` gzipped) | [Core API](/api/core#trace-kit-core-worker) |
| `@nmdevs/trace-kit-core/node` | `@nmdevs/trace-kit-core` | Node.js `>= 24` | `node:worker_threads` adapter (`adaptNodeWorker`, `createNodeWorkerFactory`, `attachNodeDecimationWorker`) | [Core API](/api/core#trace-kit-core-node) |
| `@nmdevs/trace-kit-renderers` | `@nmdevs/trace-kit-renderers` | Browser / OffscreenCanvas | `Canvas2DRenderer`, `FigureRenderer` contract, `buildTracePath`, default styles | [Renderers API](/api/renderers) |
| `@nmdevs/trace-kit-renderers/webgl2` | `@nmdevs/trace-kit-renderers` | Browser WebGL2 | Dual-VBO `WebGL2FigureRenderer` with `WEBGL_lose_context` rehydration | [Renderers API](/api/renderers#trace-kit-renderers-webgl2) |
| `@nmdevs/trace-kit-renderers/controller` | `@nmdevs/trace-kit-renderers` | Browser DOM | `SpectrumEngineController`, hysteresis, viewport interaction, crosshair, range brush, measurement markers | [Renderers API](/api/renderers#trace-kit-renderers-controller) |
| `@nmdevs/trace-kit-renderers/wafer` | `@nmdevs/trace-kit-renderers` | Browser Canvas2D / WebGL2 | `Canvas2DWaferRenderer`, instanced `WebGL2WaferRenderer`, `createWaferMapController` | [Renderers API](/api/renderers#trace-kit-renderers-wafer) |
| `@nmdevs/trace-kit-renderers/heatmap` | `@nmdevs/trace-kit-renderers` | Browser Canvas2D / WebGL2 | `Canvas2DHeatmapRenderer`, `R32F`/`RG8` `WebGL2HeatmapRenderer`, `createHeatmapController` | [Renderers API](/api/renderers#trace-kit-renderers-heatmap) |
| `@nmdevs/trace-kit-renderers/svg` | `@nmdevs/trace-kit-renderers` | Isomorphic ES2022 | Lossless deterministic `exportToSvg` vector exporter | [Renderers API](/api/renderers#trace-kit-renderers-svg) |
| `@nmdevs/trace-kit-renderers/font` | `@nmdevs/trace-kit-renderers` | Browser / Isomorphic | Opt-in embedded WOFF2 font (`TRACEKIT_INTER_EMBEDDED_FONT`, `ensureDefaultFont`) | [Renderers API](/api/renderers#trace-kit-renderers-font) |
| `@nmdevs/trace-kit-renderers/fixtures` | `@nmdevs/trace-kit-renderers` | Isomorphic ES2022 | Deterministic optical & stress scenario fixtures (`SCENARIO_FIXTURES`) | [Renderers API](/api/renderers#trace-kit-renderers-fixtures) |
| `@nmdevs/trace-kit-vue` | `@nmdevs/trace-kit-vue` | Vue 3 (`^3.4.0`), SSR-safe | `TraceSpectrumViewer`, `useSpectrumEngine`, `snapshotDomain` | [Frameworks API](/api/frameworks) |
| `@nmdevs/trace-kit-react` | `@nmdevs/trace-kit-react` | React 18/19, SSR-safe | `TraceSpectrumViewer`, `useSpectrumEngine`, `snapshotDomain` | [Frameworks API](/api/frameworks#trace-kit-react) |

## API Reference Pages

- [`@nmdevs/trace-kit-core` (`.`, `/worker`, `/node`)](/api/core)
- [`@nmdevs/trace-kit-renderers` (8 subpaths)](/api/renderers)
- [`@nmdevs/trace-kit-vue` & `@nmdevs/trace-kit-react`](/api/frameworks)
