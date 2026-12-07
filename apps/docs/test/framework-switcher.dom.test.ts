// @vitest-environment happy-dom
import { createApp, defineComponent, h, nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FRAMEWORK_STORAGE_KEY,
  resetFrameworkPreferenceForTests,
  useFrameworkPreference,
} from "../.vitepress/theme/composables/useFrameworkPreference.ts";
import { FrameworkBlock } from "../.vitepress/theme/components/FrameworkBlock.ts";
import { FrameworkSwitcher } from "../.vitepress/theme/components/FrameworkSwitcher.ts";

describe("FrameworkSwitcher & FrameworkBlock (happy-dom)", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    resetFrameworkPreferenceForTests();
    window.localStorage.clear();
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
    vi.restoreAllMocks();
  });

  it("renders 'vue' synchronously before onMounted and hydrates persisted 'react' after onMounted", async () => {
    window.localStorage.setItem(FRAMEWORK_STORAGE_KEY, "react");

    let preMountFramework: string | null = null;

    const Probe = defineComponent({
      name: "FrameworkHydrationProbe",
      setup() {
        const { activeFramework } = useFrameworkPreference();
        preMountFramework = activeFramework.value;
        return () =>
          h("div", [
            h(FrameworkSwitcher),
            h(FrameworkBlock, null, {
              vue: () => h("span", { "data-panel": "vue" }, "Vue content"),
              react: () => h("span", { "data-panel": "react" }, "React content"),
              vanilla: () => h("span", { "data-panel": "vanilla" }, "Vanilla content"),
            }),
          ]);
      },
    });

    const app = createApp(Probe);
    app.mount(host);

    // Synchronously during setup (before onMounted fires), state MUST match SSR default ("vue")
    expect(preMountFramework).toBe("vue");

    await nextTick();

    const reactTab = host.querySelector<HTMLButtonElement>('[role="tab"][data-framework="react"]');
    expect(reactTab?.getAttribute("aria-selected")).toBe("true");
    expect(host.querySelector('[data-panel="react"]')).not.toBeNull();
    expect(host.querySelector('[data-panel="vue"]')).toBeNull();

    app.unmount();
  });

  it("falls back safely to 'vue' on unrecognized localStorage values", async () => {
    window.localStorage.setItem(FRAMEWORK_STORAGE_KEY, "svelte");

    const app = createApp({
      render() {
        return h(FrameworkSwitcher);
      },
    });
    app.mount(host);
    await nextTick();

    const vueTab = host.querySelector<HTMLButtonElement>('[role="tab"][data-framework="vue"]');
    expect(vueTab?.getAttribute("aria-selected")).toBe("true");

    app.unmount();
  });

  it("survives localStorage SecurityError on read and write while updating in-memory reactive state", async () => {
    const securityError = new DOMException("Storage disabled", "SecurityError");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw securityError;
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw securityError;
    });

    const app = createApp({
      render() {
        return h("div", [
          h(FrameworkSwitcher),
          h(FrameworkBlock, null, {
            vue: () => h("span", { "data-panel": "vue" }, "Vue"),
            react: () => h("span", { "data-panel": "react" }, "React"),
            vanilla: () => h("span", { "data-panel": "vanilla" }, "Vanilla"),
          }),
        ]);
      },
    });

    expect(() => {
      app.mount(host);
    }).not.toThrow();
    await nextTick();

    const vueTab = host.querySelector<HTMLButtonElement>('[role="tab"][data-framework="vue"]');
    expect(vueTab?.getAttribute("aria-selected")).toBe("true");

    const vanillaTab = host.querySelector<HTMLButtonElement>(
      '[role="tab"][data-framework="vanilla"]',
    );
    expect(vanillaTab).not.toBeNull();
    expect(() => {
      vanillaTab?.click();
    }).not.toThrow();
    await nextTick();

    expect(vanillaTab?.getAttribute("aria-selected")).toBe("true");
    expect(host.querySelector('[data-panel="vanilla"]')).not.toBeNull();

    app.unmount();
  });

  it("synchronizes multiple FrameworkSwitcher and FrameworkBlock instances and persists to localStorage", async () => {
    const app = createApp({
      render() {
        return h("div", [
          h(FrameworkSwitcher),
          h(FrameworkBlock, null, {
            vue: () => h("div", { "data-block-a": "vue" }, "A-Vue"),
            react: () => h("div", { "data-block-a": "react" }, "A-React"),
            vanilla: () => h("div", { "data-block-a": "vanilla" }, "A-Vanilla"),
          }),
          h(FrameworkBlock, null, {
            vue: () => h("div", { "data-block-b": "vue" }, "B-Vue"),
            react: () => h("div", { "data-block-b": "react" }, "B-React"),
            vanilla: () => h("div", { "data-block-b": "vanilla" }, "B-Vanilla"),
          }),
          h(FrameworkBlock, { framework: "react" }, () =>
            h("div", { "data-block-prop": "react" }, "Prop-React"),
          ),
        ]);
      },
    });

    app.mount(host);
    await nextTick();

    expect(host.querySelector('[data-block-a="vue"]')).not.toBeNull();
    expect(host.querySelector('[data-block-b="vue"]')).not.toBeNull();
    expect(host.querySelector('[data-block-prop="react"]')).toBeNull();

    const reactTab = host.querySelector<HTMLButtonElement>('[role="tab"][data-framework="react"]');
    reactTab?.click();
    await nextTick();

    expect(reactTab?.getAttribute("aria-selected")).toBe("true");
    expect(host.querySelector('[data-block-a="react"]')).not.toBeNull();
    expect(host.querySelector('[data-block-b="react"]')).not.toBeNull();
    expect(host.querySelector('[data-block-prop="react"]')).not.toBeNull();
    expect(host.querySelector('[data-block-a="vue"]')).toBeNull();
    expect(host.querySelector('[data-block-b="vue"]')).toBeNull();
    expect(window.localStorage.getItem(FRAMEWORK_STORAGE_KEY)).toBe("react");

    app.unmount();
  });

  it("supports keyboard navigation (ArrowRight, ArrowLeft, Home, End) on the tablist", async () => {
    const app = createApp({
      render() {
        return h(FrameworkSwitcher);
      },
    });
    app.mount(host);
    await nextTick();

    const vueTab = host.querySelector<HTMLButtonElement>('[role="tab"][data-framework="vue"]');
    const reactTab = host.querySelector<HTMLButtonElement>('[role="tab"][data-framework="react"]');
    const vanillaTab = host.querySelector<HTMLButtonElement>(
      '[role="tab"][data-framework="vanilla"]',
    );

    vueTab?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await nextTick();
    expect(reactTab?.getAttribute("aria-selected")).toBe("true");

    reactTab?.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    await nextTick();
    expect(vanillaTab?.getAttribute("aria-selected")).toBe("true");

    vanillaTab?.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    await nextTick();
    expect(vueTab?.getAttribute("aria-selected")).toBe("true");

    vueTab?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    await nextTick();
    expect(vanillaTab?.getAttribute("aria-selected")).toBe("true");

    app.unmount();
  });
});
