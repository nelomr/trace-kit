import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const docsRoot = path.resolve(testDir, "..");

interface VitePressNavItem {
  text?: string;
  link?: string;
  items?: VitePressNavItem[];
}

interface VitePressSidebarGroup {
  text?: string;
  link?: string;
  items?: VitePressSidebarGroup[];
}

interface VitePressConfigShape {
  themeConfig?: {
    nav?: VitePressNavItem[];
    sidebar?: VitePressSidebarGroup[];
  };
}

const INFORMAL_EMOJI_PATTERN =
  /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
const PRE_ALPHA_PATTERN = /\bpre-?alpha\b/i;

const REQUIRED_ENTRYPOINTS = [
  "@nmdevs/trace-kit-core",
  "@nmdevs/trace-kit-core/worker",
  "@nmdevs/trace-kit-core/node",
  "@nmdevs/trace-kit-renderers",
  "@nmdevs/trace-kit-renderers/webgl2",
  "@nmdevs/trace-kit-renderers/controller",
  "@nmdevs/trace-kit-renderers/wafer",
  "@nmdevs/trace-kit-renderers/heatmap",
  "@nmdevs/trace-kit-renderers/svg",
  "@nmdevs/trace-kit-renderers/font",
  "@nmdevs/trace-kit-renderers/fixtures",
  "@nmdevs/trace-kit-vue",
  "@nmdevs/trace-kit-react",
] as const;

type EntrypointSpecifier = (typeof REQUIRED_ENTRYPOINTS)[number];

const REQUIRED_SEVEN_SECTION_PREFIXES = [
  "1. Getting Started & Architecture",
  "2. Mathematical Foundations",
  "3. Streaming & Worker Transport",
  "4. Renderers & Export",
  "5. Framework Adapters & Accessibility",
  "6. Multi-Chart Sync & Measurement Markers",
  "7. 2D Scientific Visualizations",
] as const;

const REQUIRED_DOMAIN_SYMBOLS = [
  // Section 1: Getting Started & Architecture
  "Canvas2DRenderer",
  "WebGL2FigureRenderer",
  "XBuffer",
  "YBuffer",
  "IndexBuffer",
  "MatrixBuffer",
  "MPL-2.0",
  // Section 2: Mathematical Foundations
  "lttb",
  "minMaxEnvelope",
  "minMaxEnvelopeIndices",
  "BREAK_INDEX",
  "createViewportTransform",
  "createAxisTransforms",
  "Y_SCALE_KIND_LINEAR",
  "Y_SCALE_KIND_LOG",
  "interpolateSampleAtX",
  "refineExtremumVertex",
  "detectPeaks",
  "extractOpticalFwhm",
  "extractOpticalQFactor",
  "extractOpticalFsr",
  "createColorScaleLut",
  "fillColorScaleLut",
  "sampleColorScaleLutRgba",
  // Section 3: Streaming & Worker Transport
  "collectTransferList",
  "SATURATED",
  "SlotState",
  "TransportStatsView",
  "StatCounter",
  "createRawSampleRing",
  "createBucketAccumulator",
  "ingestBatch",
  "createWorkerDecimationPort",
  "detectTransportCapabilities",
  "adaptNodeWorker",
  // Section 4: Renderers & Export
  "SpectrumEngineController",
  "createViewportInteractionController",
  "exportToSvg",
  "ensureDefaultFont",
  "resolveSampleWindow",
  "exportCsv",
  "exportNpy",
  // Section 5: Framework Adapters & Accessibility
  "TraceSpectrumViewer",
  "useSpectrumEngine",
  "snapshotDomain",
  "projectA11yTable",
  // Section 6: Multi-Chart Sync & Measurement Markers
  "createCrosshairSyncBus",
  "createCrosshairController",
  "attachBroadcastSync",
  "createBrowserBroadcastBridge",
  "createRangeSelectionController",
  "createMeasurementMarkerController",
  "computeMarkerDelta",
  // Section 7: 2D Scientific Visualizations
  "createWaferGeometry",
  "generateWaferGridPayload",
  "hitTestWaferGrid",
  "hitTestWaferMm",
  "createWaferMapController",
  "Canvas2DWaferRenderer",
  "WebGL2WaferRenderer",
  "createMatrixDataPayload",
  "appendMatrixRow",
  "hitTestMatrixPoint",
  "extractMatrixRowSlice",
  "extractMatrixColSlice",
  "createHeatmapController",
  "Canvas2DHeatmapRenderer",
  "WebGL2HeatmapRenderer",
] as const;

function collectMarkdownFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === ".vitepress" || entry === "node_modules" || entry === "test") {
      continue;
    }
    const fullPath = path.join(dir, entry);
    const stats = statSync(fullPath);
    if (stats.isDirectory()) {
      results.push(...collectMarkdownFiles(fullPath));
    } else if (entry.endsWith(".md")) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function resolveDocLinkToFile(link: string, fromFile?: string): string {
  const withoutHash = link.split("#")[0]?.split("?")[0] ?? "";
  if (withoutHash === "" || withoutHash === "/") {
    return path.join(docsRoot, "index.md");
  }
  if (withoutHash.startsWith("/")) {
    const trimmed = withoutHash.slice(1);
    if (trimmed.endsWith("/")) {
      return path.join(docsRoot, trimmed, "index.md");
    }
    if (trimmed.endsWith(".md")) {
      return path.join(docsRoot, trimmed);
    }
    const directMd = path.join(docsRoot, `${trimmed}.md`);
    if (existsSync(directMd)) {
      return directMd;
    }
    return path.join(docsRoot, trimmed, "index.md");
  }
  const baseDir = fromFile ? path.dirname(fromFile) : docsRoot;
  const resolved = path.resolve(baseDir, withoutHash);
  if (withoutHash.endsWith("/")) {
    return path.join(resolved, "index.md");
  }
  if (resolved.endsWith(".md")) {
    return resolved;
  }
  if (existsSync(`${resolved}.md`)) {
    return `${resolved}.md`;
  }
  return path.join(resolved, "index.md");
}

function collectNavLinks(items: readonly VitePressNavItem[]): string[] {
  const links: string[] = [];
  for (const item of items) {
    if (typeof item.link === "string" && item.link.startsWith("/")) {
      links.push(item.link);
    }
    if (Array.isArray(item.items)) {
      links.push(...collectNavLinks(item.items));
    }
  }
  return links;
}

function collectSidebarLinks(groups: readonly VitePressSidebarGroup[]): string[] {
  const links: string[] = [];
  for (const group of groups) {
    if (typeof group.link === "string" && group.link.startsWith("/")) {
      links.push(group.link);
    }
    if (Array.isArray(group.items)) {
      links.push(...collectSidebarLinks(group.items));
    }
  }
  return links;
}

function stripFencedCodeBlocks(markdown: string): string {
  return markdown.replace(/^```[\s\S]*?^```/gm, "");
}

function extractInternalMarkdownLinks(markdown: string): string[] {
  const stripped = stripFencedCodeBlocks(markdown);
  const links: string[] = [];
  const regex = /(?<!!)\[[^\]]+\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let match = regex.exec(stripped);
  while (match !== null) {
    const href = match[1];
    if (
      href !== undefined &&
      !href.startsWith("http://") &&
      !href.startsWith("https://") &&
      !href.startsWith("mailto:") &&
      !href.startsWith("#")
    ) {
      links.push(href);
    }
    match = regex.exec(stripped);
  }
  return links;
}

/**
 * Extracts documented runtime export symbols grouped by package entrypoint from API reference
 * markdown pages. Recognizes `## \`@nmdevs/trace-kit-...\`` headings followed by `### Runtime Exports`
 * tables whose first column is a backticked identifier (`| \`symbolName\` | ... |`).
 */
function extractDocumentedRuntimeExportsByEntrypoint(
  markdownFiles: readonly string[],
): Map<EntrypointSpecifier, Set<string>> {
  const result = new Map<EntrypointSpecifier, Set<string>>();
  const allowedEntrypoints = new Set<string>(REQUIRED_ENTRYPOINTS);

  for (const filePath of markdownFiles) {
    if (!filePath.includes(`${path.sep}api${path.sep}`)) {
      continue;
    }
    const content = readFileSync(filePath, "utf8");
    const lines = content.split("\n");
    let currentEntrypoint: EntrypointSpecifier | null = null;
    let inRuntimeExportsSection = false;

    for (const line of lines) {
      const h2Match = /^##\s+`(@nmdevs\/trace-kit-[^`]+)`/.exec(line.trim());
      if (h2Match !== null) {
        const candidate = h2Match[1];
        if (candidate !== undefined && allowedEntrypoints.has(candidate)) {
          currentEntrypoint = candidate as EntrypointSpecifier;
          if (!result.has(currentEntrypoint)) {
            result.set(currentEntrypoint, new Set<string>());
          }
        } else {
          currentEntrypoint = null;
        }
        inRuntimeExportsSection = false;
        continue;
      }

      if (/^###\s+Runtime Exports\b/i.test(line.trim())) {
        inRuntimeExportsSection = true;
        continue;
      }

      if (/^###\s+/.test(line.trim())) {
        inRuntimeExportsSection = false;
        continue;
      }

      if (currentEntrypoint !== null && inRuntimeExportsSection) {
        const rowMatch = /^\|\s*`([A-Za-z_][A-Za-z0-9_]*)`\s*\|/.exec(line.trim());
        if (rowMatch !== null) {
          const symbolName = rowMatch[1];
          if (symbolName !== undefined) {
            result.get(currentEntrypoint)?.add(symbolName);
          }
        }
      }
    }
  }

  return result;
}

