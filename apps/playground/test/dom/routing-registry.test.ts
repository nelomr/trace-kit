import { describe, expect, it } from "vitest";
import { asRoutePath } from "../../src/shell/view.js";
import { registerView, registeredViews, resolveView } from "../../src/shell/registry.js";

describe("route registry", () => {
  it("throws on a duplicate path", () => {
    const path = asRoutePath("/registry-fixture-duplicate");
    registerView({ path, label: "Fixture", mount: () => () => {} });
    expect(() =>
      registerView({ path, label: "Fixture Again", mount: () => () => {} }),
    ).toThrow();
  });

  it("resolves undefined for an unregistered path and the definition for a registered one", () => {
    const path = asRoutePath("/registry-fixture-resolve");
    expect(resolveView(path)).toBeUndefined();
    const definition = { path, label: "Fixture", mount: () => () => {} };
    registerView(definition);
    expect(resolveView(path)).toBe(definition);
  });

  it("registeredViews returns exactly the registered set", () => {
    const path = asRoutePath("/registry-fixture-set");
    const before = registeredViews();
    const definition = { path, label: "Fixture", mount: () => () => {} };
    registerView(definition);
    const after = registeredViews();
    expect(after.length).toBe(before.length + 1);
    expect(after).toContain(definition);
  });
});

describe("the real view registration", () => {
  it("resolves exactly /home, /core-math, /svg-export, /engine-parity, /streaming-transport, /engine-controller, /viewport-interaction, /multi-chart-sync, /measurement-markers, /wafer-die-map, /spectral-heatmap and /stress-test-lab once views/index.ts is imported, and nothing else it didn't already have", async () => {
    const before = registeredViews().map((view) => view.path);
    await import("../../src/views/index.js");
    const after = registeredViews().map((view) => view.path);
    const added = after.filter((path) => !before.includes(path));
    expect(added.sort()).toEqual([
      "/core-math",
      "/engine-controller",
      "/engine-parity",
      "/home",
      "/measurement-markers",
      "/multi-chart-sync",
      "/spectral-heatmap",
      "/streaming-transport",
      "/stress-test-lab",
      "/svg-export",
      "/viewport-interaction",
      "/wafer-die-map",
    ]);
    const viewportView = resolveView(asRoutePath("/viewport-interaction"));
    expect(viewportView).toBeDefined();
    expect(typeof viewportView?.mount).toBe("function");
    const syncView = resolveView(asRoutePath("/multi-chart-sync"));
    expect(syncView).toBeDefined();
    expect(typeof syncView?.mount).toBe("function");
    const markersView = resolveView(asRoutePath("/measurement-markers"));
    expect(markersView).toBeDefined();
    expect(markersView?.label).toBe("Measurement Markers");
    expect(typeof markersView?.mount).toBe("function");
    const waferView = resolveView(asRoutePath("/wafer-die-map"));
    expect(waferView).toBeDefined();
    expect(waferView?.label).toBe("Wafer Die Map");
    expect(typeof waferView?.mount).toBe("function");
    const heatmapView = resolveView(asRoutePath("/spectral-heatmap"));
    expect(heatmapView).toBeDefined();
    expect(heatmapView?.label).toBe("Spectral Heatmap");
    expect(typeof heatmapView?.mount).toBe("function");
    const stressView = resolveView(asRoutePath("/stress-test-lab"));
    expect(stressView).toBeDefined();
    expect(stressView?.label).toBe("Stress-Test Lab");
    expect(typeof stressView?.mount).toBe("function");
  });
});
