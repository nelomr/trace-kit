# Capability: package-exports-verification

> Changes: `package-exports-and-treeshaking-gates` (initial, Roadmap Step 12 — Option A `@arethetypeswrong/core` `node16` profile + packed-tarball ESM/CJS/`tsc`/SSR consumer smoke with zero `next` dependency).

## Requirements

### Requirement: Dynamic Publishable Package Discovery and Real Packed Tarball Inspection
`scripts/verify-package-exports.mjs` (invoked via root `package.json` script `"verify:exports"`) MUST dynamically discover all non-private workspace packages from `pnpm-workspace.yaml`'s `packages:` globs, automatically excluding every package that declares `"private": true` (such as `apps/*`). If zero publishable packages are discovered, the script MUST exit non-zero so the gate can never pass vacuously. For every discovered publishable package, the script MUST execute `pnpm pack --pack-destination <tmpDir>` to generate the exact `.tgz` artifact that would be published (with `workspace:*` dependencies resolved to concrete version specifiers), run all packaging checks against that packed `.tgz` archive, and remove temporary directories upon completion.

#### Scenario: Dynamically discovers all four publishable packages and all 12 entrypoints while excluding private apps
- **GIVEN**: the TraceKit workspace declaring `packages/*` and `apps/*` in `pnpm-workspace.yaml`, where `@trace-kit/core`, `@trace-kit/renderers`, `@trace-kit/vue`, and `@trace-kit/react` are non-private and `apps/*` packages declare `"private": true`
- **WHEN**: `node scripts/verify-package-exports.mjs` runs after `pnpm exec turbo run build`
- **THEN**: the script discovers and packs exactly the four publishable `@trace-kit/*` packages (`4` packages, `12` total entrypoints including `@trace-kit/renderers/wafer`), excludes all `apps/*` directories, and exits `0`

#### Scenario: Fails non-zero when zero publishable packages are discovered
- **GIVEN**: a synthetic workspace directory fixture containing only `"private": true` packages (or no matching package directories)
- **WHEN**: the package discovery helper exported by `scripts/verify-package-exports.mjs` is evaluated against that fixture
- **THEN**: it throws or returns a blocking failure indicating zero publishable packages were found, preventing a vacuous pass

#### Scenario: Packs real tarballs with workspace dependencies resolved
- **GIVEN**: built `@trace-kit/renderers`, `@trace-kit/vue`, and `@trace-kit/react` packages whose source `package.json` files reference `"workspace:*"`
- **WHEN**: `scripts/verify-package-exports.mjs` runs `pnpm pack` for each package and inspects `package/package.json` inside the produced `.tgz`
- **THEN**: zero `"workspace:"` protocol strings remain in any packed tarball's `dependencies` map, and all temporary pack directories are cleaned up before exit

### Requirement: Tarball `files` Whitelist Hygiene and SIL OFL 1.1 License Audit
For every packed `.tgz` archive, `scripts/verify-package-exports.mjs` MUST enumerate all archive entries and enforce strict tarball hygiene and licensing compliance:
1. Every tarball MUST contain `package/package.json`, `package/LICENSE`, and built files under `package/dist/`.
2. The `@trace-kit/renderers` tarball MUST additionally contain `package/dist/font/LICENSE-Inter.txt` (preserving the SIL Open Font License 1.1 attribution for the embedded Inter font subset in `@trace-kit/renderers/font` with zero `src/` directory entries).
3. Every tarball MUST contain zero forbidden development, source, test, benchmark, screenshot, or build-configuration entries matching: `src/**/*.ts`, `test/**`, `bench/**`, `__screenshots__/**`, `tsconfig*.json`, `tsup.config.*`, or `*.test.*`.

#### Scenario: Packed tarballs for all four packages pass whitelist hygiene and license checks
- **GIVEN**: freshly built and packed `.tgz` tarballs for `@trace-kit/core`, `@trace-kit/renderers`, `@trace-kit/vue`, and `@trace-kit/react`
- **WHEN**: the tarball hygiene auditor in `scripts/verify-package-exports.mjs` inspects every archive entry list
- **THEN**: all four tarballs contain `package/package.json`, `package/LICENSE`, and `package/dist/**`; `@trace-kit/renderers` contains `package/dist/font/LICENSE-Inter.txt`; and zero forbidden source, test, benchmark, screenshot, or build-config files appear in any tarball

