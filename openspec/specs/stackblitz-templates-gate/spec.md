# Capability: stackblitz-templates-gate

## Requirements

### Requirement: Three Self-Contained Zero-COOP/COEP StackBlitz Starter Templates
The repository MUST provide three clean, self-contained StackBlitz-compatible Vite + TypeScript starter templates under `examples/stackblitz/`:
1. `examples/stackblitz/vanilla/` — consumes `@nmdevs/trace-kit-core` and `@nmdevs/trace-kit-renderers` (`@nmdevs/trace-kit-renderers/controller`) to render an interactive optical spectrum in Vanilla TypeScript.
2. `examples/stackblitz/vue/` — consumes `@nmdevs/trace-kit-core`, `@nmdevs/trace-kit-renderers`, `@nmdevs/trace-kit-vue`, and `vue` to render `<TraceSpectrumViewer>` in Vue 3.
3. `examples/stackblitz/react/` — consumes `@nmdevs/trace-kit-core`, `@nmdevs/trace-kit-renderers`, `@nmdevs/trace-kit-react`, and `react` / `react-dom` to render `<TraceSpectrumViewer>` in React 18/19.

Every template MUST:
- Declare `"license": "MPL-2.0"`, `"private": true`, `"type": "module"`, and valid `"dev"` / `"build"` / `"typecheck"` scripts in its `package.json`.
- Align every `@nmdevs/trace-kit-*` dependency version range in `package.json` with the current workspace package version in `packages/*/package.json` (using valid semver ranges such as `^<workspace-version>`, never `workspace:*` or `file:..`, so StackBlitz WebContainers can install them directly from npm).
- Include `package.json`, `index.html`, `vite.config.ts`, `tsconfig.json`, and `src/*` entry files that import only real exported symbols from the corresponding `@nmdevs/trace-kit-*` package entrypoints.
- Require **zero** `Cross-Origin-Opener-Policy` or `Cross-Origin-Embedder-Policy` headers (preserving compatibility with StackBlitz embeds and GitHub Pages per `exploration.md` §1.1 and §7 decision 4).

#### Scenario: All three templates exist with complete, valid Vite + TypeScript + MPL-2.0 scaffolding
- **GIVEN**: the `examples/stackblitz/` directory
- **WHEN**: `vanilla`, `vue`, and `react` subdirectories are inspected
- **THEN**: each contains `package.json` (`license: "MPL-2.0"`, `type: "module"`, `dev`/`build` scripts, no `workspace:*` specifiers), `index.html`, `vite.config.ts`, `tsconfig.json`, and `src/` source files with zero `Cross-Origin-Opener-Policy` or `Cross-Origin-Embedder-Policy` configuration

#### Scenario: Template imports match real published TraceKit exports
- **GIVEN**: every `@nmdevs/trace-kit-*` import statement in `examples/stackblitz/{vanilla,vue,react}/src/**`
- **WHEN**: each imported specifier and named symbol is checked against the built exports and `.d.ts` declarations of `packages/{core,renderers,vue,react}`
- **THEN**: every subpath specifier is declared in the target package's `exports` map and every imported symbol exists in that subpath's public exports

### Requirement: Automated Anti-Rot Template Resolution Gate (`scripts/verify-stackblitz-templates.mjs`)
The repository MUST provide `scripts/verify-stackblitz-templates.mjs` exposed via root `package.json` script `"verify:templates": "node scripts/verify-stackblitz-templates.mjs"`. The script MUST run deterministically offline (zero network access required) and verify for all three templates (`vanilla`, `vue`, `react`):
1. **Manifest integrity**: valid JSON, required fields (`name`, `private: true`, `license: "MPL-2.0"`, `type: "module"`, `scripts.dev`, `scripts.build`), and zero `workspace:*` or relative `file:` specifiers.
2. **Version alignment**: every `@nmdevs/trace-kit-*` dependency specifier in each template's `package.json` satisfies the current version in `packages/*/package.json` (detecting stale major/minor/patch drift).
3. **Config validity**: `index.html` references an existing `src/*` entry script, `tsconfig.json` parses cleanly with strict mode enabled, and `vite.config.ts` exists and configures zero COOP/COEP headers.
4. **Exported symbol resolution**: every static `import { ... } from "@nmdevs/trace-kit-..."` in template sources resolves against the real `exports` map and built ESM module exports of the corresponding workspace package.
5. **Non-vacuity**: exits non-zero if fewer than `3` templates are discovered or if any check fails, and prints a structured summary of verified templates and symbols.

#### Scenario: `pnpm run verify:templates` passes on all three healthy templates
- **GIVEN**: built workspace packages and valid `examples/stackblitz/{vanilla,vue,react}/` templates
- **WHEN**: `pnpm run verify:templates` executes
- **THEN**: it verifies all `3` templates (`vanilla`, `vue`, `react`), confirms version alignment, config integrity, real exported symbol resolution, and zero COOP/COEP headers, prints a summary naming all `3` templates, and exits `0`

#### Scenario: `verify-stackblitz-templates.mjs` fails on version drift, invalid symbol import, or COOP/COEP header
- **GIVEN**: unit tests invoking the validator helper from `scripts/verify-stackblitz-templates.mjs` against synthetic invalid template fixtures (one with `workspace:*`, one with a mismatched `@nmdevs/trace-kit-core` version, one importing a non-existent symbol from `@nmdevs/trace-kit-core`, and one configuring `Cross-Origin-Embedder-Policy` in `vite.config.ts`)
- **WHEN**: the validator evaluates each invalid fixture
- **THEN**: each fixture fails with a clear diagnostic naming the template and violated invariant, proving the anti-rot gate is live and non-vacuous
