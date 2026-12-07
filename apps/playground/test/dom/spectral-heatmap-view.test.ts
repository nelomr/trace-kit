import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Pane } from "tweakpane";
import {
  COLOR_SCALE_PRESET_IDS,
  Y_SCALE_KIND_LINEAR,
  createCrosshairSyncBus,
  createViewportTransform,
  type SpectrumDataPayload,
  type TraceCollection,
  type ViewportTransform,
  type YAxisRegistration,
} from "@nmdevs/trace-kit-core";
import type { FigureRenderer, FigureRendererKind } from "@nmdevs/trace-kit-renderers";
import type {
  HeatmapActiveEngineKind,
  HeatmapActiveTexturePrecision,
  HeatmapRenderState,
  HeatmapRenderer,
  HeatmapStyle,
  HeatmapTexturePrecision,
} from "@nmdevs/trace-kit-renderers/heatmap";
import { asRoutePath } from "../../src/shell/view.js";
import { registeredViews, resolveView } from "../../src/shell/registry.js";
import { mount as mountHome } from "../../src/views/home/mount.js";
import {
  mountSpectralHeatmap,
  type SpectralHeatmapViewOptions,
} from "../../src/views/spectral-heatmap/mount.js";

class FakeHeatmapRenderer implements HeatmapRenderer {
  readonly kind: HeatmapActiveEngineKind;
  renderCount = 0;
  disposeCount = 0;
  lastState: HeatmapRenderState | null = null;
  lastStyle: Partial<HeatmapStyle> | null = null;
  activeTexturePrecision: HeatmapActiveTexturePrecision;

  constructor(kind: HeatmapActiveEngineKind, precision: HeatmapTexturePrecision = "auto") {
    this.kind = kind;
    this.activeTexturePrecision = precision === "u8" ? "rg8" : "r32f";
  }

  resize(): void {}

  setStyle(style: Partial<HeatmapStyle>): void {
    this.lastStyle = style;
  }

  render(state: HeatmapRenderState): void {
    this.renderCount += 1;
    this.lastState = state;
  }

  clear(): void {}

  dispose(): void {
    this.disposeCount += 1;
  }
}

class FakeSpectrumRenderer implements FigureRenderer {
  readonly kind: FigureRendererKind;
  #disposed = false;
  #width = 460;
  #height = 440;
  #dpr = 1;
  #xMin = 1546;
  #xMax = 1554;
  #yMin = -24;
  #yMax = 0;
  #xOrigin = 1546;
  #yScaleKind: YAxisRegistration["scaleKind"] = Y_SCALE_KIND_LINEAR;
  #transform: ViewportTransform;
  renderCount = 0;
  disposeCount = 0;
  lastPayload: SpectrumDataPayload | null = null;
  lastTraces: TraceCollection | null = null;

  constructor(kind: FigureRendererKind) {
    this.kind = kind;
    this.#transform = this.#computeTransform();
  }

  #computeTransform(): ViewportTransform {
    return createViewportTransform({
      cssWidth: this.#width,
      cssHeight: this.#height,
      dpr: this.#dpr,
      insetLeft: 56,
      insetRight: 16,
      insetTop: 16,
      insetBottom: 32,
      xDomainMin: this.#xMin,
      xDomainMax: this.#xMax,
      yDomainMin: this.#yMin,
      yDomainMax: this.#yMax,
      xOrigin: this.#xOrigin,
      yScaleKind: this.#yScaleKind,
    });
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  get transform(): ViewportTransform {
    return this.#transform;
  }

  setData(payload: SpectrumDataPayload): void {
    this.lastPayload = payload;
    this.lastTraces = null;
    this.#xOrigin = payload.xOrigin;
    this.#transform = this.#computeTransform();
  }

  setTraces(collection: TraceCollection): void {
    this.lastTraces = collection;
    this.lastPayload = null;
    this.#transform = this.#computeTransform();
  }

  setDomain(xMin: number, xMax: number, yMin: number, yMax: number): void {
    this.#xMin = xMin;
    this.#xMax = xMax;
    this.#yMin = yMin;
    this.#yMax = yMax;
    this.#transform = this.#computeTransform();
  }

  resize(width: number, height: number, dpr: number): void {
    this.#width = width;
    this.#height = height;
    this.#dpr = dpr;
    this.#transform = this.#computeTransform();
  }

  render(): void {
    this.renderCount += 1;
  }

  clear(): void {}

  setDecimation(): void {}

  dispose(): void {
    this.disposeCount += 1;
    this.#disposed = true;
  }
}

