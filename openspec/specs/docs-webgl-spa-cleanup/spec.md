# Capability: docs-webgl-spa-cleanup

> Changes: `docs-portal` (Step 15)

## Requirements

### Requirement: Deterministic Controller Disposal and WebGL2 Context Release Helper
`apps/docs` MUST provide a shared, pure-TypeScript cleanup utility (`releaseContainerWebGLContexts` / `disposeDemoResources`) used by every interactive demo component (Vue, React island, and Vanilla) during teardown (`onBeforeUnmount` / React effect cleanup). On teardown, the helper MUST:
1. Dispose the active TraceKit controller(s) (`SpectrumEngineController`, `WaferMapController`, `HeatmapController`, `CrosshairController`, `RangeSelectionController`, `MeasurementMarkerController`) and cancel any pending `requestAnimationFrame` handle.
2. Locate every `<canvas>` element inside the demo container prior to DOM removal and, for any canvas backed by a `webgl2` or `webgl` context that is not already lost, acquire the `WEBGL_lose_context` extension and invoke `loseContext()` to immediately free the browser GPU context slot.
3. Be strictly idempotent: calling teardown multiple times MUST NOT throw or double-invoke `loseContext()` on an already-lost context.

#### Scenario: Teardown disposes controller and calls WEBGL_lose_context.loseContext on active canvases
- **GIVEN**: a mounted demo container holding a `<canvas>` whose mocked WebGL2 context reports `isContextLost() === false` and returns a `WEBGL_lose_context` extension with a `loseContext` spy, paired with a TraceKit controller carrying a `destroy` spy
- **WHEN**: `disposeDemoResources` executes during `onBeforeUnmount`
- **THEN**: `controller.destroy()` is called exactly once, `loseContext()` is called exactly once on the canvas context, and no error is thrown

#### Scenario: Repeated teardown calls are idempotent and skip already-lost contexts
- **GIVEN**: a demo container whose WebGL2 context reports `isContextLost() === true` after the first teardown
- **WHEN**: `disposeDemoResources` is called a second time (e.g. React StrictMode double-cleanup or repeated SPA route teardown)
- **THEN**: `loseContext()` is NOT called a second time and no exception is thrown

### Requirement: Bounded Active WebGL Contexts Across Repeated SPA Route Transitions
Navigating repeatedly across interactive documentation routes in VitePress SPA mode (20+ mount/unmount cycles exceeding the typical ~16 browser WebGL context limit) MUST keep the net active unreleased WebGL context count bounded to the currently mounted page's demos (0 leaked contexts after unmount). Every interactive demo component in `apps/docs` MUST wire `disposeDemoResources` in `onBeforeUnmount` (Vue) or effect cleanup (React island).

#### Scenario: 24 consecutive mount/unmount SPA navigation cycles leak zero WebGL contexts
- **GIVEN**: a Vitest `happy-dom` lifecycle test tracking active vs. released WebGL2 contexts via a custom canvas context factory across 24 consecutive mount/unmount transitions of interactive docs demo components
- **WHEN**: all 24 mount/unmount cycles complete
- **THEN**: every created controller has been disposed, every created WebGL2 context has received `WEBGL_lose_context.loseContext()`, and the leaked active context count is `0`
