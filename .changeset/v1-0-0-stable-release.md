---
"@trace-kit/core": major
"@trace-kit/renderers": major
"@trace-kit/vue": major
"@trace-kit/react": major
---

Release **TraceKit v1.0.0** — first stable release covering the complete Steps 1–14 scientific signal visualization, optical metrology, and semiconductor wafer-mapping platform:

- **`@trace-kit/core`**: Zero-DOM ES2022 mathematical engine with branded SoA buffers, 0-GC LTTB & Min-Max decimation, zero-copy Web Worker / `SharedArrayBuffer` / `worker_threads` transport, multi-axis linear/log10 viewport projection, lossless CSV & NumPy `.npy` export, WCAG tabular projection, pre-decimation binary64 sub-sample interpolation, marker anchoring, log/dB-aware delta cursors, $O(N)$ streaming prominence peak/valley detection, optical FWHM / Q-factor / finesse / FSR extraction, scientific `ColorScale*` LUTs, and SEMI wafer geometry, $O(1)$ hit-testing, and 0-GC spatial yield analytics.
- **`@trace-kit/renderers`**: Seven isolated, side-effect-free subpaths (`.`, `/webgl2`, `/controller`, `/wafer`, `/svg`, `/font`, `/fixtures`) delivering Canvas2D & dual-VBO WebGL2 spectrum rendering, hysteresis-stabilized engine switching with `WEBGL_lose_context` recovery, decoupled viewport interaction, multi-chart `CrosshairSyncBus`, compositor-layer range selection & analytical measurement marker overlays, shared `256x1 RGBA8` WebGL2 LUT shaders, and single-draw-call instanced WebGL2 + Canvas2D wafer die mapping.
- **`@trace-kit/vue` & `@trace-kit/react`**: Zero-proxy Vue 3 and unmanaged-canvas React 18/19 adapters with 0 framework re-renders during 60 Hz Path A streaming, Dual Echo Guard controlled domain sync, pure Node SSR isomorphism, and built-in WCAG 2.1 AA / EN 301 549 accessibility.
