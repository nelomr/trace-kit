# `@nmdevs/trace-kit-renderers`

Headless dual-engine **Canvas2D**, **WebGL2** (instanced quads, `R32F`/`RG8` float textures, context-loss recovery), **SVG vector export**, **engine hysteresis controller**, **SEMI Wafer Die Map**, and **2D Spectral Heatmap** renderers for TraceKit.

## Entrypoints (`"sideEffects": false`)

| Subpath | Contents |
|---|---|
| `@nmdevs/trace-kit-renderers` | `Canvas2DRenderer` |
| `@nmdevs/trace-kit-renderers/webgl2` | `WebGL2FigureRenderer`, context rehydration |
| `@nmdevs/trace-kit-renderers/controller` | `createSpectrumEngineController`, `createViewportInteractionController`, `createCrosshairOverlayController`, `createSelectionOverlayController`, `createMeasurementMarkerController` |
| `@nmdevs/trace-kit-renderers/wafer` | `Canvas2DWaferRenderer`, `WebGL2WaferRenderer`, `createWaferMapController` |
| `@nmdevs/trace-kit-renderers/heatmap` | `Canvas2DHeatmapRenderer`, `WebGL2HeatmapRenderer`, `createHeatmapController` |
| `@nmdevs/trace-kit-renderers/svg` | Publication-grade `exportToSvg` |
| `@nmdevs/trace-kit-renderers/font` | Embedded Inter font metrics (SIL OFL 1.1) |
| `@nmdevs/trace-kit-renderers/fixtures` | Deterministic render scenario fixtures |

## Installation

```bash
pnpm add @nmdevs/trace-kit-core @nmdevs/trace-kit-renderers
```

## Quickstart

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
const interaction = createViewportInteractionController({ controller });

const payload = createSpectrumDataPayload({ capacity: 64_000, xOrigin: 1520, xUnit: "nm", yUnit: "dBm" });
commitPayloadRevision(payload, 64_000);
controller.setData(payload);
controller.setDomain(1520, 1600, -80, 0);
controller.render();

// On teardown:
// interaction.dispose();
// controller.dispose();
```

## Links

- [Documentation Portal](https://nelomr.github.io/trace-kit/docs/)
- [Interactive Playground (12 Views)](https://nelomr.github.io/trace-kit/)
- [GitHub Repository](https://github.com/nelomr/trace-kit)

## License

Licensed under **MPL-2.0**. See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).
