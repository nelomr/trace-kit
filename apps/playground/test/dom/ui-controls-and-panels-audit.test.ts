import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { sharedPanel, sharedPanelHost } from "../../src/shell/panel.js";
import { registerView, registeredViews } from "../../src/shell/registry.js";
import { createRouter } from "../../src/shell/router.js";
import { asRoutePath } from "../../src/shell/view.js";

describe("shared options panel docking & collapse audit", () => {
  it("mounts sharedPanel inside sharedPanelHost with a collapsible header and no body .tp-dfwv fixed overlay", () => {
    // Tweakpane creates `.tp-dfwv` on `document.body` (position: fixed; top: 8px; right: 8px)
    // ONLY when constructed without an explicit `container`.
    expect(document.body.querySelector(".tp-dfwv")).toBeNull();
    expect(sharedPanelHost.id).toBe("tk-panel-host");
    expect(sharedPanelHost.getAttribute("data-role")).toBe("options-panel-host");
    expect(sharedPanelHost.contains(sharedPanel.element)).toBe(true);

    // Must expose a collapsible title header so users can collapse/expand the panel directly.
    expect(sharedPanel.title).toBe("Options");
    expect(sharedPanel.expanded).toBe(true);

    const headerButton = sharedPanelHost.querySelector<HTMLButtonElement>("button.tp-rotv_b");
    expect(headerButton).not.toBeNull();
    headerButton?.click();
    expect(sharedPanel.expanded).toBe(false);

    headerButton?.click();
    expect(sharedPanel.expanded).toBe(true);
  });

  it("base.css uses an in-flow docked workspace with no position: fixed rules", () => {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const baseCss = readFileSync(path.join(dir, "../../src/styles/base.css"), "utf8");

    expect(baseCss).toContain("#tk-workspace");
    expect(baseCss).toContain("#tk-view-host");
    expect(baseCss).toContain("#tk-panel-dock");
    expect(baseCss).toContain("#tk-panel-dock[hidden]");
    expect(baseCss).not.toMatch(/position\s*:\s*fixed/i);
  });

  it("router notifies onPanelChange(true/false) and cleans up panel contributions across route transitions", async () => {
    const withControlsPath = asRoutePath("/audit-panel-with-controls");
    const withoutControlsPath = asRoutePath("/audit-panel-without-controls");

    registerView({
      path: withControlsPath,
      label: "Audit With Controls",
      mount(host) {
        const state = { gain: 1 };
        const binding = host.panel.addBinding(state, "gain", { min: 0, max: 10 });
        return () => {
          host.panel.remove(binding);
        };
      },
    });

    registerView({
      path: withoutControlsPath,
      label: "Audit Without Controls",
      mount(host) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Action";
        host.container.appendChild(button);
        return () => {
          button.remove();
        };
      },
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const panelStates: boolean[] = [];

    const router = createRouter({
      container,
      panel: sharedPanel,
      onPanelChange(hasControls) {
        panelStates.push(hasControls);
      },
    });

    const baselineChildren = sharedPanel.children.length;

    await router.navigate(withControlsPath);
    expect(sharedPanel.children.length).toBe(baselineChildren + 1);
    expect(panelStates.at(-1)).toBe(true);

    await router.navigate(withoutControlsPath);
    expect(sharedPanel.children.length).toBe(baselineChildren);
    expect(panelStates.at(-1)).toBe(false);

    await router.navigate(undefined);
    expect(sharedPanel.children.length).toBe(baselineChildren);
    expect(panelStates.at(-1)).toBe(false);

    container.remove();
  });
});

describe("all 12 views registration and non-overlapping UI audit", () => {
  it("registers all 12 playground views and contains zero hardcoded fixed-overlay workarounds", async () => {
    await import("../../src/views/index.js");

    const paths = registeredViews().map((v) => v.path);
    const expectedPaths = [
      "/home",
      "/core-math",
      "/engine-parity",
      "/svg-export",
      "/streaming-transport",
      "/engine-controller",
      "/viewport-interaction",
      "/multi-chart-sync",
      "/measurement-markers",
      "/wafer-die-map",
      "/spectral-heatmap",
      "/stress-test-lab",
    ];
    for (const expected of expectedPaths) {
      expect(paths).toContain(expected);
    }

    // Verify no view source file uses `position: fixed` or the obsolete 276px floating-panel hack.
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const viewFiles = [
      "home/mount.ts",
      "core-math/mount.ts",
      "engine-parity/mount.ts",
      "svg-export/mount.ts",
      "svg-export/raw-download.ts",
      "streaming-transport/mount.ts",
      "engine-controller/mount.ts",
      "viewport-interaction/mount.ts",
      "multi-chart-sync/mount.ts",
      "measurement-markers/mount.ts",
      "wafer-die-map/mount.ts",
      "spectral-heatmap/mount.ts",
      "stress-test-lab/mount.ts",
    ];

    for (const rel of viewFiles) {
      const source = readFileSync(path.join(dir, "../../src/views", rel), "utf8");
      expect(source, `${rel} must not use position: fixed`).not.toMatch(/position\s*:\s*fixed/i);
      expect(source, `${rel} must not hardcode margin-inline-end:276px`).not.toContain(
        "margin-inline-end:276px",
      );
    }
  });

  it("wires bootstrap.ts with a toggle-options-panel button and docked #tk-panel-dock", () => {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const bootstrapSource = readFileSync(path.join(dir, "../../src/shell/bootstrap.ts"), "utf8");

    expect(bootstrapSource).toContain('data-action", "toggle-options-panel"');
    expect(bootstrapSource).toContain("Hide Options");
    expect(bootstrapSource).toContain("Show Options");
    expect(bootstrapSource).toContain("tk-panel-dock");
    expect(bootstrapSource).toContain("sharedPanelHost");
    expect(bootstrapSource).toContain("onPanelChange");
  });
});
