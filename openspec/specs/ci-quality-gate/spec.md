# Capability: ci-quality-gate

> Changes: `workspace-test-harness-bootstrap` (initial), `playground-shell` (`apps/playground`
> added to the build/typecheck/lint pipeline gate), `browser-visual-regression-harness` (added
> Playwright browser cache/install, visual test anti-vacuity guard, and deprecation-warning
> prohibition), `package-exports-and-treeshaking-gates` (added blocking `verify:exports` and
> `verify:treeshaking` CI steps and extended the `DEP0169`-only deprecation scan to cover both),
> `docs-portal` (added `@nmdevs/trace-kit-docs` VitePress SSG production build and portal test suite to
> Turborepo CI tasks), `benchmark-ci-and-deployment` (added blocking `test:coverage` and
> `verify:templates` CI steps and extended the `DEP0169`-only deprecation scan to cover
> `verify:templates`).

## Requirements

### Requirement: No Vacuous-Green CI Tasks
A CI task named in `ci.yml` (`typecheck`, `lint`, `test`) that resolves, via Turborepo, to zero
executed package tasks MUST be treated as a CI failure, not a pass. This is the correction to
the currently observed behavior: `turbo run lint` today prints "No tasks were executed as part
of this run", reports `0 successful, 0 total`, and exits `0`; `pnpm run test` resolves to
`turbo run test`, executes only the `build` dependency, runs no test task, and exits `0`.

#### Scenario: A CI verification step fails when a required task executes zero tasks
- **GIVEN**: a CI workflow step that runs `pnpm exec turbo run lint --output-logs=full` followed
  by a verification step that inspects Turborepo's run summary
