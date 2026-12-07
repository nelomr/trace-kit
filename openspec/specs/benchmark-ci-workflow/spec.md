# Capability: benchmark-ci-workflow

## Requirements

### Requirement: Dedicated Non-Blocking Informational Benchmark Workflow (`.github/workflows/benchmarks.yml`)
The repository MUST provide `.github/workflows/benchmarks.yml` as a standalone, **informational** GitHub Actions workflow decoupled from `.github/workflows/ci.yml` PR merge gates (per `exploration.md` §1.5 and §7 decision 3). The workflow MUST:
1. Trigger only on manual `workflow_dispatch` and a weekly `schedule` cron (never on `pull_request` as a blocking merge gate).
2. Run on `ubuntu-latest` with Node `24` (`FORCE_JAVASCRIPT_ACTIONS_TO_NODE24: true`) and `pnpm install --frozen-lockfile`.
3. Build `@nmdevs/trace-kit-core` and execute `pnpm --filter @nmdevs/trace-kit-core bench` to generate `packages/core/bench/bench-results.json`.
4. Upload `packages/core/bench/bench-results.json` as a downloadable workflow artifact via `actions/upload-artifact` and print a summary table to `$GITHUB_STEP_SUMMARY`.
5. Assert **zero** literal wall-clock millisecond or FPS thresholds as failure conditions.

#### Scenario: `.github/workflows/benchmarks.yml` triggers on manual dispatch and weekly schedule and uploads JSON artifact
- **GIVEN**: `.github/workflows/benchmarks.yml`
- **WHEN**: its triggers, environment, and job steps are inspected
- **THEN**: `on:` declares `workflow_dispatch` and a weekly `schedule` (and no `pull_request` trigger), uses Node `24`, runs `pnpm --filter @nmdevs/trace-kit-core bench`, and uploads `packages/core/bench/bench-results.json` via `actions/upload-artifact` without asserting wall-clock ms thresholds

#### Scenario: Informational benchmark workflow stays decoupled from `ci.yml`
- **GIVEN**: `.github/workflows/ci.yml` and `.github/workflows/benchmarks.yml`
- **WHEN**: `.github/workflows/ci.yml` is inspected for benchmark commands
- **THEN**: `.github/workflows/ci.yml` never invokes `pnpm --filter @nmdevs/trace-kit-core bench`, `bench:deopt`, or `bench:engines`

### Requirement: Public Documentation and Deployment Surface Linkage
`README.md`, `README.es.md`, and `apps/docs/` MUST cleanly link:
1. The interactive `/stress-test-lab` workbench (`https://nelomr.github.io/trace-kit/#/stress-test-lab`) and updated `12`-view Vanilla Lab count.
2. The three StackBlitz starter templates (`examples/stackblitz/{vanilla,vue,react}/`) with direct StackBlitz / repository links and clear note that zero COOP/COEP headers are required.
3. The verification commands (`pnpm run test:coverage`, `pnpm run verify:templates`) alongside existing quality gates.

#### Scenario: README.md, README.es.md, and apps/docs reference Stress-Test Lab (12 views) and StackBlitz templates
- **GIVEN**: `README.md`, `README.es.md`, and `apps/docs/guide/getting-started.md` (and/or `apps/docs/index.md`)
- **WHEN**: their links and counts are inspected
- **THEN**: `README.md` and `README.es.md` reflect `12` Vanilla Lab views, link `#/stress-test-lab`, link `examples/stackblitz/{vanilla,vue,react}`, and `apps/docs` builds cleanly via `pnpm --filter @nmdevs/trace-kit-docs build` with zero broken internal links