async function loadWorkspaceEntrypoint(
  specifier: EntrypointSpecifier,
): Promise<Record<string, unknown>> {
  switch (specifier) {
    case "@nmdevs/trace-kit-core":
      return await import("@nmdevs/trace-kit-core");
    case "@nmdevs/trace-kit-core/worker":
      return await import("@nmdevs/trace-kit-core/worker");
    case "@nmdevs/trace-kit-core/node":
      return await import("@nmdevs/trace-kit-core/node");
    case "@nmdevs/trace-kit-renderers":
      return await import("@nmdevs/trace-kit-renderers");
    case "@nmdevs/trace-kit-renderers/webgl2":
      return await import("@nmdevs/trace-kit-renderers/webgl2");
    case "@nmdevs/trace-kit-renderers/controller":
      return await import("@nmdevs/trace-kit-renderers/controller");
    case "@nmdevs/trace-kit-renderers/wafer":
      return await import("@nmdevs/trace-kit-renderers/wafer");
    case "@nmdevs/trace-kit-renderers/heatmap":
      return await import("@nmdevs/trace-kit-renderers/heatmap");
    case "@nmdevs/trace-kit-renderers/svg":
      return await import("@nmdevs/trace-kit-renderers/svg");
    case "@nmdevs/trace-kit-renderers/font":
      return await import("@nmdevs/trace-kit-renderers/font");
    case "@nmdevs/trace-kit-renderers/fixtures":
      return await import("@nmdevs/trace-kit-renderers/fixtures");
    case "@nmdevs/trace-kit-vue":
      return await import("@nmdevs/trace-kit-vue");
    case "@nmdevs/trace-kit-react":
      return await import("@nmdevs/trace-kit-react");
  }
}

