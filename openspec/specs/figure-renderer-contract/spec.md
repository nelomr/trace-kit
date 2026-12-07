# Capability: figure-renderer-contract

> `FigureRenderer` is the lifecycle-shaped, interaction-free interface every backend implements. This
> capability governs the interface only, not the Canvas2D backend body (see `canvas2d-trace-rendering`
> and `canvas2d-axes-grid`). The caller-selectable decimation surface (`setDecimation`, see
> `selectable-decimation`) is part of the shared interface every backend inherits, not a Canvas2D-local option.

## Requirements

### Requirement: `FigureRenderer` Is Lifecycle-Shaped and Excludes Interaction
`@nmdevs/trace-kit-renderers` MUST export a `FigureRenderer` interface whose members are exactly:
`kind` (readonly `FigureRendererKind`), `disposed` (readonly `boolean`), `transform` (readonly
`ViewportTransform`), `setData(payload)`, `setTraces(collection)`, `setDomain(xMin, xMax, yMin,
yMax)`, `resize(width, height, dpr)`, `render()`, `clear()`, `dispose()`, and
`setDecimation(selection)`. `FigureRenderer` MUST NOT declare a member for pointer events,
hit-testing, or value formatting/readout. No member of the interface MUST accept or return a
backend-specific type (`CanvasRenderingContext2D`, `Path2D`, `HTMLCanvasElement`,
`OffscreenCanvas`, `WebGL2RenderingContext`, `WebGLProgram`, `WebGLBuffer`, `WebGLTexture`); the
drawing surface enters only through a concrete class's constructor, which is not part of the
interface. `setDecimation`'s parameter MUST be typed only as `DecimationSelection | undefined`, a
plain core type carrying no backend-specific type. `FigureRendererKind` MUST remain exactly
`"canvas2d" | "webgl2"`.

#### Scenario: The interface member list matches exactly
- **GIVEN**: the compiled `FigureRenderer` type declaration
- **WHEN**: its member names are enumerated
- **THEN**: the set is exactly `{kind, disposed, transform, setData, setTraces, setDomain, resize,
  render, clear, dispose, setDecimation}`, with no additional member

#### Scenario: No interaction member exists on the interface
- **GIVEN**: the compiled `FigureRenderer` type declaration
- **WHEN**: its members are inspected for a pointer, hit-test, or value-formatting concern (for
  example a member named or shaped like `onPointerMove`, `hitTest`, or `formatValue`)
- **THEN**: no such member exists

#### Scenario: No member signature references a backend-specific type
- **GIVEN**: the compiled `FigureRenderer` type declaration
- **WHEN**: every parameter and return type across all eleven members is inspected
- **THEN**: none references `CanvasRenderingContext2D`, `Path2D`, `HTMLCanvasElement`,
  `OffscreenCanvas`, `WebGL2RenderingContext`, `WebGLProgram`, `WebGLBuffer` or `WebGLTexture`

#### Scenario: Both shipped backends satisfy the interface
- **GIVEN**: `Canvas2DRenderer` and `WebGL2FigureRenderer`
- **WHEN**: `tsc --noEmit` checks `const a: FigureRenderer = canvas2dInstance` and
  `const b: FigureRenderer = webgl2Instance`
- **THEN**: both type-check with no member added, removed, or re-typed on the interface, and both
  `setDecimation` implementations accept the identical `DecimationSelection | undefined`
  parameter type

### Requirement: `setDecimation` Widens the Shared Surface Every Backend Inherits
`FigureRenderer.setDecimation(selection: DecimationSelection | undefined): void` MUST be declared
on the interface itself, not only on a backend's options or any other backend-local configuration
surface. A fixture backend that implements every other `FigureRenderer` member but omits
`setDecimation` MUST NOT type-check as a `FigureRenderer`. The member's JSDoc MUST state that
`undefined` restores **the backend's default**, name both defaults (Canvas2D: LTTB at the
viewport-derived threshold `min(sampleCount, max(2, ceil(plotWidth * 2)))`; WebGL2: the full
payload with no CPU decimation), state that an explicit selection decimates identically on both,
and state that the call invalidates the decimated result and does not draw. The JSDoc MUST NOT
describe LTTB at the viewport-derived threshold as the default of every backend.

#### Scenario: Omitting setDecimation fails the interface check
- **GIVEN**: a fixture class implementing every `FigureRenderer` member except `setDecimation`
- **WHEN**: `tsc --noEmit` checks the fixture against `FigureRenderer`
- **THEN**: it fails to compile, naming `setDecimation` as missing

