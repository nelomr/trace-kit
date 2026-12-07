# Capability: per-glob-coverage-gate

## Requirements

### Requirement: Dedicated Per-Glob V8 Coverage Configuration Preserving Root `vitest.config.ts`
The repository MUST provide a dedicated `vitest.coverage.config.ts` at the workspace root and a root `package.json` script `"test:coverage"` invoking Vitest with `--config vitest.coverage.config.ts --coverage`. The coverage configuration MUST:
1. Pin `coverage.provider: "v8"` (backed by `@vitest/coverage-v8` resolved via `catalog:`).
2. Target the `packages/core` pure Node test suite (`environment: "node"`, `include: ["test/**/*.test.ts"]`, `exclude: ["test/browser/**"]`) so coverage instrumentation runs without browser launch overhead or benchmark timing distortion.
3. Leave root `vitest.config.ts` completely untouched at its exact `12`-project roster.
4. Enforce explicit per-glob thresholds on the three pure core math directories (excluding thin barrel `index.ts` files only if needed, or covering all `.ts` files) with minimum thresholds of `>= 90%` for `lines`, `functions`, and `statements` (and explicit non-zero `branches` thresholds verified against the live codebase):
   - `packages/core/src/decimation/**/*.ts`
   - `packages/core/src/analysis/**/*.ts`
   - `packages/core/src/viewport/**/*.ts`

#### Scenario: Root `test:coverage` enforces per-glob V8 thresholds on core math globs and exits 0
- **GIVEN**: `vitest.coverage.config.ts` configured with `provider: "v8"` and explicit per-glob thresholds for `packages/core/src/decimation/**/*.ts`, `packages/core/src/analysis/**/*.ts`, and `packages/core/src/viewport/**/*.ts`
- **WHEN**: `pnpm run test:coverage` executes at the workspace root
- **THEN**: Vitest collects V8 coverage across `packages/core/test/**/*.test.ts`, evaluates each declared glob independently against its thresholds (`lines >= 90`, `functions >= 90`, `statements >= 90`), and exits `0`

#### Scenario: A per-glob threshold breach fails `test:coverage` even when workspace-wide average is high
- **GIVEN**: `vitest.coverage.config.ts` with explicit per-glob thresholds (not a single global workspace average)
- **WHEN**: the configuration is inspected by a static unit test
- **THEN**: `coverage.provider === "v8"` and `coverage.thresholds` contains distinct glob keys for `packages/core/src/decimation/**/*.ts`, `packages/core/src/analysis/**/*.ts`, and `packages/core/src/viewport/**/*.ts`, each declaring numeric `lines`, `functions`, `statements`, and `branches` thresholds

### Requirement: Coverage Execution Is Strictly Isolated From Performance Benchmarks
`vitest.coverage.config.ts` and `"test:coverage"` MUST NOT execute any micro-benchmark script (`packages/core/bench/**`, `packages/renderers/bench/**`) or assert wall-clock execution durations, because V8 coverage instrumentation distorts JIT compilation and timing (per `exploration.md` §1.5 and `benchmark-harness`).

#### Scenario: Coverage run excludes all benchmark files and scripts
- **GIVEN**: `vitest.coverage.config.ts` and root `package.json`'s `"test:coverage"` script
- **WHEN**: both are inspected for included test patterns and invoked commands
- **THEN**: neither includes `bench/**`, `*.bench-browser.ts`, or `pnpm --filter @nmdevs/trace-kit-core bench`, and `vitest.config.ts` remains byte-identical at `12` projects
