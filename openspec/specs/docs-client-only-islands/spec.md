# Capability: docs-client-only-islands

> Changes: `docs-portal` (Step 15)

## Requirements

### Requirement: Strict SSR Isolation for React Demo Islands
Every React 19 interactive demo embedded inside `apps/docs` MUST be hosted through a dedicated Vue client-only island wrapper (`ReactDemoIsland`) wrapped in VitePress `<ClientOnly>`. No module evaluated during VitePress SSR (`.vitepress/config.ts`, `.vitepress/theme/index.ts`, `ReactDemoIsland.vue`, or any markdown `<script setup>`) MUST statically import `react`, `react-dom`, `react-dom/client`, or `@nmdevs/trace-kit-react` at module scope.

#### Scenario: Static import audit verifies zero SSR-scope React imports
- **GIVEN**: all `.ts` and `.vue` files in `apps/docs/.vitepress/theme/` and `apps/docs/.vitepress/components/` (excluding `apps/docs/.vitepress/islands/react/**`)
- **WHEN**: an automated Vitest static-analysis test scans their top-level import declarations
- **THEN**: zero static imports of `react`, `react-dom`, `react-dom/client`, or `@nmdevs/trace-kit-react` exist outside the lazy-loaded `islands/react/` boundary

#### Scenario: ReactDemoIsland renders safely under Node SSR without importing React
- **GIVEN**: `ReactDemoIsland` rendered via `vue/server-renderer` (`renderToString`) in a Node environment
- **WHEN**: SSR executes
- **THEN**: `renderToString` resolves cleanly without invoking the dynamic island loader, without loading `react-dom/client`, and outputs a deterministic fallback placeholder container

### Requirement: Dynamic Client Mount and Guaranteed Root Unmount
Inside `onMounted`, `ReactDemoIsland` MUST guard execution with `if (import.meta.env.SSR) return;`, dynamically import the requested React island module via a lazy loader callback, and mount it into its container ref using `createRoot(el).render(...)`. If the component unmounts while the dynamic `import()` is still in flight, the resolved load MUST be aborted without mounting into a detached DOM node. On `onBeforeUnmount`, `ReactDemoIsland` MUST invoke `root.unmount()` and clear its root reference idempotently.

#### Scenario: Island dynamically mounts on client and unmounts cleanly on route leave
- **GIVEN**: `ReactDemoIsland` mounted in a `happy-dom` environment with a lazy loader returning a mock React root (`render` and `unmount` spies)
- **WHEN**: the component mounts and awaits the dynamic import, and then unmounts
- **THEN**: `createRoot` and `render` are each called exactly once on mount, `root.unmount()` is called exactly once on unmount, and a second teardown invocation is a no-op

#### Scenario: In-flight dynamic import is cancelled if component unmounts before resolution
- **GIVEN**: `ReactDemoIsland` mounted with a deferred Promise loader that has not yet resolved
- **WHEN**: the Vue wrapper unmounts before the deferred Promise resolves, and the Promise subsequently resolves
- **THEN**: `createRoot` and `render` are never called, preventing orphaned React trees and WebGL contexts on detached elements
