# `@nmdevs/trace-kit-core`

High-throughput, zero-allocation, isomorphic TypeScript telemetry, DSP decimation, optical metrology, scientific colormap, wafer-map, and 2D spectral matrix engine.

- **Zero DOM globals** — safe across Node.js, SSR, Edge runtimes, and Web Workers (`"sideEffects": false`).
- **Dual ESM / CJS** with strict `.d.ts` and `.d.cts` type declarations across three subpaths:
  - `@nmdevs/trace-kit-core` — LTTB, Min-Max envelope, branded `XBuffer` / `YBuffer` / `MatrixBuffer`, logarithmic & multi-axis transforms, gap sentinels, analytical metrology (sub-sample interpolation, prominence peak/valley detection, FWHM, Q-factor, FSR), scientific LUT colormaps, SEMI wafer-map geometry & analytics, 2D matrix slicing/stats/downsampling, CSV/NPY viewport export, and DOM-free A11y tabular projection.
  - `@nmdevs/trace-kit-core/worker` — pooled Transferable and optional `SharedArrayBuffer` SPSC worker decimation handler.
  - `@nmdevs/trace-kit-core/node` — Node.js `worker_threads` adapter.

## Installation

```bash
pnpm add @nmdevs/trace-kit-core
```

## Quickstart

```ts
import {
  createSpectrumDataPayload,
  commitPayloadRevision,
  lttb,
} from "@nmdevs/trace-kit-core";

const payload = createSpectrumDataPayload({
  capacity: 100_000,
  xOrigin: 1520,
  xUnit: "nm",
  yUnit: "dBm",
});

for (let i = 0; i < 100_000; i += 1) {
  payload.x[i] = (i / 99_999) * 80;
  payload.y[i] = -60 + Math.sin(i * 0.05) * 20;
}
commitPayloadRevision(payload, 100_000);

const indices = new Int32Array(2048);
const count = lttb(payload.x, payload.y, payload.sampleCount, 2048, indices);
```

## Links

- [Documentation Portal](https://nelomr.github.io/trace-kit/docs/)
- [Interactive Playground (12 Views)](https://nelomr.github.io/trace-kit/)
- [GitHub Repository](https://github.com/nelomr/trace-kit)

## License

Licensed under **MPL-2.0**. See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).