- **WHEN**: the verification step observes `0 successful, 0 total` (or equivalent "no tasks
  executed" output) for a task the workflow declares as required
- **THEN**: the verification step exits non-zero and fails the CI job, even though the
  `turbo run lint` command itself exited `0`

#### Scenario: A populated task set passes the same verification step
- **GIVEN**: every package now declares a real `lint` script (per `test-harness` capability)
- **WHEN**: the same verification step runs after this change lands
- **THEN**: the verification step observes at least one successful task and passes

### Requirement: CI Executes Genuine Work Per Task
`typecheck`, `lint`, `build`, and `test` steps in `ci.yml` MUST each execute real, non-trivial work across the packages and workspace applications that declare the corresponding script. **`apps/playground`, `apps/vue-sandbox`, `apps/react-sandbox`, and `apps/docs` all participate in this pipeline**: each MUST declare `build`, `typecheck`, `lint`, and `test` scripts that `turbo.json`'s corresponding tasks invoke, so a broken application fails `pnpm exec turbo run build`, `pnpm exec turbo run typecheck`, `pnpm exec turbo run lint`, or `pnpm exec turbo run test` the same way a broken package does, and CI MUST treat a failure in any of these as a pipeline failure.

#### Scenario: typecheck step performs real type checking
- **GIVEN**: `packages/core` declares a `typecheck` script running `tsc --noEmit`
- **WHEN**: the CI `typecheck` step runs
- **THEN**: the step's log shows `tsc` invoked against `packages/core` and completing with no
  errors

#### Scenario: A broken playground fails the pipeline
- **GIVEN**: a deliberately broken fixture (a type error or a lint violation) committed under
  `apps/playground/src/`
- **WHEN**: `pnpm exec turbo run typecheck` and `pnpm exec turbo run lint` run
- **THEN**: at least one of the two commands exits non-zero, naming `apps/playground`'s
  violation, and reverting the fixture restores a `0` exit for both

#### Scenario: A broken docs portal fails the CI pipeline
- **GIVEN**: a deliberately introduced TypeScript error, ESLint `any` violation, broken VitePress internal link, or failing unit test in `apps/docs/`
- **WHEN**: `pnpm exec turbo run typecheck`, `pnpm exec turbo run lint`, `pnpm exec turbo run build`, and `pnpm exec turbo run test --concurrency=2` run
- **THEN**: the corresponding Turborepo command exits non-zero, naming `@nmdevs/trace-kit-docs`'s failure, and reverting the defect restores exit `0`

### Requirement: Demonstrated Green Workflow With the Isomorphic Test
The GitHub Actions workflow MUST be demonstrated green with the Node-isomorphism test (from
`test-harness`) passing as part of the `test` step.

#### Scenario: CI run is green with the isomorphism test included
- **GIVEN**: a CI run of `ci.yml` on this change's branch
- **WHEN**: the workflow completes
- **THEN**: every job succeeds, and the `test` job's log includes the isomorphism test file name
  reported as passed

### Requirement: A Visual Suite That Resolves to Zero Executed Tests Fails CI
The visual test suite MUST be reachable from the Turborepo task graph that
`scripts/verify-turbo-ran.mjs` inspects. If the visual suite resolves to zero executed test
cases — whether because the task plans no runnable command, because every visual test is
unconditionally skipped, or because the browser project matches no test file — CI MUST fail,
mirroring the existing anti-vacuity guard's treatment of `typecheck`/`lint`/`test` rather than
reporting a silent green.

#### Scenario: A visual task with zero runnable commands fails the vacuity guard
- **GIVEN**: `scripts/verify-turbo-ran.mjs` invoked against the task name that runs the visual
  suite
- **WHEN**: `turbo run <task> --dry=json` plans no runnable command for that task (every planned
  task's `command` is `"<NONEXISTENT>"`, or no planned task's `task` field matches the requested
  name)
- **THEN**: the guard exits non-zero (code `1`), exactly as it does today for `lint` resolving to
  `0 successful, 0 total`

#### Scenario: Every visual case being skipped is distinguished from zero tests executed
- **GIVEN**: the CI job's `ubuntu-latest` run, where the visual suite is expected to execute for
  real (per `visual-golden-corpus`'s platform-skip requirement, skipping applies only off-CI)
- **WHEN**: the visual suite's test-run summary reports zero executed (non-skipped) test cases on
  that CI run
- **THEN**: a CI verification step fails the job, naming that the visual suite executed zero real
  cases on the one platform where it is expected to run for real

#### Scenario: A populated, executing visual suite passes the same check
- **GIVEN**: the visual suite with its parity-minimal fixture set (`render-scenario-fixtures`)
  wired into the Turborepo task graph
- **WHEN**: the CI job runs on `ubuntu-latest`
- **THEN**: the verification step observes at least one visual test case executed (not skipped)
  and passes

### Requirement: CI Caches and Installs the Playwright Browser Binary as Part of the Gate
`.github/workflows/ci.yml` MUST include a Playwright browser binary cache step
(`~/.cache/ms-playwright`), alongside the existing `actions/cache@v6` Turborepo cache step, and a
browser install step, both as required parts of the quality gate — not as an optional or
best-effort step that is allowed to fail without failing the job.

#### Scenario: The workflow declares a Playwright binary cache step
- **GIVEN**: `.github/workflows/ci.yml` after this change
- **WHEN**: its steps are enumerated
- **THEN**: at least one step caches `~/.cache/ms-playwright` (or the equivalent Playwright
  binary cache path), alongside the pre-existing Turborepo cache step, which remains present and
  unmodified

#### Scenario: A failed browser install fails the job
- **GIVEN**: the browser install step
- **WHEN**: it exits non-zero (e.g. a broken download)
- **THEN**: the CI job fails — the step is not marked `continue-on-error` or otherwise allowed to
  fail silently

#### Scenario: A warm cache is reused on a subsequent run
- **GIVEN**: a prior CI run that populated the Playwright binary cache
- **WHEN**: a subsequent CI run starts with an unchanged Playwright version
- **THEN**: the browser install step reports a cache hit and does not re-download the browser
  binary from scratch

### Requirement: The Visual Suite Is Reachable From `pnpm run test` → `turbo run test`
Whether the visual suite runs under the existing `test` Turborepo task or a dedicated task in
`turbo.json` is a design-level choice, but either way it MUST remain reachable from
`pnpm run test` → `turbo run test` at the root, so that `scripts/verify-turbo-ran.mjs`'s existing
coverage of the `test` task continues to cover the visual suite and no new, uncovered task name
is introduced silently.

#### Scenario: pnpm run test triggers the visual suite's task, directly or transitively
- **GIVEN**: the repository root
- **WHEN**: `pnpm run test` runs
- **THEN**: the Turborepo task graph it resolves to includes the visual suite's task (either
  directly under `test` or as a task `test` depends on), and `scripts/verify-turbo-ran.mjs`'s
  existing invocation continues to observe it as part of its planned/executed task set

### Requirement: No Repository Command Emits a Deprecation Warning Caused by Repository Code
Running any of the repository's declared verification commands — `pnpm exec turbo run typecheck`, `pnpm exec turbo run lint`, `pnpm exec turbo run test --concurrency=2`, `pnpm exec turbo run build`, `pnpm run verify:exports`, `pnpm run verify:treeshaking`, and `pnpm run verify:templates` — MUST NOT emit a Node runtime deprecation warning (`[DEP####] DeprecationWarning`) that is attributable to code in this repository. Warnings originating in a third-party tool rather than in repository code remain outside this requirement and MUST NOT be worked around by suppressing warnings globally: `DEP0169` (`url.parse()`), emitted by pnpm 9.15.4, remains the sole allowlisted code. Suppressing warnings — via `NODE_OPTIONS=--no-deprecation`, `--no-warnings`, `process.removeAllListeners("warning")`, or stream filtering — MUST NOT be used to satisfy this requirement.

#### Scenario: All declared CI verification commands including `verify:templates` emit zero unexpected Node deprecation warnings
- **GIVEN**: `.github/workflows/ci.yml` running on Node 24 with `ALLOWLIST="DEP0169"`
- **WHEN**: the `No unexpected deprecation warnings` step executes `pnpm exec turbo run typecheck`, `pnpm exec turbo run lint`, `pnpm exec turbo run test --concurrency=2`, `pnpm exec turbo run build`, `pnpm run verify:exports`, `pnpm run verify:treeshaking`, and `pnpm run verify:templates`
- **THEN**: zero `[DEP####]` codes outside `DEP0169` appear in the combined output of any command, and none of `package.json`, `scripts/`, `turbo.json`, `vitest.config.ts`, `vitest.coverage.config.ts`, or `.github/workflows/ci.yml` uses `--no-deprecation`, `--no-warnings`, or `removeAllListeners("warning")`

#### Scenario: `pnpm run test` emits no DEP0152 warning
- **GIVEN**: the repository after this change, on Node 24
- **WHEN**: `pnpm run test 2>&1 | grep -c "DEP0152"` is run
- **THEN**: the count is `0` — the `Custom PerformanceEntry accessors are deprecated` warning no
  longer appears

#### Scenario: The GC observers read their fields from `entry.detail`
- **GIVEN**: `packages/core/test/decimation/allocation-gate.test.ts` and
  `packages/core/test/viewport/transform-allocation.test.ts`
- **WHEN**: each `PerformanceObserver` callback's field access is inspected
- **THEN**: `kind` and `flags` are read from the entry's `detail` property, not from the
  `PerformanceEntry` itself

#### Scenario: The allocation gates still assert the same GC facts after the fix
- **GIVEN**: the two rewritten observer callbacks
- **WHEN**: `pnpm run test` is run
- **THEN**: both files pass with the same assertions they made before the fix — the observed GC
  event count and the decoded `kind` values are unchanged, so the fix is a field-access change
  and not a weakening of the zero-GC gate

#### Scenario: The rule is not satisfied by suppressing warnings
- **GIVEN**: the repository's `package.json` scripts, `turbo.json`, `vitest.config.ts` and
  `.github/workflows/ci.yml`
- **WHEN**: they are searched for `--no-deprecation`, `--no-warnings` and
  `removeAllListeners("warning")`
- **THEN**: none is present

#### Scenario: A third-party deprecation warning does not fail the gate
- **GIVEN**: `pnpm install --frozen-lockfile`, which emits `DEP0169` from pnpm 9.15.4 itself
- **WHEN**: the CI job runs
- **THEN**: the job is not failed by that warning — the requirement is scoped to warnings
  attributable to repository code, and `DEP0169` is not one

### Requirement: Blocking Non-Vacuous Packaging Exports and Tree-Shaking Gates in CI
`.github/workflows/ci.yml` MUST execute both `pnpm run verify:exports` and `pnpm run verify:treeshaking` as required, blocking quality-gate steps after workspace build and unit tests (neither step MAY set `continue-on-error: true`). Both steps MUST produce machine-verifiable non-empty execution summaries (`4` packed publishable packages and `11` verified entrypoints for `verify:exports`; `11` bundled consumer slices for `verify:treeshaking`) and exit non-zero on any failure or zero-item run, so neither gate can report a vacuous green in CI.

#### Scenario: CI workflow declares blocking `verify:exports` and `verify:treeshaking` steps post-build
- **GIVEN**: `.github/workflows/ci.yml` after Step 12 lands
- **WHEN**: the `quality` job steps are inspected in order
- **THEN**: `pnpm run verify:exports` and `pnpm run verify:treeshaking` both appear after workspace build/test steps, neither sets `continue-on-error: true`, and both are included in the deprecation-warning gate

#### Scenario: Both CI gates fail the job on real packaging or tree-shaking regressions and pass cleanly on healthy artifacts
- **GIVEN**: built workspace packages on `ubuntu-latest` with Node 24
- **WHEN**: `pnpm run verify:exports` and `pnpm run verify:treeshaking` execute in CI
- **THEN**: `verify:exports` verifies all `4` packed tarballs and `11` entrypoints (`publint --strict`, `attw` `node16` profile, tarball hygiene, metadata, and ESM/CJS/`tsc`/SSR consumer smoke) and exits `0`; `verify:treeshaking` verifies all `11` `esbuild` slices with `0` warnings and all gzipped sizes within ceilings and exits `0`; and any non-zero exit from either step fails the CI `quality` job

### Requirement: VitePress SSG Production Build and Portal Test Suite Execute in CI
`@nmdevs/trace-kit-docs` MUST participate in Turborepo's `build`, `typecheck`, `lint`, and `test` task graph so every CI run executes a real VitePress production SSG build (`apps/docs/.vitepress/dist/`), strict TypeScript typecheck, type-aware ESLint pass, and the `apps/docs` Vitest suite (hydration-safe switcher, SSR React island isolation, WebGL2 SPA cleanup, and API content architecture checks). Any SSR crash, broken internal link, type error, lint violation, or failing docs test MUST fail the CI `quality` job.

#### Scenario: CI quality gate executes real build, typecheck, lint, and test tasks for @nmdevs/trace-kit-docs
- **GIVEN**: `apps/docs/package.json` registered in the workspace and `.github/workflows/ci.yml` running Turborepo tasks
- **WHEN**: `node scripts/verify-turbo-ran.mjs build`, `typecheck`, `lint`, and `test` inspect the task graph and `pnpm exec turbo run typecheck`, `pnpm exec turbo run lint`, `pnpm exec turbo run test --concurrency=2`, and `pnpm exec turbo run build` execute
- **THEN**: `@nmdevs/trace-kit-docs` appears as a runnable task in all four Turborepo graphs, executes non-zero tests, produces `apps/docs/.vitepress/dist/index.html`, and exits `0` with zero unexpected Node deprecation warnings outside `DEP0169`

### Requirement: Blocking Per-Glob Coverage and StackBlitz Template Gates in CI With Zero Wall-Clock Assertions
`.github/workflows/ci.yml` MUST execute both `pnpm run test:coverage` (in a dedicated non-timed step strictly isolated from performance benchmarks) and `pnpm run verify:templates` as required, blocking quality-gate steps (neither step MAY set `continue-on-error: true`). `.github/workflows/ci.yml` MUST NOT add any wall-clock millisecond or FPS assertion as a blocking gate (per `exploration.md` §1.5 and §7 decision 3).

#### Scenario: CI workflow runs `test:coverage` and `verify:templates` as blocking steps without wall-clock benchmark gates
- **GIVEN**: `.github/workflows/ci.yml` after Step 16 lands
- **WHEN**: the `quality` job steps are inspected
- **THEN**: `pnpm run test:coverage` and `pnpm run verify:templates` both appear as blocking steps (no `continue-on-error: true`), neither step invokes any benchmark script, and no step in `ci.yml` executes `bench` or asserts wall-clock ms/FPS ceilings
