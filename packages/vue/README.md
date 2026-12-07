# `@nmdevs/trace-kit-vue`

Zero-proxy, SSR-safe **Vue 3** adapter (`useSpectrumEngine`, `<TraceSpectrumViewer>`, `snapshotDomain`) for high-throughput TraceKit spectrum visualization.

- **Reactivity Isolation**: `Float32Array` buffers and engine controllers stay strictly wrapped in `markRaw` / `shallowRef` — zero Vue `Proxy` overhead at 1,000,000 samples.
- **SSR & Hydration Safe**: zero `window`, `document`, or `ResizeObserver` access during server rendering.
- **Built-in Accessibility**: WCAG-aligned ARIA canvas semantics, visually hidden live tabular projection, and keyboard pan/zoom/reset navigation.

## Installation

```bash
pnpm add @nmdevs/trace-kit-core @nmdevs/trace-kit-renderers @nmdevs/trace-kit-vue vue
```

## Quickstart

```vue
<script setup lang="ts">
import { markRaw, shallowRef } from "vue";
import { createSpectrumDataPayload, commitPayloadRevision } from "@nmdevs/trace-kit-core";
import { TraceSpectrumViewer } from "@nmdevs/trace-kit-vue";

const payload = markRaw(
  createSpectrumDataPayload({ capacity: 100_000, xOrigin: 1520, xUnit: "nm", yUnit: "dBm" }),
);
commitPayloadRevision(payload, 100_000);
const data = shallowRef(payload);
</script>

<template>
  <TraceSpectrumViewer :data="data" mode="auto" :height="360" />
</template>
```

## Links

- [Documentation Portal](https://nelomr.github.io/trace-kit/docs/)
- [Vue 3 OSA Live Demo](https://nelomr.github.io/trace-kit/vue/)
- [GitHub Repository](https://github.com/nelomr/trace-kit)

## License

Licensed under **MPL-2.0**. See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).