#### Scenario: setDecimation's parameter type is the shared core selection type
- **GIVEN**: the compiled `FigureRenderer` type declaration
- **WHEN**: `setDecimation`'s parameter type is inspected
- **THEN**: it is exactly `DecimationSelection | undefined` from `@nmdevs/trace-kit-core`, with no
  Canvas2D-specific, WebGL2-specific, or backend-local type substituted or unioned in

#### Scenario: The JSDoc records the per-engine default
- **GIVEN**: the source of `packages/renderers/src/figure-renderer.ts`
- **WHEN**: the JSDoc block of `setDecimation` is read
- **THEN**: it contains the words "backend's default", mentions both "Canvas2D" and "WebGL2", and
  does not contain the phrase "restores the default (LTTB at the viewport-derived threshold)"

### Requirement: `setData` Retains a Structural Reference and Never Draws
`setData(payload: SpectrumDataPayload): void` MUST retain a reference to `payload` for later use
by `render()`. It MUST NOT construct, mutate, copy, or place any of the payload's buffers in a
transfer list, and it MUST NOT issue any drawing-surface call.

#### Scenario: setData issues no drawing call
- **GIVEN**: a `Canvas2DRenderer` constructed with a fake `TraceDrawingContext` that records every
  call made on it
- **WHEN**: `setData(payload)` is called
- **THEN**: the fake context records zero calls

#### Scenario: setData does not copy or mutate the payload's buffers
- **GIVEN**: a payload whose `x` and `y` buffers are tagged with a reference identity probe
- **WHEN**: `setData(payload)` is called and then `payload` is inspected
- **THEN**: `payload.x` and `payload.y` are the identical object references passed in, unchanged

### Requirement: The Renderer Owns Payload Staleness by Comparing `revision`
`render()` MUST determine whether decimation and tick generation need to re-run by comparing the
current `payload.revision` (read fresh on every `render()` call, not cached from `setData`)
against the revision that produced the currently held decimated index set. A payload mutated in
place via `commitPayloadRevision` between two `render()` calls, with no intervening `setData`
call, MUST be picked up by the next `render()`.

#### Scenario: A payload mutated without a new setData call is picked up on the next render
- **GIVEN**: a renderer that has called `setData(payload)` once and `render()` once at
  `payload.revision === 1`
- **WHEN**: `commitPayloadRevision` bumps the same payload to `revision === 2` and `render()` is
  called again, with no further `setData` call
- **THEN**: the decimation function is invoked again for the second `render()` call

#### Scenario: An unchanged revision does not re-trigger decimation
- **GIVEN**: a renderer that has rendered once at a fixed `payload.revision` and a fixed
  `transform`
- **WHEN**: `render()` is called 59 more times with no change to `payload.revision` and no
  intervening `resize`/`setDomain` call
- **THEN**: the decimation function is invoked exactly once across all 60 calls

### Requirement: `resize` and `setDomain` Recompute the Transform and Paint Nothing
`resize(width, height, dpr)` MUST resize the backing store to
`round(width * dpr) x round(height * dpr)` device pixels and recompute `transform`. It MUST NOT
issue any drawing-surface call. `setDomain(xMin, xMax, yMin, yMax)` MUST recompute `transform`
for the new visible window and MUST NOT issue any drawing-surface call. `xMin` and `xMax` MUST be
interpreted as absolute physical X, the space of `payload.xOrigin + payload.x[i]`, never as offsets
from a payload's `xOrigin`; the same holds for the X domain a renderer seeds from
`setTraces(collection)` (`collection.xDomainMin`/`xDomainMax`). `yMin` and `yMax` MUST update the
Y domain whenever `options.yAxes` is omitted or contains a single explicit axis (`yAxes.length === 1`,
preserving its `id`, `scaleKind`, and `side`), and MUST leave registered Y domains unchanged when
`options.yAxes.length > 1`. The renderer MUST place every
trace by converting through that trace's own `xOrigin` (`viewport-transform`), so a payload with
`xOrigin = 1550` is visible under `setDomain(1550, 1551, ...)`, and the same call shows a payload
with `xOrigin = 0` only where its absolute X lies in `[1550, 1551]`. Both methods MUST invalidate
the currently held decimated index set and the currently held tick values, so the next `render()`
recomputes them. The JSDoc of `setDomain` and `setTraces` MUST state that X bounds are absolute.