#### Scenario: A tarball leaking test, source, screenshot, or build-config files fails the audit
- **GIVEN**: a packed tarball entry list containing `package/test/foo.test.ts`, `package/src/index.ts`, `package/test/visual/__screenshots__/a.png`, or `package/tsup.config.ts`
- **WHEN**: the tarball hygiene auditor evaluates that entry list
- **THEN**: it reports a failure naming each leaked forbidden path and fails the gate with a non-zero exit

#### Scenario: A `@trace-kit/renderers` tarball missing `LICENSE-Inter.txt` fails SIL OFL 1.1 verification
- **GIVEN**: a synthetic `@trace-kit/renderers` tarball entry list containing `package/package.json`, `package/LICENSE`, and `package/dist/font/index.js`, but omitting any `LICENSE-Inter.txt` entry
- **WHEN**: the tarball hygiene auditor evaluates that entry list for `@trace-kit/renderers`
- **THEN**: it reports a failure naming the missing SIL OFL 1.1 `LICENSE-Inter.txt` file

### Requirement: Publish Metadata, Nested `exports` Shape, and React `"use client"` Directive Audit
`scripts/verify-package-exports.mjs` MUST validate manifest and artifact metadata invariants across the repository root, `.changeset/config.json`, and every packed package tarball:
1. Root `package.json` MUST NOT declare an `exports` field.
2. `.changeset/config.json` MUST declare `"access": "public"`.
3. Every packed publishable `package.json` MUST declare `"type": "module"`, `"sideEffects": false`, `"license": "MIT"`, `"publishConfig": { "access": "public" }`, `"author"`, `"homepage"`, `"bugs"`, non-empty `"keywords"`, `"repository"` with `type`, `url`, and package-specific `directory`, top-level legacy fallbacks (`main`, `module`, `types`), and MUST NOT declare `"engines": { "node": ">=24" }`.
4. Every entry in `exports` across all `12` publishable entrypoints (including `@trace-kit/renderers`'s `"./wafer"` subpath) MUST use the nested per-condition shape `{ "import": { "types": "./dist/...d.ts", "default": "./dist/...js" }, "require": { "types": "./dist/...d.cts", "default": "./dist/...cjs" } }` with `"types"` listed before `"default"` inside both `"import"` and `"require"`, pairing `.d.ts` with `.js` and `.d.cts` with `.cjs`.
5. In `@trace-kit/react`'s packed tarball, both `package/dist/index.js` and `package/dist/index.cjs` MUST begin with the `"use client"` directive (`/^["']use client["'];?\r?\n/`) before any import, require, or CommonJS helper prologue.

#### Scenario: All four packed packages satisfy metadata, 12 nested exports, and RSC directive invariants
- **GIVEN**: the built workspace, root `package.json`, `.changeset/config.json`, and all four packed `.tgz` tarballs
- **WHEN**: `scripts/verify-package-exports.mjs` runs its manifest, exports-shape, and directive checks
- **THEN**: zero violations are reported across root `package.json`, `.changeset/config.json`, all `4` packed manifests, all `12` nested `exports` entries, and `@trace-kit/react`'s `dist/index.js` and `dist/index.cjs`

#### Scenario: A flat `exports` entry is rejected by the manifest auditor
- **GIVEN**: a package manifest fixture declaring `exports["."] = { "types": "./dist/index.d.ts", "import": "./dist/index.js", "require": "./dist/index.cjs" }`
- **WHEN**: the manifest auditor in `scripts/verify-package-exports.mjs` evaluates the fixture
- **THEN**: it rejects the flat `exports` shape and reports that nested `import: { types, default }` and `require: { types, default }` conditions are required

#### Scenario: A `@trace-kit/react` bundle omitting `"use client"` at byte 0 fails the RSC check
- **GIVEN**: a built `@trace-kit/react` `dist/index.js` or `dist/index.cjs` content fixture lacking a leading `"use client"` directive (or placing it after an `import`/`"use strict"` statement)
- **WHEN**: the RSC directive check in `scripts/verify-package-exports.mjs` evaluates the fixture
- **THEN**: it reports a blocking failure naming the missing leading `"use client"` directive

### Requirement: Strict `publint` Validation Across Every Packed Tarball
`scripts/verify-package-exports.mjs` MUST invoke `publint` in strict mode (`strict: true`) against every packed `.tgz` tarball and MUST fail with a non-zero exit code if any `error` or `warning` message is emitted (`0` errors, `0` warnings across all four packages).

#### Scenario: All four packed tarballs pass `publint` in strict mode with zero diagnostics
- **GIVEN**: freshly packed `.tgz` tarballs for `@trace-kit/core`, `@trace-kit/renderers`, `@trace-kit/vue`, and `@trace-kit/react`
- **WHEN**: `scripts/verify-package-exports.mjs` runs `publint` with `strict: true` against each tarball
- **THEN**: `publint` reports `0` error diagnostics and `0` warning diagnostics for all four packages

#### Scenario: A tarball with a missing declared export file or misordered conditions fails `publint`
- **GIVEN**: a synthetic packed tarball whose `package.json` `exports` points to a non-existent `./dist/missing.js` file or places `"default"` before `"types"`
- **WHEN**: the `publint` runner in `scripts/verify-package-exports.mjs` evaluates that tarball
- **THEN**: `publint` reports at least one diagnostic and the runner returns a failing result

### Requirement: `@arethetypeswrong/core` (`attw`) `node16` Profile Type-Resolution Gate
`scripts/verify-package-exports.mjs` MUST execute `@arethetypeswrong/core` (`checkPackage` over `createPackageFromTarballData`) against every packed `.tgz` tarball using the locked Option A `node16` profile (`node16` ESM, `node16` CJS, and `bundler` resolution modes; deprecated `node10` subpath resolution is explicitly excluded). Every one of the `12` entrypoints (`@trace-kit/core`: `.`, `./worker`, `./node`; `@trace-kit/renderers`: `.`, `./font`, `./svg`, `./webgl2`, `./controller`, `./fixtures`, `./wafer`; `@trace-kit/vue`: `.`; `@trace-kit/react`: `.`) MUST report zero resolution problems (`0` `FalseESM`, `0` `FalseCJS`, `0` `NoResolution`, `0` `UntypedResolution`, `0` `InternalResolutionError`).

#### Scenario: All 12 entrypoints across all four packed tarballs pass `attw` under the `node16` profile
- **GIVEN**: freshly packed `.tgz` tarballs for `@trace-kit/core`, `@trace-kit/renderers`, `@trace-kit/vue`, and `@trace-kit/react`
- **WHEN**: `scripts/verify-package-exports.mjs` runs `@arethetypeswrong/core` (`node16` ESM + `node16` CJS + `bundler`) on each tarball
- **THEN**: all `12` entrypoints (including `@trace-kit/renderers/wafer`) resolve cleanly with `0` problems under `node16` ESM, `node16` CJS, and `bundler`

#### Scenario: A flat `exports` tarball reproduces `FalseESM` under `node16` CJS and fails the gate
- **GIVEN**: a synthetic `"type": "module"` tarball declaring flat `exports["."] = { "types": "./dist/index.d.ts", "import": "./dist/index.js", "require": "./dist/index.cjs" }` alongside `.js`, `.cjs`, `.d.ts`, and `.d.cts` files
- **WHEN**: the `attw` runner in `scripts/verify-package-exports.mjs` evaluates that tarball under the `node16` profile
- **THEN**: `@arethetypeswrong/core` reports `FalseESM` for `node16` CJS resolution and the runner fails

### Requirement: Isolated Packed-Tarball Consumer Smoke Verification (ESM, CJS, `tsc`, and Zero-DOM SSR)
Under locked Option A (zero `next` dependency), `scripts/verify-package-exports.mjs` MUST materialize the four packed `.tgz` tarballs into an isolated temporary consumer workspace (so neither Node nor TypeScript can accidentally resolve monorepo `packages/*/src/`) and verify:
1. **Node Native ESM & CJS Resolution**: Both dynamic ESM `import(...)` and CommonJS `require(...)` succeed for all `12` entrypoints (`24` module loads) from the packed consumer workspace and expose expected runtime symbols — including `Canvas2DWaferRenderer`, `WebGL2WaferRenderer`, `createWaferMapController`, `DEFAULT_WAFER_STYLE`, and `DEFAULT_WAFER_HYSTERESIS` on `@trace-kit/renderers/wafer`.
2. **TypeScript Consumer Compilation (`tsc --noEmit`)**: Consumer type-check fixtures importing values and types from all `12` entrypoints (including `@trace-kit/renderers/wafer` and Step 14 `@trace-kit/core` colormap/wafer exports) compile with `0` diagnostics under:
   - `moduleResolution: "node16"` with both `.mts` (ESM) and `.cts` (CJS) consumer files, AND
   - `moduleResolution: "bundler"`.
3. **Zero-DOM Built-Artifact SSR**: Importing `@trace-kit/vue`, `@trace-kit/react`, and `@trace-kit/renderers/wafer` from the packed consumer workspace in a Node process where `document`, `window`, `OffscreenCanvas`, and `ResizeObserver` are all `undefined` MUST succeed without throwing, and rendering `<TraceSpectrumViewer>` via `vue/server-renderer` `renderToString` and `react-dom/server` `renderToString` MUST produce non-empty HTML strings containing the expected root container markup.

#### Scenario: All 12 entrypoints resolve from packed tarballs under Node ESM and CJS (`24` module loads)
- **GIVEN**: an isolated temporary consumer directory populated from the four packed `.tgz` tarballs
- **WHEN**: `scripts/verify-package-exports.mjs` executes Node ESM `import()` and Node CJS `require()` against all `12` `@trace-kit/*` entrypoints from that directory
- **THEN**: all `24` module loads (`12` ESM + `12` CJS) succeed and return objects containing each entrypoint's expected runtime exports (including all `5` runtime exports on `@trace-kit/renderers/wafer`)

#### Scenario: Consumer `tsc --noEmit` passes for all 12 entrypoints under `node16` (`.mts` and `.cts`) and `bundler`
- **GIVEN**: the same isolated packed-tarball consumer directory containing `.mts` and `.cts` fixtures importing types and values from all `12` `@trace-kit/*` entrypoints
- **WHEN**: `tsc --noEmit` runs with `moduleResolution: "node16"` and again with `moduleResolution: "bundler"`
- **THEN**: both TypeScript compilations exit `0` with zero diagnostics

#### Scenario: Packed `@trace-kit/vue`, `@trace-kit/react`, and `@trace-kit/renderers/wafer` pass zero-DOM checks
- **GIVEN**: the isolated packed-tarball consumer directory running in Node with `document`, `window`, `OffscreenCanvas`, and `ResizeObserver` undefined
- **WHEN**: packed `@trace-kit/renderers/wafer` is imported and `renderToString` from `vue/server-renderer` and `react-dom/server` renders packed `@trace-kit/vue` and `@trace-kit/react`'s `TraceSpectrumViewer`
- **THEN**: all calls succeed without throwing and both SSR renders return non-empty HTML markup strings

### Requirement: Negative-Fixture Anti-Vacuity Meta-Tests for `verify-package-exports.mjs`
`packages/core/test/package-exports-gate.test.ts` (executed within the existing `core` Vitest project, preserving root `vitest.config.ts`'s exact 12 projects) MUST import the verification functions exported by `scripts/verify-package-exports.mjs` and prove via deterministic negative fixtures that the gate actively rejects:
1. A flat `exports` manifest and a `FalseESM` packed tarball.
2. A packed tarball leaking `test/` or `src/*.ts` files.
3. A `@trace-kit/renderers` tarball missing `LICENSE-Inter.txt`.
4. A `@trace-kit/react` built bundle missing the leading `"use client"` directive.

#### Scenario: Negative fixtures prove the exports gate fails on packaging regressions
- **GIVEN**: `packages/core/test/package-exports-gate.test.ts` importing verification helpers from `scripts/verify-package-exports.mjs`
- **WHEN**: `pnpm --filter @trace-kit/core test` runs
- **THEN**: all negative-fixture test cases pass by asserting non-empty failure diagnostics for flat `exports`/`FalseESM`, leaked tarball files, missing `LICENSE-Inter.txt`, and missing `"use client"`
