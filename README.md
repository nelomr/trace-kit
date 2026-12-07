<div align="right">

[Español](./README.es.md)

</div>

<div align="center">

# TraceKit

### High-Throughput Scientific Telemetry, Optical Metrology & Spatial GPU Engine

A decoupled, zero-allocation monorepo engineered with **TypeScript (Strict)**, **WebGL2**, **Canvas2D**, **Vue 3**, **React 19**, **Vite**, **Vitest 5**, **pnpm**, and **Turborepo**.

[![Release](https://img.shields.io/badge/Release-v1.1.0-0f172a?style=for-the-badge)](https://github.com/nelomr/trace-kit/releases)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](./tsconfig.base.json)
[![WebGL2](https://img.shields.io/badge/WebGL2-Instanced_%26_R32F-990000?style=for-the-badge&logo=webgl&logoColor=white)](#architecture)
[![Vue 3](https://img.shields.io/badge/Vue.js-3.x-4FC08D?style=for-the-badge&logo=vue.js&logoColor=white)](./packages/vue)
[![React 19](https://img.shields.io/badge/React-18_%2F_19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](./packages/react)
[![Vitest 5](https://img.shields.io/badge/Vitest-5.x-6E9F18?style=for-the-badge&logo=vitest&logoColor=white)](./vitest.config.ts)
[![pnpm](https://img.shields.io/badge/pnpm-9.x-F69220?style=for-the-badge&logo=pnpm&logoColor=white)](https://pnpm.io/)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D24-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Side Effects](https://img.shields.io/badge/sideEffects-false-15803D?style=for-the-badge)](./scripts/verify-treeshaking.mjs)
[![License: MPL-2.0](https://img.shields.io/badge/License-MPL_2.0-334155?style=for-the-badge)](./LICENSE)
[![CI](https://github.com/nelomr/trace-kit/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/nelomr/trace-kit/actions/workflows/ci.yml)
[![GitHub Pages](https://github.com/nelomr/trace-kit/actions/workflows/pages.yml/badge.svg)](https://github.com/nelomr/trace-kit/actions/workflows/pages.yml)

<br/>

[**Docs Portal**](https://nelomr.github.io/trace-kit/docs/) •
[**React 19 OSA Live**](https://nelomr.github.io/trace-kit/react/) •
[**Vue 3 OSA Live**](https://nelomr.github.io/trace-kit/vue/) •
[**Vanilla Lab (12 Views)**](https://nelomr.github.io/trace-kit/) •
[**Stress-Test Lab**](https://nelomr.github.io/trace-kit/#/stress-test-lab) •
[**Key Highlights**](#key-highlights) •
[**Packages & Budgets**](#packages--bundle-budgets) •
[**Architecture**](#architecture) •
[**Quickstart**](#quickstart) •
[**Accessibility**](#accessibility--keyboard-navigation) •
[**Verification**](#verification--quality-gates)

---

</div>

> [!TIP]
> **Decoupled Scientific Graphics Platform**: TraceKit isolates pure ES2022 numerical kernels (`@nmdevs/trace-kit-core`), headless Canvas2D/WebGL2 engines (`@nmdevs/trace-kit-renderers` across 8 isolated subpaths), and zero-overhead reactive adapters (`@nmdevs/trace-kit-vue`, `@nmdevs/trace-kit-react`). Sustains **60 Hz** hardware sweeps across $10^5$–$10^6$ samples, **0 GC cycles** on hot paths, and **0 framework re-renders**.

<a id="key-highlights"></a>

## Key Highlights

<table>
  <tr>
    <td width="33%" valign="top">
      <h4>0-GC Verified Hot Paths</h4>
      <p>Core decimation (<code>lttb</code>, <code>minMaxEnvelope</code>), viewport math, optical metrology, LUT sampling, wafer analytics, and 2D matrix kernels write into caller-owned typed buffers and pass Node <code>--expose-gc</code> gates with <b>0 GC events</b>.</p>
    </td>
    <td width="33%" valign="top">
      <h4>Pre-Decimation Optical Metrology</h4>
      <p>Sub-sample binary64 interpolation, 3-point Lagrange refinement, $O(N)$ streaming prominence peaks/notches, log/dB-aware delta cursors, and exact FWHM / $Q$-factor / finesse / FSR evaluate against full-resolution payloads—never screen points.</p>
    </td>
    <td width="33%" valign="top">
      <h4>Dual-Engine Spectrum Pipeline</h4>
      <p><code>SpectrumEngineController</code> swaps atomically between <code>Canvas2DRenderer</code> and dual-VBO <code>WebGL2FigureRenderer</code> across a $64\text{k} \leftrightarrow 80\text{k}$ hysteresis band with deterministic fallback and in-place <code>WEBGL_lose_context</code> rehydration.</p>
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <h4>Instanced Wafer &amp; 2D Heatmap GPU</h4>
      <p>Shared <code>256×1 RGBA8</code> WebGL2 LUT shaders (<code>floatBitsToUint</code> NaN-safe) power both single-draw-call 50k–100k+ die wafer maps (<code>/wafer</code>) and <code>R32F</code> / 4-state <code>RG8</code> 2D spectral waterfalls with <code>texSubImage2D</code> streaming (<code>/heatmap</code>).</p>
    </td>
    <td width="33%" valign="top">
      <h4>Zero-Overhead Vue 3 &amp; React 18/19</h4>
      <p><code>shallowRef</code>/<code>markRaw</code> in Vue and unmanaged <code>useRef</code> + <code>useSyncExternalStore</code> in React keep <b>0 re-renders</b> during 60 Hz sweeps, Dual Echo Guard controlled domain sync, SSR safety, and WCAG 2.1 AA / EN 301 549 accessibility.</p>
    </td>
    <td width="33%" valign="top">
      <h4>Strict Packaging &amp; Bundle Gates</h4>
      <p><b>4 packages, 13 entrypoints</b> verified with <code>publint</code>, <code>attw (node16)</code>, ESM/CJS/SSR smoke tests, and <b>13 hard esbuild tree-shaking gzip ceilings</b> with zero warnings in CI.</p>
    </td>
  </tr>
</table>

---

## Live Interactive Workbenches

| Workbench | Stack | Highlights |
|---|---|---|
| **[Documentation Portal](https://nelomr.github.io/trace-kit/docs/)** | VitePress 2 + Vue 3 + React 19 islands | Complete 7-section engineering manual, 13-entrypoint API reference, synchronized `Vue 3 / React 19 / Vanilla TS` code switcher, and interactive WebGL2/Canvas2D live demos |
| **[React 19 Optical Spectrum Analyzer (`OSA-1550`)](https://nelomr.github.io/trace-kit/react/)** | `@nmdevs/trace-kit-react` + React 19 | $\pi$-phase-shifted FBG `4.0 pm` notch at `1550.000100 nm`, ITU-T G.694.1 100 GHz C-band DWDM grid, 60 Hz Path A streaming, `dBm <-> mW (Log10)`, Split Compare with Dual Echo Guard, and live Accessibility & Keyboard Inspector |
| **[Vue 3 Optical Spectrum Analyzer (`OSA-1550`)](https://nelomr.github.io/trace-kit/vue/)** | `@nmdevs/trace-kit-vue` + Vue 3 | 1:1 optical physics parity, Canvas2D $\leftrightarrow$ WebGL2 atomic swap telemetry, optional Web Worker decimation, `WEBGL_lose_context` recovery, and lossless SVG / CSV / NumPy `.npy` export |
| **[Vanilla Laboratory Workbench (12 Views)](https://nelomr.github.io/trace-kit/)** | `@nmdevs/trace-kit-core` + `@nmdevs/trace-kit-renderers` | Zero-framework suite: LTTB vs. Min-Max, dual-engine parity, SVG/CSV/`.npy` export, streaming buffers, viewport gestures, multi-chart crosshair & range sync, analytical measurement markers (FWHM / $Q$ / FSR), 50k-die wafer maps, 2D spectral heatmaps, and the **[Stress-Test Lab (`#/stress-test-lab`)](https://nelomr.github.io/trace-kit/#/stress-test-lab)** (up to `1,000,000` samples, 0-GC telemetry ring, second-rAF TTFP) |

### StackBlitz Starter Templates (Zero COOP/COEP)

All three starter templates are self-contained Vite + TypeScript projects under `MPL-2.0` that require **zero** `Cross-Origin-Opener-Policy` or `Cross-Origin-Embedder-Policy` headers and are verified offline in CI via `pnpm run verify:templates`:

| Starter Template | Stack | Source Directory | Open in StackBlitz |
|---|---|---|---|
| **Vanilla TypeScript** | `@nmdevs/trace-kit-core` + `@nmdevs/trace-kit-renderers/controller` | [`examples/stackblitz/vanilla/`](./examples/stackblitz/vanilla/) | [Launch Vanilla Starter](https://stackblitz.com/github/nelomr/trace-kit/tree/main/examples/stackblitz/vanilla) |
| **Vue 3** | `@nmdevs/trace-kit-vue` + `markRaw` / `shallowRef` | [`examples/stackblitz/vue/`](./examples/stackblitz/vue/) | [Launch Vue 3 Starter](https://stackblitz.com/github/nelomr/trace-kit/tree/main/examples/stackblitz/vue) |
| **React 19** | `@nmdevs/trace-kit-react` + `useRef` isolation | [`examples/stackblitz/react/`](./examples/stackblitz/react/) | [Launch React 19 Starter](https://stackblitz.com/github/nelomr/trace-kit/tree/main/examples/stackblitz/react) |

---

<a id="architecture"></a>

## Architecture

```text
trace-kit/
├── packages/
│   ├── core/           # Isomorphic ES2022 (0 DOM deps): branded SoA buffers (X/Y/Index/Matrix),
│   │                   # LTTB & Min-Max decimation, WorkerDecimationPort, multi-axis linear/log10
│   │                   # viewport, raw CSV & NumPy .npy export, WCAG tabular projection, analytical
│   │                   # metrology (interpolation, markers, delta, O(N) peaks, FWHM/Q/FSR),
│   │                   # ColorScale LUTs, SEMI wafer model/analytics, and 2D MatrixDataPayload.
│   ├── renderers/      # Headless engines & controllers across 8 isolated subpaths:
│   │                   #   .            Canvas2DRenderer & FigureRenderer contract
│   │                   #   /webgl2      Dual-VBO WebGL2FigureRenderer & context rehydration
│   │                   #   /controller  SpectrumEngineController, ViewportInteraction,
│   │                   #                CrosshairSyncBus, RangeSelection, MeasurementMarkers
│   │                   #   /wafer       Canvas2DWaferRenderer, instanced WebGL2WaferRenderer,
│   │                   #                and accessible WaferMapController
│   │                   #   /heatmap     Canvas2DHeatmapRenderer, R32F/RG8 WebGL2HeatmapRenderer
│   │                   #                (shared color-scale-gl LUT), and HeatmapController
│   │                   #   /svg         Standalone lossless SVG vector exporter
│   │                   #   /font        Zero-dependency embedded metric font
│   │                   #   /fixtures    Deterministic optical & stress scenarios
│   ├── vue/            # Vue 3 adapter: TraceSpectrumViewer, useSpectrumEngine, snapshotDomain
│   └── react/          # React 18/19 adapter: TraceSpectrumViewer, useSpectrumEngine, snapshotDomain
├── apps/
│   ├── playground/     # Vanilla TypeScript workbench (12 interactive views, incl. /stress-test-lab)
│   ├── vue-sandbox/    # OSA-1550 Optical Spectrum Analyzer (Vue 3)
│   ├── react-sandbox/  # OSA-1550 Optical Spectrum Analyzer + A11y Inspector (React 19)
│   └── docs/           # Interactive VitePress 2 documentation portal
├── examples/
│   └── stackblitz/     # Self-contained zero-COOP/COEP Vite + TS starters (vanilla, vue, react)
└── scripts/            # Automated exports, tree-shaking, and StackBlitz template verification gates
```

### Decoupled Pipeline

```mermaid
flowchart TD
    subgraph Core ["@nmdevs/trace-kit-core (Isomorphic ES2022, 0 DOM)"]
        Raw["Raw Sweeps / Wafer / 2D Matrix"] -->|"Transferable / SharedArrayBuffer"| Worker["WorkerDecimationPort"]
        Worker --> Payload["SpectrumDataPayload / TraceCollection"]
        Payload --> Analysis["Interpolation · Delta · O(N) Peaks · FWHM / Q / FSR"]
        SpatialRaw["SEMI Dies / Row-Major Matrix"] --> SpatialCore["WaferMapPayload · MatrixDataPayload · ColorScale LUTs"]
    end

    subgraph Renderers ["@nmdevs/trace-kit-renderers (8 Isolated Subpaths)"]
        Payload --> EngineCtrl["SpectrumEngineController"]
        EngineCtrl -->|"Hysteresis (< 64k)"| Canvas2D["Canvas2DRenderer"]
        EngineCtrl -->|"Hysteresis (> 80k)"| WebGL2["WebGL2FigureRenderer"]
        EngineCtrl <--> Overlays["Compositor Overlays: Crosshair · Range Brush · Measurement Markers"]
        SpatialCore --> SharedLUT["Shared color-scale-gl (256x1 RGBA8 LUT + floatBitsToUint NaN)"]
        SharedLUT --> WaferCtrl["WaferMapController (Canvas2D / Instanced WebGL2)"]
        SharedLUT --> HeatmapCtrl["HeatmapController (Canvas2D / R32F + RG8 WebGL2)"]
    end

    subgraph Adapters ["Framework & Host Layer"]
        Canvas2D --> Surface["Display Surface (aria-hidden='true')"]
        WebGL2 --> Surface
        Vue["@nmdevs/trace-kit-vue"] -.->|"shallowRef / markRaw + <A11yRegion>"| EngineCtrl
        React["@nmdevs/trace-kit-react"] -.->|"useRef / useSyncExternalStore + <A11yHost>"| EngineCtrl
    end
```

---

<a id="packages--bundle-budgets"></a>

## Packages & Measured Bundle Budgets

All packages declare `"sideEffects": false`, ship dual ESM/CJS with strict `.d.ts` / `.d.cts` declarations, and are audited file-by-file.

| Package | Target | Entrypoints | Status |
|---|---|---|---|
| [`@nmdevs/trace-kit-core`](./packages/core) | ES2022 (Browser + Node, 0 DOM) | `.`, `/worker`, `/node` | `Stable` |
| [`@nmdevs/trace-kit-renderers`](./packages/renderers) | Browser Canvas2D / WebGL2 (+ `/svg`, `/font` isomorphic) | `.`, `/webgl2`, `/controller`, `/wafer`, `/heatmap`, `/svg`, `/font`, `/fixtures` | `Stable` |
| [`@nmdevs/trace-kit-vue`](./packages/vue) | `vue: ^3.4.0` | `.` | `Stable` |
| [`@nmdevs/trace-kit-react`](./packages/react) | `react: ^18.2.0 \|\| ^19.0.0` | `.` | `Stable` |

```bash
pnpm add @nmdevs/trace-kit-core @nmdevs/trace-kit-renderers

# Optional framework adapters
pnpm add @nmdevs/trace-kit-vue
pnpm add @nmdevs/trace-kit-react
```

### Verified Tree-Shaking Slices (`pnpm run verify:treeshaking`)

Every CI run bundles **13 consumer slices** with `esbuild`, asserting **0 warnings**, dead-code elimination across subsystems, and strict gzipped ceilings:

| Consumer Slice | Measured Gzip | CI Ceiling |
|---|---:|---:|
| `core-min-max` | `622 B` | `1,536 B` |
| `core-lttb` | `1,203 B` | `2,560 B` |
| `core-worker` | `2,916 B` | `6,144 B` |
| `renderers-svg` | `7,033 B` | `12,288 B` |
| `renderers-canvas2d` | `7,439 B` | `12,288 B` |
| `renderers-webgl2` | `11,635 B` | `18,432 B` |
| `renderers-wafer` | `16,605 B` | `24,576 B` |
| `renderers-controller` | `18,389 B` | `26,624 B` |
| `renderers-heatmap` | `24,448 B` | `24,576 B` |
| `vue-snapshot-domain` / `react-snapshot-domain` | `303 B` / `276 B` | `1,024 B` |
| `vue-use-spectrum-engine` | `38,151 B` | `40,960 B` |
| `react-use-spectrum-engine` | `38,872 B` | `40,960 B` |

---

<a id="quickstart"></a>

## Quickstart

### 1. Vue 3 (`@nmdevs/trace-kit-vue`)

```vue
<script setup lang="ts">
import { markRaw, shallowRef } from 'vue';
import { TraceSpectrumViewer } from '@nmdevs/trace-kit-vue';
import { createSpectrumDataPayload, commitPayloadRevision } from '@nmdevs/trace-kit-core';
import type { ViewportDomain } from '@nmdevs/trace-kit-renderers/controller';

const sampleCount = 100_000;
const payload = markRaw(
  createSpectrumDataPayload({
    capacity: sampleCount,
    xOrigin: 1520,
    xUnit: 'nm',
    yUnit: 'dBm',
  })
);

for (let i = 0; i < sampleCount; i++) {
  payload.x[i] = (i / (sampleCount - 1)) * 80;
  payload.y[i] = -60 + Math.sin(i * 0.05) * 20;
}
commitPayloadRevision(payload, sampleCount);

const spectrumData = shallowRef(payload);
const revision = shallowRef(payload.revision);
const domain = shallowRef<ViewportDomain>({
  xMin: 1520,
  xMax: 1600,
  yMin: -80,
  yMax: 0,
});

function pushNewSweep(nextPowers: Float32Array) {
  payload.y.set(nextPowers);
  commitPayloadRevision(payload, nextPowers.length);
  revision.value = payload.revision;
}
</script>

<template>
  <div style="width: 100%; height: 500px; position: relative; background: #0b0f19;">
    <TraceSpectrumViewer
      :data="spectrumData"
      :revision="revision"
      v-model:domain="domain"
      mode="auto"
      :interactive="true"
      :figure-style="{ backgroundColor: '#0b0f19', gridColor: '#1e293b' }"
    />
  </div>
</template>
```

### 2. React 18 / 19 (`@nmdevs/trace-kit-react`)

```tsx
import React, { useRef, useState } from 'react';
import { TraceSpectrumViewer, type SpectrumEngineHandle } from '@nmdevs/trace-kit-react';
import type { SpectrumDataPayload } from '@nmdevs/trace-kit-core';
import type { ViewportDomain } from '@nmdevs/trace-kit-renderers/controller';

export const SpectrumView: React.FC<{ data: SpectrumDataPayload }> = ({ data }) => {
  const viewerRef = useRef<SpectrumEngineHandle | null>(null);
  const [domain, setDomain] = useState<ViewportDomain>({
    xMin: 1520,
    xMax: 1580,
    yMin: -70,
    yMax: 10,
  });

  return (
    <TraceSpectrumViewer
      ref={viewerRef}
      data={data}
      domain={domain}
      onDomainChange={setDomain}
      mode="auto"
      interactive={true}
      style={{ width: '100%', height: '500px' }}
      figureStyle={{ backgroundColor: '#0b0f19', gridColor: '#1e293b' }}
    />
  );
};
```

> [!TIP]
> For **60 Hz zero-re-render streaming (Path A)**, mutate `data.y` in place, call `commitPayloadRevision(data, count)`, and invoke `viewerRef.current?.requestRender()` without calling React `setState`.

### 3. Analytical Measurement Markers (`@nmdevs/trace-kit-renderers/controller`)

```ts
import { createSpectrumDataPayload, commitPayloadRevision } from '@nmdevs/trace-kit-core';
import {
  createSpectrumEngineController,
  createMeasurementMarkerController,
} from '@nmdevs/trace-kit-renderers/controller';

const container = document.getElementById('chart-container') as HTMLDivElement;
const controller = createSpectrumEngineController({ container, mode: 'auto', autoResize: true });
const markers = createMeasurementMarkerController({
  controller,
  placementTrigger: 'mod-click',
  keyboardTarget: container,
});

const payload = createSpectrumDataPayload({ capacity: 200_000, xOrigin: 1550, xUnit: 'nm', yUnit: 'dBm' });
// Populate payload.x / payload.y ...
commitPayloadRevision(payload, 200_000);
controller.setData(payload);
controller.render();

const peaks = markers.detectPeaks({ polarity: 'valley', minProminence: 6 });
if (peaks.count > 0) {
  const m1 = markers.addMarker({ id: 'm1', x: peaks.refinedX[0]!, kind: 'valley' });
  const fwhm = markers.extractFwhm(m1.anchor.id);
  const qFactor = markers.extractQFactor(m1.anchor.id);
  console.log({ fwhmNm: fwhm.fwhm, q: qFactor.qFactor, fwhmHz: qFactor.fwhmHz });
}
```

### 4. Wafer Die Map & 2D Spectral Heatmap (`/wafer` & `/heatmap`)

```ts
import {
  allocateMatrixBuffer,
  createMatrixDataPayload,
  commitMatrixRevision,
} from '@nmdevs/trace-kit-core';
import { createHeatmapController } from '@nmdevs/trace-kit-renderers/heatmap';

const host = document.getElementById('heatmap-host') as HTMLDivElement;
const rows = 256;
const cols = 512;
const values = allocateMatrixBuffer(rows * cols);
const matrix = createMatrixDataPayload({
  rows,
  cols,
  values,
  xAxis: { kind: 0, start: 1545, step: 10 / (cols - 1), unit: 'nm' },
  yAxis: { kind: 0, start: 0, step: 5 / (rows - 1), unit: 'V' },
  zUnit: 'dBm',
});
// Populate values[r * cols + c] ...
commitMatrixRevision(matrix);

const heatmap = createHeatmapController({
  container: host,
  mode: 'auto',               // Canvas2D (< 49k cells) <-> WebGL2 R32F/RG8 (>= 65k cells)
  texturePrecision: 'auto',   // R32F primary with automatic 4-state RG8 fallback
  interpolation: 'bilinear',  // 4-tap NaN-safe shader bilinear
  colorScale: { preset: 'viridis', mode: 'linear' },
  onSliceSelect: ({ row, col, value }) => {
    console.log({ row, col, value });
  },
});

heatmap.setPayload(matrix);
```

---

<a id="accessibility--keyboard-navigation"></a>

## Accessibility & Keyboard Navigation

`@nmdevs/trace-kit-vue`, `@nmdevs/trace-kit-react`, `@nmdevs/trace-kit-renderers/wafer`, and `@nmdevs/trace-kit-renderers/heatmap` ship with zero-CSS-dependency **WCAG 2.1 AA / EN 301 549** support enabled by default:

- **Spectrum Viewers**: Outer `[data-trace-kit-viewer]` exposes `role="region"`, `aria-roledescription="interactive spectrum chart"`, and WCAG 2.4.3-gated `tabindex="0"`; canvas surfaces carry `aria-hidden="true"`. `projectA11yTable` projects the visible `f64` window into an `sr-only` `<table>` preserving narrow optical notches (`4.0 pm` over $120\text{k}$ samples), paired with a debounced `aria-live="polite"` announcer frozen during 60 Hz sweeps.
- **Wafer & Heatmap Controllers**: Focus-scoped keyboard grid navigation (`Arrow*`, `Home`, `Enter`/`Space`, `+`/`-`/`0`, `Escape`) with polite `aria-live` cell/die readouts.

| Key (Spectrum Focus) | Action |
|---|---|
| `ArrowLeft` / `ArrowRight` / `ArrowUp` / `ArrowDown` | Pan by `±10%` (`Shift` for `±2%` fine pan) |
| `+` / `=` and `-` / `_` | Zoom in (`0.8x`) / zoom out (`1.25x`) centered |
| `Home` / `0` | Reset viewport to `homeDomain` |
| `[` / `]` and `Delete` | Step active measurement marker across peaks/notches; delete marker |
| `Escape` | Cancel active drag, box-zoom, or brush gesture |

---

<a id="verification--quality-gates"></a>

## Verification & Quality Gates

- **0-GC Hot-Path Gates**: Node.js `--expose-gc` + `PerformanceObserver({ entryTypes: ['gc'] })` test suites proving **0 GC events** across decimation, viewport transforms, analytical metrology, colormap LUTs, wafer analytics, and 2D matrix kernels.
- **ESLint Hot-Path AST Rules**: Custom flat-config AST rules banning loop allocations, closures, `for...of`, and transcendental `Math.*` calls inside loops across core hot paths, `webgl2-wafer-frame.ts`, and `webgl2-heatmap-frame.ts`.
- **Browser Visual & Recovery Probes**: Headless Chromium Playwright tests validating Canvas2D vs. WebGL2 structural parity, `256x1 RGBA8` LUT pixel fidelity (`±4` RGB), `R32F` & `RG8` parity, 4-tap NaN-safe bilinear interpolation, `texSubImage2D` partial-row updates, and real `WEBGL_lose_context` -> `restoreContext()` zero-mismatch recovery.
- **Package Export, Bundle, Coverage & Template Gates**: `pnpm run verify:exports` (`publint`, `attw --profile node16`, `tsc` under `node16` + `bundler`, ESM/CJS/SSR across **13 entrypoints / 26 loads**), `pnpm run verify:treeshaking` (**13 consumer slices, 0 warnings**), `pnpm run test:coverage` (per-glob V8 coverage gate `>= 90%` on `@nmdevs/trace-kit-core` `decimation`, `analysis`, and `viewport`), and `pnpm run verify:templates` (offline anti-rot verification of all 3 zero-COOP/COEP StackBlitz starter templates).

---

## Roadmap

All **16** roadmap milestones (`Steps 1 through 16`, 28 total SDD changes including fractional milestones) are implemented, verified, and archived against [`openspec/roadmap.yaml`](openspec/roadmap.yaml):

- **Post-v1.x Backlog**: `webgpu-compute-decimation` (GPU compute-shader decimation behind the existing `DecimationPort` contract).

---

## Development

Requires Node.js `>= 24` and pnpm `>= 9`.

```bash
pnpm install

# Build, typecheck, lint, and test the full workspace
pnpm run build
pnpm run typecheck
pnpm run lint
pnpm exec turbo run test --concurrency=2

# Run per-glob V8 coverage, packaging, tree-shaking, template, and Chromium visual gates
pnpm run test:coverage
pnpm run verify:exports
pnpm run verify:treeshaking
pnpm run verify:templates
pnpm --filter @nmdevs/trace-kit-renderers run test:visual

# Launch interactive applications locally
pnpm --filter @nmdevs/trace-kit-playground dev      # Vanilla Workbench (12 views, incl. /stress-test-lab)
pnpm --filter @nmdevs/trace-kit-vue-sandbox dev     # Vue 3 OSA-1550 Sandbox
pnpm --filter @nmdevs/trace-kit-react-sandbox dev   # React 19 OSA-1550 Sandbox
pnpm --filter @nmdevs/trace-kit-docs dev            # VitePress 2 Documentation Portal
```

---

## License

Distributed under the **Mozilla Public License 2.0 (`MPL-2.0`)** — OSI-approved weak file-level copyleft with explicit patent grant/retaliation and trademark protection.

- **Commercial & Proprietary Integration**: You may combine TraceKit with closed-source applications and SaaS products under your own license terms.
- **Give-Back Obligation**: Modifications made directly to TraceKit source files must be shared under `MPL-2.0`.
- **Full License & Attribution**: See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).
- **Prior Releases**: Versions up to and including `v1.1.0` remain irrevocably available under the MIT License; `MPL-2.0` governs all subsequent commits and releases.
