import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Pane } from "tweakpane";
import {
  COLOR_SCALE_PRESET_IDS,
  Y_SCALE_KIND_LINEAR,
  createViewportTransform,
  type SpectrumDataPayload,
  type TraceCollection,
  type ViewportTransform,
  type YAxisRegistration,
} from "@nmdevs/trace-kit-core";
import type { FigureRenderer, FigureRendererKind } from "@nmdevs/trace-kit-renderers";
import type {
  WaferActiveEngineKind,
  WaferRenderState,
  WaferRenderer,
  WaferStyle,
} from "@nmdevs/trace-kit-renderers/wafer";
import { asRoutePath } from "../../src/shell/view.js";
import { registeredViews, resolveView } from "../../src/shell/registry.js";
import { mount as mountHome } from "../../src/views/home/mount.js";
import {
  mountWaferDieMap,
  type WaferDieMapViewOptions,
} from "../../src/views/wafer-die-map/mount.js";

class FakeWaferRenderer implements WaferRenderer {
  readonly kind: WaferActiveEngineKind;
  renderCount = 0;
  disposeCount = 0;
  lastState: WaferRenderState | null = null;
  lastStyle: Partial<WaferStyle> | null = null;

  constructor(kind: WaferActiveEngineKind) {
    this.kind = kind;
  }

  resize(): void {}

  setStyle(style: Partial<WaferStyle>): void {
    this.lastStyle = style;
  }