#### Scenario: resize paints nothing
- **GIVEN**: a `Canvas2DRenderer` wired to a fake `TraceDrawingContext` that records calls
- **WHEN**: `resize(800, 600, 2)` is called
- **THEN**: the fake context records zero calls, and `surface.width === 1600` and
  `surface.height === 1200`

#### Scenario: setDomain paints nothing
- **GIVEN**: a `Canvas2DRenderer` wired to a fake `TraceDrawingContext` that records calls
- **WHEN**: `setDomain(0, 10, -1, 1)` is called
- **THEN**: the fake context records zero calls

#### Scenario: resize invalidates the decimated index set
- **GIVEN**: a renderer that has rendered once, producing a decimated index set at the previous
  backing-store size
- **WHEN**: `resize` changes the backing-store width and `render()` is called again
- **THEN**: the decimation function is invoked again on that `render()` call

#### Scenario: setDomain bounds are absolute X
- **GIVEN**: a renderer holding a payload with `xOrigin: 1550` and offsets `[0, 0.5, 1]`, and
  `setDomain(1550, 1551, -1, 1)` applied
- **WHEN**: `renderer.transform` is read
- **THEN**: `transform.xDomainMin === 1550`, `transform.xDomainMax === 1551`,
  `transform.xOffsetMin === 0`, and the sample at offset `0.5` projects to the horizontal centre of
  the plot area

#### Scenario: The same absolute window selects different payloads by their origins
- **GIVEN**: two renderers, one holding a payload with `xOrigin: 1550` and offsets `[0, 1]`, one
  holding a payload with `xOrigin: 0` and offsets `[0, 1]`, both with `setDomain(1550, 1551, ...)`
- **WHEN**: each projects its samples
- **THEN**: the first renderer's samples project to the left and right plot edges, and the second
  renderer's samples project far outside the plot area (absolute `0` and `1` lie outside
  `[1550, 1551]`)

#### Scenario: setTraces seeds the absolute collection domain
- **GIVEN**: a collection with `xDomainMin: 0`, `xDomainMax: 299` holding a payload with
  `xOrigin: 1000` and offsets `-1000..-701`
- **WHEN**: `setTraces(collection)` and `resize` are applied
- **THEN**: the trace's transform has `xDomainMin === 0`, `xDomainMax === 299` and
  `xOffsetMin === -1000`

### Requirement: Post-`dispose()` Calls Are No-Ops, Never Throws
`dispose()` MUST be idempotent: a second and subsequent call MUST change nothing and MUST NOT
throw. After `dispose()` has run once, every other `FigureRenderer` method MUST be a no-op — it
MUST NOT throw and MUST NOT issue any drawing-surface call — and `disposed` MUST read `true` and
MUST NOT revert to `false`.

#### Scenario: A queued render after dispose performs no drawing call and does not throw
- **GIVEN**: a renderer wired to a fake `TraceDrawingContext`, with `dispose()` already called
- **WHEN**: `render()` is called afterward
- **THEN**: no exception is thrown, and the fake context records zero calls

#### Scenario: disposed is true and stays true
- **GIVEN**: a renderer with `dispose()` called once
- **WHEN**: `disposed` is read, `dispose()` is called a second time, and `disposed` is read again
- **THEN**: both reads return `true`, and the second `dispose()` call throws nothing

#### Scenario: Every method is a no-op after dispose
- **GIVEN**: a disposed renderer
- **WHEN**: `setData`, `setDomain`, `resize`, `render`, and `clear` are each called once
- **THEN**: none throws, and the fake drawing context records zero calls across all five calls

