# Capability: aria-canvas-semantics

> Standardized container ARIA semantics (`role="region"`, `aria-roledescription`, `aria-label`, optional prop-derived deterministic `aria-describedby`), `aria-hidden="true"` unmanaged canvas surface shielding, WCAG 2.4.3 `tabIndex` gating, and debounced `aria-live="polite"` announcements shared with 1:1 parity across `@nmdevs/trace-kit-vue` and `@nmdevs/trace-kit-react`.

## Requirements

### Requirement: Accessible Outer Region Semantics Without Masking Descendant AT Tree
When `a11y` is not explicitly disabled (`a11y !== false`), `<TraceSpectrumViewer>` in both `@nmdevs/trace-kit-vue` and `@nmdevs/trace-kit-react` MUST apply the following ARIA semantics to the outer `[data-trace-kit-viewer]` container:
1. `role="region"` by default (MUST NOT set `role="img"` on `[data-trace-kit-viewer]`, because `role="img"` suppresses descendant `<table>`, `aria-live`, and interactive overlay controls in Safari/VoiceOver and NVDA).
2. `aria-roledescription` defaulting to `"interactive spectrum chart"` (configurable via `SpectrumA11yOptions.roleDescription`).
3. `aria-label` defaulting to a non-empty descriptive label (`"Spectrum chart"`, configurable via `SpectrumA11yOptions.label` or explicit consumer `aria-label` attribute).
4. Optional `aria-describedby` derived strictly from consumer-supplied `id` or `SpectrumA11yOptions.descriptionId` (e.g., pointing to a deterministic ID such as `${id}-a11y-desc` or consumer `descriptionId`). The adapters MUST NOT generate IDs via module-level mutable counters, `Math.random()`, or Vue 3.5-only `useId()`.

Consumer-supplied `role`, `aria-label`, or `aria-describedby` attributes passed directly to `<TraceSpectrumViewer>` MUST be respected rather than silently overwritten.

#### Scenario: Outer viewer exposes region semantics while keeping descendant table and overlay controls accessible
- **GIVEN**: `<TraceSpectrumViewer>` mounted in both `@nmdevs/trace-kit-vue` (`vue-dom`) and `@nmdevs/trace-kit-react` (`react-dom`) with default props and an interactive button inside the overlay slot
- **WHEN**: the outer `[data-trace-kit-viewer]` element and its descendants are inspected
- **THEN**: `[data-trace-kit-viewer]` has `role="region"`, `aria-roledescription="interactive spectrum chart"`, a non-empty `aria-label`, does NOT have `role="img"`, and both the overlay `<button>` and `[data-trace-kit-a11y-table]` remain exposed in the accessibility tree (not inside any `aria-hidden="true"` subtree)

#### Scenario: Deterministic aria-describedby binds only when consumer supplies id or descriptionId
- **GIVEN**: `<TraceSpectrumViewer>` rendered in Node SSR and hydrated on the client in both `@nmdevs/trace-kit-vue` and `@nmdevs/trace-kit-react`, once without `id` and once with `id="osa-main"` (and once with `a11y={{ descriptionId: "external-help" }}`)
- **WHEN**: the rendered markup is inspected across repeated SSR renders
- **THEN**: without `id`/`descriptionId`, no random or counter-based `aria-describedby` is fabricated; with `a11y.descriptionId = "external-help"`, `[data-trace-kit-viewer]` carries `aria-describedby="external-help"`; repeated SSR passes produce byte-identical HTML

### Requirement: Unmanaged Canvas Surface Shielded With `aria-hidden="true"`
In both `@nmdevs/trace-kit-vue` and `@nmdevs/trace-kit-react`, the inner childless `[data-trace-kit-surface]` `<div>` hosting unmanaged `<canvas>` layers and `[data-trace-kit-overlay="box-zoom"]` MUST carry `aria-hidden="true"` and MUST NEVER receive `tabIndex` (preventing WCAG `aria-hidden-focus` violations).

#### Scenario: Inner canvas surface is always aria-hidden and never focusable
- **GIVEN**: `<TraceSpectrumViewer>` mounted with `interactive={true}` in both `@nmdevs/trace-kit-vue` and `@nmdevs/trace-kit-react`
- **WHEN**: `[data-trace-kit-surface]` is inspected across Canvas2D and WebGL2 engine modes
- **THEN**: `[data-trace-kit-surface]` has `aria-hidden="true"`, has `tabIndex` unset (`getAttribute("tabindex") === null`), and all managed `<canvas>` elements remain inside that shielded subtree

### Requirement: WCAG 2.4.3 `tabIndex` Gating Based on Interactive Keyboard Eligibility
`<TraceSpectrumViewer>` MUST include `[data-trace-kit-viewer]` in the keyboard Tab sequence (`tabindex="0"`) ONLY when interactive keyboard navigation is active (`interactive !== false`, `a11y !== false`, and `interactionOptions?.keyboard !== false`). When `interactive === false`, `a11y === false`, or `interactionOptions?.keyboard === false`, `<TraceSpectrumViewer>` MUST omit `tabindex` from `[data-trace-kit-viewer]` (unless explicitly overridden by the consumer) so non-interactive charts do not create inert Tab stops.