describe("docs content architecture and API accuracy", () => {
  it("resolves all 7 required sidebar sections and every nav/sidebar link to non-empty markdown files", async () => {
    const configPath = path.join(docsRoot, ".vitepress/config.ts");
    const loaded = (await import(pathToFileURL(configPath).href)) as {
      default?: VitePressConfigShape;
    };
    const config = loaded.default;
    expect(config).toBeDefined();

    const sidebar = config?.themeConfig?.sidebar ?? [];
    const nav = config?.themeConfig?.nav ?? [];

    const sidebarTitles = sidebar.map((group) => group.text ?? "");
    for (const requiredSection of REQUIRED_SEVEN_SECTION_PREFIXES) {
      expect(sidebarTitles, `missing section "${requiredSection}"`).toContain(
        requiredSection,
      );
    }

    const allLinks = [...collectNavLinks(nav), ...collectSidebarLinks(sidebar)];
    expect(allLinks.length).toBeGreaterThanOrEqual(12);

    for (const link of allLinks) {
      const targetFile = resolveDocLinkToFile(link);
      expect(existsSync(targetFile), `missing doc for link "${link}" -> ${targetFile}`).toBe(
        true,
      );
      const content = readFileSync(targetFile, "utf8").trim();
      expect(content.length, `empty doc for link "${link}"`).toBeGreaterThan(200);
    }

    const landingFile = path.join(docsRoot, "index.md");
    expect(existsSync(landingFile)).toBe(true);
    expect(readFileSync(landingFile, "utf8").trim().length).toBeGreaterThan(200);
  });

  it("contains zero broken internal markdown links across all docs pages", () => {
    const markdownFiles = collectMarkdownFiles(docsRoot);
    expect(markdownFiles.length).toBeGreaterThanOrEqual(12);

    const broken: string[] = [];
    for (const filePath of markdownFiles) {
      const content = readFileSync(filePath, "utf8");
      const links = extractInternalMarkdownLinks(content);
      for (const href of links) {
        const resolved = resolveDocLinkToFile(href, filePath);
        if (!existsSync(resolved)) {
          broken.push(`${path.relative(docsRoot, filePath)} -> ${href} (${resolved})`);
        }
      }
    }
    expect(broken).toEqual([]);
  });

  it("documents all 13 public package entrypoints and all 7 capability domains", () => {
    const markdownFiles = collectMarkdownFiles(docsRoot);
    const fullCorpus = markdownFiles
      .map((filePath) => readFileSync(filePath, "utf8"))
      .join("\n\n");

    const apiIndex = readFileSync(path.join(docsRoot, "api/index.md"), "utf8");
    for (const entrypoint of REQUIRED_ENTRYPOINTS) {
      expect(apiIndex, `api/index.md missing entrypoint ${entrypoint}`).toContain(entrypoint);
      expect(fullCorpus, `corpus missing entrypoint ${entrypoint}`).toContain(entrypoint);
    }

    for (const symbol of REQUIRED_DOMAIN_SYMBOLS) {
      expect(fullCorpus, `corpus missing required capability symbol ${symbol}`).toContain(
        symbol,
      );
    }
  });

  it("verifies every documented runtime export in API reference tables against real workspace exports", async () => {
    const markdownFiles = collectMarkdownFiles(docsRoot);
    const documentedByEntrypoint = extractDocumentedRuntimeExportsByEntrypoint(markdownFiles);

    for (const entrypoint of REQUIRED_ENTRYPOINTS) {
      const documentedSymbols = documentedByEntrypoint.get(entrypoint);
      expect(
        documentedSymbols !== undefined && documentedSymbols.size > 0,
        `expected documented Runtime Exports table for ${entrypoint}`,
      ).toBe(true);

      const mod = await loadWorkspaceEntrypoint(entrypoint);
      const actualExports = new Set(Object.keys(mod));
      const missing: string[] = [];

      for (const sym of documentedSymbols ?? []) {
        if (!actualExports.has(sym)) {
          missing.push(`${entrypoint}:${sym}`);
        }
      }
      expect(missing, `nonexistent documented runtime exports in ${entrypoint}`).toEqual([]);
    }
  });

  it("contains zero legacy identifiers, pre-alpha disclaimers, informal emojis, or stale MIT-only current license claims", () => {
    const markdownFiles = collectMarkdownFiles(docsRoot);
    expect(markdownFiles.length).toBeGreaterThanOrEqual(12);

    for (const filePath of markdownFiles) {
      const rel = path.relative(docsRoot, filePath);
      const content = readFileSync(filePath, "utf8");

      expect(content, `${rel} contains @optic-vis/`).not.toContain("@optic-vis/");
      expect(content, `${rel} contains legacy <SpectrumViewer`).not.toMatch(
        /<SpectrumViewer\b/,
      );
      expect(PRE_ALPHA_PATTERN.test(content), `${rel} contains pre-alpha`).toBe(false);
      expect(INFORMAL_EMOJI_PATTERN.test(content), `${rel} contains informal emoji`).toBe(
        false,
      );

      // Any mention of MIT License must explicitly reference historical <= v1.1.0 releases.
      const lines = content.split("\n");
      for (const line of lines) {
        if (/\bMIT License\b/i.test(line)) {
          expect(
            /(?:<=|up to and including|prior|historical).*v1\.1\.0|v1\.1\.0.*MIT/i.test(line),
            `${rel} contains non-historical MIT License claim: "${line.trim()}"`,
          ).toBe(true);
        }
      }
    }

    const landing = readFileSync(path.join(docsRoot, "index.md"), "utf8");
    expect(landing).toContain("MPL-2.0");
    expect(landing).toContain("v1.1.0");
  });

  it("verifies built VitePress dist landing HTML when present (or in CI)", () => {
    const distIndexPath = path.join(docsRoot, ".vitepress/dist/index.html");
    if (!existsSync(distIndexPath)) {
      if (process.env.CI === "true" || process.env.VERIFY_DIST === "1") {
        expect(existsSync(distIndexPath), "expected built .vitepress/dist/index.html").toBe(
          true,
        );
      }
      return;
    }

    const html = readFileSync(distIndexPath, "utf8");
    expect(html).toContain("MPL-2.0");
    expect(html).toContain("v1.1.0");
    expect(PRE_ALPHA_PATTERN.test(html)).toBe(false);
    expect(INFORMAL_EMOJI_PATTERN.test(html)).toBe(false);
  });
});
