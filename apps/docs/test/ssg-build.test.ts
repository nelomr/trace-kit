import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const docsRoot = path.resolve(testDir, "..");
const distDir = path.join(docsRoot, ".vitepress/dist");

const EXPECTED_HTML_ROUTES = [
  "index.html",
  "guide/getting-started.html",
  "guide/architecture.html",
  "guide/framework-adapters.html",
  "guide/multi-chart-sync.html",
  "architecture/mathematical-foundations.html",
  "architecture/streaming-and-workers.html",
  "architecture/renderers-and-export.html",
  "architecture/scientific-2d.html",
  "api/index.html",
  "api/core.html",
  "api/renderers.html",
  "api/frameworks.html",
] as const;

const INFORMAL_EMOJI_PATTERN =
  /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
const PRE_ALPHA_PATTERN = /\bpre-?alpha\b/i;

function extractScriptAndPreloadTags(html: string): string[] {
  const tags: string[] = [];
  const pattern = /<(?:script\b[^>]*|link\b[^>]*rel=["']modulepreload["'][^>]*)>/gi;
  let match = pattern.exec(html);
  while (match !== null) {
    tags.push(match[0]);
    match = pattern.exec(html);
  }
  return tags;
}

describe("VitePress SSG production build output", () => {
  it("emits rendered HTML for all 13 documentation routes and client asset bundles", () => {
    expect(existsSync(distDir), `missing built dist directory at ${distDir}`).toBe(true);

    for (const route of EXPECTED_HTML_ROUTES) {
      const fullPath = path.join(distDir, route);
      expect(existsSync(fullPath), `missing rendered route ${route}`).toBe(true);
      const html = readFileSync(fullPath, "utf8");
      expect(html.length, `rendered HTML for ${route} is unexpectedly small`).toBeGreaterThan(500);
      expect(html, `${route} missing <!DOCTYPE html>`).toMatch(/^<!DOCTYPE html>/i);
    }

    const assetsDir = path.join(distDir, "assets");
    expect(existsSync(assetsDir), "missing .vitepress/dist/assets directory").toBe(true);
    const assetFiles = readdirSync(assetsDir);
    expect(assetFiles.some((name) => name.endsWith(".js"))).toBe(true);
    expect(assetFiles.some((name) => name.endsWith(".css"))).toBe(true);
  });

  it("renders MPL-2.0 footer, v1.1.0 release metadata, and clean technical copy across all routes", () => {
    const landingHtml = readFileSync(path.join(distDir, "index.html"), "utf8");
    expect(landingHtml).toContain("MPL-2.0");
    expect(landingHtml).toContain("v1.1.0");
    expect(landingHtml).toContain("Mozilla Public License 2.0");

    for (const route of EXPECTED_HTML_ROUTES) {
      const html = readFileSync(path.join(distDir, route), "utf8");
      expect(PRE_ALPHA_PATTERN.test(html), `${route} contains pre-alpha text`).toBe(false);
      expect(INFORMAL_EMOJI_PATTERN.test(html), `${route} contains informal emoji`).toBe(false);
    }
  });

  it("renders deterministic 'vue' SSR default output for FrameworkSwitcher and FrameworkBlock", () => {
    const html = readFileSync(path.join(distDir, "guide/framework-adapters.html"), "utf8");

    expect(html).toContain('role="tablist"');
    expect(html).toContain('data-framework="vue" aria-selected="true"');
    expect(html).toContain('data-framework="react" aria-selected="false"');
    expect(html).toContain('data-framework="vanilla" aria-selected="false"');
    expect(html).toContain('role="tabpanel" data-framework="vue"');
    expect(html).not.toContain('role="tabpanel" data-framework="react"');
    expect(html).not.toContain('role="tabpanel" data-framework="vanilla"');
  });

  it("emits zero react-dom or React island script/modulepreload references in initial SSR HTML", () => {
    for (const route of EXPECTED_HTML_ROUTES) {
      const html = readFileSync(path.join(distDir, route), "utf8");
      const tags = extractScriptAndPreloadTags(html);

      for (const tag of tags) {
        expect(tag, `${route} preloads react-dom in initial HTML: ${tag}`).not.toMatch(
          /react-dom/i,
        );
        expect(tag, `${route} preloads ReactSpectrumDemo in initial HTML: ${tag}`).not.toMatch(
          /ReactSpectrumDemo/i,
        );
      }
    }
  });
});