### Requirement: Construction Accepts `HTMLCanvasElement | OffscreenCanvas` Without an Unsafe Cast
`Canvas2DRenderer`'s constructor MUST accept a `Canvas2DSurface` (`HTMLCanvasElement |
OffscreenCanvas`) and MUST acquire a 2D drawing context from it without using `any`, `as any`,
`as unknown as`, or a suppressing type assertion of any kind. Construction MUST throw
synchronously when `getContext("2d")` returns `null`.

#### Scenario: Both surface arms type-check as valid constructor arguments
- **GIVEN**: two fixture values, one typed `HTMLCanvasElement` and one typed `OffscreenCanvas`
- **WHEN**: each is passed to the `Canvas2DRenderer` constructor under `tsc --noEmit`
- **THEN**: both type-check with no assertion in the fixture or in the constructor's
  implementation

#### Scenario: A null 2D context throws synchronously at construction
- **GIVEN**: a surface whose `getContext("2d")` returns `null` (the happy-dom default)
- **WHEN**: `new Canvas2DRenderer({ surface })` is called
- **THEN**: it throws synchronously, before any other constructor side effect completes

#### Scenario: No unsafe cast appears in the acquisition code
- **GIVEN**: `packages/renderers/src/surface.ts`
- **WHEN**: the file is scanned for `: any`, `as any`, `<any>`, `Record<string, any>`, `as never`,
  and `as unknown as`
- **THEN**: none of these patterns appears

### Requirement: `WebGL2FigureRenderer` Conforms to the Shared Lifecycle Rules
The shared lifecycle requirements of this capability MUST hold for `WebGL2FigureRenderer`, with
"drawing-surface call" read as "any call on the recording GL context or either 2D context (underlay or overlay)
that paints, uploads or draws", and "the decimation function is invoked" read, for its default
path, as "the trace's X and Y are uploaded":

- `setData` and `setTraces` issue no GL call at all: GL objects of a replaced trace set are released
  at the start of the next `render()` (before the new set's objects are created) or in `dispose()`.
- `setData` and `setTraces` retain the payload or collection by reference, never copy, mutate or
  transfer its buffers, and perform no GL draw, upload or paint call.
- `render()` compares `payload.revision` fresh on every call; an in-place
  `commitPayloadRevision` between two `render()` calls with no `setData` is picked up by the next
  `render()` (re-upload); an unchanged revision re-uploads nothing across 59 further calls.
- `resize` sets the backing stores to `round(width * dpr) x round(height * dpr)`, recomputes
  `transform`, and issues no draw, upload or paint call; `setDomain` recomputes `transform` and
  issues none.
- After `dispose()`, every method is a no-op that issues no GL or 2D call and throws nothing, a
  second `dispose()` changes nothing, and `disposed` stays `true`.

#### Scenario: setData issues no GL or 2D call
- **GIVEN**: a renderer over the recording GL and 2D fakes after construction, with their call
  counts noted
- **WHEN**: `setData(payload)` is called
- **THEN**: both fakes' call counts are unchanged

#### Scenario: setData neither copies nor mutates the buffers
- **GIVEN**: a payload whose `x` and `y` carry identity probes
- **WHEN**: `setData(payload)` is called and `payload` is inspected
- **THEN**: `payload.x` and `payload.y` are the identical objects, unchanged

#### Scenario: An in-place revision bump is picked up without setData
- **GIVEN**: a renderer that rendered at `revision === 1`
- **WHEN**: `commitPayloadRevision` bumps it to `2` and `render()` runs
- **THEN**: X and Y are uploaded again

#### Scenario: An unchanged revision uploads once across 60 renders
- **GIVEN**: a renderer rendering a fixed payload and transform
- **WHEN**: `render()` is called 60 times
- **THEN**: exactly one X upload and one Y upload are recorded

#### Scenario: resize and setDomain paint nothing
- **GIVEN**: the recording fakes
- **WHEN**: `resize(800, 600, 2)` and `setDomain(0, 10, -1, 1)` are called
- **THEN**: no draw, upload or paint call is recorded, and both canvases are `1600 x 1200`

#### Scenario: Every method is a no-op after dispose
- **GIVEN**: a disposed renderer
- **WHEN**: `setData`, `setTraces`, `setDomain`, `resize`, `render`, `clear` and `setDecimation`
  are each called, and `dispose()` is called again
- **THEN**: none throws, no GL or 2D call is recorded, and `disposed` is `true`

### Requirement: Construction Surface Rules Are Per Backend and Never Unsafe-Cast
Each concrete backend's constructor MUST acquire its contexts without `any`, `as any`,
`as unknown as`, or a suppressing assertion, and MUST throw synchronously when a required context
is unavailable. `Canvas2DRenderer` requirements on `Canvas2DSurface` are unchanged;
`WebGL2FigureRenderer`'s are stated in `webgl2-plot-surface`.

#### Scenario: Neither backend's acquisition code contains an unsafe cast
- **GIVEN**: `packages/renderers/src/surface.ts` and the `webgl2` surface-acquisition module
- **WHEN**: both are scanned for `: any`, `as any`, `<any>`, `, any>`, `as never` and
  `as unknown as`
- **THEN**: none of these patterns appears

### Requirement: Single-Entry Explicit `yAxes` Honors `setDomain` Y Bounds While Multi-Axis Registrations Stay Fixed
Both `Canvas2DRenderer` and `WebGL2FigureRenderer` MUST apply the following Y-domain resolution rules for `setDomain(xMin, xMax, yMin, yMax)` without adding, removing, or re-typing any member on the frozen 11-member `FigureRenderer` interface:
1. **Implicit Y axis (`options.yAxes === undefined`)**: unchanged — a synthetic linear left axis tracks `setDomain`'s `yMin`/`yMax` (default `[-1, 1]`).
2. **Single explicit Y axis (`options.yAxes.length === 1`)**:
   - At construction, the renderer MUST seed its internal `#yDomainMin` and `#yDomainMax` from `options.yAxes[0].domainMin` and `options.yAxes[0].domainMax`, so callers that never invoke `setDomain` observe identical transforms and rendering.
   - When `setDomain(xMin, xMax, yMin, yMax)` is subsequently called, `#resolveYAxes()` MUST project that single axis registration using the updated `[yMin, yMax]` while preserving its registered `id`, `scaleKind` (linear or `Y_SCALE_KIND_LOG`), and `side`.
   - If the single explicit axis uses `scaleKind: Y_SCALE_KIND_LOG` and `setDomain` receives `yMin <= 0` or non-finite bounds, `createViewportTransform` MUST still throw `RangeError` (preserving `scale-logarithmic-transform`).
