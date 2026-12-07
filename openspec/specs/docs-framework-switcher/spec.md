# Capability: docs-framework-switcher

> Changes: `docs-portal` (Step 15)

## Requirements

### Requirement: Hydration-Safe Framework Preference State
`apps/docs` MUST provide a shared framework-selection composable (`useFrameworkPreference`) supporting the closed domain `"vue" | "react" | "vanilla"` with a deterministic default (`"vue"`). During SSR and initial client hydration, the active framework MUST always evaluate to `"vue"` without reading `window`, `document`, or `localStorage`. Persisted user preference from `localStorage` MUST be read exclusively inside `onMounted` (or a post-mount browser lifecycle hook) so SSR HTML and initial client VDOM match identically with zero hydration mismatch warnings.

#### Scenario: SSR rendering produces deterministic default without touching browser storage
- **GIVEN**: a Node SSR render of the `FrameworkSwitcher` and `FrameworkBlock` components using `vue/server-renderer` (`renderToString`) where `window` and `localStorage` are undefined
- **WHEN**: `renderToString` executes
- **THEN**: rendering succeeds without throwing, outputs the `"vue"` tab as active (`aria-selected="true"`), and renders only the `"vue"` panel as visible

#### Scenario: Client mount hydrates persisted preference only after onMounted
- **GIVEN**: a `happy-dom` browser test environment where `localStorage.getItem("trace-kit-docs-framework")` is pre-populated with `"react"`
- **WHEN**: the `FrameworkSwitcher` component mounts
- **THEN**: its initial synchronous render state before `onMounted` is `"vue"` (matching SSR output), and after `onMounted` completes, the active framework updates to `"react"` cleanly

#### Scenario: Invalid or unavailable localStorage falls back safely to default
- **GIVEN**: a browser environment where `localStorage.getItem` returns an unrecognized value (`"svelte"`) or throws a `SecurityError`
- **WHEN**: `useFrameworkPreference` initializes and persists updates
- **THEN**: no exception escapes, the active framework remains `"vue"`, and selecting a valid tab (`"vanilla"`) still updates in-memory reactive state

### Requirement: Synchronized Accessible Switcher Controls Across Page Blocks
Selecting a framework tab (`Vue 3`, `React 19`, or `Vanilla TS`) in any `FrameworkSwitcher` instance on a documentation page MUST synchronize all `FrameworkSwitcher` and `FrameworkBlock` instances on that page immediately and persist the valid selection to `localStorage`. The tab bar MUST implement WAI-ARIA tablist semantics (`role="tablist"`, `role="tab"`, `aria-selected`, and `role="tabpanel"`).

#### Scenario: Switching framework synchronizes multiple blocks on the same page
- **GIVEN**: two `FrameworkBlock` instances and a `FrameworkSwitcher` mounted in the same document
- **WHEN**: the user activates the `"react"` tab button
- **THEN**: both `FrameworkBlock` instances immediately display their `"react"` slot content, hide `"vue"` and `"vanilla"` slots, update `aria-selected="true"` on the `"react"` tab, and write `"react"` to `localStorage`
