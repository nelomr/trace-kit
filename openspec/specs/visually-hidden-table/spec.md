# Capability: visually-hidden-table

> Zero-CSS-dependency frozen inline `sr-only` semantic `<table>` (`[data-trace-kit-a11y-table]`) rendered as an isolated sibling of `[data-trace-kit-surface]` in both `@nmdevs/trace-kit-vue` and `@nmdevs/trace-kit-react`, updated strictly on a debounced/settled cadence, frozen during continuous 60 Hz Path A streaming, and deterministic across Node SSR and client hydration.

## Requirements

### Requirement: Zero-CSS-Dependency Frozen Inline `sr-only` Semantic Table
When `a11y !== false`, `<TraceSpectrumViewer>` MUST render a visually hidden semantic `<table>` inside a sibling container (`[data-trace-kit-a11y-table]`) placed after `[data-trace-kit-surface]` inside `[data-trace-kit-viewer]`. Visual hiding MUST be applied via a module-level frozen inline style object (`position: "absolute"`, `width: "1px"`, `height: "1px"`, `padding: "0"`, `margin: "-1px"`, `overflow: "hidden"`, `clip: "rect(0, 0, 0, 0)"`, `whiteSpace: "nowrap"`, `border: "0"`) so consumers require zero external CSS imports for visually hidden accessibility compliance.

The table MUST contain:
1. A `<caption>` element displaying `projection.caption` (global visible-window summary).
2. A `<thead>` row of `<th scope="col">` header cells matching `projection.columns`.
3. A `<tbody>` of `<tr>` / `<td>` point-pair envelope rows from `projectA11yTable(...)`, bounded to `<= maxRows` (default `32`, hard cap `<= 256`), including explicit gap rows for all-`NaN` buckets and partial-gap indicators for partial-`NaN` buckets.

#### Scenario: Semantic table renders caption, scoped column headers, and bounded rows with inline sr-only styles
- **GIVEN**: `<TraceSpectrumViewer>` mounted with a `10_000`-sample `SpectrumDataPayload` (`xUnit: "nm"`, `yUnit: "dBm"`) and `a11y={{ maxRows: 24 }}`
- **WHEN**: `[data-trace-kit-a11y-table]` is queried in the DOM
- **THEN**: it is a sibling of `[data-trace-kit-surface]`, carries inline visually-hidden styles (`width: 1px`, `height: 1px`, `overflow: hidden`), contains a `<table>` with a non-empty `<caption>`, `<th scope="col">` headers including `"nm"` and `"dBm"`, and `tbody tr` count `<= 24`

### Requirement: Debounced Settlement Cadence and Freeze During Continuous 60 Hz Path A Streaming
The `sr-only` table MUST NOT recompute or mutate the DOM on every animation frame during active pointer/wheel gestures or continuous 60 Hz Path A streaming:
1. **Active gestures**: While `gestureState !== "idle"`, table recomputation MUST be deferred until the gesture returns to `"idle"` and `debounceMs` (default `300`) elapses.
2. **Continuous 60 Hz Path A streaming**: When a consumer mutates `payload.y` in place and invokes `commitPayloadRevision(payload, count)` + `handle.requestRender()` at 60 Hz without changing the `data`/`traces`/`revision`/`domain` props, the `sr-only` table MUST remain frozen on its last settled snapshot — triggering `0` DOM mutations to `[data-trace-kit-a11y-table]` and `0` outer `<TraceSpectrumViewer>` re-renders — so screen-reader virtual cursors never thrash.
3. **Refresh triggers**: The `sr-only` table MUST refresh (after `debounceMs`, or synchronously on initial render) when:
   - a discrete `data`, `traces`, or `revision` prop update occurs (e.g., when streaming pauses and the host commits a settled revision),
   - the viewport domain changes and settles (`onInvalidate` with `phase: "settled"` or controlled `domain` prop change while `gestureState === "idle"`), or
   - `a11y` options (`maxRows`, `xPrecision`, `yPrecision`) change.