3. **Multi-axis explicit registrations (`options.yAxes.length > 1`)**:
   - Each registered axis MUST retain its construction-time `[domainMin, domainMax]` across `setDomain(xMin, xMax, yMin, yMax)` calls; `setDomain` updates only `[xMin, xMax]` across all axes.

#### Scenario: Single explicit log-Y axis updates its transform on setDomain in both Canvas2D and WebGL2
- **GIVEN**: a `Canvas2DRenderer` and a `WebGL2FigureRenderer`, each constructed with `yAxes: [{ id: "power", scaleKind: Y_SCALE_KIND_LOG, domainMin: 1e-3, domainMax: 1e3, side: AXIS_SIDE_LEFT }]`
- **WHEN**: `setDomain(1550, 1551, 1e-1, 1e2)` is called on both renderers
- **THEN**: both renderers' `transform` reflect `xDomainMin === 1550`, `xDomainMax === 1551`, `yDomainMin === 1e-1`, `yDomainMax === 1e2`, `yScaleKind === Y_SCALE_KIND_LOG`, `yLogDomainMin === -1`, and zero drawing-surface calls are issued

#### Scenario: Single explicit log-Y axis preserves construction bounds before any setDomain call
- **GIVEN**: a `Canvas2DRenderer` constructed with `yAxes: [{ id: "power", scaleKind: Y_SCALE_KIND_LOG, domainMin: 1e-2, domainMax: 1e4, side: AXIS_SIDE_LEFT }]`
- **WHEN**: `resize(800, 400, 1)` is called without calling `setDomain`
- **THEN**: `renderer.transform.yDomainMin === 1e-2` and `renderer.transform.yDomainMax === 1e4`

#### Scenario: Single explicit log-Y axis rejects non-positive yMin via RangeError
- **GIVEN**: a `Canvas2DRenderer` or `WebGL2FigureRenderer` constructed with a single `Y_SCALE_KIND_LOG` axis `[1, 1000]`
- **WHEN**: `setDomain(0, 100, 0, 1000)` or `setDomain(0, 100, -5, 1000)` is called
- **THEN**: `setDomain` throws `RangeError` from `createViewportTransform`

#### Scenario: Multi-axis explicit yAxes retains construction-time Y domains across setDomain
- **GIVEN**: a `Canvas2DRenderer` or `WebGL2FigureRenderer` constructed with two explicit Y axes `[{ id: "log", scaleKind: Y_SCALE_KIND_LOG, domainMin: 1, domainMax: 1000, side: AXIS_SIDE_LEFT }, { id: "lin", scaleKind: Y_SCALE_KIND_LINEAR, domainMin: -1, domainMax: 1, side: AXIS_SIDE_LEFT }]`
- **WHEN**: `setDomain(0, 100, -1, 1)` is called
- **THEN**: no `RangeError` is thrown, X updates to `[0, 100]`, and the primary log axis remains `[1, 1000]` while the secondary linear axis remains `[-1, 1]`

#### Scenario: FigureRenderer interface remains strictly frozen at 11 members
- **GIVEN**: `packages/renderers/src/figure-renderer.ts` after implementing single-axis explicit `yAxes` updates
- **WHEN**: `packages/renderers/test/node/figure-renderer-shape.test.ts` runs
- **THEN**: the member set of `FigureRenderer` is unchanged and equals `{kind, disposed, transform, setData, setTraces, setDomain, resize, render, clear, dispose, setDecimation}`
