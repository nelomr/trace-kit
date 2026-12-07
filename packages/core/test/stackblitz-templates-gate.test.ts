import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { verifyStackblitzTemplates } from "../../../scripts/verify-stackblitz-templates.mjs";

const testFileDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testFileDir, "../../..");
const realTemplatesDir = path.join(repoRoot, "examples", "stackblitz");

async function withClonedTemplates<T>(fn: (templatesDir: string) => Promise<T>): Promise<T> {
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), "trace-kit-sb-gate-"));
  const clonedTemplatesDir = path.join(tempRoot, "stackblitz");
  cpSync(realTemplatesDir, clonedTemplatesDir, { recursive: true });
  try {
    return await fn(clonedTemplatesDir);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

describe("StackBlitz starter templates anti-rot gate", () => {
  it("passes on all three real templates (vanilla, vue, react) with aligned versions, real symbols, and zero COOP/COEP", async () => {
    const report = await verifyStackblitzTemplates({ repoRoot });

    expect(report.violations).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.templateCount).toBe(3);
    expect(report.verifiedTemplates).toEqual(["react", "vanilla", "vue"]);
    expect(report.totalVerifiedSymbols).toBeGreaterThanOrEqual(8);
    expect(report.summaryLine).toContain("vanilla");
    expect(report.summaryLine).toContain("vue");
    expect(report.summaryLine).toContain("react");
  });

  it("fails when a required template directory is missing", async () => {
    await withClonedTemplates(async (templatesDir) => {
      rmSync(path.join(templatesDir, "vue"), { recursive: true, force: true });

      const report = await verifyStackblitzTemplates({ repoRoot, templatesDir });

      expect(report.ok).toBe(false);
      expect(report.violations.some((v) => v.includes("vue") && v.toLowerCase().includes("missing"))).toBe(true);
    });
  });

  it("fails when a template leaks a workspace:* dependency specifier", async () => {
    await withClonedTemplates(async (templatesDir) => {
      const pkgPath = path.join(templatesDir, "vanilla", "package.json");
      const raw = readFileSync(pkgPath, "utf8");
      writeFileSync(pkgPath, raw.replace('"@nmdevs/trace-kit-core": "^1.1.0"', '"@nmdevs/trace-kit-core": "workspace:*"'), "utf8");

      const report = await verifyStackblitzTemplates({ repoRoot, templatesDir });

      expect(report.ok).toBe(false);
      expect(report.violations.some((v) => v.includes("vanilla") && v.includes("workspace:"))).toBe(true);
    });
  });

  it("fails when a @nmdevs/trace-kit-* dependency version drifts from packages/*/package.json", async () => {
    await withClonedTemplates(async (templatesDir) => {
      const pkgPath = path.join(templatesDir, "react", "package.json");
      const raw = readFileSync(pkgPath, "utf8");
      writeFileSync(pkgPath, raw.replace('"@nmdevs/trace-kit-core": "^1.1.0"', '"@nmdevs/trace-kit-core": "^1.0.0"'), "utf8");

      const report = await verifyStackblitzTemplates({ repoRoot, templatesDir });

      expect(report.ok).toBe(false);
      expect(
        report.violations.some((v) => v.includes("react") && v.includes("@nmdevs/trace-kit-core") && v.includes("1.0.0")),
      ).toBe(true);
    });
  });

  it("fails when a template configures Cross-Origin-Embedder-Policy or Cross-Origin-Opener-Policy", async () => {
    await withClonedTemplates(async (templatesDir) => {
      const vitePath = path.join(templatesDir, "vanilla", "vite.config.ts");
      writeFileSync(
        vitePath,
        [
          'import { defineConfig } from "vite";',
          "export default defineConfig({",
          "  server: {",
          '    headers: { "Cross-Origin-Embedder-Policy": "require-corp" },',
          "  },",
          "});",
          "",
        ].join("\n"),
        "utf8",
      );

      const report = await verifyStackblitzTemplates({ repoRoot, templatesDir });

      expect(report.ok).toBe(false);
      expect(
        report.violations.some((v) => v.includes("vanilla") && v.includes("Cross-Origin-Embedder-Policy")),
      ).toBe(true);
    });
  });

  it("fails when a template imports from an undeclared @nmdevs/trace-kit-* subpath", async () => {
    await withClonedTemplates(async (templatesDir) => {
      const mainPath = path.join(templatesDir, "vanilla", "src", "main.ts");
      const raw = readFileSync(mainPath, "utf8");
      writeFileSync(
        mainPath,
        `import { something } from "@nmdevs/trace-kit-renderers/nonexistent-subpath";\n${raw}`,
        "utf8",
      );

      const report = await verifyStackblitzTemplates({ repoRoot, templatesDir });

      expect(report.ok).toBe(false);
      expect(
        report.violations.some((v) => v.includes("vanilla") && v.includes("./nonexistent-subpath")),
      ).toBe(true);
    });
  });

  it("fails when a template imports a non-existent symbol from @nmdevs/trace-kit-core", async () => {
    await withClonedTemplates(async (templatesDir) => {
      const mainPath = path.join(templatesDir, "vue", "src", "App.vue");
      const raw = readFileSync(mainPath, "utf8");
      writeFileSync(
        mainPath,
        raw.replace(
          'import { createSpectrumDataPayload, commitPayloadRevision } from "@nmdevs/trace-kit-core";',
          'import { createSpectrumDataPayload, commitPayloadRevision, doesNotExistSymbol } from "@nmdevs/trace-kit-core";',
        ),
        "utf8",
      );

      const report = await verifyStackblitzTemplates({ repoRoot, templatesDir });

      expect(report.ok).toBe(false);
      expect(
        report.violations.some((v) => v.includes("vue") && v.includes("doesNotExistSymbol")),
      ).toBe(true);
    });
  });
});