#### Scenario: 60 Hz Path A streaming keeps sr-only table frozen and outer viewer at zero re-renders until pause/settle
- **GIVEN**: a mounted `<TraceSpectrumViewer>` (in both `@nmdevs/trace-kit-vue` and `@nmdevs/trace-kit-react`) with a render counter on the viewer/parent and a `MutationObserver` (or snapshot spy) on `[data-trace-kit-a11y-table]`
- **WHEN**: `60` consecutive Path A frames mutate `payload.y` in place, call `commitPayloadRevision(payload, n)`, and invoke `handle.requestRender()`
- **THEN**: outer `<TraceSpectrumViewer>` performs `0` additional renders, `[data-trace-kit-a11y-table]` performs `0` DOM mutations during the `60`-frame burst, and subsequently bumping the `revision` prop (stream pause) or settling a viewport pan refreshes the `<table>` rows to reflect the updated spectrum values after `debounceMs`

#### Scenario: Continuous drag-pan gesture defers table update until gesture settles and debounceMs elapses
- **GIVEN**: a mounted `<TraceSpectrumViewer>` with `a11y={{ debounceMs: 300 }}` and fake timers
- **WHEN**: a pointer drag emits `20` `pointermove` frames while `gestureState === "panning"`, then `pointerup` transitions `gestureState` back to `"idle"`
- **THEN**: `0` table updates occur during the `20` `pointermove` frames, `0` updates occur immediately at `pointerup + 100 ms`, and exactly `1` table update commits at `pointerup + 300 ms` with rows bounded to the new visible domain

### Requirement: Isolated Subtree Reactivity Without Outer Viewer Re-Renders or Build-Gate Violations
Updates to `[data-trace-kit-a11y-table]` and `[data-trace-kit-a11y-live]` MUST be isolated inside a dedicated child component so the outer `<TraceSpectrumViewer>` never re-renders and `[data-trace-kit-surface]` canvases are never touched:
- **`@nmdevs/trace-kit-react`**: MUST isolate the a11y DOM inside `<A11yHost>` (`packages/react/src/a11y-host.ts`) subscribed via `useSyncExternalStore` over a ref-owned debounced store, with **zero `useState`** calls anywhere in `packages/react/src/*.ts`.
- **`@nmdevs/trace-kit-vue`**: MUST isolate the a11y DOM inside `/*#__PURE__*/ defineComponent` `<A11yRegion>` (`packages/vue/src/a11y-region.ts`) backed exclusively by `shallowRef` and shallow watchers, with **zero `{ deep: true }`** watchers and **zero Vue 3.5-only `useId()`** calls.

#### Scenario: Debounced a11y table refresh re-renders only the isolated a11y sibling and preserves canvas references
- **GIVEN**: a mounted `<TraceSpectrumViewer>` with render-count instrumentation on the outer component and captured DOM references to `<canvas>` child element(s) inside `[data-trace-kit-surface]`
- **WHEN**: a keyboard pan settles and triggers a debounced a11y table + live-region refresh
- **THEN**: `[data-trace-kit-a11y-table]` updates its `<caption>` and `<tbody>` rows, outer `<TraceSpectrumViewer>` re-render count remains `0` post-mount, and the `<canvas>` DOM references inside `[data-trace-kit-surface]` are strictly identical (`===`)

### Requirement: Byte-Identical SSR and Zero-Warning Client Hydration
When `data` or `traces` is supplied on initial render with `a11y !== false`, both `@nmdevs/trace-kit-vue` (`renderToString` + `createSSRApp`) and `@nmdevs/trace-kit-react` (`renderToString` + `hydrateRoot`) MUST render deterministic initial `<table>` markup on the server using `projectA11yTable` and hydrate on the client with zero hydration mismatch warnings.

#### Scenario: SSR table markup hydrates with zero warnings in both Vue and React
- **GIVEN**: a committed `SpectrumDataPayload` and explicit `domain` passed to `<TraceSpectrumViewer>` in Node SSR (`renderToString`), then injected into a DOM container and hydrated on the client
- **WHEN**: `createSSRApp(...).mount(el)` (Vue) and `hydrateRoot(el, ...)` (React) execute with warning/error spies attached
- **THEN**: SSR HTML already includes `[data-trace-kit-a11y-table]` with `<caption>`, `<thead>`, and `<tbody>` rows, client hydration produces `0` mismatch warnings/errors, and the post-hydration table matches the server-rendered table without flicker