#### Scenario: tabIndex is 0 when interactive keyboard navigation is active and omitted when disabled
- **GIVEN**: `<TraceSpectrumViewer>` rendered in `@nmdevs/trace-kit-vue` and `@nmdevs/trace-kit-react` under four configurations: (1) default (`interactive: true`), (2) `interactive: false`, (3) `interactionOptions: { keyboard: false }`, and (4) `a11y: false`
- **WHEN**: `viewer.getAttribute("tabindex")` is checked for each configuration
- **THEN**: configuration (1) has `tabindex="0"`, while configurations (2), (3), and (4) return `null`

### Requirement: Debounced `aria-live="polite"` Announcements and Clean `a11y={false}` Opt-Out
When `a11y !== false`, `<TraceSpectrumViewer>` MUST render a visually hidden live status element `[data-trace-kit-a11y-live]` with `aria-live="polite"` and `aria-atomic="true"` as a sibling of `[data-trace-kit-surface]`:
- Announcements MUST be debounced on a trailing timer (`SpectrumA11yOptions.debounceMs`, default `300`, supporting an injectable timer seam for deterministic unit tests) and MUST NOT fire intermediate updates while `gestureState !== "idle"`.
- Announcements MUST update on settled viewport domain changes (keyboard navigation, pointer/wheel settle, reset), engine fallback (`webgl2Fallback`), and WebGL2 context loss/restoration (`contextLost` / `contextRestored`).
- When `a11y === false`, `<TraceSpectrumViewer>` MUST omit both `[data-trace-kit-a11y-live]` and `[data-trace-kit-a11y-table]` from the DOM and MUST NOT schedule any a11y debounce timers.

#### Scenario: Rapid pan/wheel/keyboard burst coalesces into a single polite live-region announcement after debounceMs
- **GIVEN**: a mounted `<TraceSpectrumViewer>` with `a11y={{ debounceMs: 300 }}` and fake/injectable timers
- **WHEN**: `5` consecutive keyboard pan steps (or a drag gesture followed by settle) occur within `100 ms`
- **THEN**: before `300 ms` elapses after the last settled mutation, `[data-trace-kit-a11y-live]` has not thrashed intermediate announcements; once `300 ms` elapses while `gestureState === "idle"`, `[data-trace-kit-a11y-live]` updates once with the formatted summary of the final domain

#### Scenario: WebGL2 context loss and restoration announce status politely
- **GIVEN**: a mounted `<TraceSpectrumViewer>` in WebGL2 mode with default `a11y` enabled
- **WHEN**: a WebGL2 `contextLost` event fires and later a `contextRestored` event fires (and debounce settles)
- **THEN**: `[data-trace-kit-a11y-live]` announces the context loss and subsequently announces restoration with the current domain summary

#### Scenario: Setting a11y to false omits live region and table DOM without affecting rendering
- **GIVEN**: `<TraceSpectrumViewer>` rendered with `a11y={false}` (React) / `:a11y="false"` (Vue)
- **WHEN**: the rendered DOM under `[data-trace-kit-viewer]` is inspected
- **THEN**: zero `[data-trace-kit-a11y-live]` and zero `[data-trace-kit-a11y-table]` elements exist, `[data-trace-kit-surface]` remains mounted and renders normally, and zero a11y timers are active on unmount

### Requirement: 1:1 Structural and Semantic Parity Between `@nmdevs/trace-kit-vue` and `@nmdevs/trace-kit-react`
Given identical props (`data`/`traces`, `domain`, `interactive`, `a11y`, `id`), `@nmdevs/trace-kit-vue` and `@nmdevs/trace-kit-react` MUST produce equivalent ARIA attributes (`role`, `aria-roledescription`, `aria-label`, `aria-describedby`, `tabindex`), equivalent `[data-trace-kit-surface aria-hidden="true"]`, equivalent `[data-trace-kit-a11y-live]` attributes (`aria-live="polite"`, `aria-atomic="true"`), and equivalent `[data-trace-kit-a11y-table]` semantic table content.

#### Scenario: Vue and React adapters produce parity ARIA attributes and live summaries for identical inputs
- **GIVEN**: the same `SpectrumDataPayload`, `domain`, `id: "osa-1"`, and `a11y: { label: "C-band OSA", maxRows: 16 }` passed to `@nmdevs/trace-kit-vue` and `@nmdevs/trace-kit-react`
- **WHEN**: both components are rendered and inspected in their respective DOM test suites
- **THEN**: both outer containers expose identical `role`, `aria-roledescription`, `aria-label`, `tabindex`, `aria-hidden="true"` on `[data-trace-kit-surface]`, and identical `<caption>` and cell text inside `[data-trace-kit-a11y-table]`