  render(state: WaferRenderState): void {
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
  #width = 480;
  #height = 360;
  #dpr = 1;
  #xMin = 1548;
  #xMax = 1552;
  #yMin = -28;
  #yMax = 2;
  #xOrigin = 1550;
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
  readonly waferCanvas2d: FakeWaferRenderer[];
  readonly waferWebgl2: FakeWaferRenderer[];
  readonly spectrumCanvas2d: FakeSpectrumRenderer[];
  readonly spectrumWebgl2: FakeSpectrumRenderer[];
  failWebgl2: boolean;
}

function createHarness(
  created: CreatedHarness,
  overrides: Partial<WaferDieMapViewOptions> = {},
): WaferDieMapViewOptions {
  return {
    autoResize: false,
    ensureFont: () => Promise.resolve(),
    createCanvas2DWaferRenderer: (): WaferRenderer => {
      const renderer = new FakeWaferRenderer("canvas2d");
      created.waferCanvas2d.push(renderer);
      return renderer;
    },
    createWebGL2WaferRenderer: (): WaferRenderer => {
      if (created.failWebgl2) {
        throw new Error("Simulated WebGL2 unavailable");
      }
      const renderer = new FakeWaferRenderer("webgl2");
      created.waferWebgl2.push(renderer);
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

describe("/wafer-die-map route registration", () => {
  it("registers /wafer-die-map additively in views/index.ts with 12 total routes, appears on /home, and has zero vue/react dependencies", async () => {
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

    const view = resolveView(asRoutePath("/wafer-die-map"));
    expect(view).toBeDefined();
    expect(view?.label).toBe("Wafer Die Map");
    expect(typeof view?.mount).toBe("function");

    const here = path.dirname(fileURLToPath(import.meta.url));
    const indexSrc = readFileSync(path.join(here, "../../src/views/index.ts"), "utf8");
    expect(indexSrc.match(/wafer-die-map/g)?.length).toBe(1);

    for (const shellFile of ["router.ts", "registry.ts", "bootstrap.ts", "view.ts"]) {
      expect(readFileSync(path.join(here, "../../src/shell", shellFile), "utf8")).not.toContain(
        "wafer-die-map",
      );
    }
    expect(readFileSync(path.join(here, "../../src/views/home/mount.ts"), "utf8")).not.toContain(
      "wafer-die-map",
    );

    const homeContainer = document.createElement("div");
    const panel = new Pane();
    const abortController = new AbortController();
    const teardown = mountHome({
      container: homeContainer,
      panel,
      signal: abortController.signal,
    });
    const waferLink = Array.from(homeContainer.querySelectorAll("a")).find(
      (a) => a.getAttribute("href") === "#/wafer-die-map",
    );
    expect(waferLink).toBeDefined();
    expect(waferLink?.textContent).toContain("Wafer Die Map");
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

describe("/wafer-die-map silicon-photonics workbench view", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("mounts wafer-200mm-photonics (~1,200 dies), populates all 10 data-field telemetry hooks, and mounts live linked spectrum", async () => {
    const created: CreatedHarness = {
      waferCanvas2d: [],
      waferWebgl2: [],
      spectrumCanvas2d: [],
      spectrumWebgl2: [],
      failWebgl2: false,
    };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const panel = new Pane();
    const abortController = new AbortController();

    const teardown = await mountWaferDieMap(
      { container, panel, signal: abortController.signal },
      createHarness(created),
    );

    const waferHost = container.querySelector<HTMLElement>('[data-trace-kit-wafer-host="true"]');
    expect(waferHost).not.toBeNull();
    expect(fieldText(container, "active-engine")).toBe("canvas2d");

    const dieCount = Number(fieldText(container, "die-count"));
    expect(dieCount).toBeGreaterThanOrEqual(900);
    expect(dieCount).toBeLessThanOrEqual(1_600);

    expect(fieldText(container, "yield-percent")).toMatch(/^\d+\.\d%$/);
    expect(fieldText(container, "pass-fail-counts")).toMatch(/Pass\s+\d+.*Fail\s+\d+/);
    expect(fieldText(container, "metric-mean-std")).toMatch(/15\d\d\.\d+.*±.*\d+\.\d+\s+nm/);
    expect(fieldText(container, "radial-edge-rolloff")).toMatch(/Inner\s+15\d\d\.\d+.*Outer\s+15\d\d\.\d+/);
    expect(fieldText(container, "frame-time-ms")).toMatch(/^\d+\.\d+\s+ms$/);
    expect(fieldText(container, "hovered-die").length).toBeGreaterThan(0);
    expect(fieldText(container, "selected-dies").length).toBeGreaterThan(0);
    expect(fieldText(container, "linked-die-spectrum")).toMatch(/λ₀\s*=\s*15\d\d\.\d+\s+nm/);

    // Linked spectrum controller rendered live data
    const totalSpectrumRenders =
      created.spectrumCanvas2d.reduce((sum, r) => sum + r.renderCount, 0) +
      created.spectrumWebgl2.reduce((sum, r) => sum + r.renderCount, 0);
    expect(totalSpectrumRenders).toBeGreaterThanOrEqual(1);

    abortController.abort();
    await teardown();
  });

  it("switches presets, display modes, all 8 color scales, engine modes, retry-webgl2, reset-viewport, and die selection cross-link", async () => {
    const created: CreatedHarness = {
      waferCanvas2d: [],
      waferWebgl2: [],
      spectrumCanvas2d: [],
      spectrumWebgl2: [],
      failWebgl2: false,
    };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const panel = new Pane();
    const abortController = new AbortController();

    const teardown = await mountWaferDieMap(
      { container, panel, signal: abortController.signal },
      createHarness(created),
    );

    const presetSelect = container.querySelector<HTMLSelectElement>(
      '[data-action="select-wafer-preset"]',
    )!;
    const displayModeSelect = container.querySelector<HTMLSelectElement>(
      '[data-action="select-display-mode"]',
    )!;
    const colorScaleSelect = container.querySelector<HTMLSelectElement>(
      '[data-action="select-color-scale"]',
    )!;
    const engineModeSelect = container.querySelector<HTMLSelectElement>(
      '[data-action="select-engine-mode"]',
    )!;
    const resetViewportBtn = container.querySelector<HTMLButtonElement>(
      '[data-action="reset-viewport"]',
    )!;
    const clearSelectionBtn = container.querySelector<HTMLButtonElement>(
      '[data-action="clear-selection"]',
    )!;
    const retryWebgl2Btn = container.querySelector<HTMLButtonElement>(
      '[data-action="retry-webgl2"]',
    )!;

    expect(presetSelect).not.toBeNull();
    expect(displayModeSelect).not.toBeNull();
    expect(colorScaleSelect).not.toBeNull();
    expect(engineModeSelect).not.toBeNull();
    expect(resetViewportBtn).not.toBeNull();
    expect(clearSelectionBtn).not.toBeNull();
    expect(retryWebgl2Btn).not.toBeNull();

    // All 8 scientific color-scale presets present
    const scaleOptionValues = Array.from(colorScaleSelect.options).map((o) => o.value);
    expect(scaleOptionValues).toEqual([...COLOR_SCALE_PRESET_IDS]);

    // Switch to wafer-300mm-production (~10k dies -> auto-upgrades to webgl2)
    presetSelect.value = "wafer-300mm-production";
    presetSelect.dispatchEvent(new Event("change"));

    const prodDieCount = Number(fieldText(container, "die-count"));
    expect(prodDieCount).toBeGreaterThanOrEqual(8_000);
    expect(prodDieCount).toBeLessThanOrEqual(12_500);
    expect(fieldText(container, "active-engine")).toBe("webgl2");

    // Switch to wafer-300mm-stress (~50k dies)
    presetSelect.value = "wafer-300mm-stress";
    presetSelect.dispatchEvent(new Event("change"));
    const stressDieCount = Number(fieldText(container, "die-count"));
    expect(stressDieCount).toBeGreaterThanOrEqual(45_000);
    expect(stressDieCount).toBeLessThanOrEqual(55_000);
    expect(fieldText(container, "active-engine")).toBe("webgl2");

    // Back to production for display mode & color scale checks
    presetSelect.value = "wafer-300mm-production";
    presetSelect.dispatchEvent(new Event("change"));

    // Switch to categorical display mode
    displayModeSelect.value = "categorical";
    displayModeSelect.dispatchEvent(new Event("change"));
    const lastGlRenderer = created.waferWebgl2[created.waferWebgl2.length - 1]!;
    expect(lastGlRenderer.lastState?.colorScale.displayMode).toBe("categorical");

    // Switch to delta display mode (computeWaferDelta)
    displayModeSelect.value = "delta";
    displayModeSelect.dispatchEvent(new Event("change"));
    expect(fieldText(container, "metric-mean-std")).toMatch(/Δ.*nm/);

    // Switch color scale to coolwarm
    colorScaleSelect.value = "coolwarm";
    colorScaleSelect.dispatchEvent(new Event("change"));
    expect(lastGlRenderer.lastState?.colorScale.preset).toBe("coolwarm");

    // Engine mode override: canvas2d -> webgl2 (with fallback + retry)
    engineModeSelect.value = "canvas2d";
    engineModeSelect.dispatchEvent(new Event("change"));
    expect(fieldText(container, "active-engine")).toBe("canvas2d");

    created.failWebgl2 = true;
    engineModeSelect.value = "webgl2";
    engineModeSelect.dispatchEvent(new Event("change"));
    expect(fieldText(container, "active-engine")).toBe("canvas2d");

    created.failWebgl2 = false;
    retryWebgl2Btn.click();
    expect(fieldText(container, "active-engine")).toBe("webgl2");

    // Reset viewport
    resetViewportBtn.click();

    // Select a die via keyboard (Home -> Enter) and verify cross-linked spectrum updates
    const waferHost = container.querySelector<HTMLElement>('[data-trace-kit-wafer-host="true"]')!;
    const spectrumRendersBefore =
      created.spectrumCanvas2d.reduce((sum, r) => sum + r.renderCount, 0) +
      created.spectrumWebgl2.reduce((sum, r) => sum + r.renderCount, 0);

    waferHost.focus();
    waferHost.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    waferHost.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));

    expect(fieldText(container, "selected-dies")).toMatch(/1 selected.*\(\s*-?\d+,\s*-?\d+\s*\)/);
    expect(fieldText(container, "linked-die-spectrum")).toMatch(
      /Die \(\s*-?\d+,\s*-?\d+\s*\).*λ₀\s*=\s*15\d\d\.\d+\s+nm/,
    );

    const spectrumRendersAfter =
      created.spectrumCanvas2d.reduce((sum, r) => sum + r.renderCount, 0) +
      created.spectrumWebgl2.reduce((sum, r) => sum + r.renderCount, 0);
    expect(spectrumRendersAfter).toBeGreaterThan(spectrumRendersBefore);

    // Clear selection resets selection readout cleanly
    clearSelectionBtn.click();
    expect(fieldText(container, "selected-dies")).toBe("0 selected");

    abortController.abort();
    await teardown();
  });

  it("unmounts cleanly with net-zero listeners, zero pending rAFs, and disposed controllers", async () => {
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
      waferCanvas2d: [],
      waferWebgl2: [],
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
      const teardown = await mountWaferDieMap(
        { container, panel, signal: abortController.signal },
        createHarness(created),
      );

      const waferHost = container.querySelector<HTMLElement>('[data-trace-kit-wafer-host="true"]')!;
      waferHost.focus();
      waferHost.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
      waferHost.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));

      abortController.abort();
      await teardown();
      // Idempotent second teardown
      await teardown();

      expect(container.children.length).toBe(0);
      expect(container.querySelectorAll('[data-trace-kit-wafer-host="true"]')).toHaveLength(0);
      expect(created.waferCanvas2d.every((r) => r.disposeCount === 1)).toBe(true);
      expect(created.waferWebgl2.every((r) => r.disposeCount === 1)).toBe(true);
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
