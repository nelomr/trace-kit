# Framework Adapters & Accessibility

TraceKit ships thin, SSR-safe framework adapters for **Vue 3** (`@nmdevs/trace-kit-vue`) and **React 18/19** (`@nmdevs/trace-kit-react`), sharing an identical runtime export surface (`TraceSpectrumViewer`, `useSpectrumEngine`, `snapshotDomain`) and zero-overhead reactivity isolation.

## Framework Comparison & Live Demos

Switch frameworks below to compare Vue 3, React 19, and Vanilla TypeScript integration patterns side by side. Your selection persists in `localStorage` without causing SSR hydration mismatches.

<FrameworkSwitcher label="Adapter Framework" />

<FrameworkBlock>
<template #vue>

### Vue 3 (`@nmdevs/trace-kit-vue`)

- **Reactivity Isolation**: Never wrap `SpectrumDataPayload`, `TraceCollection`, or `SpectrumEngineController` in `ref()` or `reactive()`. Always wrap payloads in `markRaw(...)` and hold references in `shallowRef(...)`.
- **Two-Way Domain Sync (`v-model:domain`)**: Uses `snapshotDomain` and a Dual Echo Guard so programmatic updates and interactive pan/zoom gestures never loop.
- **Composables**: `useSpectrumEngine(containerRef, options)` exposes imperative access to the underlying `SpectrumEngineController`, active engine kind, and `requestRender()` for 60 Hz streaming.

```vue
<script setup lang="ts">
import { markRaw, shallowRef } from "vue";
import { TraceSpectrumViewer, snapshotDomain } from "@nmdevs/trace-kit-vue";
import { createSpectrumDataPayload, commitPayloadRevision } from "@nmdevs/trace-kit-core";
import type { ViewportDomain } from "@nmdevs/trace-kit-renderers/controller";

const payload = markRaw(
  createSpectrumDataPayload({ capacity: 120_000, xOrigin: 1550, xUnit: "nm", yUnit: "dBm" }),
);
// Populate payload.x / payload.y and commit revision...
commitPayloadRevision(payload, 120_000);

const data = shallowRef(payload);
const revision = shallowRef(payload.revision);
const domain = shallowRef<ViewportDomain>(
  snapshotDomain({ xMin: 1545, xMax: 1555, yMin: -80, yMax: 0 }),
);
</script>

<template>
  <TraceSpectrumViewer
    :data="data"
    :revision="revision"
    v-model:domain="domain"
    mode="auto"
    :interactive="true"
  />
</template>
```

#### Live Vue Spectrum Demo

<ClientOnly>
  <SpectrumLiveDemo :height="280" :sample-count="32000" />
</ClientOnly>

</template>
<template #react>

### React 18 / 19 (`@nmdevs/trace-kit-react`)

- **Unmanaged Canvas + Path A Zero-Re-Render Streaming**: Hold `SpectrumEngineHandle` in `useRef<SpectrumEngineHandle | null>(null)`. During 60 Hz hardware sweeps, mutate `payload.y` in place, call `commitPayloadRevision(payload, count)`, and call `viewerRef.current?.requestRender()` — **0 React re-renders**.
- **External Store Integration**: `useSpectrumEngine` synchronizes discrete UI telemetry (active engine kind, fallback status) via `useSyncExternalStore` without re-rendering on every frame.
- **Controlled Domain Sync**: `domain` + `onDomainChange` use `snapshotDomain` with Dual Echo Guard for split-compare multi-chart layouts.

```tsx
import React, { useRef, useState } from "react";
import {
  TraceSpectrumViewer,
  snapshotDomain,
  type SpectrumEngineHandle,
} from "@nmdevs/trace-kit-react";
import type { SpectrumDataPayload } from "@nmdevs/trace-kit-core";
import type { ViewportDomain } from "@nmdevs/trace-kit-renderers/controller";

export const ReactOsaPanel: React.FC<{ data: SpectrumDataPayload }> = ({ data }) => {
  const viewerRef = useRef<SpectrumEngineHandle | null>(null);
  const [domain, setDomain] = useState<ViewportDomain>(() =>
    snapshotDomain({ xMin: 1545, xMax: 1555, yMin: -80, yMax: 0 }),
  );

  return (
    <TraceSpectrumViewer
      ref={viewerRef}
      data={data}
      domain={domain}
      onDomainChange={setDomain}
      mode="auto"
      interactive={true}
      style={{ width: "100%", height: "320px" }}
    />
  );
};
```

