# Getting Started

TraceKit is a decoupled, zero-allocation scientific telemetry and physical signal visualization platform engineered for hardware characterization, optical spectrum analysis, and semiconductor wafer yield analytics.

## Installation

Install the core numerical engine and headless renderers:

```bash
pnpm add @nmdevs/trace-kit-core @nmdevs/trace-kit-renderers
```

If you are building with Vue 3 or React 18/19, install the corresponding framework adapter alongside `@nmdevs/trace-kit-core` and `@nmdevs/trace-kit-renderers`:

```bash
# Vue 3 adapter (peer: vue ^3.4.0)
pnpm add @nmdevs/trace-kit-vue

# React 18 / 19 adapter (peer: react ^18.2.0 || ^19.0.0)
pnpm add @nmdevs/trace-kit-react
```

## Quickstart

Select your target framework below. The preference synchronizes across every multi-framework block in the documentation portal.

<FrameworkSwitcher label="Choose Framework" />

<FrameworkBlock>
<template #vue>

```vue
<script setup lang="ts">
import { markRaw, shallowRef } from "vue";
import { TraceSpectrumViewer } from "@nmdevs/trace-kit-vue";
import { createSpectrumDataPayload, commitPayloadRevision } from "@nmdevs/trace-kit-core";
import type { ViewportDomain } from "@nmdevs/trace-kit-renderers/controller";

const sampleCount = 100_000;
const payload = markRaw(
  createSpectrumDataPayload({
    capacity: sampleCount,
    xOrigin: 1520,
    xUnit: "nm",
    yUnit: "dBm",
  }),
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
</script>

<template>
  <div style="width: 100%; height: 420px; position: relative;">
    <TraceSpectrumViewer
      :data="spectrumData"
      :revision="revision"
      v-model:domain="domain"
      mode="auto"
      :interactive="true"
    />
  </div>
</template>
```

</template>
<template #react>

```tsx
import React, { useRef, useState } from "react";
import { TraceSpectrumViewer, type SpectrumEngineHandle } from "@nmdevs/trace-kit-react";
import type { SpectrumDataPayload } from "@nmdevs/trace-kit-core";
import type { ViewportDomain } from "@nmdevs/trace-kit-renderers/controller";

export const SpectrumQuickstart: React.FC<{ data: SpectrumDataPayload }> = ({ data }) => {
  const viewerRef = useRef<SpectrumEngineHandle | null>(null);
  const [domain, setDomain] = useState<ViewportDomain>({
    xMin: 1520,
    xMax: 1600,
    yMin: -80,
    yMax: 0,
  });

  return (
    <TraceSpectrumViewer
      ref={viewerRef}
      data={data}
      domain={domain}
      onDomainChange={setDomain}
      mode="auto"
      interactive={true}
      style={{ width: "100%", height: "420px" }}
    />
  );
};
```

</template>
<template #vanilla>

```ts
import { createSpectrumDataPayload, commitPayloadRevision } from "@nmdevs/trace-kit-core";
import {
  createSpectrumEngineController,
  createViewportInteractionController,
} from "@nmdevs/trace-kit-renderers/controller";

const container = document.getElementById("spectrum-host") as HTMLDivElement;
const payload = createSpectrumDataPayload({
  capacity: 100_000,
  xOrigin: 1520,
  xUnit: "nm",
  yUnit: "dBm",
});

for (let i = 0; i < 100_000; i++) {
  payload.x[i] = (i / 99_999) * 80;
  payload.y[i] = -60 + Math.sin(i * 0.05) * 20;
}
commitPayloadRevision(payload, 100_000);

const controller = createSpectrumEngineController({
  container,
  mode: "auto",
  autoResize: true,
});
const interaction = createViewportInteractionController({
  controller,
});

controller.setData(payload);
controller.setDomain(1520, 1600, -80, 0);
controller.render();

// On teardown:
// interaction.dispose();
// controller.dispose();
```

</template>
</FrameworkBlock>

## StackBlitz Starter Templates (Zero COOP/COEP)

Run TraceKit directly in the browser with three self-contained Vite + TypeScript starter templates (`MPL-2.0`). None of these templates require `Cross-Origin-Opener-Policy` or `Cross-Origin-Embedder-Policy` headers, ensuring full compatibility with StackBlitz embeds and static hosts such as GitHub Pages:

