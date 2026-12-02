[English](./README.md)

# TraceKit

**Motor headless de alto rendimiento para telemetría científica, metrología óptica y visualización espacial de obleas semiconductoras.**  
Diseñado para caracterización de hardware de misión crítica, barridos masivos multitrazado, streaming de laboratorio a 60 Hz en tiempo real y analítica de rendimiento (*yield*) en obleas.

[![CI](https://github.com/nelomr/trace-kit/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/nelomr/trace-kit/actions/workflows/ci.yml)
[![GitHub Pages](https://github.com/nelomr/trace-kit/actions/workflows/pages.yml/badge.svg)](https://github.com/nelomr/trace-kit/actions/workflows/pages.yml)
[![Release](https://img.shields.io/badge/Release-v1.0.0-0f172a.svg?style=flat-square)](https://github.com/nelomr/trace-kit/releases)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178c6.svg?style=flat-square)](tsconfig.base.json)
[![Side Effects](https://img.shields.io/badge/sideEffects-false-15803d.svg?style=flat-square)](scripts/verify-treeshaking.mjs)
[![License: MIT](https://img.shields.io/badge/License-MIT-334155.svg?style=flat-square)](LICENSE)

---

## Entornos interactivos en vivo

Explora el pipeline de renderizado en producción, la suite de metrología óptica, el motor espacial de obleas y la capa de accesibilidad WCAG 2.1 AA en las tres aplicaciones desplegadas en GitHub Pages:

| Entorno | Stack | Capacidades destacadas |
|---|---|---|
| **[Analizador de Espectro Óptico en React 19 (`OSA-1550`)](https://nelomr.github.io/trace-kit/react/)** | `@trace-kit/react` + React 19 | Notch $\pi$-FBG de `4.0 pm` en `1550.000100 nm`, rejilla DWDM banda C ITU-T G.694.1 a 100 GHz, streaming Path A a 60 Hz, conmutación `dBm <-> mW (Log10)`, Split Compare con Dual Echo Guard e Inspector de Accesibilidad y Teclado en vivo |
| **[Analizador de Espectro Óptico en Vue 3 (`OSA-1550`)](https://nelomr.github.io/trace-kit/vue/)** | `@trace-kit/vue` + Vue 3 | Paridad física óptica 1:1, telemetría de intercambio atómico Canvas2D $\leftrightarrow$ WebGL2, decimación opcional en Web Worker, recuperación de `WEBGL_lose_context` y exportación sin pérdida a SVG / CSV / NumPy `.npy` |
| **[Banco de Laboratorio Vanilla (10 vistas)](https://nelomr.github.io/trace-kit/)** | `@trace-kit/core` + `@trace-kit/renderers` | Suite sin frameworks: decimación LTTB vs. Min-Max, paridad dual-engine, buffers de streaming, gestos de viewport, sincronización multi-gráfica de crosshair y rangos, marcadores analíticos (FWHM / $Q$ / FSR) y mapa de oblea de 50k dies |

---

## Por qué TraceKit

Las librerías tradicionales de gráficos web envuelven los datos en objetos JS anidados, acoplan el estado del gráfico a proxies reactivos del framework y calculan cursores sobre puntos ya decimados en pantalla. A $10^5$–$10^6$ muestras o barridos de hardware a 60 Hz, esto genera pausas de GC, bloqueos del hilo principal y deriva numérica al hacer zoom.

TraceKit desacopla el cálculo numérico del pipeline gráfico y de los adaptadores de framework:

- **Rutas calientes sin asignaciones (verificadas 0-GC):** La decimación (`lttb`, `minMaxEnvelope`), transformaciones de viewport, metrología analítica, muestreo de LUTs científicas y analíticas de oblea escriben en buffers tipados propiedad del invocador y superan gates automáticos con `--expose-gc` y `PerformanceObserver` registrando **0 ciclos de GC** en régimen estacionario.
- **Precisión pre-decimación autoritativa:** Los marcadores espectrales, detección de prominencia de picos/valles y extracción óptica de FWHM / factor $Q$ / FSR se evalúan siempre contra el payload completo en `binary64` (`xOrigin + x[i]`)—nunca contra puntos de pantalla—garantizando resultados idénticos a nivel de bit ante cualquier nivel de zoom o motor activo.
- **Renderizado dual-engine con histéresis:** `SpectrumEngineController` conmuta de forma atómica entre `Canvas2DRenderer` (1 canvas) y `WebGL2FigureRenderer` dual-VBO (pila de 3 canvas) mediante una banda de histéresis asimétrica ($64\text{k} \leftrightarrow 80\text{k}$ muestras), con fallback determinista a Canvas2D y rehidratación GPU in-place ante `WEBGL_lose_context`.
- **Motor de escalas de color GPU y obleas instanciado:** `@trace-kit/renderers/wafer` renderiza 50k–100k+ dies semiconductores en una única llamada `drawArraysInstanced` usando una textura LUT WebGL2 compartida `256x1 RGBA8` con comprobación `NaN` vía `floatBitsToUint`, atenuación anti-moiré por debajo de 4 px y hit-testing espacial $O(1)$.
- **Adaptadores de framework sin sobrecoste:** `@trace-kit/vue` (`shallowRef` / `markRaw`) y `@trace-kit/react` (canvas no gestionado con `useRef` + `useSyncExternalStore`) mantienen **0 re-renders del framework** durante barridos Path A a 60 Hz e incluyen tablas accesibles WCAG 2.1 AA / EN 301 549 y navegación por teclado.
- **Presupuestos estrictos de empaquetado y *tree-shaking*:** Todos los entrypoints publicados (`4` paquetes, `12` subpaths) se validan en CI con `publint`, `@arethetypeswrong/core` (`node16`), pruebas smoke ESM/CJS/SSR y `12` techos estrictos de tamaño gzip.

---

## Arquitectura

```text
trace-kit/
├── packages/
│   ├── core/           # ES2022 isomórfico (0 deps DOM): buffers SoA tipados, decimación LTTB
│   │                   # y Min-Max, WorkerDecimationPort, viewport multi-eje lineal/log10,
│   │                   # exportación CSV y NumPy .npy, proyección tabular WCAG, metrología
│   │                   # analítica (interpolación, marcadores, delta, picos O(N), FWHM/Q/FSR),
│   │                   # LUTs científicas ColorScale y modelo/analítica SEMI de obleas.
│   ├── renderers/      # Motores y controladores headless en 7 subpaths aislados:
│   │                   #   .            Canvas2DRenderer y contrato FigureRenderer
│   │                   #   /webgl2      WebGL2FigureRenderer dual-VBO y rehidratación de contexto
│   │                   #   /controller  SpectrumEngineController, ViewportInteraction,
│   │                   #                CrosshairSyncBus, RangeSelection, MeasurementMarkers
│   │                   #   /wafer       Canvas2DWaferRenderer, WebGL2WaferRenderer instanciado
│   │                   #                y WaferMapController accesible
│   │                   #   /svg         Exportador vectorial SVG independiente sin pérdida
│   │                   #   /font        Fuente métrica embebida sin dependencias
│   │                   #   /fixtures    Escenarios ópticos y de estrés deterministas
│   ├── vue/            # Adaptador Vue 3: TraceSpectrumViewer, useSpectrumEngine, snapshotDomain
│   └── react/          # Adaptador React 18/19: TraceSpectrumViewer, useSpectrumEngine, snapshotDomain
├── apps/
│   ├── playground/     # Banco de laboratorio Vanilla TypeScript (10 vistas interactivas)
│   ├── vue-sandbox/    # Analizador de Espectro Óptico OSA-1550 (Vue 3)
│   └── react-sandbox/  # Analizador de Espectro Óptico OSA-1550 + Inspector A11y (React 19)
└── scripts/            # Gates automatizados de verificación de exports y tree-shaking
```

### Pipeline desacoplado

```mermaid
flowchart TD
    subgraph Core ["@trace-kit/core (ES2022 isomórfico, 0 DOM)"]
        Raw["Barridos crudos / Arrays de oblea"] -->|"Transferable / SharedArrayBuffer"| Worker["WorkerDecimationPort"]
        Worker --> Payload["SpectrumDataPayload / TraceCollection"]
        Payload --> Analysis["Interpolación · Delta · Picos O(N) · FWHM / Q / FSR"]
        WaferRaw["Geometría SEMI + Dies SoA"] --> WaferCore["WaferMapPayload · ColorScale LUTs · Analítica 0-GC"]
    end

    subgraph Renderers ["@trace-kit/renderers (Subpaths aislados)"]
        Payload --> EngineCtrl["SpectrumEngineController"]
        EngineCtrl -->|"Histéresis (< 64k)"| Canvas2D["Canvas2DRenderer"]
        EngineCtrl -->|"Histéresis (> 80k)"| WebGL2["WebGL2FigureRenderer"]
        EngineCtrl <--> Overlays["Overlays compositor: Crosshair · Range Brush · Marcadores"]
        WaferCore --> WaferCtrl["WaferMapController (Canvas2D / WebGL2 instanciado + LUT 256x1)"]
    end

    subgraph Adapters ["Capa de Framework y Host"]
        Canvas2D --> Surface["Superficie gráfica (aria-hidden='true')"]
        WebGL2 --> Surface
        Vue["@trace-kit/vue"] -.->|"shallowRef / markRaw + <A11yRegion>"| EngineCtrl
        React["@trace-kit/react"] -.->|"useRef / useSyncExternalStore + <A11yHost>"| EngineCtrl
    end
```

---

## Paquetes y presupuestos medidos de bundle

Todos los paquetes declaran `"sideEffects": false`, se compilan en formato dual ESM/CJS con declaraciones estrictas `.d.ts` / `.d.cts` y están auditados archivo por archivo.

| Paquete | Entorno objetivo | Entrypoints | Capacidades principales |
|---|---|---|---|
| `@trace-kit/core` | ES2022 (Navegador + Node, 0 DOM) | `.`, `/worker`, `/node` | Buffers tipados, LTTB/Min-Max, transporte Worker, matemática multi-eje, CSV/`.npy`, proyección a11y, marcadores analíticos y metrología óptica, LUTs `ColorScale*`, modelo y analítica de obleas |
| `@trace-kit/renderers` | Navegador Canvas2D / WebGL2 (+ `/svg`, `/font` isomórficos) | `.`, `/webgl2`, `/controller`, `/wafer`, `/svg`, `/font`, `/fixtures` | Renderizadores dual-engine de espectro y oblea, controladores de interacción/crosshair/brush/marcadores, exportación SVG y fuente embebida |
| `@trace-kit/vue` | `vue: ^3.4.0` | `.` | `TraceSpectrumViewer`, `useSpectrumEngine`, `snapshotDomain` |
| `@trace-kit/react` | `react: ^18.2.0 \|\| ^19.0.0` | `.` | `TraceSpectrumViewer`, `useSpectrumEngine`, `snapshotDomain` |

```bash
pnpm add @trace-kit/core @trace-kit/renderers

# Adaptadores de framework opcionales
pnpm add @trace-kit/vue
pnpm add @trace-kit/react
```

### Slices de *tree-shaking* verificados (`pnpm run verify:treeshaking`)

Cada ejecución de CI empaqueta 12 slices reales con `esbuild`, validando **0 warnings**, eliminación de código muerto entre subsistemas y techos estrictos en bytes gzip:

| Slice consumidor | Gzip medido | Techo CI |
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

## Inicio rápido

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

// Actualización in-place a 60 Hz sin generar recolección de basura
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
> Para **streaming a 60 Hz sin re-renders (Path A)**, muta `data.y` in-place, llama a `commitPayloadRevision(data, count)` e invoca `viewerRef.current?.requestRender()` sin pasar por `setState`.

### 3. Controlador Vanilla + Marcadores analíticos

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
  placementTrigger: 'mod-click', // Ctrl/Meta+Click para fijar marcadores
  keyboardTarget: container,     // '[' / ']' para recorrer picos, Delete para eliminar
});

const payload = createSpectrumDataPayload({
  capacity: 200_000,
  xOrigin: 1550,
  xUnit: 'nm',
  yUnit: 'dBm',
});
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

### 4. Mapa de oblea semiconductora (`@trace-kit/renderers/wafer`)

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
// Rellenar wafer.values[i], wafer.bins[i], wafer.status[i] ...
commitWaferMapRevision(wafer);

const waferMap = createWaferMapController({
  container: host,
  mode: 'auto', // Canvas2D (< 3k dies) <-> WebGL2 instanciado (>= 4k dies)
  colorScale: { preset: 'viridis', mode: 'linear' },
  onDieSelect: ({ primaryDie }) => {
    if (primaryDie) {
      console.log(`Die seleccionado (${primaryDie.row}, ${primaryDie.col}): ${primaryDie.value}`);
    }
  },
});

waferMap.setPayload(wafer);
```

---

## Accesibilidad y navegación por teclado

Tanto `@trace-kit/vue`, `@trace-kit/react` como `@trace-kit/renderers/wafer` incorporan soporte **WCAG 2.1 AA / EN 301 549** activado por defecto y sin dependencias CSS:

- **Visores de espectro**: El contenedor exterior `[data-trace-kit-viewer]` expone `role="region"`, `aria-roledescription="interactive spectrum chart"` y `tabindex="0"` conforme a WCAG 2.4.3; las superficies de canvas llevan `aria-hidden="true"`. `projectA11yTable` en `@trace-kit/core` proyecta la ventana `f64` visible en una tabla semántica `sr-only` que preserva notches estrechos (`4.0 pm` sobre $120\text{k}$ muestras), junto a una región `aria-live="polite"` con debounce congelada durante barridos a 60 Hz.
- **Mapa de obleas**: `[data-trace-kit-wafer-host="true"]` expone `role="application"`, navegación en rejilla saltando huecos vacíos (`ArrowUp`/`Down`/`Left`/`Right`, `Home`, `Enter`/`Space`, `+`/`-`/`0`, `Escape`) y región de anuncios `[data-trace-kit-wafer-live="true"]`.

| Tecla (Foco en espectro) | Acción |
|---|---|
| `ArrowLeft` / `ArrowRight` / `ArrowUp` / `ArrowDown` | Desplazamiento `±10%` (`Shift` para ajuste fino `±2%`) |
| `+` / `=` y `-` / `_` | Zoom in (`0.8x`) / zoom out (`1.25x`) centrado |
| `Home` / `0` | Restablecer viewport a `homeDomain` |
| `[` / `]` y `Delete` | Desplazar marcador analítico entre picos/valles; eliminar marcador |
| `Escape` | Cancelar arrastre, box-zoom o selección de rango activa |

---

## Verificación y gates de calidad

TraceKit valida cada propiedad técnica mediante gates ejecutables en CI:

- **Gates 0-GC en rutas calientes**: Suites con `--expose-gc` y `PerformanceObserver({ entryTypes: ['gc'] })` demostrando **0 eventos de GC** en decimación, transformaciones de viewport, metrología analítica, LUTs de color y analítica de obleas (junto a un control vivo que sí asigna memoria).
- **Reglas AST ESLint para rutas calientes**: Reglas personalizadas en la configuración plana de ESLint que prohíben asignaciones en bucles, cierres, `for...of` y funciones trascendentes `Math.*` en los módulos calientes de `@trace-kit/core` y en `webgl2-wafer-frame.ts`.
- **Sondas visuales reales en navegador y recuperación WebGL2**: Tests en Chromium Playwright validando paridad estructural Canvas2D vs. WebGL2, fidelidad de píxel en LUT `256x1 RGBA8` (`±4` LSB), preservación anti-moiré `< 4 px`, fallback a Canvas2D y recuperación real `WEBGL_lose_context` -> `restoreContext()` sin discrepancias.
- **Gates de contrato de paquetes y bundle**: `pnpm run verify:exports` (`publint`, `attw --profile node16`, `tsc` en `node16` + `bundler`, carga smoke ESM/CJS/SSR en 12 entrypoints) y `pnpm run verify:treeshaking` (12 slices de consumidor, 0 warnings).

---

## Hoja de ruta (`v1.x`)

Los pasos 1 al **14** conforman la línea base estable **v1.0.0** documentada en [`openspec/roadmap.yaml`](openspec/roadmap.yaml). Los siguientes hitos se construyen directamente sobre las primitivas de `v1.0.0`:

- **Paso 14.5 (`spectral-heatmap-engine`)**: Motor 2D de espectrogramas y barridos paramétricos (`MatrixDataPayload`, texturas WebGL2 `R32F` + fallback `RG8` reutilizando el pipeline de shaders LUT `color-scale-gl` del Paso 14, hit-testing $O(1)$ y cortes transversales 1D en vivo).
- **Paso 15 (`docs-portal`)**: Portal interactivo de documentación con VitePress.
- **Paso 16 (`benchmark-ci-and-deployment`)**: Seguimiento continuo automatizado de benchmarks en CI y panel histórico.

---

## Desarrollo

TraceKit es un monorepo `pnpm` + `Turborepo` que requiere Node.js `>= 24` y pnpm `>= 9`.

```bash
pnpm install

# Compilación, chequeo de tipos, lint y suite completa de tests
pnpm run build
pnpm run typecheck
pnpm run lint
pnpm exec turbo run test --concurrency=1

# Gates de empaquetado, tree-shaking y sondas visuales reales en Chromium
pnpm run verify:exports
pnpm run verify:treeshaking
pnpm --filter @trace-kit/renderers run test:visual

# Lanzar aplicaciones interactivas en local
pnpm --filter @trace-kit/playground dev      # Banco Vanilla (10 vistas)
pnpm --filter @trace-kit/vue-sandbox dev     # Sandbox OSA-1550 en Vue 3
pnpm --filter @trace-kit/react-sandbox dev   # Sandbox OSA-1550 en React 19
```

---

## Licencia

Distribuido bajo licencia **MIT**. Consulta [LICENSE](LICENSE) para más detalles.
