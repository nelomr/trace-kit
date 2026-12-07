# Renderers & Export

`@nmdevs/trace-kit-renderers` provides headless Canvas2D and WebGL2 rendering engines, an automatic dual-engine controller with hysteresis, lossless SVG vector export, and raw pre-decimation data export (CSV and NumPy `.npy`).

## Live Interactive Spectrum Demo

Interact with the live dual-engine spectrum viewer below (scroll to zoom, drag to pan, double-click or press `Home` to reset). When navigating away from this page, the portal deterministically disposes the controller and calls `WEBGL_lose_context.loseContext()` to prevent GPU context exhaustion.

<ClientOnly>
  <SpectrumLiveDemo :height="320" :sample-count="40000" />
</ClientOnly>

## Canvas2D Renderer (`@nmdevs/trace-kit-renderers`)

`Canvas2DRenderer` implements the backend-agnostic `FigureRenderer` interface and draws onto any `Canvas2DSurface` (`HTMLCanvasElement` or `OffscreenCanvas`, acquired via `acquire2dContext`):

- **Zero-Allocation Path Construction**: `buildTracePath` streams decimated or raw coordinates through a `PolylineSink` while honoring `BREAK_INDEX` gap sentinels.
- **Typography & Styling**: Controlled by `FigureStyle` (`DEFAULT_FIGURE_STYLE`), `AxisLayout` (`DEFAULT_AXIS_LAYOUT`), and `TRACE_PALETTE`. Uses `TRACEKIT_INTER_FAMILY` without pulling embedded font bytes into the main bundle.
- **Minimal Bundle Footprint**: Tree-shakes to ~`7.4 KB` gzipped (`renderers-canvas2d`).

## WebGL2 Instanced Quad Pipeline (`@nmdevs/trace-kit-renderers/webgl2`)

`WebGL2FigureRenderer` handles high-density sweeps ($> 80\text{k}$ to $10^6+$ samples) at 60 Hz using a dual-VBO GPU pipeline:

- **Dual-VBO Architecture**: Uploads relative `Float32` `XBuffer` and `YBuffer` arrays directly to GPU buffers, performing `xOrigin`-relative projection in the vertex shader to preserve sub-picometer precision without 64-bit GPU floats.
- **Instanced Anti-Aliased Segments**: Renders crisp, width-controlled line segments with GPU-side gap detection (`BREAK_INDEX` / non-finite guard) and DPR-accurate crispness.
- **In-Place `WEBGL_lose_context` Rehydration**: Listens for `webglcontextlost` and `webglcontextrestored`, notifies callers via `WebGL2ContextLostEvent` / `WebGL2ContextRestoredEvent`, and rebuilds shaders, VAOs, and VBOs cleanly without dropping domain state.

## Spectrum Engine Controller & Interaction (`@nmdevs/trace-kit-renderers/controller`)

`createSpectrumEngineController` orchestrates `Canvas2DRenderer` and `WebGL2FigureRenderer` behind one unified API:

```ts
import {
  createSpectrumEngineController,
  createViewportInteractionController,
} from "@nmdevs/trace-kit-renderers/controller";

const controller = createSpectrumEngineController({
  container,
  mode: "auto",       // "auto" | "canvas2d" | "webgl2"
  autoResize: true,
  onEngineChange: (event) => {
    console.log("Active engine:", event.nextEngine, "reason:", event.reason);
  },
  onWebGL2Fallback: (event) => {
    console.warn("WebGL2 unavailable, using Canvas2D:", event.reason);
  },
});

const interaction = createViewportInteractionController({
  controller,
  container,
});
```

### Hysteresis Band (`64k <-> 80k`)

In `mode: "auto"`, `evaluateHysteresisTarget` (`DEFAULT_HYSTERESIS_CONFIG`, `classifyHysteresisBand`) prevents rapid backend switching when sample counts fluctuate:

| Current Engine | Sample Count (`computePayloadSampleCount` / `computeTracesSampleCount`) | Target Engine |
|---|---|---|
| `canvas2d` | `<= 80,000` | Stay on `canvas2d` |
| `canvas2d` | `> 80,000` | Switch atomically to `webgl2` |
| `webgl2` | `>= 64,000` | Stay on `webgl2` |
| `webgl2` | `< 64,000` | Switch atomically to `canvas2d` |

### Viewport Interaction Controller

`createViewportInteractionController` binds wheel zoom (`normalizeWheelDeltaPx`, `resolveWheelAxisMask`), drag pan (`classifyPointerRegion`), box zoom (`Shift + Drag`), double-click reset, and focus-scoped keyboard navigation (`resolveKeyboardViewportAction`, `isInteractiveKeyboardTarget`) directly to `SpectrumEngineController`.

## Lossless SVG Vector Export & Embedded Font (`/svg` & `/font`)

`@nmdevs/trace-kit-renderers/svg` is 100% isomorphic (runs in browsers, Web Workers, and Node.js without a DOM) and exports publication-ready vector graphics via `exportToSvg(scene, options)`:

- Uses deterministic fixed-precision formatting (`formatSvgNumber`, `SVG_COORDINATE_DECIMALS`) for byte-stable visual regression goldens.
- Supports linear/log multi-axis layouts, gapped traces, and multi-trace `TraceCollection` overlays.
- Opt-in embedded WOFF2 font: import `TRACEKIT_INTER_EMBEDDED_FONT` and `ensureDefaultFont` from `@nmdevs/trace-kit-renderers/font` only when you need self-contained SVG typography (keeps the ~8 KB font payload completely out of `@nmdevs/trace-kit-renderers/svg` by default).

```ts
import { exportToSvg } from "@nmdevs/trace-kit-renderers/svg";
import { TRACEKIT_INTER_EMBEDDED_FONT } from "@nmdevs/trace-kit-renderers/font";

const svgMarkup = exportToSvg(
  {
    kind: "payload",
    payload,
    domain: { xMin: 1520, xMax: 1600, yMin: -80, yMax: 0 },
    width: 800,
    height: 400,
  },
  {
    embedFont: TRACEKIT_INTER_EMBEDDED_FONT,
  },
);
```

## Raw Pre-Decimation Viewport Export (CSV & NumPy `.npy`)

Scientific archival requires exporting **un-decimated** physical samples inside the user's visible viewport rather than downsampled screen pixels. `@nmdevs/trace-kit-core` provides streaming generators for both CSV and binary NumPy `.npy` v1.0:

- **`resolveSampleWindow(payload, domain, outSpan)`**: Computes exact inclusive `[startIndex, endIndex)` bounds in `O(log N)` via binary search (`createSampleSpan`).
- **`exportCsv(sources, options)`**: Yields UTF-8 CSV chunks (`CSV_DEFAULT_ROWS_PER_CHUNK`) with absolute binary64 X values (`xOrigin + x[i]`) and full precision Y values.
- **`exportNpy(source, options)`**: Yields binary NumPy `.npy` v1.0 chunks (`NPY_DEFAULT_CHUNK_BYTES`) readable directly via `numpy.load(...)` in Python (`Float64` or `Float32` layout).