interface CreatedHarness {
  readonly heatmapCanvas2d: FakeHeatmapRenderer[];
  readonly heatmapWebgl2: FakeHeatmapRenderer[];
  readonly spectrumCanvas2d: FakeSpectrumRenderer[];
  readonly spectrumWebgl2: FakeSpectrumRenderer[];
  failWebgl2: boolean;
}

function createHarness(
  created: CreatedHarness,
  overrides: Partial<SpectralHeatmapViewOptions> = {},
): SpectralHeatmapViewOptions {
  return {
    autoResize: false,
    ensureFont: () => Promise.resolve(),
    createCanvas2DHeatmapRenderer: (): HeatmapRenderer => {
      const renderer = new FakeHeatmapRenderer("canvas2d");
      created.heatmapCanvas2d.push(renderer);
      return renderer;
    },
    createWebGL2HeatmapRenderer: (opts): HeatmapRenderer => {
      if (created.failWebgl2) {
        throw new Error("Simulated WebGL2 unavailable");
      }
      const renderer = new FakeHeatmapRenderer("webgl2", opts.texturePrecision);
      created.heatmapWebgl2.push(renderer);
      return renderer;
    },
    createSpectrumCanvas2DRenderer: (): FigureRenderer => {
      const renderer = new FakeSpectrumRenderer("canvas2d");
      created.spectrumCanvas2d.push(renderer);
      return renderer;
    },
    createSpectrumWebGL2Renderer: (): FigureRenderer => {
      const renderer = new FakeSpectrumRenderer("webgl2");
      created.spectrumWebgl2.push(renderer);
      return renderer;
    },
    ...overrides,
  };
}

function fieldText(container: HTMLElement, field: string): string {
  const el = container.querySelector(`[data-field="${field}"]`);
  if (el === null) {
    throw new Error(`Missing [data-field="${field}"]`);
  }
  return (el.textContent ?? "").trim();
}

