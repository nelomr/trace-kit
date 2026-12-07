# Capability: docs-portal-app

> Changes: `docs-portal` (Step 15)

## Requirements

### Requirement: Private VitePress Portal Workspace Application
The repository MUST include a private workspace application at `apps/docs` named `@nmdevs/trace-kit-docs` (`"private": true`, `"type": "module"`) powered by VitePress pinned at exact `"2.0.0-alpha.21"` in `apps/docs/package.json` `devDependencies` (aligned with the workspace's Vite 8 and Vue 3.5 toolchain). The application MUST declare `"dev"`, `"build"`, `"preview"`, `"typecheck"`, `"lint"`, and `"test"` scripts, and MUST use a local `apps/docs/vitest.config.ts` so root `vitest.config.ts` remains untouched.

#### Scenario: apps/docs package metadata and scripts conform to workspace app conventions
- **GIVEN**: `apps/docs/package.json` and `apps/docs/vitest.config.ts`
- **WHEN**: a static test inspects `apps/docs/package.json`
- **THEN**: `name` is `"@nmdevs/trace-kit-docs"`, `private` is `true`, `type` is `"module"`, `devDependencies.vitepress` is `"2.0.0-alpha.21"`, all catalog-governed dependencies use `"catalog:"`, and `scripts` defines `"dev"`, `"build"`, `"preview"`, `"typecheck"`, `"lint"`, and `"test"`

#### Scenario: Production VitePress SSG build succeeds cleanly with zero broken links
- **GIVEN**: `apps/docs` configured with `base` defaulting to `"/trace-kit/docs/"` (overridable via `DOCS_BASE`) and VitePress dead-link checking enabled (`ignoreDeadLinks: false`)
- **WHEN**: `pnpm --filter @nmdevs/trace-kit-docs build` executes
- **THEN**: the command exits `0`, emits static HTML and client asset bundles into `apps/docs/.vitepress/dist/`, reports zero SSR hydration/import errors, and reports zero broken internal links

### Requirement: Technical Visual Identity, Theme Support, and License Accuracy
The `apps/docs` VitePress theme MUST support both dark and light color modes cleanly, use readable technical typography consistent with TraceKit's scientific identity, enable built-in local search (`search: { provider: 'local' }`), and display accurate **MPL-2.0** licensing and `v1.1.0` release information in the site footer and landing metadata. Documentation pages and UI chrome MUST NOT contain informal emojis or pre-alpha / MIT-only license disclaimers.

#### Scenario: Theme configuration provides dark/light mode, local search, and MPL-2.0 footer
- **GIVEN**: `apps/docs/.vitepress/config.ts` and the built `apps/docs/.vitepress/dist/index.html`
- **WHEN**: an automated test inspects the VitePress site config and rendered landing HTML
- **THEN**: local search is enabled (`provider: "local"`), dark/light theme toggling is enabled (`appearance: true` or default), the footer references `MPL-2.0`, and neither the config nor rendered pages contain pre-alpha disclaimers or informal emoji characters

#### Scenario: Zero-touch published package guarantee
- **GIVEN**: the git diff for the `docs-portal` change
- **WHEN**: modified paths are inspected
- **THEN**: zero files under `packages/core/src/**`, `packages/renderers/src/**`, `packages/vue/src/**`, or `packages/react/src/**` are modified (`+0 B` bundle impact on all published packages)