| Template | Stack | Repository Path | StackBlitz |
|---|---|---|---|
| **Vanilla TypeScript** | `@nmdevs/trace-kit-core` + `@nmdevs/trace-kit-renderers/controller` | [`examples/stackblitz/vanilla/`](https://github.com/nelomr/trace-kit/tree/main/examples/stackblitz/vanilla) | [Open in StackBlitz](https://stackblitz.com/github/nelomr/trace-kit/tree/main/examples/stackblitz/vanilla) |
| **Vue 3** | `@nmdevs/trace-kit-vue` (`markRaw` + `shallowRef`) | [`examples/stackblitz/vue/`](https://github.com/nelomr/trace-kit/tree/main/examples/stackblitz/vue) | [Open in StackBlitz](https://stackblitz.com/github/nelomr/trace-kit/tree/main/examples/stackblitz/vue) |
| **React 19** | `@nmdevs/trace-kit-react` (`useRef` isolation) | [`examples/stackblitz/react/`](https://github.com/nelomr/trace-kit/tree/main/examples/stackblitz/react) | [Open in StackBlitz](https://stackblitz.com/github/nelomr/trace-kit/tree/main/examples/stackblitz/react) |

To benchmark up to `1,000,000` samples interactively across Lorentzian, Fano, Fabry-Perot, and Gaussian optical line shapes, open the [Stress-Test Lab (`#/stress-test-lab`)](https://nelomr.github.io/trace-kit/#/stress-test-lab) inside the 12-view [Vanilla Laboratory Workbench](https://nelomr.github.io/trace-kit/).

## Packages & 13 Isolated Entrypoints

Every package declares `"sideEffects": false` and ships dual ESM/CJS builds with strict `.d.ts` and `.d.cts` type declarations audited by `publint` and `attw --profile node16`.

| Package | Entrypoints | Target Environment |
|---|---|---|
| `@nmdevs/trace-kit-core` | `.`, `/worker`, `/node` | Isomorphic ES2022 (Browser + Node.js, 0 DOM dependencies) |
| `@nmdevs/trace-kit-renderers` | `.`, `/webgl2`, `/controller`, `/wafer`, `/heatmap`, `/svg`, `/font`, `/fixtures` | Browser Canvas2D / WebGL2 (`/svg`, `/font`, `/fixtures` isomorphic) |
| `@nmdevs/trace-kit-vue` | `.` | Vue 3 (`^3.4.0`), SSR-safe |
| `@nmdevs/trace-kit-react` | `.` | React 18 / 19 (`^18.2.0 \|\| ^19.0.0`), SSR-safe |

## Verified Tree-Shaking & Bundle Budgets

Every CI run bundles **13 isolated consumer slices** with `esbuild`, asserting zero bundler warnings, dead-code elimination across subsystems, and hard gzipped ceilings:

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

## Licensing (`MPL-2.0`) & Release History (`v1.1.0`)

TraceKit is distributed under the **Mozilla Public License 2.0 (`MPL-2.0`)**, an OSI-approved weak file-level copyleft license with explicit patent grant/retaliation and trademark protection (`LICENSE` and `NOTICE`):

- **Commercial & Proprietary Integration**: You may combine TraceKit packages with closed-source applications and commercial SaaS products under your own license terms.
- **File-Level Give-Back**: Modifications made directly to TraceKit source files must be made available under `MPL-2.0`.
- **Historical Releases**: Prior releases up to and including `v1.1.0` (`@nmdevs/trace-kit-core <= 1.1.0`, `@nmdevs/trace-kit-renderers <= 1.1.0`, `@nmdevs/trace-kit-vue <= 1.0.1`, `@nmdevs/trace-kit-react <= 1.0.1`) remain irrevocably available under the MIT License; `MPL-2.0` governs all subsequent commits and releases.

## Next Steps

- [Architecture Overview](/guide/architecture) — Branded zero-copy buffers, dual-engine hysteresis, and 0-GC discipline.
- [Mathematical Foundations](/architecture/mathematical-foundations) — Decimation, multi-axis transforms, metrology, and color LUTs.
- [Framework Adapters & Accessibility](/guide/framework-adapters) — Reactivity isolation, Path A streaming, and WCAG 2.1 AA support.
- [API Reference](/api/) — Complete index of all 4 packages and 13 entrypoints.