describe("/spectral-heatmap route registration", () => {
  it("registers /spectral-heatmap additively in views/index.ts with 12 total routes, appears on /home, and has zero vue/react dependencies", async () => {
    await import("../../src/views/index.js");
    const paths = registeredViews()
      .map((v) => v.path)
      .filter((p) => !p.startsWith("/registry-fixture") && !p.startsWith("/home-"));

    expect(paths.sort()).toEqual([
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

    const view = resolveView(asRoutePath("/spectral-heatmap"));
    expect(view).toBeDefined();
    expect(view?.label).toBe("Spectral Heatmap");
    expect(typeof view?.mount).toBe("function");

    const here = path.dirname(fileURLToPath(import.meta.url));
    const indexSrc = readFileSync(path.join(here, "../../src/views/index.ts"), "utf8");
    expect(indexSrc.match(/spectral-heatmap/g)?.length).toBe(1);

    for (const shellFile of ["router.ts", "registry.ts", "bootstrap.ts", "view.ts"]) {
      expect(readFileSync(path.join(here, "../../src/shell", shellFile), "utf8")).not.toContain(
        "spectral-heatmap",
      );
    }
    expect(readFileSync(path.join(here, "../../src/views/home/mount.ts"), "utf8")).not.toContain(
      "spectral-heatmap",
    );

    const homeContainer = document.createElement("div");
    const panel = new Pane();
    const abortController = new AbortController();
    const teardown = mountHome({
      container: homeContainer,
      panel,
      signal: abortController.signal,
    });
    const heatmapLink = Array.from(homeContainer.querySelectorAll("a")).find(
      (a) => a.getAttribute("href") === "#/spectral-heatmap",
    );
    expect(heatmapLink).toBeDefined();
    expect(heatmapLink?.textContent).toContain("Spectral Heatmap");
    await teardown();

    const pkgRaw = readFileSync(path.join(here, "../../package.json"), "utf8");
    const pkg = JSON.parse(pkgRaw) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
    expect(allDeps["vue"]).toBeUndefined();
    expect(allDeps["react"]).toBeUndefined();
    expect(allDeps["@nmdevs/trace-kit-vue"]).toBeUndefined();
    expect(allDeps["@nmdevs/trace-kit-react"]).toBeUndefined();
  });
});

describe("/spectral-heatmap photonic characterization workbench view", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("mounts default thermal-sweep preset with 2D heatmap, synchronized 1D cross-section, and all 8 data-field hooks", async () => {
    const created: CreatedHarness = {
      heatmapCanvas2d: [],
      heatmapWebgl2: [],
      spectrumCanvas2d: [],
      spectrumWebgl2: [],
      failWebgl2: false,
    };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const panel = new Pane();
    const abortController = new AbortController();

    const teardown = await mountSpectralHeatmap(
      { container, panel, signal: abortController.signal },
      createHarness(created),
    );

    const heatmapHost = container.querySelector<HTMLElement>('[data-trace-kit-heatmap-host="true"]');
    expect(heatmapHost).not.toBeNull();

    expect(fieldText(container, "active-engine")).toBe("canvas2d");
    expect(fieldText(container, "texture-precision").length).toBeGreaterThan(0);
    expect(fieldText(container, "matrix-dims")).toContain("128×256");
    expect(fieldText(container, "hover-readout")).toBe("—");
    expect(fieldText(container, "slice-readout")).toContain("256 pts");
    expect(fieldText(container, "stats-readout")).toContain("min");
    expect(fieldText(container, "fps")).toBe("idle");
    expect(fieldText(container, "sync-x")).toBe("—");

    const totalSpectrumRenders =
      created.spectrumCanvas2d.reduce((sum, r) => sum + r.renderCount, 0) +
      created.spectrumWebgl2.reduce((sum, r) => sum + r.renderCount, 0);
    expect(totalSpectrumRenders).toBeGreaterThanOrEqual(1);

    abortController.abort();
    await teardown();
  });

  it("wires all 9 data-action controls, updates controller state, and reflects CrosshairSyncBus sync-x", async () => {
    const created: CreatedHarness = {
      heatmapCanvas2d: [],
      heatmapWebgl2: [],
      spectrumCanvas2d: [],
      spectrumWebgl2: [],
      failWebgl2: false,
    };
    const syncBus = createCrosshairSyncBus();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const panel = new Pane();
    const abortController = new AbortController();

    const teardown = await mountSpectralHeatmap(
      { container, panel, signal: abortController.signal },
      createHarness(created, { syncBus }),
    );

    const presetSelect = container.querySelector<HTMLSelectElement>('[data-action="preset"]')!;
    const engineSelect = container.querySelector<HTMLSelectElement>('[data-action="engine"]')!;
    const precisionSelect = container.querySelector<HTMLSelectElement>('[data-action="precision"]')!;
    const interpolationSelect = container.querySelector<HTMLSelectElement>(
      '[data-action="interpolation"]',
    )!;
    const colormapSelect = container.querySelector<HTMLSelectElement>('[data-action="colormap"]')!;
    const sliceAxisSelect = container.querySelector<HTMLSelectElement>('[data-action="slice-axis"]')!;
    const streamToggleBtn = container.querySelector<HTMLButtonElement>(
      '[data-action="stream-toggle"]',
    )!;
    const resetDomainBtn = container.querySelector<HTMLButtonElement>(
      '[data-action="reset-domain"]',
    )!;
    const retryWebgl2Btn = container.querySelector<HTMLButtonElement>(
      '[data-action="retry-webgl2"]',
    )!;

    expect(presetSelect).not.toBeNull();
    expect(engineSelect).not.toBeNull();
    expect(precisionSelect).not.toBeNull();
    expect(interpolationSelect).not.toBeNull();
    expect(colormapSelect).not.toBeNull();
    expect(sliceAxisSelect).not.toBeNull();
    expect(streamToggleBtn).not.toBeNull();
    expect(resetDomainBtn).not.toBeNull();
    expect(retryWebgl2Btn).not.toBeNull();

    // All 8 scientific colormaps present
    expect(Array.from(colormapSelect.options).map((o) => o.value)).toEqual([
      ...COLOR_SCALE_PRESET_IDS,
    ]);

    // Switch to nonuniform-log, u8, bilinear, col
    presetSelect.value = "nonuniform-log";
    presetSelect.dispatchEvent(new Event("change"));
    expect(fieldText(container, "matrix-dims")).toContain("96×192");

    precisionSelect.value = "u8";
    precisionSelect.dispatchEvent(new Event("change"));
    expect(fieldText(container, "texture-precision")).toContain("u8");

    interpolationSelect.value = "bilinear";
    interpolationSelect.dispatchEvent(new Event("change"));
    const lastC2d = created.heatmapCanvas2d[created.heatmapCanvas2d.length - 1]!;
    expect(lastC2d.lastState?.interpolation).toBe("bilinear");

    sliceAxisSelect.value = "col";
    sliceAxisSelect.dispatchEvent(new Event("change"));
    expect(fieldText(container, "slice-readout")).toContain("col");
    expect(fieldText(container, "slice-readout")).toContain("96 pts");

    colormapSelect.value = "inferno";
    colormapSelect.dispatchEvent(new Event("change"));
    expect(lastC2d.lastState?.colorScale.preset).toBe("inferno");

    // Switch to waterfall-live (256x256 = 65,536 -> auto upgrades to webgl2)
    presetSelect.value = "waterfall-live";
    presetSelect.dispatchEvent(new Event("change"));
    expect(fieldText(container, "matrix-dims")).toContain("256×256");
    expect(fieldText(container, "active-engine")).toBe("webgl2");
    expect(fieldText(container, "texture-precision")).toBe("rg8");

    // Engine fallback + retryWebGL2
    engineSelect.value = "canvas2d";
    engineSelect.dispatchEvent(new Event("change"));
    expect(fieldText(container, "active-engine")).toBe("canvas2d");

    created.failWebgl2 = true;
    engineSelect.value = "webgl2";
    engineSelect.dispatchEvent(new Event("change"));
    expect(fieldText(container, "active-engine")).toBe("canvas2d");

    created.failWebgl2 = false;
    retryWebgl2Btn.click();
    expect(fieldText(container, "active-engine")).toBe("webgl2");

    // Reset domain button
    resetDomainBtn.click();

    // CrosshairSyncBus updates sync-x readout
    syncBus.publishCrosshair("external-test", 1550.125);
    expect(fieldText(container, "sync-x")).toContain("1550.125");

    abortController.abort();
    await teardown();
  });

  it("unmounts cleanly with waterfall-live streaming active: net-zero listeners, 0 pending rAFs, disposed controllers, idempotent unmount", async () => {
    let addCount = 0;
    let removeCount = 0;
    let rafActive = 0;
    let nextRafId = 1;
    const rafIds = new Set<number>();

    // eslint-disable-next-line @typescript-eslint/unbound-method
    const originalAdd = EventTarget.prototype.addEventListener;
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const originalRemove = EventTarget.prototype.removeEventListener;
    const originalRaf = window.requestAnimationFrame.bind(window);
    const originalCaf = window.cancelAnimationFrame.bind(window);

    const created: CreatedHarness = {
      heatmapCanvas2d: [],
      heatmapWebgl2: [],
      spectrumCanvas2d: [],
      spectrumWebgl2: [],
      failWebgl2: false,
    };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const panel = new Pane();
    const abortController = new AbortController();

    EventTarget.prototype.addEventListener = function (
      this: EventTarget,
      ...args: Parameters<typeof originalAdd>
    ) {
      addCount += 1;
      return originalAdd.apply(this, args);
    };
    EventTarget.prototype.removeEventListener = function (
      this: EventTarget,
      ...args: Parameters<typeof originalRemove>
    ) {
      removeCount += 1;
      return originalRemove.apply(this, args);
    };
    window.requestAnimationFrame = (): number => {
      const id = nextRafId;
      nextRafId += 1;
      rafIds.add(id);
      rafActive += 1;
      return id;
    };
    window.cancelAnimationFrame = (id: number): void => {
      if (rafIds.delete(id)) {
        rafActive -= 1;
      }
    };

    try {
      const teardown = await mountSpectralHeatmap(
        { container, panel, signal: abortController.signal },
        createHarness(created),
      );

      // Start waterfall-live streaming
      const streamToggleBtn = container.querySelector<HTMLButtonElement>(
        '[data-action="stream-toggle"]',
      )!;
      streamToggleBtn.click();
      expect(rafActive).toBeGreaterThanOrEqual(1);

      abortController.abort();
      await teardown();
      // Idempotent second teardown
      await teardown();

      expect(container.children.length).toBe(0);
      expect(container.querySelectorAll('[data-trace-kit-heatmap-host="true"]')).toHaveLength(0);
      expect(created.heatmapCanvas2d.every((r) => r.disposeCount === 1)).toBe(true);
      expect(created.heatmapWebgl2.every((r) => r.disposeCount === 1)).toBe(true);
      expect(created.spectrumCanvas2d.every((r) => r.disposeCount === 1)).toBe(true);
      expect(created.spectrumWebgl2.every((r) => r.disposeCount === 1)).toBe(true);
      expect(addCount - removeCount).toBe(0);
      expect(rafActive).toBe(0);
    } finally {
      EventTarget.prototype.addEventListener = originalAdd;
      EventTarget.prototype.removeEventListener = originalRemove;
      window.requestAnimationFrame = originalRaf;
      window.cancelAnimationFrame = originalCaf;
    }
  });
});
