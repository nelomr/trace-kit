import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_FRAMEWORK,
  FRAMEWORK_STORAGE_KEY,
  VALID_FRAMEWORKS,
  resetFrameworkPreferenceForTests,
} from "../.vitepress/theme/composables/useFrameworkPreference.ts";
import { FrameworkBlock } from "../.vitepress/theme/components/FrameworkBlock.ts";
import { FrameworkSwitcher } from "../.vitepress/theme/components/FrameworkSwitcher.ts";

describe("FrameworkSwitcher & FrameworkBlock (Node SSR)", () => {
  beforeEach(() => {
    resetFrameworkPreferenceForTests();
  });

  it("exports deterministic constants matching the docs-framework-switcher spec", () => {
    expect(FRAMEWORK_STORAGE_KEY).toBe("trace-kit-docs-framework");
    expect(DEFAULT_FRAMEWORK).toBe("vue");
    expect(VALID_FRAMEWORKS).toEqual(["vue", "react", "vanilla"]);
  });

  it("renders deterministic 'vue' default under Node SSR without touching window or localStorage", async () => {
    expect(typeof window).toBe("undefined");
    expect(typeof localStorage).toBe("undefined");

    const app = createSSRApp({
      render() {
        return h("div", [
          h(FrameworkSwitcher),
          h(
            FrameworkBlock,
            null,
            {
              vue: () => h("p", { class: "vue-slot" }, "Vue 3 snippet"),
              react: () => h("p", { class: "react-slot" }, "React 19 snippet"),
              vanilla: () => h("p", { class: "vanilla-slot" }, "Vanilla TS snippet"),
            },
          ),
        ]);
      },
    });

    const html = await renderToString(app);

    expect(html).toContain('role="tablist"');
    expect(html).toContain('role="tab"');
    expect(html).toContain('role="tabpanel"');
    expect(html).toMatch(/data-framework="vue"[^>]*aria-selected="true"/);
    expect(html).toMatch(/data-framework="react"[^>]*aria-selected="false"/);
    expect(html).toMatch(/data-framework="vanilla"[^>]*aria-selected="false"/);
    expect(html).toContain("Vue 3 snippet");
    expect(html).not.toContain("React 19 snippet");
    expect(html).not.toContain("Vanilla TS snippet");
  });
});
