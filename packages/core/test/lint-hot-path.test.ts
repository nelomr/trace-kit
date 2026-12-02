import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// Meta-test proving the allocation-free hot-path lint instrument in `eslint.config.js` is
// live, mirroring `lint-rules.test.ts`'s existing pattern for `no-explicit-any`. The hot-path
// selectors are scoped to `packages/core/src/decimation/**`
// only — narrower than the global rules `lint-rules.test.ts` checks — so this fixture's
// permanent committed home under `test/fixtures/` (kept out of the main `eslint .` run by that
// glob's own ignore) is linted via `lintText` with a virtual `filePath` under
// `src/decimation/`, which is what makes the scoped `files` glob match without moving the
// fixture into the published source tree.
const repoRoot = path.resolve(fileURLToPath(import.meta.url), "../../../..");
const fixtureSource = readFileSync(
  path.join(
    repoRoot,
    "packages/core/test/fixtures/hot-path-violation.ts",
  ),
  "utf8",
);
const virtualFixturePath = path.join(
  repoRoot,
  "packages/core/src/decimation/__hot-path-fixture-proof__.ts",
);

async function lintFixture() {
  const eslint = new ESLint({
    cwd: repoRoot,
    overrideConfigFile: path.join(repoRoot, "eslint.config.js"),
    ignore: false,
  });
  const results = await eslint.lintText(fixtureSource, {
    filePath: virtualFixturePath,
  });
  return results.flatMap((result) => result.messages);
}

// Full type-aware ESLint runs take noticeably longer than the default 5s test timeout under
// CPU contention from other files in the suite (this file shares a process with several
// multi-second GC-observer test files); a generous explicit timeout keeps the assertion from
// flaking on a busy machine without weakening what it checks.
const LINT_TIMEOUT_MS = 20_000;

describe("lint-hot-path meta-test", () => {
  it(
    "fires no-restricted-syntax on the .subarray-in-a-loop fixture",
    async () => {
      const messages = await lintFixture();
      const subarrayMessage = messages.find(
        (message) => message.ruleId === "no-restricted-syntax" && message.line === 11,
      );
      expect(subarrayMessage).toBeDefined();
      expect(subarrayMessage?.message).toContain("allocates a new view or object");
    },
    LINT_TIMEOUT_MS,
  );

  it(
    "fires no-restricted-syntax on the object-literal-in-a-loop fixture",
    async () => {
      const messages = await lintFixture();
      const objectLiteralMessage = messages.find(
        (message) => message.ruleId === "no-restricted-syntax" && message.line === 21,
      );
      expect(objectLiteralMessage).toBeDefined();
      expect(objectLiteralMessage?.message).toContain("Object literals");
    },
    LINT_TIMEOUT_MS,
  );
});

// The export serializers and the window resolver sit under the same loop-allocation selectors as
// the decimation kernels. Each case lints an inline body at a virtual path under the glob being
// proven, so the scope is shown to be live without placing a violating file in the source tree.
const LOOP_ALLOCATION_BODY = [
  "export function proof(values: Float32Array, count: number): number {",
  "  let total = 0;",
  "  for (let i = 0; i < count; i += 1) {",
  "    const record = { index: i };",
  "    const list = [i];",
  "    const text = `row ${i}`;",
  "    const buffer = new Float32Array(1);",
  "    const fn = () => i;",
  "    total += record.index + list.length + text.length + buffer.length + fn() + (values[i] ?? 0);",
  "  }",
  "  return total;",
  "}",
  "",
].join("\n");

const EXPECTED_LOOP_MESSAGES = [
  { line: 4, fragment: "Object literals" },
  { line: 5, fragment: "Array literals" },
  { line: 6, fragment: "Template literals" },
  { line: 7, fragment: "`new` inside a loop" },
  { line: 8, fragment: "per-call closure" },
];

async function lintInline(source: string, relativePath: string) {
  const eslint = new ESLint({
    cwd: repoRoot,
    overrideConfigFile: path.join(repoRoot, "eslint.config.js"),
    ignore: false,
  });
  const results = await eslint.lintText(source, {
    filePath: path.join(repoRoot, relativePath),
  });
  return results.flatMap((result) => result.messages);
}

