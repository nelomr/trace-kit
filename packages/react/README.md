# `@nmdevs/trace-kit-react`

Unmanaged-canvas, zero-overhead, SSR-safe **React 18 / 19** adapter (`useSpectrumEngine`, `<TraceSpectrumViewer>`, `snapshotDomain`) for high-throughput TraceKit spectrum visualization.

- **Zero Re-Render Streaming**: typed arrays live in mutable `useRef` storage; 60 Hz updates mutate in place and call `viewerRef.current?.requestRender()` without triggering React reconciliation.
- **React 19 `<StrictMode>` & RSC Ready**: byte-0 `"use client"` directive in both ESM and CJS outputs, plus idempotent mount/unmount teardown.
- **Built-in Accessibility**: WCAG-aligned ARIA canvas semantics, visually hidden live tabular projection, and keyboard pan/zoom/reset navigation.

## Installation

```bash
pnpm add @nmdevs/trace-kit-core @nmdevs/trace-kit-renderers @nmdevs/trace-kit-react react react-dom
```

## Quickstart

```tsx
import { useRef } from "react";
import { createSpectrumDataPayload, commitPayloadRevision } from "@nmdevs/trace-kit-core";
import { TraceSpectrumViewer } from "@nmdevs/trace-kit-react";

export function SpectrumChart() {
  const payloadRef = useRef<ReturnType<typeof createSpectrumDataPayload> | null>(null);
  if (payloadRef.current === null) {
    const p = createSpectrumDataPayload({ capacity: 100_000, xOrigin: 1520, xUnit: "nm", yUnit: "dBm" });
    commitPayloadRevision(p, 100_000);
    payloadRef.current = p;
  }

  return <TraceSpectrumViewer data={payloadRef.current} mode="auto" height={360} />;
}
```

## Links

- [Documentation Portal](https://nelomr.github.io/trace-kit/docs/)
- [React 19 OSA Live Demo](https://nelomr.github.io/trace-kit/react/)
- [GitHub Repository](https://github.com/nelomr/trace-kit)

## License

Licensed under **MPL-2.0**. See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).
