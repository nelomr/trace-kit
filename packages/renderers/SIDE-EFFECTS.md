# `sideEffects: false` audit

`package.json` declares `"sideEffects": false`, which lets a bundler drop any import whose exports
go unused. That is only true while no module runs code at import time. This note records the audit
for every `.ts` file under `src/`; `test/node/side-effects-audit.test.ts` fails if a file is
missing from, or stale in, the tables below, or if any row is not `none`.

Rule applied to every file below: **no top-level side effect**. A file may contain only `import`
and `export` statements, `const` declarations of literals, regular expressions and frozen local
literals, and function or class declarations. Nothing registers, mutates, reads the environment
or touches a global at import time. `Object.freeze` over a literal declared in the same statement is
pure: it neither reaches outside the module nor can be observed by another module.

## `src/svg/`

Cold, offline path; shipped only through the `@nmdevs/trace-kit-renderers/svg` subpath.

| File | Top-level content | Side effect |
|---|---|---|
| `svg/index.ts` | re-exports | none |
| `svg/export-to-svg.ts` | constants, a regular expression, functions | none |
| `svg/normalize-scene.ts` | constants, functions | none |
| `svg/scene.ts` | type declarations only | none |
| `svg/svg-number.ts` | two constants, one function | none |
| `svg/svg-sinks.ts` | two classes | none |
| `svg/svg-writer.ts` | one class | none |
| `svg/escape-xml.ts` | one function | none |

`src/svg/` is deliberately outside the allocation-free lint block that covers `src/path/`: building
strings with template literals and arrays is the exporter's job, and it runs once per export call,
never inside a render loop.

## `src/webgl2/`

Shipped only through the `@nmdevs/trace-kit-renderers/webgl2` subpath. The GLSL sources are string
constants concatenated at module scope by template literals over other constants, which is pure:
nothing reaches a DOM or GL object at import time.

| File | Top-level content | Side effect |
|---|---|---|
| `webgl2/index.ts` | re-exports | none |
| `webgl2/webgl2-figure-renderer.ts` | one class, one function, type declarations | none |
| `webgl2/surfaces.ts` | type declarations, a frozen attribute literal, functions | none |
| `webgl2/gl-context.ts` | type declarations, numeric constants | none |
| `webgl2/shaders.ts` | numeric constants, GLSL string constants built by concatenation | none |
| `webgl2/program.ts` | type declarations, functions | none |
| `webgl2/color.ts` | two regular expressions, functions | none |
| `webgl2/trace-slot.ts` | numeric constants, one class, functions | none |
| `webgl2/upload.ts` | functions | none |
| `webgl2/frame.ts` | numeric constants, one class, functions | none |
| `webgl2/precision.ts` | one constant, one function | none |
| `webgl2/float-bits.ts` | numeric constants, two functions | none |
| `webgl2/rehydrate.ts` | one string constant, type declarations, three functions | none |

The allocation-free lint block covers the four files that run on every frame: `frame.ts`,
`upload.ts`, `precision.ts` and `float-bits.ts`. The others (`shaders`, `program`, `color`,
`surfaces`, `trace-slot` and the renderer class) are cold by construction: they compile programs,
create GL objects, parse colors and grow scratch buffers, so they are exempt.

## `src/controller/`

Shipped only through the `@nmdevs/trace-kit-renderers/controller` subpath. Coordinates `Canvas2DRenderer`
and `WebGL2FigureRenderer` without importing `src/svg/` or `src/font/`. No module touches a DOM
global, acquires a rendering context, or registers an observer at import time.