describe("lint-hot-path glob covers the export, window, and streaming hot-path modules", () => {
  // Lint the real committed viewport-interaction files first, before `lintInline` replaces
  // their virtual text in typescript-eslint's shared project-service cache.
  it(
    "the committed interaction.ts and window-invalidation.ts report 0 violations",
    async () => {
      const eslint = new ESLint({
        cwd: repoRoot,
        overrideConfigFile: path.join(repoRoot, "eslint.config.js"),
        ignore: false,
      });
      const results = await eslint.lintFiles([
        "packages/core/src/viewport/interaction.ts",
        "packages/core/src/transport/window-invalidation.ts",
        "packages/core/src/sync/sync-bus.ts",
        "packages/core/src/sync/nearest-sample.ts",
        "packages/core/src/analysis/units.ts",
        "packages/core/src/analysis/interpolation.ts",
        "packages/core/src/analysis/markers.ts",
        "packages/core/src/analysis/delta.ts",
        "packages/core/src/analysis/peaks.ts",
        "packages/core/src/analysis/optical.ts",
        "packages/core/src/analysis/index.ts",
        "packages/core/src/colormap/presets.ts",
        "packages/core/src/colormap/lut.ts",
        "packages/core/src/colormap/normalize.ts",
        "packages/core/src/colormap/index.ts",
        "packages/core/src/wafer/geometry.ts",
        "packages/core/src/wafer/payload.ts",
        "packages/core/src/wafer/hit-test.ts",
        "packages/core/src/wafer/viewport.ts",
        "packages/core/src/wafer/analytics.ts",
        "packages/core/src/wafer/index.ts",
        "packages/core/src/heatmap/payload.ts",
        "packages/core/src/heatmap/hit-test.ts",
        "packages/core/src/heatmap/slice.ts",
        "packages/core/src/heatmap/stats.ts",
        "packages/core/src/heatmap/downsample.ts",
        "packages/core/src/heatmap/index.ts",
      ]);
      const violations = results.flatMap((result) =>
        result.messages.map((message) => `${result.filePath}:${message.line} ${message.message}`),
      );
      expect(violations).toEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  for (const relativePath of [
    "packages/core/src/export/__hot-path-fixture-proof__.ts",
    "packages/core/src/viewport/window.ts",
    "packages/core/src/transport/streaming-contract.ts",
    "packages/core/src/transport/materialize.ts",
    "packages/core/src/viewport/interaction.ts",
    "packages/core/src/transport/window-invalidation.ts",
    "packages/core/src/sync/sync-bus.ts",
    "packages/core/src/sync/nearest-sample.ts",
  ]) {
    it(
      `trips every loop-allocation selector at ${relativePath}`,
      async () => {
        const messages = await lintInline(LOOP_ALLOCATION_BODY, relativePath);
        for (const { line, fragment } of EXPECTED_LOOP_MESSAGES) {
          const hit = messages.find(
            (message) =>
              message.ruleId === "no-restricted-syntax" &&
              message.line === line &&
              message.message.includes(fragment),
          );
          expect(hit, `${relativePath}:${line} ${fragment}`).toBeDefined();
        }
      },
      LINT_TIMEOUT_MS,
    );
  }

  for (const relativePath of [
    "packages/core/src/transport/streaming-contract.ts",
    "packages/core/src/transport/materialize.ts",
    "packages/core/src/viewport/interaction.ts",
    "packages/core/src/transport/window-invalidation.ts",
    "packages/core/src/sync/sync-bus.ts",
    "packages/core/src/sync/nearest-sample.ts",
  ]) {
    it(
      `rejects .subarray inside a loop at ${relativePath}`,
      async () => {
        const subarrayBody = [
          "export function proof(values: Float32Array, count: number): number {",
          "  let total = 0;",
          "  for (let i = 0; i < count; i += 1) {",
          "    const view = values.subarray(i, i + 1);",
          "    total += view[0] ?? 0;",
          "  }",
          "  return total;",
          "}",
          "",
        ].join("\n");
        const messages = await lintInline(subarrayBody, relativePath);
        const hit = messages.find(
          (message) =>
            message.ruleId === "no-restricted-syntax" &&
            message.line === 4 &&
            message.message.includes("allocates a new view or object"),
        );
        expect(hit, `${relativePath}:4 subarray`).toBeDefined();
      },
      LINT_TIMEOUT_MS,
    );
  }

  const GENERATOR_BODY = [
    "export function* proof(count: number): Generator<number, void, undefined> {",
    "  for (let i = 0; i < count; i += 1) {",
    "    yield i;",
    "  }",
    "}",
    "",
  ].join("\n");

  // The serializers are generators by contract, so the blanket generator ban of the decimation
  // kernels must not reach them; the resolver is a plain function and keeps the ban.
  it(
    "allows generators under src/export but not in the window resolver",
    async () => {
      const exportMessages = await lintInline(
        GENERATOR_BODY,
        "packages/core/src/export/__hot-path-fixture-proof__.ts",
      );
      expect(
        exportMessages.filter((message) => message.ruleId === "no-restricted-syntax"),
      ).toEqual([]);

      const windowMessages = await lintInline(
        GENERATOR_BODY,
        "packages/core/src/viewport/window.ts",
      );
      expect(
        windowMessages.some(
          (message) =>
            message.ruleId === "no-restricted-syntax" &&
            message.message.includes("Generator"),
        ),
      ).toBe(true);
    },
    LINT_TIMEOUT_MS,
  );
});

// The viewport-interaction and sync modules join the hot-path glob: the same fixtures that prove
// the rule block is live must fail there, and the committed sources must stay violation-free.
const VIEWPORT_INTERACTION_HOT_PATH_FILES = [
  "packages/core/src/viewport/interaction.ts",
  "packages/core/src/transport/window-invalidation.ts",
  "packages/core/src/sync/sync-bus.ts",
  "packages/core/src/sync/nearest-sample.ts",
] as const;

describe("lint-hot-path glob covers the viewport interaction modules", () => {
  const FOR_OF_BODY = [
    "export function proof(values: Float32Array): number {",
    "  let total = 0;",
    "  for (const value of values) {",
    "    total += value;",
    "  }",
    "  return total;",
    "}",
    "",
  ].join("\n");

  const TRANSCENDENTAL_BODY = [
    "export function proof(count: number): number {",
    "  let total = 0;",
    "  for (let i = 0; i < count; i += 1) {",
    "    total += Math.log10(i + 1);",
    "  }",
    "  return total;",
    "}",
    "",
  ].join("\n");

  for (const relativePath of VIEWPORT_INTERACTION_HOT_PATH_FILES) {
    it(
      `rejects for...of at ${relativePath}`,
      async () => {
        const messages = await lintInline(FOR_OF_BODY, relativePath);
        const hit = messages.find(
          (message) =>
            message.ruleId === "no-restricted-syntax" &&
            message.line === 3 &&
            message.message.includes("for...of"),
        );
        expect(hit, `${relativePath}:3 for...of`).toBeDefined();
      },
      LINT_TIMEOUT_MS,
    );

    it(
      `rejects a transcendental Math call inside a loop at ${relativePath}`,
      async () => {
        const messages = await lintInline(TRANSCENDENTAL_BODY, relativePath);
        const hit = messages.find(
          (message) =>
            message.ruleId === "no-restricted-syntax" &&
            message.line === 4 &&
            message.message.includes("transcendental"),
        );
        expect(hit, `${relativePath}:4 Math.log10`).toBeDefined();
      },
      LINT_TIMEOUT_MS,
    );
  }

  it(
    "rejects loop object literal, .slice(), and for...of inside publishRange under packages/core/src/sync/sync-bus.ts",
    async () => {
      const publishRangeViolation = [
        "export function publishRange(listeners: readonly ((x: number) => void)[], xMin: number, xMax: number): void {",
        "  for (let i = 0; i < listeners.length; i += 1) {",
        "    const payload = { xMin, xMax };",
        "    const copy = listeners.slice(0);",
        "    copy[i]?.(payload.xMin);",
        "  }",
        "  for (const fn of listeners) {",
        "    fn(xMax);",
        "  }",
        "}",
        "",
      ].join("\n");
      const messages = await lintInline(
        publishRangeViolation,
        "packages/core/src/sync/sync-bus.ts",
      );
      expect(
        messages.some(
          (m) =>
            m.ruleId === "no-restricted-syntax" &&
            m.line === 3 &&
            m.message.includes("Object literals"),
        ),
      ).toBe(true);
      expect(
        messages.some(
          (m) =>
            m.ruleId === "no-restricted-syntax" &&
            m.line === 4 &&
            m.message.includes("allocates a new view or object"),
        ),
      ).toBe(true);
      expect(
        messages.some(
          (m) =>
            m.ruleId === "no-restricted-syntax" &&
            m.line === 7 &&
            m.message.includes("for...of"),
        ),
      ).toBe(true);
    },
    LINT_TIMEOUT_MS,
  );
});

describe("lint-hot-path glob covers packages/core/src/analysis/**", () => {
  const ANALYSIS_PROOF_PATHS = [
    "packages/core/src/analysis/peaks.ts",
    "packages/core/src/analysis/optical.ts",
  ] as const;

  const ANALYSIS_NEGATIVE_FIXTURE = [
    "export function analysisHotPathViolation(values: Float32Array, count: number): number {",
    "  let total = 0;",
    "  for (let i = 0; i < count; i += 1) {",
    "    const rec = { idx: i };",
    "    total += rec.idx + Math.log10(i + 1);",
    "  }",
    "  let j = 0;",
    "  while (j < count) {",
    "    const chunk = values.slice(j, j + 1);",
    "    total += chunk[0] ?? 0;",
    "    j += 1;",
    "  }",
    "  for (const v of values) {",
    "    total += v;",
    "  }",
    "  return total;",
    "}",
    "",
  ].join("\n");

  for (const relativePath of ANALYSIS_PROOF_PATHS) {
    it(
      `rejects loop object literal, Math.log10 in for, .slice in while, and for...of at ${relativePath}`,
      async () => {
        const messages = await lintInline(ANALYSIS_NEGATIVE_FIXTURE, relativePath);
        expect(
          messages.some(
            (m) =>
              m.ruleId === "no-restricted-syntax" &&
              m.line === 4 &&
              m.message.includes("Object literals"),
          ),
          `${relativePath}:4 object literal`,
        ).toBe(true);
        expect(
          messages.some(
            (m) =>
              m.ruleId === "no-restricted-syntax" &&
              m.line === 5 &&
              m.message.includes("transcendental"),
          ),
          `${relativePath}:5 Math.log10`,
        ).toBe(true);
        expect(
          messages.some(
            (m) =>
              m.ruleId === "no-restricted-syntax" &&
              m.line === 9 &&
              m.message.includes("allocates a new view or object"),
          ),
          `${relativePath}:9 .slice`,
        ).toBe(true);
        expect(
          messages.some(
            (m) =>
              m.ruleId === "no-restricted-syntax" &&
              m.line === 13 &&
              m.message.includes("for...of"),
          ),
          `${relativePath}:13 for...of`,
        ).toBe(true);
      },
      LINT_TIMEOUT_MS,
    );
  }
});

describe("lint-hot-path glob covers packages/core/src/colormap/** and packages/core/src/wafer/**", () => {
  const WAFER_COLORMAP_PROOF_PATHS = [
    "packages/core/src/colormap/lut.ts",
    "packages/core/src/wafer/analytics.ts",
  ] as const;

  const WAFER_NEGATIVE_FIXTURE = [
    "export function waferHotPathViolation(values: Float32Array, count: number): number {",
    "  let total = 0;",
    "  for (let i = 0; i < count; i += 1) {",
    "    const rec = { idx: i };",
    "    total += rec.idx + Math.hypot(i, i + 1);",
    "  }",
    "  let j = 0;",
    "  while (j < count) {",
    "    const chunk = values.subarray(j, j + 1);",
    "    total += chunk[0] ?? 0;",
    "    j += 1;",
    "  }",
    "  for (const v of values) {",
    "    total += v;",
    "  }",
    "  return total;",
    "}",
    "",
  ].join("\n");

  for (const relativePath of WAFER_COLORMAP_PROOF_PATHS) {
    it(
      `rejects loop object literal, Math.hypot in for, .subarray in while, and for...of at ${relativePath}`,
      async () => {
        const messages = await lintInline(WAFER_NEGATIVE_FIXTURE, relativePath);
        expect(
          messages.some(
            (m) =>
              m.ruleId === "no-restricted-syntax" &&
              m.line === 4 &&
              m.message.includes("Object literals"),
          ),
          `${relativePath}:4 object literal`,
        ).toBe(true);
        expect(
          messages.some(
            (m) =>
              m.ruleId === "no-restricted-syntax" &&
              m.line === 5 &&
              m.message.includes("transcendental"),
          ),
          `${relativePath}:5 Math.hypot`,
        ).toBe(true);
        expect(
          messages.some(
            (m) =>
              m.ruleId === "no-restricted-syntax" &&
              m.line === 9 &&
              m.message.includes("allocates a new view or object"),
          ),
          `${relativePath}:9 .subarray`,
        ).toBe(true);
        expect(
          messages.some(
            (m) =>
              m.ruleId === "no-restricted-syntax" &&
              m.line === 13 &&
              m.message.includes("for...of"),
          ),
          `${relativePath}:13 for...of`,
        ).toBe(true);
      },
      LINT_TIMEOUT_MS,
    );
  }
});

describe("lint-hot-path glob covers packages/core/src/heatmap/**", () => {
  const HEATMAP_PROOF_PATHS = [
    "packages/core/src/heatmap/hit-test.ts",
    "packages/core/src/heatmap/stats.ts",
    "packages/core/src/heatmap/downsample.ts",
  ] as const;

  const HEATMAP_NEGATIVE_FIXTURE = [
    "export function heatmapHotPathViolation(values: Float32Array, count: number): number {",
    "  let total = 0;",
    "  for (let i = 0; i < count; i += 1) {",
    "    const rec = { idx: i };",
    "    total += rec.idx + Math.log10(i + 1);",
    "  }",
    "  let j = 0;",
    "  while (j < count) {",
    "    const chunk = values.subarray(j, j + 1);",
    "    total += chunk[0] ?? 0;",
    "    j += 1;",
    "  }",
    "  for (const v of values) {",
    "    total += v;",
    "  }",
    "  return total;",
    "}",
    "",
  ].join("\n");

  for (const relativePath of HEATMAP_PROOF_PATHS) {
    it(
      `rejects loop object literal, Math.log10 in for, .subarray in while, and for...of at ${relativePath}`,
      async () => {
        const messages = await lintInline(HEATMAP_NEGATIVE_FIXTURE, relativePath);
        expect(
          messages.some(
            (m) =>
              m.ruleId === "no-restricted-syntax" &&
              m.line === 4 &&
              m.message.includes("Object literals"),
          ),
          `${relativePath}:4 object literal`,
        ).toBe(true);
        expect(
          messages.some(
            (m) =>
              m.ruleId === "no-restricted-syntax" &&
              m.line === 5 &&
              m.message.includes("transcendental"),
          ),
          `${relativePath}:5 Math.log10`,
        ).toBe(true);
        expect(
          messages.some(
            (m) =>
              m.ruleId === "no-restricted-syntax" &&
              m.line === 9 &&
              m.message.includes("allocates a new view or object"),
          ),
          `${relativePath}:9 .subarray`,
        ).toBe(true);
        expect(
          messages.some(
            (m) =>
              m.ruleId === "no-restricted-syntax" &&
              m.line === 13 &&
              m.message.includes("for...of"),
          ),
          `${relativePath}:13 for...of`,
        ).toBe(true);
      },
      LINT_TIMEOUT_MS,
    );
  }
});
