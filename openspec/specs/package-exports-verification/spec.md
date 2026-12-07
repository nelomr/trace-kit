# Capability: package-exports-verification

> Changes: `package-exports-and-treeshaking-gates` (initial, Roadmap Step 12 — Option A `@arethetypeswrong/core` `node16` profile + packed-tarball ESM/CJS/`tsc`/SSR consumer smoke with zero `next` dependency).

## Requirements

### Requirement: Dynamic Publishable Package Discovery and Real Packed Tarball Inspection
`scripts/verify-package-exports.mjs` (invoked via root `package.json` script `"verify:exports"`) MUST dynamically discover all non-private workspace packages from `pnpm-workspace.yaml`'s `packages:` globs (`4` publishable packages, `13` total entrypoints including `@nmdevs/trace-kit-renderers/heatmap`), automatically excluding `"private": true` packages, pack real `.tgz` archives via `pnpm pack`, verify all packaging checks against the packed archives, and clean up temporary directories.

#### Scenario: Dynamically discovers all four publishable packages and all 13 entrypoints while excluding private apps
- **GIVEN**: the TraceKit workspace declaring `packages/*` and `apps/*` in `pnpm-workspace.yaml`
- **WHEN**: `node scripts/verify-package-exports.mjs` runs after `pnpm exec turbo run build`
- **THEN**: the script discovers and packs exactly the four publishable `@nmdevs/trace-kit-*` packages (`4` packages, `13` total entrypoints including `@nmdevs/trace-kit-renderers/heatmap`), excludes all `apps/*` directories, and exits `0`

### Requirement: Tarball `files` Whitelist Hygiene and SIL OFL 1.1 License Audit
For every packed `.tgz` archive, `scripts/verify-package-exports.mjs` MUST enumerate all archive entries and enforce strict tarball hygiene and licensing compliance:
1. Every tarball MUST contain `package/package.json`, `package/LICENSE`, and built files under `package/dist/`.
2. The `@nmdevs/trace-kit-renderers` tarball MUST additionally contain `package/dist/font/LICENSE-Inter.txt` (preserving the SIL Open Font License 1.1 attribution for the embedded Inter font subset in `@nmdevs/trace-kit-renderers/font` with zero `src/` directory entries).
3. Every tarball MUST contain zero forbidden development, source, test, benchmark, screenshot, or build-configuration entries matching: `src/**/*.ts`, `test/**`, `bench/**`, `__screenshots__/**`, `tsconfig*.json`, `tsup.config.*`, or `*.test.*`.

#### Scenario: Packed tarballs for all four packages pass whitelist hygiene and license checks
- **GIVEN**: freshly built and packed `.tgz` tarballs for `@nmdevs/trace-kit-core`, `@nmdevs/trace-kit-renderers`, `@nmdevs/trace-kit-vue`, and `@nmdevs/trace-kit-react`
- **WHEN**: the tarball hygiene auditor in `scripts/verify-package-exports.mjs` inspects every archive entry list
- **THEN**: all four tarballs contain `package/package.json`, `package/LICENSE`, and `package/dist/**`; `@nmdevs/trace-kit-renderers` contains `package/dist/font/LICENSE-Inter.txt`; and zero forbidden source, test, benchmark, screenshot, or build-config files appear in any tarball

#### Scenario: A tarball leaking test, source, screenshot, or build-config files fails the audit
- **GIVEN**: a packed tarball entry list containing `package/test/foo.test.ts`, `package/src/index.ts`, `package/test/visual/__screenshots__/a.png`, or `package/tsup.config.ts`
- **WHEN**: the tarball hygiene auditor evaluates that entry list
- **THEN**: it reports a failure naming each leaked forbidden path and fails the gate with a non-zero exit

#### Scenario: A `@nmdevs/trace-kit-renderers` tarball missing `LICENSE-Inter.txt` fails SIL OFL 1.1 verification
- **GIVEN**: a synthetic `@nmdevs/trace-kit-renderers` tarball entry list containing `package/package.json`, `package/LICENSE`, and `package/dist/font/index.js`, but omitting any `LICENSE-Inter.txt` entry
- **WHEN**: the tarball hygiene auditor evaluates that entry list for `@nmdevs/trace-kit-renderers`
- **THEN**: it reports a failure naming the missing SIL OFL 1.1 `LICENSE-Inter.txt` file

