# `@nmdevs/trace-kit-vue` & `@nmdevs/trace-kit-react` API Reference

Both framework adapters expose an identical, minimal 3-symbol runtime surface (`TraceSpectrumViewer`, `useSpectrumEngine`, `snapshotDomain`) engineered for zero-overhead 60 Hz streaming, SSR safety, and WCAG 2.1 AA / EN 301 549 accessibility.

## `@nmdevs/trace-kit-vue`

Peer dependency: `vue: ^3.4.0`.

### Runtime Exports

| Symbol | Kind | Description |
|---|---|---|
| `TraceSpectrumViewer` | Component | Reactivity-isolated Vue 3 component wrapping `SpectrumEngineController`, interaction, crosshair, range selection, and WCAG `sr-only` A11y region |
| `useSpectrumEngine` | Composable | Imperative composable mounting `SpectrumEngineController` on a template ref with `shallowRef` / `markRaw` isolation and automatic `onBeforeUnmount` cleanup |
| `snapshotDomain` | Helper | Returns a fresh plain `ViewportDomain` snapshot for safe `v-model:domain` and Dual Echo Guard comparisons |

### Key TypeScript Types (`@nmdevs/trace-kit-vue`)

- `TraceSpectrumViewerProps`, `TraceSpectrumViewerEmits`, `TraceSpectrumViewerSlots`, `TraceSpectrumViewerSlotProps`
- `UseSpectrumEngineOptions`, `UseSpectrumEngineReturn`, `SpectrumEngineHandle`, `SpectrumEngineReadyEvent`, `SpectrumEnginePlatformOptions`
- `TraceViewportInteractionOptions`, `TraceCrosshairOptions`, `TraceRangeSelectionOptions`, `SpectrumA11yOptions`

---

## `@nmdevs/trace-kit-react`

Peer dependency: `react: ^18.2.0 || ^19.0.0`.

### Runtime Exports

| Symbol | Kind | Description |
|---|---|---|
| `TraceSpectrumViewer` | Component | Unmanaged-canvas React 18/19 component forwarding `SpectrumEngineHandle` ref for Path A zero-re-render streaming, Dual Echo Guard controlled `domain`, and WCAG A11y host |
| `useSpectrumEngine` | Hook | Imperative React hook bridging `SpectrumEngineController` to React via `useRef` and `useSyncExternalStore` |
| `snapshotDomain` | Helper | Returns a fresh plain `ViewportDomain` snapshot for controlled `domain` / `onDomainChange` updates |

### Key TypeScript Types (`@nmdevs/trace-kit-react`)

- `TraceSpectrumViewerProps`, `SpectrumEngineHandle`, `SpectrumEngineReadyEvent`, `SpectrumEngineSnapshot`, `SpectrumEnginePlatformOptions`
- `UseSpectrumEngineOptions`, `UseSpectrumEngineReturn`
- `TraceViewportInteractionOptions`, `TraceCrosshairOptions`, `TraceRangeSelectionOptions`, `SpectrumA11yOptions`
