---
layout: home

hero:
  name: TraceKit
  text: Zero-Copy Scientific Telemetry & GPU Visualization
  tagline: Dual-engine Canvas2D/WebGL2 spectrum analysis, optical metrology, SEMI wafer die maps, and 2D spectral heatmaps — 0 GC cycles on hot paths, 0 framework re-renders at 60 Hz.
  actions:
    - theme: brand
      text: Getting Started
      link: /guide/getting-started
    - theme: alt
      text: Framework Demos
      link: /guide/framework-adapters
    - theme: alt
      text: 2D Wafer & Heatmap
      link: /architecture/scientific-2d
    - theme: alt
      text: API Reference
      link: /api/

features:
  - title: Dual-Engine Spectrum Pipeline
    details: SpectrumEngineController switches atomically between Canvas2DRenderer and dual-VBO WebGL2FigureRenderer across a 64k to 80k hysteresis band, with deterministic Canvas2D fallback and in-place WEBGL_lose_context rehydration.
    link: /architecture/renderers-and-export
    linkText: Renderers & Export
  - title: Zero-GC Mathematical Core
    details: Pure ES2022 kernels (lttb, minMaxEnvelope, minMaxEnvelopeIndices, logarithmic multi-axis ViewportTransform, and 256-entry ColorScale LUTs) write into caller-owned branded TypedArrays with 0 GC pauses verified under Node --expose-gc.
    link: /architecture/mathematical-foundations
    linkText: Mathematical Foundations
  - title: Streaming & Worker Transport
    details: Pooled single-ownership Transferable buffers (collectTransferList, SATURATED), backpressure telemetry (TransportStatsView), incremental ring buffers, optional SharedArrayBuffer SPSC, and Node worker_threads adapters.
    link: /architecture/streaming-and-workers
    linkText: Streaming & Workers
  - title: Pre-Decimation Optical Metrology
    details: Sub-sample binary64 interpolation, 3-point Lagrange refinement, O(N) prominence peak/valley detection, log/dB-aware delta cursors, and exact FWHM / Q-factor / finesse / FSR computed directly on full-resolution sweeps.
    link: /guide/multi-chart-sync
    linkText: Sync & Measurement Markers
  - title: Instanced Wafer & 2D Heatmap GPU
    details: Single-draw-call instanced WebGL2WaferRenderer for 50k–100k+ SEMI dies and R32F / 4-state RG8 WebGL2HeatmapRenderer with 4-tap NaN-safe bilinear interpolation and texSubImage2D row streaming.
    link: /architecture/scientific-2d
    linkText: 2D Scientific Visualizations
  - title: Zero-Overhead Vue 3, React 19 & MPL-2.0
    details: Reactivity-isolated @nmdevs/trace-kit-vue and @nmdevs/trace-kit-react adapters with WCAG 2.1 AA / EN 301 549 accessibility, 13 tree-shakeable package entrypoints, and Mozilla Public License 2.0 (MPL-2.0) licensing (v1.1.0+).
    link: /guide/framework-adapters
    linkText: Framework Adapters
---

## Architecture at a Glance

TraceKit separates numerical computation, headless rendering, and framework state management across **4 publishable packages** and **13 isolated entrypoints** with `"sideEffects": false`:

| Layer | Package | Runtime Target | Highlights |
|---|---|---|---|
| **Numerical Core** | `@nmdevs/trace-kit-core` | ES2022 (Browser + Node, 0 DOM) | Branded SoA buffers (`XBuffer`, `YBuffer`, `IndexBuffer`, `MatrixBuffer`), decimation, worker transport, metrology, LUTs, wafer & 2D matrix kernels |
| **Headless Renderers** | `@nmdevs/trace-kit-renderers` | Canvas2D / WebGL2 (+ isomorphic `/svg`, `/font`) | 8 isolated subpaths: `.`, `/webgl2`, `/controller`, `/wafer`, `/heatmap`, `/svg`, `/font`, `/fixtures` |
| **Vue 3 Adapter** | `@nmdevs/trace-kit-vue` | `vue ^3.4.0` | `TraceSpectrumViewer`, `useSpectrumEngine`, `snapshotDomain` with `shallowRef`/`markRaw` isolation |
| **React 18/19 Adapter** | `@nmdevs/trace-kit-react` | `react ^18.2.0 \|\| ^19.0.0` | `TraceSpectrumViewer`, `useSpectrumEngine`, `snapshotDomain` with unmanaged `useRef` + Path A streaming |

## Live Workbenches & Release Status

TraceKit **v1.1.0** is distributed under the **Mozilla Public License 2.0 (`MPL-2.0`)** — OSI-approved file-level copyleft that allows commercial and proprietary integration while keeping direct modifications to TraceKit source files open. See [Getting Started](/guide/getting-started) for licensing details and installation, or explore the standalone live applications:

- [Vanilla Laboratory Workbench (12 Views)](https://nelomr.github.io/trace-kit/)
- [Stress-Test Lab (`#/stress-test-lab` — 1M Samples, 0-GC Frame Telemetry)](https://nelomr.github.io/trace-kit/#/stress-test-lab)
- [Vue 3 Optical Spectrum Analyzer (`OSA-1550`)](https://nelomr.github.io/trace-kit/vue/)
- [React 19 Optical Spectrum Analyzer (`OSA-1550`)](https://nelomr.github.io/trace-kit/react/)

## StackBlitz Starter Templates (Zero COOP/COEP)

Self-contained Vite + TypeScript starters (`MPL-2.0`) that require **zero** `Cross-Origin-Opener-Policy` or `Cross-Origin-Embedder-Policy` headers:

- [Vanilla TypeScript Starter (`examples/stackblitz/vanilla`)](https://stackblitz.com/github/nelomr/trace-kit/tree/main/examples/stackblitz/vanilla)
- [Vue 3 Starter (`examples/stackblitz/vue`)](https://stackblitz.com/github/nelomr/trace-kit/tree/main/examples/stackblitz/vue)
- [React 19 Starter (`examples/stackblitz/react`)](https://stackblitz.com/github/nelomr/trace-kit/tree/main/examples/stackblitz/react)
