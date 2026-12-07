<div align="right">

[English](./README.md)

</div>

<div align="center">

# TraceKit

### Motor Headless de Telemetría Científica, Metrología Óptica y GPU Espacial

Monorepo modular de cero asignaciones construido con **TypeScript (Strict)**, **WebGL2**, **Canvas2D**, **Vue 3**, **React 19**, **Vite**, **Vitest 5**, **pnpm** y **Turborepo**.

[![Release](https://img.shields.io/badge/Release-v1.1.0-0f172a?style=for-the-badge)](https://github.com/nelomr/trace-kit/releases)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](./tsconfig.base.json)
[![WebGL2](https://img.shields.io/badge/WebGL2-Instanced_%26_R32F-990000?style=for-the-badge&logo=webgl&logoColor=white)](#arquitectura)
[![Vue 3](https://img.shields.io/badge/Vue.js-3.x-4FC08D?style=for-the-badge&logo=vue.js&logoColor=white)](./packages/vue)
[![React 19](https://img.shields.io/badge/React-18_%2F_19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](./packages/react)
[![Vitest 5](https://img.shields.io/badge/Vitest-5.x-6E9F18?style=for-the-badge&logo=vitest&logoColor=white)](./vitest.config.ts)
[![pnpm](https://img.shields.io/badge/pnpm-9.x-F69220?style=for-the-badge&logo=pnpm&logoColor=white)](https://pnpm.io/)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D24-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Side Effects](https://img.shields.io/badge/sideEffects-false-15803D?style=for-the-badge)](./scripts/verify-treeshaking.mjs)
[![Licencia: MPL-2.0](https://img.shields.io/badge/License-MPL_2.0-334155?style=for-the-badge)](./LICENSE)
[![CI](https://github.com/nelomr/trace-kit/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/nelomr/trace-kit/actions/workflows/ci.yml)
[![GitHub Pages](https://github.com/nelomr/trace-kit/actions/workflows/pages.yml/badge.svg)](https://github.com/nelomr/trace-kit/actions/workflows/pages.yml)

<br/>

[**Portal de Documentación**](https://nelomr.github.io/trace-kit/docs/) •
[**OSA React 19 en vivo**](https://nelomr.github.io/trace-kit/react/) •
[**OSA Vue 3 en vivo**](https://nelomr.github.io/trace-kit/vue/) •
[**Lab Vanilla (12 vistas)**](https://nelomr.github.io/trace-kit/) •
[**Stress-Test Lab**](https://nelomr.github.io/trace-kit/#/stress-test-lab) •
[**Puntos clave**](#puntos-clave) •
[**Paquetes y presupuestos**](#paquetes-y-presupuestos-de-bundle) •
[**Arquitectura**](#arquitectura) •
[**Inicio rápido**](#inicio-rápido) •
[**Accesibilidad**](#accesibilidad-y-navegación-por-teclado) •
[**Verificación**](#verificación-y-gates-de-calidad)

---

</div>

> [!TIP]
> **Plataforma gráfica científica desacoplada**: TraceKit separa los kernels numéricos ES2022 puros (`@nmdevs/trace-kit-core`), los motores headless Canvas2D/WebGL2 (`@nmdevs/trace-kit-renderers` en 8 subpaths aislados) y los adaptadores reactivos sin sobrecoste (`@nmdevs/trace-kit-vue`, `@nmdevs/trace-kit-react`). Mantiene barridos a **60 Hz** sobre $10^5$–$10^6$ muestras, **0 ciclos de GC** en rutas calientes y **0 re-renders** del framework.

<a id="puntos-clave"></a>

## Puntos clave

<table>
  <tr>
    <td width="33%" valign="top">
      <h4>Rutas calientes verificadas 0-GC</h4>
      <p>La decimación (<code>lttb</code>, <code>minMaxEnvelope</code>), matemática de viewport, metrología óptica, muestreo LUT, analítica de obleas y kernels matriciales 2D escriben en buffers tipados del invocador y pasan gates <code>--expose-gc</code> con <b>0 eventos GC</b>.</p>
    </td>
    <td width="33%" valign="top">
      <h4>Metrología óptica pre-decimación</h4>
      <p>Interpolación submuestra binary64, refinamiento Lagrange de 3 puntos, prominencia streaming $O(N)$ en picos/valles, cursores delta conscientes de dB y FWHM / factor $Q$ / finesse / FSR exactos evaluados sobre el payload completo.</p>
    </td>
    <td width="33%" valign="top">
      <h4>Pipeline espectral dual-engine</h4>
      <p><code>SpectrumEngineController</code> conmuta atómicamente entre <code>Canvas2DRenderer</code> y <code>WebGL2FigureRenderer</code> dual-VBO con banda de histéresis $64\text{k} \leftrightarrow 80\text{k}$, fallback determinista y rehidratación in-place ante <code>WEBGL_lose_context</code>.</p>
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <h4>Obleas instanciadas y Heatmap 2D GPU</h4>
      <p>Shaders LUT WebGL2 compartidos <code>256×1 RGBA8</code> (seguros frente a <code>NaN</code> vía <code>floatBitsToUint</code>) impulsan tanto mapas de oblea de 50k–100k+ dies en 1 draw call (<code>/wafer</code>) como mapas de calor 2D <code>R32F</code> / <code>RG8</code> con streaming <code>texSubImage2D</code> (<code>/heatmap</code>).</p>
    </td>
    <td width="33%" valign="top">
      <h4>Vue 3 y React 18/19 sin sobrecoste</h4>
      <p><code>shallowRef</code>/<code>markRaw</code> en Vue y <code>useRef</code> + <code>useSyncExternalStore</code> en React sostienen <b>0 re-renders</b> a 60 Hz, sincronización controlada con Dual Echo Guard, SSR isomórfico y accesibilidad WCAG 2.1 AA / EN 301 549.</p>
    </td>
    <td width="33%" valign="top">
      <h4>Empaquetado y presupuestos estrictos</h4>
      <p><b>4 paquetes, 13 entrypoints</b> validados con <code>publint</code>, <code>attw (node16)</code>, pruebas smoke ESM/CJS/SSR y <b>13 techos gzip de tree-shaking</b> con <code>esbuild</code> y cero warnings en CI.</p>
    </td>
  </tr>
</table>

---

## Entornos interactivos en vivo

| Entorno | Stack | Capacidades destacadas |
|---|---|---|
| **[Portal de Documentación](https://nelomr.github.io/trace-kit/docs/)** | VitePress 2 + Vue 3 + islas React 19 | Manual técnico completo en 7 secciones, referencia API de 13 entrypoints, selector sincronizado `Vue 3 / React 19 / Vanilla TS` y demos interactivos WebGL2/Canvas2D |
| **[Analizador de Espectro Óptico en React 19 (`OSA-1550`)](https://nelomr.github.io/trace-kit/react/)** | `@nmdevs/trace-kit-react` + React 19 | Notch $\pi$-FBG de `4.0 pm` en `1550.000100 nm`, rejilla DWDM banda C ITU-T G.694.1 a 100 GHz, streaming Path A a 60 Hz, `dBm <-> mW (Log10)`, Split Compare con Dual Echo Guard e Inspector de Accesibilidad y Teclado |
| **[Analizador de Espectro Óptico en Vue 3 (`OSA-1550`)](https://nelomr.github.io/trace-kit/vue/)** | `@nmdevs/trace-kit-vue` + Vue 3 | Paridad física óptica 1:1, telemetría de intercambio atómico Canvas2D $\leftrightarrow$ WebGL2, decimación opcional en Web Worker, recuperación `WEBGL_lose_context` y exportación sin pérdida a SVG / CSV / NumPy `.npy` |
| **[Banco de Laboratorio Vanilla (12 vistas)](https://nelomr.github.io/trace-kit/)** | `@nmdevs/trace-kit-core` + `@nmdevs/trace-kit-renderers` | Suite sin frameworks: LTTB vs. Min-Max, paridad dual-engine, exportación SVG/CSV/`.npy`, buffers de streaming, gestos de viewport, sincronización multi-gráfica, marcadores analíticos (FWHM / $Q$ / FSR), obleas de 50k dies, espectrogramas 2D y **[Stress-Test Lab (`#/stress-test-lab`)](https://nelomr.github.io/trace-kit/#/stress-test-lab)** (hasta `1,000,000` muestras, anillo de telemetría 0-GC y TTFP en segundo rAF) |

### Plantillas iniciales de StackBlitz (sin cabeceras COOP/COEP)

Las tres plantillas iniciales son proyectos autocontenidos Vite + TypeScript bajo licencia `MPL-2.0` que requieren **cero** cabeceras `Cross-Origin-Opener-Policy` o `Cross-Origin-Embedder-Policy` y se verifican offline en CI mediante `pnpm run verify:templates`:

| Plantilla inicial | Stack | Directorio fuente | Abrir en StackBlitz |
|---|---|---|---|
| **Vanilla TypeScript** | `@nmdevs/trace-kit-core` + `@nmdevs/trace-kit-renderers/controller` | [`examples/stackblitz/vanilla/`](./examples/stackblitz/vanilla/) | [Abrir plantilla Vanilla](https://stackblitz.com/github/nelomr/trace-kit/tree/main/examples/stackblitz/vanilla) |
| **Vue 3** | `@nmdevs/trace-kit-vue` + `markRaw` / `shallowRef` | [`examples/stackblitz/vue/`](./examples/stackblitz/vue/) | [Abrir plantilla Vue 3](https://stackblitz.com/github/nelomr/trace-kit/tree/main/examples/stackblitz/vue) |
| **React 19** | `@nmdevs/trace-kit-react` + aislamiento `useRef` | [`examples/stackblitz/react/`](./examples/stackblitz/react/) | [Abrir plantilla React 19](https://stackblitz.com/github/nelomr/trace-kit/tree/main/examples/stackblitz/react) |

---

<a id="arquitectura"></a>

## Arquitectura

```text
trace-kit/
├── packages/
│   ├── core/           # ES2022 isomórfico (0 deps DOM): buffers SoA tipados (X/Y/Index/Matrix),
│   │                   # decimación LTTB y Min-Max, WorkerDecimationPort, viewport multi-eje,
│   │                   # exportación CSV y NumPy .npy, proyección tabular WCAG, metrología
│   │                   # analítica (interpolación, marcadores, delta, picos O(N), FWHM/Q/FSR),
│   │                   # LUTs ColorScale, modelo/analítica SEMI de obleas y MatrixDataPayload 2D.
│   ├── renderers/      # Motores y controladores headless en 8 subpaths aislados:
│   │                   #   .            Canvas2DRenderer y contrato FigureRenderer
│   │                   #   /webgl2      WebGL2FigureRenderer dual-VBO y rehidratación
│   │                   #   /controller  SpectrumEngineController, ViewportInteraction,
│   │                   #                CrosshairSyncBus, RangeSelection, MeasurementMarkers
│   │                   #   /wafer       Canvas2DWaferRenderer, WebGL2WaferRenderer instanciado
│   │                   #                y WaferMapController accesible
│   │                   #   /heatmap     Canvas2DHeatmapRenderer, WebGL2HeatmapRenderer R32F/RG8
│   │                   #                (LUT color-scale-gl compartida) y HeatmapController
│   │                   #   /svg         Exportador vectorial SVG independiente sin pérdida
│   │                   #   /font        Fuente métrica embebida sin dependencias
│   │                   #   /fixtures    Escenarios ópticos y de estrés deterministas
│   ├── vue/            # Adaptador Vue 3: TraceSpectrumViewer, useSpectrumEngine, snapshotDomain
│   └── react/          # Adaptador React 18/19: TraceSpectrumViewer, useSpectrumEngine, snapshotDomain
├── apps/
│   ├── playground/     # Banco de laboratorio Vanilla TypeScript (12 vistas interactivas, incl. /stress-test-lab)
│   ├── vue-sandbox/    # Analizador de Espectro Óptico OSA-1550 (Vue 3)
│   ├── react-sandbox/  # Analizador de Espectro Óptico OSA-1550 + Inspector A11y (React 19)
│   └── docs/           # Portal interactivo de documentación con VitePress 2
├── examples/
│   └── stackblitz/     # Plantillas autocontenidas Vite + TS sin COOP/COEP (vanilla, vue, react)
└── scripts/            # Gates automatizados de exports, tree-shaking y plantillas StackBlitz
```

### Pipeline desacoplado

```mermaid
flowchart TD
    subgraph Core ["@nmdevs/trace-kit-core (ES2022 isomórfico, 0 DOM)"]
        Raw["Barridos crudos / Oblea / Matriz 2D"] -->|"Transferable / SharedArrayBuffer"| Worker["WorkerDecimationPort"]
        Worker --> Payload["SpectrumDataPayload / TraceCollection"]
        Payload --> Analysis["Interpolación · Delta · Picos O(N) · FWHM / Q / FSR"]
        SpatialRaw["Dies SEMI / Matriz Row-Major"] --> SpatialCore["WaferMapPayload · MatrixDataPayload · LUTs ColorScale"]
    end

    subgraph Renderers ["@nmdevs/trace-kit-renderers (8 subpaths aislados)"]
        Payload --> EngineCtrl["SpectrumEngineController"]
        EngineCtrl -->|"Histéresis (< 64k)"| Canvas2D["Canvas2DRenderer"]
        EngineCtrl -->|"Histéresis (> 80k)"| WebGL2["WebGL2FigureRenderer"]
        EngineCtrl <--> Overlays["Overlays compositor: Crosshair · Range Brush · Marcadores"]
        SpatialCore --> SharedLUT["color-scale-gl compartido (LUT 256x1 RGBA8 + floatBitsToUint NaN)"]
        SharedLUT --> WaferCtrl["WaferMapController (Canvas2D / WebGL2 instanciado)"]
        SharedLUT --> HeatmapCtrl["HeatmapController (Canvas2D / WebGL2 R32F + RG8)"]
    end

    subgraph Adapters ["Capa de Framework y Host"]
        Canvas2D --> Surface["Superficie gráfica (aria-hidden='true')"]
        WebGL2 --> Surface
        Vue["@nmdevs/trace-kit-vue"] -.->|"shallowRef / markRaw + <A11yRegion>"| EngineCtrl
        React["@nmdevs/trace-kit-react"] -.->|"useRef / useSyncExternalStore + <A11yHost>"| EngineCtrl
    end
```

---

<a id="paquetes-y-presupuestos-de-bundle"></a>

## Paquetes y presupuestos medidos de bundle

Todos los paquetes declaran `"sideEffects": false`, se publican en formato dual ESM/CJS con declaraciones estrictas `.d.ts` / `.d.cts` y están auditados archivo por archivo.

| Paquete | Entorno objetivo | Entrypoints | Estado |
|---|---|---|---|
| [`@nmdevs/trace-kit-core`](./packages/core) | ES2022 (Navegador + Node, 0 DOM) | `.`, `/worker`, `/node` | `Stable` |
| [`@nmdevs/trace-kit-renderers`](./packages/renderers) | Navegador Canvas2D / WebGL2 (+ `/svg`, `/font` isomórficos) | `.`, `/webgl2`, `/controller`, `/wafer`, `/heatmap`, `/svg`, `/font`, `/fixtures` | `Stable` |
| [`@nmdevs/trace-kit-vue`](./packages/vue) | `vue: ^3.4.0` | `.` | `Stable` |
| [`@nmdevs/trace-kit-react`](./packages/react) | `react: ^18.2.0 \|\| ^19.0.0` | `.` | `Stable` |

```bash
pnpm add @nmdevs/trace-kit-core @nmdevs/trace-kit-renderers

# Adaptadores de framework opcionales
pnpm add @nmdevs/trace-kit-vue
pnpm add @nmdevs/trace-kit-react
```

### Slices de *tree-shaking* verificados (`pnpm run verify:treeshaking`)

Cada ejecución de CI empaqueta **13 slices reales** con `esbuild`, validando **0 warnings**, eliminación de código muerto entre subsistemas y techos estrictos gzip:

| Slice consumidor | Gzip medido | Techo CI |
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

<a id="inicio-rápido"></a>

## Inicio rápido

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
> Para **streaming a 60 Hz sin re-renders (Path A)**, muta `data.y` in-place, llama a `commitPayloadRevision(data, count)` e invoca `viewerRef.current?.requestRender()` sin pasar por `setState`.

### 3. Marcadores analíticos (`@nmdevs/trace-kit-renderers/controller`)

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
// Rellenar payload.x / payload.y ...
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

### 4. Mapa de oblea y Espectrograma 2D (`/wafer` y `/heatmap`)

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
// Rellenar values[r * cols + c] ...
commitMatrixRevision(matrix);

const heatmap = createHeatmapController({
  container: host,
  mode: 'auto',               // Canvas2D (< 49k celdas) <-> WebGL2 R32F/RG8 (>= 65k celdas)
  texturePrecision: 'auto',   // R32F primario con fallback automático RG8 de 4 estados
  interpolation: 'bilinear',  // Bilineal 4-tap segura frente a NaN en shader
  colorScale: { preset: 'viridis', mode: 'linear' },
  onSliceSelect: ({ row, col, value }) => {
    console.log({ row, col, value });
  },
});

heatmap.setPayload(matrix);
```

---

<a id="accesibilidad-y-navegación-por-teclado"></a>

## Accesibilidad y navegación por teclado

`@nmdevs/trace-kit-vue`, `@nmdevs/trace-kit-react`, `@nmdevs/trace-kit-renderers/wafer` y `@nmdevs/trace-kit-renderers/heatmap` incorporan soporte **WCAG 2.1 AA / EN 301 549** activado por defecto y sin dependencias CSS:

- **Visores de espectro**: El contenedor exterior `[data-trace-kit-viewer]` expone `role="region"`, `aria-roledescription="interactive spectrum chart"` y `tabindex="0"` conforme a WCAG 2.4.3; las superficies canvas llevan `aria-hidden="true"`. `projectA11yTable` proyecta la ventana `f64` visible en una tabla semántica `sr-only` que preserva notches ópticos estrechos (`4.0 pm` sobre $120\text{k}$ muestras), junto a un anunciador `aria-live="polite"` con debounce congelado durante barridos a 60 Hz.
- **Controladores de oblea y heatmap**: Navegación por teclado en rejilla (`Arrow*`, `Home`, `Enter`/`Space`, `+`/`-`/`0`, `Escape`) con anuncios `aria-live="polite"` por celda/die.

| Tecla (Foco en espectro) | Acción |
|---|---|
| `ArrowLeft` / `ArrowRight` / `ArrowUp` / `ArrowDown` | Desplazamiento `±10%` (`Shift` para ajuste fino `±2%`) |
| `+` / `=` y `-` / `_` | Zoom in (`0.8x`) / zoom out (`1.25x`) centrado |
| `Home` / `0` | Restablecer viewport a `homeDomain` |
| `[` / `]` y `Delete` | Desplazar marcador analítico entre picos/valles; eliminar marcador |
| `Escape` | Cancelar arrastre, box-zoom o selección de rango activa |

---

<a id="verificación-y-gates-de-calidad"></a>

## Verificación y gates de calidad

- **Gates 0-GC en rutas calientes**: Suites con `--expose-gc` y `PerformanceObserver({ entryTypes: ['gc'] })` demostrando **0 eventos GC** en decimación, transformaciones de viewport, metrología analítica, LUTs de color, analítica de obleas y kernels matriciales 2D.
- **Reglas AST ESLint para rutas calientes**: Reglas personalizadas que prohíben asignaciones en bucles, cierres, `for...of` y funciones trascendentes `Math.*` en rutas calientes del core, `webgl2-wafer-frame.ts` y `webgl2-heatmap-frame.ts`.
- **Sondas visuales reales en navegador y recuperación WebGL2**: Tests en Chromium Playwright validando paridad Canvas2D vs. WebGL2, fidelidad de píxel en LUT `256x1 RGBA8` (`±4` RGB), paridad `R32F` y `RG8`, bilineal 4-tap sin sangrado `NaN`, streaming parcial `texSubImage2D` y recuperación real `WEBGL_lose_context` -> `restoreContext()` sin discrepancias.
- **Gates de contrato de paquetes, bundle, cobertura y plantillas**: `pnpm run verify:exports` (`publint`, `attw --profile node16`, `tsc` en `node16` + `bundler`, carga smoke ESM/CJS/SSR en **13 entrypoints / 26 cargas**), `pnpm run verify:treeshaking` (**13 slices de consumidor, 0 warnings**), `pnpm run test:coverage` (gate de cobertura V8 por glob `>= 90%` sobre `decimation`, `analysis` y `viewport` de `@nmdevs/trace-kit-core`) y `pnpm run verify:templates` (verificación offline anti-rot de las 3 plantillas StackBlitz sin COOP/COEP).

---

## Hoja de ruta

Los **16** hitos del roadmap (`Pasos 1 al 16`, 28 cambios SDD totales incluidos los hitos fraccionales) están implementados, verificados y archivados contra [`openspec/roadmap.yaml`](openspec/roadmap.yaml):

- **Backlog post-v1.x**: `webgpu-compute-decimation` (decimación mediante compute shaders WebGPU sobre el contrato `DecimationPort` existente).

---

## Desarrollo

Requiere Node.js `>= 24` y pnpm `>= 9`.

```bash
pnpm install

# Compilación, chequeo de tipos, lint y suite completa de tests
pnpm run build
pnpm run typecheck
pnpm run lint
pnpm exec turbo run test --concurrency=2

# Gates de cobertura V8 por glob, empaquetado, tree-shaking, plantillas y sondas visuales en Chromium
pnpm run test:coverage
pnpm run verify:exports
pnpm run verify:treeshaking
pnpm run verify:templates
pnpm --filter @nmdevs/trace-kit-renderers run test:visual

# Lanzar aplicaciones interactivas en local
pnpm --filter @nmdevs/trace-kit-playground dev      # Banco Vanilla (12 vistas, incl. /stress-test-lab)
pnpm --filter @nmdevs/trace-kit-vue-sandbox dev     # Sandbox OSA-1550 en Vue 3
pnpm --filter @nmdevs/trace-kit-react-sandbox dev   # Sandbox OSA-1550 en React 19
pnpm --filter @nmdevs/trace-kit-docs dev            # Portal de Documentación VitePress 2
```

---

## Licencia

Distribuido bajo la **Mozilla Public License 2.0 (`MPL-2.0`)** — software libre aprobado por la OSI con copyleft débil a nivel de archivo, concesión/revocación explícita de patentes y protección de marca.

- **Integración comercial y propietaria**: puedes usar TraceKit dentro de aplicaciones cerradas o plataformas SaaS bajo tus propios términos de licencia.
- **Obligación de devolución de mejoras**: cualquier modificación realizada directamente sobre archivos fuente de TraceKit debe publicarse bajo `MPL-2.0`.
- **Licencia completa y atribución**: consulta [LICENSE](./LICENSE) y [NOTICE](./NOTICE).
- **Versiones anteriores**: las versiones hasta `v1.1.0` inclusive permanecen de forma irrevocable bajo licencia MIT; `MPL-2.0` rige todos los commits y versiones posteriores.