| File | Top-level content | Side effect |
|---|---|---|
| `controller/index.ts` | re-exports | none |
| `controller/types.ts` | type declarations only | none |
| `controller/hysteresis.ts` | type declarations, a frozen config literal, functions | none |
| `controller/engine-controller.ts` | numeric constants, a frozen empty array literal, helper functions, one private class, one factory function | none |
| `controller/interaction-types.ts` | type declarations only | none |
| `controller/input-normalizer.ts` | numeric constants (pointer/wheel/keyboard defaults), type declarations, pure pointer/wheel/keyboard helper functions | none |
| `controller/box-zoom-overlay.ts` | string constants, helper function, one class | none |
| `controller/invalidation-scheduler.ts` | helper functions, type declarations, one class | none |
| `controller/viewport-interaction-controller.ts` | helper functions, one private class, one factory function | none |
| `controller/crosshair-types.ts` | type declarations only | none |
| `controller/crosshair-overlay.ts` | string constants, a frozen style literal, helper functions, one private class, one factory function | none |
| `controller/crosshair-controller.ts` | frozen listener-option literals, helper functions, one private class, one factory function | none |
| `controller/broadcast-bridge.ts` | one factory function (checks `typeof BroadcastChannel` strictly at call time) | none |
| `controller/range-selection-types.ts` | type declarations only | none |
| `controller/range-selection-overlay.ts` | string constants, a frozen style literal, helper function, one private class, one factory function | none |
| `controller/range-selection-controller.ts` | a frozen listener-option literal, helper functions, one private class, one factory function | none |
| `controller/measurement-marker-types.ts` | type declarations only | none |
| `controller/measurement-marker-overlay.ts` | string constants, a frozen style literal, helper functions, one private class, one factory function | none |
| `controller/measurement-marker-controller.ts` | a frozen listener-option literal, numeric/string constants, helper functions, one private class, one factory function | none |

## `src/layout/`

| File | Top-level content | Side effect |
|---|---|---|
| `layout/figure-layout.ts` | constants, a regular expression, a frozen empty-insets literal, functions | none |
| `layout/tick-label.ts` | one function | none |
| `layout/trace-transforms.ts` | one interface, one function | none |

## `src/rules/`

| File | Top-level content | Side effect |
|---|---|---|
| `rules/decimation.ts` | a frozen selection literal, functions | none |
| `rules/guard-band.ts` | one numeric `const` | none |
| `rules/trace-style.ts` | a frozen empty dash array, one function | none |

## `src/` root

Canvas2D-facing public surface re-exported from the root entry. The root entry never reaches the
WebGL2, controller, SVG or font-data modules.

| File | Top-level content | Side effect |
|---|---|---|
| `index.ts` | re-exports | none |
| `figure-renderer.ts` | one type alias, one interface | none |
| `style.ts` | type declarations, frozen style, axis-layout and palette literals | none |
| `surface.ts` | type declarations, one function | none |

## `src/canvas2d/`

| File | Top-level content | Side effect |
|---|---|---|
| `canvas2d/axes.ts` | re-exports, functions | none |
| `canvas2d/canvas2d-renderer.ts` | numeric constants, an empty dash array literal, a decimation selection literal, type declarations, one class | none |

## `src/path/`

Allocation-free path builders shared by the Canvas2D renderer; covered by the allocation-free lint
block.

| File | Top-level content | Side effect |
|---|---|---|
| `path/build-trace-path.ts` | one function | none |
| `path/guarded-projection.ts` | functions | none |
| `path/isolated-markers.ts` | one interface, functions | none |
| `path/polyline-sink.ts` | one interface | none |

## `src/font/`

Shipped only through the `@nmdevs/trace-kit-renderers/font` subpath, except `font/family.ts`, whose plain
string constant is re-exported from the root entry. `font/index.ts` holds one module-private `let`
that is declared uninitialised: it is only assigned inside `ensureDefaultFont()` when a caller
invokes it, never at import time.

| File | Top-level content | Side effect |
|---|---|---|
| `font/family.ts` | one string constant | none |
| `font/index.ts` | re-exports, one frozen two-field literal, one uninitialised module-private `let`, one async function | none |
| `font/tracekit-inter.woff2.ts` | one base64 `data:font/woff2` URL string constant | none |

## `src/fixtures/`