### Requirement: Publish Metadata, Nested `exports` Shape, and React `"use client"` Directive Audit
`scripts/verify-package-exports.mjs` MUST validate manifest and artifact metadata invariants across the repository root, `.changeset/config.json`, and every packed package tarball, asserting that every entry in `exports` across all `13` publishable entrypoints (including `@nmdevs/trace-kit-renderers`'s `"./heatmap"` subpath) uses the nested per-condition shape `{ "import": { "types": "./dist/...d.ts", "default": "./dist/...js" }, "require": { "types": "./dist/...d.cts", "default": "./dist/...cjs" } }` with `"types"` listed before `"default"` inside both `"import"` and `"require"`, while preserving root no-`exports`, `.changeset/config.json` public access, and `@nmdevs/trace-kit-react` byte-0 `"use client"` checks.

#### Scenario: All four packed packages satisfy metadata, 13 nested exports, and RSC directive invariants
- **GIVEN**: the built workspace, root `package.json`, `.changeset/config.json`, and all four packed `.tgz` tarballs
- **WHEN**: `scripts/verify-package-exports.mjs` runs its manifest, exports-shape, and directive checks
- **THEN**: zero violations are reported across all `4` packed manifests, all `13` nested `exports` entries, and `@nmdevs/trace-kit-react`'s `dist/index.js` and `dist/index.cjs`

### Requirement: Strict `publint` Validation Across Every Packed Tarball
`scripts/verify-package-exports.mjs` MUST invoke `publint` in strict mode (`strict: true`) against every packed `.tgz` tarball and MUST fail with a non-zero exit code if any `error` or `warning` message is emitted (`0` errors, `0` warnings across all four packages).

#### Scenario: All four packed tarballs pass `publint` in strict mode with zero diagnostics
- **GIVEN**: freshly packed `.tgz` tarballs for `@nmdevs/trace-kit-core`, `@nmdevs/trace-kit-renderers`, `@nmdevs/trace-kit-vue`, and `@nmdevs/trace-kit-react`
- **WHEN**: `scripts/verify-package-exports.mjs` runs `publint` with `strict: true` against each tarball
- **THEN**: `publint` reports `0` error diagnostics and `0` warning diagnostics for all four packages

#### Scenario: A tarball with a missing declared export file or misordered conditions fails `publint`
- **GIVEN**: a synthetic packed tarball whose `package.json` `exports` points to a non-existent `./dist/missing.js` file or places `"default"` before `"types"`
- **WHEN**: the `publint` runner in `scripts/verify-package-exports.mjs` evaluates that tarball
- **THEN**: `publint` reports at least one diagnostic and the runner returns a failing result

### Requirement: `@arethetypeswrong/core` (`attw`) `node16` Profile Type-Resolution Gate
`scripts/verify-package-exports.mjs` MUST execute `@arethetypeswrong/core` against every packed `.tgz` tarball using the locked Option A `node16` profile (`node16` ESM, `node16` CJS, and `bundler`). Every one of the `13` entrypoints (`@nmdevs/trace-kit-core`: `.`, `./worker`, `./node`; `@nmdevs/trace-kit-renderers`: `.`, `./font`, `./svg`, `./webgl2`, `./controller`, `./fixtures`, `./wafer`, `./heatmap`; `@nmdevs/trace-kit-vue`: `.`; `@nmdevs/trace-kit-react`: `.`) MUST report zero resolution problems.

#### Scenario: All 13 entrypoints across all four packed tarballs pass `attw` under the `node16` profile
- **GIVEN**: freshly packed `.tgz` tarballs for `@nmdevs/trace-kit-core`, `@nmdevs/trace-kit-renderers`, `@nmdevs/trace-kit-vue`, and `@nmdevs/trace-kit-react`
- **WHEN**: `scripts/verify-package-exports.mjs` runs `@arethetypeswrong/core` (`node16` ESM + `node16` CJS + `bundler`) on each tarball
- **THEN**: all `13` entrypoints (including `@nmdevs/trace-kit-renderers/heatmap`) resolve cleanly with `0` problems

### Requirement: Isolated Packed-Tarball Consumer Smoke Verification (ESM, CJS, `tsc`, and Zero-DOM SSR)
Under locked Option A (zero `next` dependency), `scripts/verify-package-exports.mjs` MUST materialize the four packed `.tgz` tarballs into an isolated temporary consumer workspace and verify:
1. **Node Native ESM & CJS Resolution**: Both dynamic ESM `import(...)` and CommonJS `require(...)` succeed for all `13` entrypoints (`26` module loads) and expose expected runtime symbols — including `Canvas2DHeatmapRenderer`, `WebGL2HeatmapRenderer`, `createHeatmapController`, `DEFAULT_HEATMAP_STYLE`, and `DEFAULT_HEATMAP_HYSTERESIS` on `@nmdevs/trace-kit-renderers/heatmap`.
2. **TypeScript Consumer Compilation (`tsc --noEmit`)**: Consumer type-check fixtures importing values and types from all `13` entrypoints (including `@nmdevs/trace-kit-renderers/heatmap` and Step 14.5 `@nmdevs/trace-kit-core` heatmap/matrix exports) compile with `0` diagnostics under both `moduleResolution: "node16"` (`.mts` and `.cts`) and `moduleResolution: "bundler"`.
3. **Zero-DOM Built-Artifact SSR**: Importing `@nmdevs/trace-kit-vue`, `@nmdevs/trace-kit-react`, `@nmdevs/trace-kit-renderers/wafer`, and `@nmdevs/trace-kit-renderers/heatmap` from the packed consumer workspace in a Node process where `document`, `window`, `OffscreenCanvas`, and `ResizeObserver` are all `undefined` MUST succeed without throwing, and Vue/React `renderToString` SSR smoke checks MUST continue to pass.

#### Scenario: All 13 entrypoints resolve from packed tarballs under Node ESM and CJS (`26` module loads) and pass `tsc` + zero-DOM SSR checks
- **GIVEN**: an isolated temporary consumer directory populated from the four packed `.tgz` tarballs
- **WHEN**: `scripts/verify-package-exports.mjs` executes ESM/CJS resolution, `tsc --noEmit` (`node16` + `bundler`), and zero-DOM SSR/import checks
- **THEN**: all `26` module loads (`13` ESM + `13` CJS) succeed including all `5` runtime exports on `@nmdevs/trace-kit-renderers/heatmap`, both `tsc` compilations exit `0`, and zero-DOM imports of `@nmdevs/trace-kit-renderers/heatmap`, `@nmdevs/trace-kit-renderers/wafer`, `@nmdevs/trace-kit-vue`, and `@nmdevs/trace-kit-react` succeed without throwing

### Requirement: Negative-Fixture Anti-Vacuity Meta-Tests for `verify-package-exports.mjs`
`packages/core/test/package-exports-gate.test.ts` (executed within the existing `core` Vitest project, preserving root `vitest.config.ts`'s exact 12 projects) MUST import the verification functions exported by `scripts/verify-package-exports.mjs` and prove via deterministic negative fixtures that the gate actively rejects:
1. A flat `exports` manifest and a `FalseESM` packed tarball.
2. A packed tarball leaking `test/` or `src/*.ts` files.
3. A `@nmdevs/trace-kit-renderers` tarball missing `LICENSE-Inter.txt`.
4. A `@nmdevs/trace-kit-react` built bundle missing the leading `"use client"` directive.

#### Scenario: Negative fixtures prove the exports gate fails on packaging regressions
- **GIVEN**: `packages/core/test/package-exports-gate.test.ts` importing verification helpers from `scripts/verify-package-exports.mjs`
- **WHEN**: `pnpm --filter @nmdevs/trace-kit-core test` runs
- **THEN**: all negative-fixture test cases pass by asserting non-empty failure diagnostics for flat `exports`/`FalseESM`, leaked tarball files, missing `LICENSE-Inter.txt`, and missing `"use client"`
