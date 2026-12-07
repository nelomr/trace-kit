# Architecture Overview

TraceKit is structured around strict separation between pure numerical kernels, headless graphics pipelines, and framework reactivity shells. This boundary eliminates garbage-collection pauses during 60 Hz hardware sweeps and keeps every subsystem independently tree-shakeable.

## Decoupled Dataflow Pipeline

```text
+-------------------------------------------------------------------------+
| @nmdevs/trace-kit-core (Isomorphic ES2022, 0 DOM dependencies)                 |
|                                                                         |
|  Raw Sweeps / Wafer / 2D Matrix                                         |
|       │                                                                 |
|       ├─> WorkerDecimationPort (Transferable / optional SAB SPSC)       |
|       │        └─> SpectrumDataPayload / TraceCollection                |
|       │                 └─> Metrology (Interpolation, Peaks, FWHM/Q/FSR)|
|       └─> Spatial Models (WaferMapPayload, MatrixDataPayload, LUTs)     |
+-------------------------------------------------------------------------+
                                   │
                                   ▼
+-------------------------------------------------------------------------+
| @nmdevs/trace-kit-renderers (8 Isolated Subpaths)                              |
|                                                                         |
|  SpectrumEngineController                                               |
|    ├─> Canvas2DRenderer (< 64k samples)                                 |
|    ├─> WebGL2FigureRenderer (> 80k samples, Dual-VBO + Rehydration)     |
|    └─> Compositor Overlays (Crosshair, Range Brush, Measurement Markers)|
|                                                                         |
|  Shared color-scale-gl (256x1 RGBA8 LUT + floatBitsToUint NaN guard)    |
|    ├─> WaferMapController  (Canvas2DWaferRenderer / WebGL2WaferRenderer)|
|    └─> HeatmapController   (Canvas2DHeatmapRenderer / R32F-RG8 WebGL2)  |
+-------------------------------------------------------------------------+
                                   │
                                   ▼
+-------------------------------------------------------------------------+
| Framework & Host Layer (@nmdevs/trace-kit-vue, @nmdevs/trace-kit-react, Vanilla DOM)  |
|  - Canvas surface carries aria-hidden="true"                            |
|  - Reactivity isolation (shallowRef/markRaw in Vue, useRef in React)    |
|  - WCAG 2.1 AA / EN 301 549 sr-only table + debounced aria-live         |
+-------------------------------------------------------------------------+
```

## Zero-Copy Branded SoA Buffers

Instead of Arrays of Objects (`Array<{ x: number; y: number }>`), TraceKit stores physical signals in Structure-of-Arrays (SoA) TypedArrays with compile-time nominal brands from `@nmdevs/trace-kit-core`:

| Branded Type | Backing TypedArray | Allocator | Coercion Helper | Purpose |
|---|---|---|---|---|
| `XBuffer` | `Float32Array` | `allocateXBuffer(n)` | `asXBuffer(arr)` | Relative X offsets from `xOrigin` (preserves binary64 precision at `1550.000100 nm` in 32-bit VBOs) |
| `YBuffer` | `Float32Array` | `allocateYBuffer(n)` | `asYBuffer(arr)` | Signal amplitude / optical power (`dBm`, `mW`, `V`) |
| `IndexBuffer` | `Int32Array` | `allocateIndexBuffer(n)` | `asIndexBuffer(arr)` | Emitted sample indices with `BREAK_INDEX` (`-1`) gap sentinels |
| `MatrixBuffer` | `Float32Array` | `allocateMatrixBuffer(n)` | `asMatrixBuffer(arr)` | Row-major 2D matrix values for `MatrixDataPayload` heatmaps |

### Precision Preservation via `xOrigin`

Optical spectrum analyzers routinely resolve `4.0 pm` notches around `1550.000100 nm` (requiring ~9 significant digits, beyond 32-bit `float` precision). `SpectrumDataPayload` stores a `Float64` `xOrigin` (`1550`) alongside relative `Float32` offsets in `payload.x`, so both `WebGL2FigureRenderer` VBO uploads and `ViewportTransform` projections retain sub-picometer accuracy without double-precision GPU shaders.

### Revision-Stamped Mutation Contract

Payloads are allocated once and mutated in place. Callers signal new data to renderers and caches by calling `commitPayloadRevision(payload, length)` (or `commitWaferMapRevision` / `commitMatrixRevision`), which updates the active sample count and increments the monotonic `revision` counter without allocating new TypedArrays.

## Dual-Engine Rendering & Hysteresis

`SpectrumEngineController` (`@nmdevs/trace-kit-renderers/controller`) decouples application code from rendering backends:

1. **Below 64,000 samples**: `Canvas2DRenderer` executes with zero GPU context overhead and crisp sub-pixel typography.
2. **Above 80,000 samples**: `WebGL2FigureRenderer` takes over atomically using dual-VBO instanced geometry (`@nmdevs/trace-kit-renderers/webgl2`).
3. **Hysteresis band (`64k <-> 80k`)**: Prevents engine thrashing when streaming sample counts oscillate near the threshold.
4. **Deterministic Fallback & Rehydration**: If WebGL2 is unavailable (headless CI, software-disabled browsers), the controller falls back cleanly to `Canvas2DRenderer`. If a live GPU context is lost (`WEBGL_lose_context`), `WebGL2FigureRenderer` rehydrates VBOs and shaders in place upon restoration.

## Zero-GC Hot-Path Discipline

Every hot-path kernel in `@nmdevs/trace-kit-core` and `@nmdevs/trace-kit-renderers` obeys four invariants enforced continuously in CI:

- **Caller-owned output & scratch buffers**: Functions such as `lttb`, `minMaxEnvelope`, `detectPeaks`, `extractOpticalFwhm`, `computeWaferYieldSummary`, and `computeMatrixStats` accept pre-allocated output/scratch objects (`createPeakDetectionScratch`, `createOpticalFwhmResult`, `createMatrixStats`).
- **Node `--expose-gc` verification**: Automated test suites attach `PerformanceObserver({ entryTypes: ["gc"] })` across thousands of kernel invocations and assert **0 GC events**.
- **ESLint AST hot-path rules**: Flat-config rules reject object/array literal allocations, closures, `for...of` iterators, and transcendental `Math.*` calls inside inner render/kernel loops.
- **Reactivity isolation**: Vue 3 and React 18/19 adapters never wrap `SpectrumDataPayload`, `TraceCollection`, or engine controllers in deep reactive proxies or `useState`.

## Related Sections

- [Mathematical Foundations](/architecture/mathematical-foundations)
- [Streaming & Worker Transport](/architecture/streaming-and-workers)
- [Renderers & Export](/architecture/renderers-and-export)
- [API Reference](/api/)