Shipped only through the `@nmdevs/trace-kit-renderers/fixtures` subpath. `fixtures/scenarios.ts` builds its
scenario payloads at import time, but that construction is deterministic, pure in-memory
`TypedArray` allocation from fixed seeds and literals: it performs no I/O, reads no environment,
touches no DOM or other global and registers nothing, so an unused import can still be dropped.

| File | Top-level content | Side effect |
|---|---|---|
| `fixtures/scenarios.ts` | type declarations, numeric constants, pure payload-builder functions, deterministic in-memory `TypedArray` payload and frozen fixture-list literals | none |

## `src/color-scale-gl/`

Internal die-agnostic WebGL2 `256x1` `RGBA8` color-scale LUT texture and GLSL ES 3.00 seam shared
by `@nmdevs/trace-kit-renderers/wafer` (Step 14) and future Step 14.5 (`spectral-heatmap-engine`). Never
imported by `.`, `./font`, `./svg`, `./webgl2`, `./controller`, or `./fixtures`.

| File | Top-level content | Side effect |
|---|---|---|
| `color-scale-gl/index.ts` | re-exports | none |
| `color-scale-gl/gl-lut-context.ts` | numeric GL constants, type declarations | none |
| `color-scale-gl/lut-texture.ts` | type declarations, functions | none |
| `color-scale-gl/color-scale-glsl.ts` | type declarations, GLSL string constants, functions | none |

## `src/wafer/`

Dedicated 7th subpath shipped only through `@nmdevs/trace-kit-renderers/wafer`. Isolated from `.`,
`./font`, `./svg`, `./webgl2`, `./controller`, and `./fixtures`. `webgl2-wafer-frame.ts` is
covered by the strict allocation-free renderer hot-path ESLint rule block.

| File | Top-level content | Side effect |
|---|---|---|
| `wafer/index.ts` | re-exports | none |
| `wafer/types.ts` | type declarations, frozen default style and hysteresis literals | none |
| `wafer/canvas2d-wafer-renderer.ts` | numeric constants, dash literals, helper functions, two classes | none |
| `wafer/webgl2-wafer-shaders.ts` | GLSL string constants built by template concatenation | none |
| `wafer/webgl2-wafer-frame.ts` | numeric GL constants, type declarations, allocation-free frame functions | none |
| `wafer/webgl2-wafer-renderer.ts` | frozen context-attribute literal, helper functions, one class | none |
| `wafer/wafer-controller.ts` | numeric constants, frozen listener-option literal, helper functions, one factory function | none |

## `src/heatmap/`

Dedicated 8th subpath shipped only through `@nmdevs/trace-kit-renderers/heatmap`. Isolated from `.`,
`./font`, `./svg`, `./webgl2`, `./controller`, `./fixtures`, and `./wafer`.
`webgl2-heatmap-frame.ts` is covered by the strict allocation-free renderer hot-path ESLint rule
block.

| File | Top-level content | Side effect |
|---|---|---|
| `heatmap/index.ts` | re-exports | none |
| `heatmap/types.ts` | type declarations, frozen default style and hysteresis literals | none |
| `heatmap/canvas2d-heatmap-renderer.ts` | dash literals, helper functions, two classes | none |
| `heatmap/webgl2-heatmap-shaders.ts` | GLSL string constants built by template concatenation | none |
| `heatmap/webgl2-heatmap-texture.ts` | numeric constant, helper functions, one class | none |
| `heatmap/webgl2-heatmap-frame.ts` | numeric GL constants, type declarations, allocation-free frame functions | none |
| `heatmap/webgl2-heatmap-renderer.ts` | frozen context-attribute literal, helper functions, one class | none |
| `heatmap/heatmap-controller.ts` | numeric constants, frozen listener-option literal, helper functions, one factory function | none |

## Font data

`src/font/index.ts` exports `TRACEKIT_INTER_EMBEDDED_FONT`, a frozen two-field literal. The font
entry was already a separate subpath, so the embedded data never loads with the root entry or the
exporter; the exporter receives it only when a caller passes it as `embedFont`.
