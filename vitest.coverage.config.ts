import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: rootDir,
  test: {
    environment: "node",
    testTimeout: 30_000,
    include: ["packages/core/test/**/*.test.ts"],
    exclude: [
      "packages/core/test/browser/**",
      "packages/core/bench/**",
      // V8 precise coverage instrumentation allocates internal coverage counters and distorts
      // `--expose-gc` 0-GC assertions; allocation gates run uninstrumented in `vitest.config.ts`.
      "packages/core/test/**/*allocation*.test.ts",
      "packages/core/test/transport/node-worker-threads.test.ts",
      // Spawns `packages/core/bench/ownership-prototype.mjs` (benchmark prototype); excluded
      // to keep coverage runs strictly isolated from benchmark scripts.
      "packages/core/test/transport/ownership-prototype.test.ts",
      // ESLint meta-tests do not execute runtime math modules and run in `vitest.config.ts` + CI.
      "packages/core/test/lint-*.test.ts",
      "**/node_modules/**",
    ],
    setupFiles: ["packages/core/test/setup/fast-check.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: [
        "packages/core/src/decimation/**/*.ts",
        "packages/core/src/analysis/**/*.ts",
        "packages/core/src/viewport/**/*.ts",
      ],
      thresholds: {
        "packages/core/src/decimation/**/*.ts": {
          lines: 90,
          functions: 90,
          statements: 90,
          branches: 85,
        },
        "packages/core/src/analysis/**/*.ts": {
          lines: 90,
          functions: 90,
          statements: 90,
          branches: 85,
        },
        "packages/core/src/viewport/**/*.ts": {
          lines: 90,
          functions: 90,
          statements: 90,
          branches: 85,
        },
      },
    },
  },
});
