[Español](./README.es.md)

# TraceKit

**High-throughput, headless scientific telemetry, optical metrology, and wafer-map visualization engine.**  
Engineered for mission-critical hardware characterization, dense multi-trace sweeps, real-time 60 Hz laboratory streaming, and semiconductor wafer yield analytics.

[![CI](https://github.com/nelomr/trace-kit/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/nelomr/trace-kit/actions/workflows/ci.yml)
[![GitHub Pages](https://github.com/nelomr/trace-kit/actions/workflows/pages.yml/badge.svg)](https://github.com/nelomr/trace-kit/actions/workflows/pages.yml)
[![Release](https://img.shields.io/badge/Release-v1.0.0-0f172a.svg?style=flat-square)](https://github.com/nelomr/trace-kit/releases)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178c6.svg?style=flat-square)](tsconfig.base.json)
[![Side Effects](https://img.shields.io/badge/sideEffects-false-15803d.svg?style=flat-square)](scripts/verify-treeshaking.mjs)
[![License: MIT](https://img.shields.io/badge/License-MIT-334155.svg?style=flat-square)](LICENSE)

---

## Live Interactive Workbenches

Explore the production rendering pipeline, optical metrology suite, wafer spatial engine, and WCAG 2.1 AA accessibility layer across all three deployed GitHub Pages applications:

| Workbench | Stack | Highlights |
|---|---|---|
| **[React 19 Optical Spectrum Analyzer (`OSA-1550`)](https://nelomr.github.io/trace-kit/react/)** | `@trace-kit/react` + React 19 | $\pi$-phase-shifted FBG `4.0 pm` notch at `1550.000100 nm`, ITU-T G.694.1 100 GHz C-band DWDM grid, 60 Hz Path A streaming, `dBm <-> mW (Log10)` toggle, Split Compare with Dual Echo Guard, and live Accessibility & Keyboard Inspector |
| **[Vue 3 Optical Spectrum Analyzer (`OSA-1550`)](https://nelomr.github.io/trace-kit/vue/)** | `@trace-kit/vue` + Vue 3 | 1:1 optical physics parity, Canvas2D $\leftrightarrow$ WebGL2 atomic swap telemetry, optional off-main-thread Web Worker decimation, `WEBGL_lose_context` recovery, and lossless SVG / CSV / NumPy `.npy` export |
| **[Vanilla Laboratory Workbench (10 Views)](https://nelomr.github.io/trace-kit/)** | `@trace-kit/core` + `@trace-kit/renderers` | Zero-framework benchmark suite: LTTB vs. Min-Max decimation, dual-engine parity, streaming buffers, viewport gestures, multi-chart crosshair & range sync, analytical measurement markers (FWHM / $Q$ / FSR), and 50k-die semiconductor wafer mapping |

---

## Why TraceKit

Traditional web charting libraries wrap datasets in nested JS objects, bind plot state to framework reactive proxies, and compute cursors against screen-decimated coordinates. At $10^5$–$10^6$ samples or 60 Hz hardware sweep rates, that produces GC pauses, main-thread jank, and measurement drift across zoom levels.

TraceKit separates numerical signal processing from graphics execution and framework bindings:

- **Zero-Allocation Hot Paths (0-GC Verified):** Core decimation (`lttb`, `minMaxEnvelope`), viewport transforms, analytical metrology, color-scale LUT sampling, and wafer spatial kernels write into caller-owned typed buffers and pass automated `--expose-gc` `PerformanceObserver` gates with **0 GC cycles** in steady state.
- **Authoritative Pre-Decimation Precision:** Spectral markers, peak/valley prominence, and optical FWHM / $Q$-factor / FSR extraction evaluate directly against the full-resolution `binary64` (`xOrigin + x[i]`) payload—never screen-space points—ensuring bit-identical measurements regardless of zoom level or active renderer.
- **Hysteresis-Stabilized Dual-Engine Rendering:** `SpectrumEngineController` transitions atomically between `Canvas2DRenderer` (1 canvas) and dual-VBO `WebGL2FigureRenderer` (3-canvas stack) across an asymmetric hysteresis band ($64\text{k} \leftrightarrow 80\text{k}$ samples), with deterministic Canvas2D fallback and in-place `WEBGL_lose_context` GPU rehydration.
- **Shared GPU Color-Scale & Instanced Wafer Engine:** `@trace-kit/renderers/wafer` renders 50k–100k+ semiconductor dies in a single `drawArraysInstanced` call through a shared `256x1 RGBA8` WebGL2 LUT pipeline with `floatBitsToUint` NaN-safe sampling, anti-moiré sub-4px border fading, and $O(1)$ spatial hit-testing.
- **Zero-Overhead Framework Adapters:** `@trace-kit/vue` (`shallowRef` / `markRaw`) and `@trace-kit/react` (`useRef` unmanaged canvas + `useSyncExternalStore`) sustain **0 framework re-renders** during 60 Hz Path A sweeps and ship built-in WCAG 2.1 AA / EN 301 549 screen-reader tables and keyboard navigation.
- **Strict Packaging & Tree-Shaking Budgets:** Every published entrypoint (`4` packages, `12` subpaths) is verified with `publint`, `@arethetypeswrong/core` (`node16`), ESM/CJS/SSR smoke tests, and `12` hard gzipped bundle ceilings in CI.

---

## Architecture

```text
trace-kit/
├── packages/
│   ├── core/           # Isomorphic ES2022 (0 DOM deps): branded SoA buffers, LTTB & Min-Max
│   │                   # decimation, WorkerDecimationPort, multi-axis linear/log10 viewport,
│   │                   # raw CSV & NumPy .npy export, WCAG tabular projection, analytical
│   │                   # metrology (interpolation, markers, delta, O(N) peaks, FWHM/Q/FSR),
│   │                   # scientific ColorScale LUTs, and SEMI wafer model & analytics.
│   ├── renderers/      # Headless engines & controllers across 7 isolated subpaths:
│   │                   #   .            Canvas2DRenderer & FigureRenderer contract
│   │                   #   /webgl2      Dual-VBO WebGL2FigureRenderer & context rehydration
│   │                   #   /controller  SpectrumEngineController, ViewportInteraction,
│   │                   #                CrosshairSyncBus, RangeSelection, MeasurementMarkers
│   │                   #   /wafer       Canvas2DWaferRenderer, instanced WebGL2WaferRenderer,
│   │                   #                and accessible WaferMapController
│   │                   #   /svg         Standalone lossless SVG vector exporter
│   │                   #   /font        Zero-dependency embedded metric font
│   │                   #   /fixtures    Deterministic optical & stress scenarios
│   ├── vue/            # Vue 3 adapter: TraceSpectrumViewer, useSpectrumEngine, snapshotDomain
│   └── react/          # React 18/19 adapter: TraceSpectrumViewer, useSpectrumEngine, snapshotDomain
├── apps/
│   ├── playground/     # Vanilla TypeScript workbench (10 interactive views)
│   ├── vue-sandbox/    # OSA-1550 Optical Spectrum Analyzer (Vue 3)
│   └── react-sandbox/  # OSA-1550 Optical Spectrum Analyzer + A11y Inspector (React 19)
└── scripts/            # Automated package export & tree-shaking verification gates
```

### Decoupled Pipeline

```mermaid
flowchart TD
    subgraph Core ["@trace-kit/core (Isomorphic ES2022, 0 DOM)"]
        Raw["Raw Sweeps / Wafer Arrays"] -->|"Transferable / SharedArrayBuffer"| Worker["WorkerDecimationPort"]
        Worker --> Payload["SpectrumDataPayload / TraceCollection"]
        Payload --> Analysis["Interpolation · Delta · O(N) Peaks · FWHM / Q / FSR"]
        WaferRaw["SEMI Geometry + SoA Dies"] --> WaferCore["WaferMapPayload · ColorScale LUTs · 0-GC Analytics"]
    end

    subgraph Renderers ["@trace-kit/renderers (Isolated Subpaths)"]
        Payload --> EngineCtrl["SpectrumEngineController"]
        EngineCtrl -->|"Hysteresis (< 64k)"| Canvas2D["Canvas2DRenderer"]
        EngineCtrl -->|"Hysteresis (> 80k)"| WebGL2["WebGL2FigureRenderer"]
        EngineCtrl <--> Overlays["Compositor Overlays: Crosshair · Range Brush · Measurement Markers"]
        WaferCore --> WaferCtrl["WaferMapController (Canvas2D / Instanced WebGL2 + 256x1 LUT)"]
    end

    subgraph Adapters ["Framework & Host Layer"]
        Canvas2D --> Surface["Display Surface (aria-hidden='true')"]
        WebGL2 --> Surface
        Vue["@trace-kit/vue"] -.->|"shallowRef / markRaw + <A11yRegion>"| EngineCtrl
        React["@trace-kit/react"] -.->|"useRef / useSyncExternalStore + <A11yHost>"| EngineCtrl
    end
```

---

## Packages & Measured Bundle Budgets

All packages are side-effect-free (`"sideEffects": false`), dual ESM/CJS with strict `.d.ts` / `.d.cts` declarations, and audited file-by-file.

| Package | Target | Entrypoints | Core Capabilities |
|---|---|---|---|
| `@trace-kit/core` | ES2022 (Browser + Node, 0 DOM) | `.`, `/worker`, `/node` | Typed buffers, LTTB/Min-Max, Worker transport, multi-axis math, CSV/`.npy`, a11y projection, analytical markers & optical metrology, `ColorScale*` LUTs, wafer model & analytics |
| `@trace-kit/renderers` | Browser Canvas2D / WebGL2 (+ isomorphic `/svg`, `/font`) | `.`, `/webgl2`, `/controller`, `/wafer`, `/svg`, `/font`, `/fixtures` | Dual-engine spectrum & wafer renderers, interaction/crosshair/brush/marker controllers, lossless SVG export, embedded metric font |
| `@trace-kit/vue` | `vue: ^3.4.0` | `.` | `TraceSpectrumViewer`, `useSpectrumEngine`, `snapshotDomain` |
| `@trace-kit/react` | `react: ^18.2.0 \|\| ^19.0.0` | `.` | `TraceSpectrumViewer`, `useSpectrumEngine`, `snapshotDomain` |

```bash
pnpm add @trace-kit/core @trace-kit/renderers

# Optional framework adapters
pnpm add @trace-kit/vue
pnpm add @trace-kit/react
```

### Verified Tree-Shaking Slices (`pnpm run verify:treeshaking`)

Every CI run bundles 12 real consumer slices with `esbuild`, asserting **0 warnings**, dead-code elimination of unused subsystems, and strict gzipped ceilings:

| Consumer Slice | Measured Gzip | CI Ceiling |
|---|---:|---:|
| `core-min-max` | `622 B` | `1,536 B` |
| `core-lttb` | `1,204 B` | `2,560 B` |
| `core-worker` | `2,916 B` | `6,144 B` |
| `renderers-svg` | `7,032 B` | `12,288 B` |
| `renderers-canvas2d` | `7,440 B` | `12,288 B` |
| `renderers-webgl2` | `11,632 B` | `18,432 B` |
| `renderers-wafer` | `16,608 B` | `24,576 B` |
| `renderers-controller` | `18,389 B` | `26,624 B` |
| `vue-snapshot-domain` / `react-snapshot-domain` | `303 B` / `276 B` | `1,024 B` |
| `vue-use-spectrum-engine` | `38,147 B` | `40,960 B` |
| `react-use-spectrum-engine` | `38,876 B` | `40,960 B` |

---

## Quickstart

### 1. Vue 3 (`@trace-kit/vue`)

```vue
<script setup lang="ts">
import { markRaw, shallowRef } from 'vue';
import { TraceSpectrumViewer } from '@trace-kit/vue';
import { createSpectrumDataPayload, commitPayloadRevision } from '@trace-kit/core';
import type { ViewportDomain } from '@trace-kit/renderers/controller';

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

// In-place 60 Hz sweep update with zero garbage collection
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
    >
      <template #overlay="{ domain: activeDomain, activeKind, contextLost }">
        <div style="position: absolute; top: 12px; right: 12px; font-family: monospace; color: #38bdf8;">
          {{ activeKind.toUpperCase() }} | {{ activeDomain.xMin.toFixed(2) }}–{{ activeDomain.xMax.toFixed(2) }} nm
          <span v-if="contextLost" style="color: #ef4444; font-weight: bold;">[GL CONTEXT LOST]</span>
        </div>
      </template>
    </TraceSpectrumViewer>
  </div>
</template>
```

### 2. React 18 / 19 (`@trace-kit/react`)

```tsx
import React, { useRef, useState } from 'react';
import { TraceSpectrumViewer, type SpectrumEngineHandle } from '@trace-kit/react';
import type { SpectrumDataPayload } from '@trace-kit/core';
import type { ViewportDomain } from '@trace-kit/renderers/controller';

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
      renderOverlay={({ activeKind, domain: activeDomain, contextLost }) => (
        <div style={{ position: 'absolute', top: 12, right: 12, fontFamily: 'monospace', color: '#38bdf8' }}>
          {activeKind.toUpperCase()} | {activeDomain.xMin.toFixed(2)}–{activeDomain.xMax.toFixed(2)} nm
          {contextLost ? ' [GL CONTEXT LOST]' : null}
        </div>
      )}
    />
  );
};
```

> [!TIP]
> For **60 Hz zero-re-render streaming (Path A)**, mutate `data.y` in place, call `commitPayloadRevision(data, count)`, and call `viewerRef.current?.requestRender()` without invoking React `setState`.

### 3. Vanilla Controller + Analytical Measurement Markers

```ts
import { createSpectrumDataPayload, commitPayloadRevision } from '@trace-kit/core';
import {
  createSpectrumEngineController,
  createViewportInteractionController,
  createMeasurementMarkerController,
} from '@trace-kit/renderers/controller';

const container = document.getElementById('chart-container') as HTMLDivElement;

const controller = createSpectrumEngineController({
  container,
  mode: 'auto',
  autoResize: true,
});

const interaction = createViewportInteractionController({
  controller,
  enabled: true,
  dragMode: 'pan',
});

const markers = createMeasurementMarkerController({
  controller,
  placementTrigger: 'mod-click', // Ctrl/Meta+Click to drop pins
  keyboardTarget: container,     // '[' / ']' peak stepping, Delete to remove
});

const payload = createSpectrumDataPayload({
  capacity: 200_000,
  xOrigin: 1550,
  xUnit: 'nm',
  yUnit: 'dBm',
});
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

### 4. Semiconductor Wafer Die Map (`@trace-kit/renderers/wafer`)

```ts
import {
  createWaferGeometry,
  generateWaferGridPayload,
  commitWaferMapRevision,
} from '@trace-kit/core';
import { createWaferMapController } from '@trace-kit/renderers/wafer';

const host = document.getElementById('wafer-host') as HTMLDivElement;

const geometry = createWaferGeometry({
  diameterMm: 300,
  dieWidthMm: 4,
  dieHeightMm: 4,
  scribeXMm: 0.1,
  scribeYMm: 0.1,
  edgeExclusionMm: 3,
  fiducial: 'notch',
  orientation: 'bottom',
});

const wafer = generateWaferGridPayload(geometry, { valueOrigin: 1550 });
// Populate wafer.values[i], wafer.bins[i], wafer.status[i] ...
commitWaferMapRevision(wafer);

const waferMap = createWaferMapController({
  container: host,
  mode: 'auto', // Canvas2D (< 3k dies) <-> Instanced WebGL2 (>= 4k dies)
  colorScale: { preset: 'viridis', mode: 'linear' },
  onDieSelect: ({ primaryDie }) => {
    if (primaryDie) {
      console.log(`Selected die (${primaryDie.row}, ${primaryDie.col}): ${primaryDie.value}`);
    }
  },
});

waferMap.setPayload(wafer);
```

---

## Accessibility & Keyboard Navigation

Both `@trace-kit/vue`, `@trace-kit/react`, and `@trace-kit/renderers/wafer` ship with zero-CSS-dependency **WCAG 2.1 AA / EN 301 549** support enabled by default:

- **Spectrum Viewers**: Outer `[data-trace-kit-viewer]` exposes `role="region"`, `aria-roledescription="interactive spectrum chart"`, and WCAG 2.4.3-gated `tabindex="0"`; canvas surfaces carry `aria-hidden="true"`. `@trace-kit/core`'s `projectA11yTable` projects the visible `f64` window into a semantic `sr-only` `<table>` preserving narrow optical notches (`4.0 pm` over $120\text{k}$ samples), paired with a debounced `aria-live="polite"` status region frozen during 60 Hz sweeps.
- **Wafer Die Map**: `[data-trace-kit-wafer-host="true"]` exposes `role="application"`, hole-skipping arrow-key grid traversal (`ArrowUp`/`Down`/`Left`/`Right`, `Home`, `Enter`/`Space`, `+`/`-`/`0`, `Escape`), and a visually hidden `[data-trace-kit-wafer-live="true"]` polite status announcer.

| Key (Spectrum Focus) | Action |
|---|---|
| `ArrowLeft` / `ArrowRight` / `ArrowUp` / `ArrowDown` | Pan by `±10%` (`Shift` for `±2%` fine pan) |
| `+` / `=` and `-` / `_` | Zoom in (`0.8x`) / zoom out (`1.25x`) centered |
| `Home` / `0` | Reset viewport to `homeDomain` |
| `[` / `]` and `Delete` | Step active measurement marker across peaks/notches; delete marker |
| `Escape` | Cancel active drag, box-zoom, or brush gesture |

---

## Verification & Quality Gates

TraceKit enforces executable CI verification rather than unverified claims:

- **0-GC Hot-Path Allocation Gates**: Node.js `--expose-gc` + `PerformanceObserver({ entryTypes: ['gc'] })` test suites proving **0 GC events** across core decimation, viewport transforms, analytical metrology, colormap LUTs, and wafer analytics (each paired with a live allocating control).
- **ESLint Hot-Path AST Enforcement**: Custom flat-config AST rules forbidding loop allocations, closures, `for...of`, and transcendental `Math.*` calls inside loops across core hot paths and `webgl2-wafer-frame.ts`.
- **Browser Visual & WebGL2 Recovery Probes**: Headless Chromium Playwright tests validating Canvas2D vs. WebGL2 structural parity, `256x1 RGBA8` LUT pixel fidelity (`±4` LSB), `< 4 px` anti-moiré preservation, Canvas2D fallback, and real `WEBGL_lose_context` -> `restoreContext()` zero-mismatch recovery.
- **Package Contract & Bundle Gates**: `pnpm run verify:exports` (`publint`, `attw --profile node16`, `tsc` under `node16` + `bundler`, ESM/CJS/zero-DOM SSR across 12 entrypoints) and `pnpm run verify:treeshaking` (12 consumer slices, 0 warnings).

---

## Roadmap (`v1.x`)

Steps 1 through **14** form the **v1.0.0** baseline documented in [`openspec/roadmap.yaml`](openspec/roadmap.yaml). Upcoming milestones build directly on top of the shipped `v1.0.0` primitives:

- **Step 14.5 (`spectral-heatmap-engine`)**: 2D spectral waterfall & parametric sweep matrix engine (`MatrixDataPayload`, WebGL2 `R32F` + `RG8` fallback textures reusing Step 14's `color-scale-gl` LUT shader pipeline, $O(1)$ hit-testing, and live 1D cross-section slicing).
- **Step 15 (`docs-portal`)**: Interactive VitePress documentation portal.
- **Step 16 (`benchmark-ci-and-deployment`)**: Automated continuous benchmark regression tracking and dashboard.

---

## Development

TraceKit is a `pnpm` + `Turborepo` monorepo requiring Node.js `>= 24` and pnpm `>= 9`.

```bash
pnpm install

# Build, typecheck, lint, and test the full workspace
pnpm run build
pnpm run typecheck
pnpm run lint
pnpm exec turbo run test --concurrency=1

# Run packaging, tree-shaking, and real Chromium visual probes
pnpm run verify:exports
pnpm run verify:treeshaking
pnpm --filter @trace-kit/renderers run test:visual

# Launch interactive applications locally
pnpm --filter @trace-kit/playground dev      # Vanilla Workbench (10 views)
pnpm --filter @trace-kit/vue-sandbox dev     # Vue 3 OSA-1550 Sandbox
pnpm --filter @trace-kit/react-sandbox dev   # React 19 OSA-1550 Sandbox
```

---

## License

Distributed under the **MIT License**. See [LICENSE](LICENSE) for details.