#### Live Client-Only React 19 Island Demo

The live interactive demo below is mounted via a strict client-only React 19 island (`ReactDemoIsland`) with zero SSR React imports and deterministic `root.unmount()` + WebGL2 cleanup:

<ClientOnly>
  <ReactDemoIsland demo="spectrum" :height="280" label="React 19 TraceSpectrumViewer Live Island" />
</ClientOnly>

</template>
<template #vanilla>

### Vanilla TypeScript (`@nmdevs/trace-kit-renderers/controller`)

For framework-free applications, Web Components, or embedded instrument UIs, wire `createSpectrumEngineController` and `createViewportInteractionController` directly to a host `HTMLElement`:

```ts
import { createSpectrumDataPayload, commitPayloadRevision } from "@nmdevs/trace-kit-core";
import {
  createSpectrumEngineController,
  createViewportInteractionController,
} from "@nmdevs/trace-kit-renderers/controller";

const host = document.getElementById("chart") as HTMLDivElement;
const controller = createSpectrumEngineController({
  container: host,
  mode: "auto",
  autoResize: true,
});
const interaction = createViewportInteractionController({
  controller,
});

const payload = createSpectrumDataPayload({
  capacity: 64_000,
  xOrigin: 1550,
  xUnit: "nm",
  yUnit: "dBm",
});
commitPayloadRevision(payload, 64_000);
controller.setData(payload);
controller.render();
```

</template>
</FrameworkBlock>

## Always-Mounted React 19 Island Verification

Below is an always-accessible client-only React 19 island running `@nmdevs/trace-kit-react` inside this VitePress portal. During Node SSG, `<ClientOnly>` and `ReactDemoIsland` emit a deterministic placeholder without importing `react`, `react-dom`, or `@nmdevs/trace-kit-react`; in the browser, `onMounted` dynamically imports the island module and tears down both React root and WebGL2 context on route change.

<ClientOnly>
  <ReactDemoIsland demo="spectrum" :height="260" label="React 19 Spectrum Island" />
</ClientOnly>

## WCAG 2.1 AA / EN 301 549 Accessibility Layer

`@nmdevs/trace-kit-vue`, `@nmdevs/trace-kit-react`, `@nmdevs/trace-kit-renderers/wafer`, and `@nmdevs/trace-kit-renderers/heatmap` ship with zero-CSS-dependency accessibility enabled by default:

### Semantic Structure & Screen-Reader Data Table

- The outer viewer host (`[data-trace-kit-viewer]`) exposes `role="region"`, `aria-roledescription="interactive spectrum chart"`, and WCAG 2.4.3-gated `tabindex="0"`.
- Visual `<canvas>` elements carry `aria-hidden="true"` so assistive technologies never announce empty bitmap nodes.
- **`projectA11yTable`** (`@nmdevs/trace-kit-core`) projects the visible full-resolution `f64` domain window into an `sr-only` semantic `<table>` (bounded by `DEFAULT_A11Y_MAX_ROWS`, `MIN_A11Y_ROWS`, `MAX_A11Y_ROWS`), explicitly preserving narrow peaks and valleys (`4.0 pm` notches inside 120k-sample sweeps).
- **`formatA11yDomainSummary`** and **`formatA11yNumber`** drive a debounced `aria-live="polite"` status announcer that automatically freezes during 60 Hz live streaming to prevent screen-reader queue flooding.

### Keyboard Navigation

| Key (Focused Viewer) | Action |
|---|---|
| `ArrowLeft` / `ArrowRight` / `ArrowUp` / `ArrowDown` | Pan viewport by `±10%` (`Shift` for `±2%` fine pan) |
| `+` / `=` and `-` / `_` | Zoom in (`0.8×`) / zoom out (`1.25×`) centered on viewport |
| `Home` / `0` | Reset viewport to `homeDomain` |
| `[` / `]` and `Delete` | Step active measurement marker across extrema; remove marker |
| `Escape` | Cancel active drag, box-zoom, or range-brush gesture |

Wafer die maps and 2D spectral heatmaps additionally support focus-scoped 2D grid navigation (`Arrow*`, `Home`, `Enter`/`Space` to lock/select die or slice, `+`/`-`/`0`, `Escape`) with polite `aria-live` cell readouts.
