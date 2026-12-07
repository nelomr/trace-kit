import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { describe, expect, it, vi } from "vitest";
import { ReactDemoIsland } from "../.vitepress/theme/components/ReactDemoIsland.ts";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const VITEPRESS_DIR = resolve(THIS_DIR, "../.vitepress");
const THEME_DIR = join(VITEPRESS_DIR, "theme");

const FORBIDDEN_STATIC_REACT_IMPORT =
  /^\s*import\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["'](react|react-dom|react-dom\/client|@nmdevs\/trace-kit-react)["']/m;

function collectFilesRecursive(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...collectFilesRecursive(full));
    } else if (full.endsWith(".ts") || full.endsWith(".vue")) {
      results.push(full);
    }
  }
  return results;
}

describe("ReactDemoIsland (Node SSR & Static Import Audit)", () => {
  it("contains zero static top-level imports of react, react-dom, or @nmdevs/trace-kit-react in SSR-evaluated files", () => {
    const filesToAudit = [join(VITEPRESS_DIR, "config.ts"), ...collectFilesRecursive(THEME_DIR)];
    const violations: string[] = [];

    for (const filePath of filesToAudit) {
      const source = readFileSync(filePath, "utf8");
      if (FORBIDDEN_STATIC_REACT_IMPORT.test(source)) {
        violations.push(filePath);
      }
    }

    expect(violations).toEqual([]);
  });

  it("renders a deterministic fallback placeholder under Node SSR without invoking the dynamic loader", async () => {
    const loader = vi.fn(() =>
      Promise.resolve({
        mount: () => ({ unmount: vi.fn() }),
      }),
    );

    const app = createSSRApp({
      render() {
        return h(ReactDemoIsland, {
          demo: "spectrum",
          label: "React 19 Spectrum Demo",
          loader,
        });
      },
    });

    const html = await renderToString(app);

    expect(loader).not.toHaveBeenCalled();
    expect(html).toContain('data-trace-kit-island="react"');
    expect(html).toContain("React 19 Spectrum Demo");
  });
});
