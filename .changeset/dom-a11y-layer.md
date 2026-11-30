---
"@trace-kit/core": patch
"@trace-kit/renderers": patch
"@trace-kit/vue": patch
"@trace-kit/react": patch
---

Implement Step 11.5 DOM Accessibility Layer (`dom-a11y-layer`):

- `@trace-kit/core`: Add pure, zero-DOM `projectA11yTable` and `formatA11yDomainSummary` (`packages/core/src/a11y/`) with authoritative `f64` window resolution (`resolveSampleWindow`), single-pass point-pair envelope bucketing preserving narrow optical features and partial `NaN` gaps, bounded row cap (`default 32`, hard cap `256`), and deterministic locale-independent number formatting.
- `@trace-kit/renderers`: Extend `ViewportInteractionController` with focus-scoped `keyboardTarget` navigation (`Arrow*` 10% pan, `Shift+Arrow*` 2% fine pan, `+`/`=`/`-`/`_` center-anchored zoom, `Home`/`0` reset, `Escape` gesture cancel), explicit `"keyboard"` `ViewportMutationReason`, modifier and interactive-descendant safety guards, and balanced listener teardown.
- `@trace-kit/vue` & `@trace-kit/react`: Add 1:1 parity `a11y` prop (`SpectrumA11yOptions` type-only export, preserving the 3-symbol runtime export surface), outer `role="region"` ARIA semantics with WCAG 2.4.3 `tabIndex` gating, `aria-hidden="true"` unmanaged canvas surface shielding, debounced `aria-live="polite"` announcements, and isolated frozen inline `sr-only` semantic `<table>` subtrees (`<A11yRegion>` / `<A11yHost>`) with byte-identical SSR, zero-warning client hydration, and zero outer re-renders during 60 Hz Path A streaming.
