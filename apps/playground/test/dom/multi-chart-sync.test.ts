import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Pane } from "tweakpane";
import {
  Y_SCALE_KIND_LINEAR,
  createCrosshairSyncBus,
  createViewportTransform,
  type SpectrumDataPayload,
  type TraceCollection,
  type ViewportTransform,
  type YAxisRegistration,
} from "@nmdevs/trace-kit-core";
import type { FigureRenderer, FigureRendererKind } from "@nmdevs/trace-kit-renderers";
import { asRoutePath } from "../../src/shell/view.js";
import { registeredViews, resolveView } from "../../src/shell/registry.js";
import { mount as mountHome } from "../../src/views/home/mount.js";
import {
  mountMultiChartSync,
  type MultiChartSyncViewOptions,
} from "../../src/views/multi-chart-sync/mount.js";

class FakeRenderer implements FigureRenderer {
  readonly kind: FigureRendererKind;
  #disposed = false;
  #width = 600;
  #height = 240;
  #dpr = 1;
  #xMin = 1550;
  #xMax = 1590;
  #yMin = -80;
  #yMax = 0;
  #xOrigin = 1550;
  #yScaleKind: YAxisRegistration["scaleKind"] = Y_SCALE_KIND_LINEAR;
  #transform: ViewportTransform;
  disposeCount = 0;
  renderCount = 0;
  lastPayload: SpectrumDataPayload | null = null;
  lastTraces: TraceCollection | null = null;

  constructor(kind: FigureRendererKind, yAxes?: readonly YAxisRegistration[]) {
    this.kind = kind;
    if (yAxes !== undefined && yAxes.length > 0) {
      const primary = yAxes[0];
      if (primary !== undefined) {
        this.#yScaleKind = primary.scaleKind;
        this.#yMin = primary.domainMin;
        this.#yMax = primary.domainMax;
      }
    }
    this.#transform = this.#computeTransform();
  }

  #computeTransform(): ViewportTransform {
    return createViewportTransform({
      cssWidth: this.#width,
      cssHeight: this.#height,
      dpr: this.#dpr,
      insetLeft: 64,
      insetRight: 20,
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
    this.#xOrigin = 0;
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

interface CreatedRenderers {
  readonly canvas2d: FakeRenderer[];
  readonly webgl2: FakeRenderer[];
}

function createHarness(
  created: CreatedRenderers,
  overrides: Partial<MultiChartSyncViewOptions> = {},
): MultiChartSyncViewOptions {
  return {
    autoResize: false,
    ensureFont: () => Promise.resolve(),
    createCanvas2DRenderer: (options): FigureRenderer => {
      const r = new FakeRenderer("canvas2d", options.yAxes);
      created.canvas2d.push(r);
      return r;
    },
    createWebGL2Renderer: (options): FigureRenderer => {
      const r = new FakeRenderer("webgl2", options.yAxes);
      created.webgl2.push(r);
      return r;
    },
    ...overrides,
  };
}

function mockStageRect(stage: HTMLElement, width = 600, height = 240): void {
  stage.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
}

function dispatchPointer(
  target: HTMLElement,
  type: "pointerenter" | "pointermove" | "pointerleave" | "pointerdown" | "pointerup",
  clientX: number,
  clientY: number,
  init: Partial<PointerEventInit> = {},
): void {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    button: 0,
    buttons: type === "pointerup" ? 0 : 1,
    clientX,
    clientY,
    ...init,
  });
  target.dispatchEvent(event);
}

function hudField(container: HTMLElement, field: string): string {
  const el = container.querySelector(`div[data-role="sync-hud"] [data-field="${field}"]`);
  if (el === null) {
    throw new Error(`Missing HUD field [data-field="${field}"]`);
  }
  return (el.textContent ?? "").trim();
}

describe("/multi-chart-sync route registration", () => {
  it("registers /multi-chart-sync additively via views/index.ts with zero shell/home edits and 12 total routes", async () => {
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

    const view = resolveView(asRoutePath("/multi-chart-sync"));
    expect(view).toBeDefined();
    expect(view?.label).toBe("Multi-Chart Sync");
    expect(typeof view?.mount).toBe("function");

    const here = path.dirname(fileURLToPath(import.meta.url));
    const indexSrc = readFileSync(path.join(here, "../../src/views/index.ts"), "utf8");
    expect(indexSrc.match(/multi-chart-sync/g)?.length).toBe(1);

    for (const shellFile of ["router.ts", "registry.ts", "bootstrap.ts", "view.ts"]) {
      expect(readFileSync(path.join(here, "../../src/shell", shellFile), "utf8")).not.toContain(
        "multi-chart-sync",
      );
    }
    expect(readFileSync(path.join(here, "../../src/views/home/mount.ts"), "utf8")).not.toContain(
      "multi-chart-sync",
    );

    // Appears automatically on /home without editing home/mount.ts
    const homeContainer = document.createElement("div");
    const panel = new Pane();
    const abortController = new AbortController();
    const teardown = mountHome({
      container: homeContainer,
      panel,
      signal: abortController.signal,
    });
    const hrefs = Array.from(homeContainer.querySelectorAll("a")).map((a) =>
      a.getAttribute("href"),
    );
    expect(hrefs).toContain("#/multi-chart-sync");
    await teardown();
  });

  it("keeps apps/playground/package.json free of vue and react dependencies", () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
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

describe("/multi-chart-sync view", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("mounts 4 synchronized charts with crosshair overlays, syncs translate3d hairlines with 0 hover repaints, and hides Chart 4 out-of-bounds", async () => {
    const created: CreatedRenderers = { canvas2d: [], webgl2: [] };
    const bus = createCrosshairSyncBus({ groupId: "test-multi-sync" });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const panel = new Pane();
    const abortController = new AbortController();

    const teardown = await mountMultiChartSync(
      { container, panel, signal: abortController.signal },
      createHarness(created, { bus }),
    );

    const stages = Array.from(
      container.querySelectorAll<HTMLElement>('[data-role="sync-chart-stage"]'),
    );
    expect(stages).toHaveLength(4);
    for (const stage of stages) {
      mockStageRect(stage, 600, 240);
    }

    const overlays = Array.from(
      container.querySelectorAll<HTMLElement>('[data-trace-kit-overlay="crosshair"]'),
    );
    expect(overlays).toHaveLength(4);

    // Chart 2 uses WebGL2 with >= 80,000 samples
    expect(created.webgl2.length).toBeGreaterThanOrEqual(1);
    expect(created.webgl2[0]?.lastPayload?.sampleCount ?? 0).toBeGreaterThanOrEqual(80_000);

    // Snapshot render counts before hover sweep
    const allRenderers = [...created.canvas2d, ...created.webgl2];
    const renderCountsBefore = allRenderers.map((r) => r.renderCount);

    const stage1 = stages[0]!;
    dispatchPointer(stage1, "pointerenter", 200, 120);

    // Sweep inside Chart 4's zoomed window [1555..1565 nm] -> chart 1 spans [1550..1590], plotLeft=64, plotWidth=516
    // 1560 nm is u = 10/40 = 0.25 => xCss = 64 + 0.25 * 516 = 193
    dispatchPointer(stage1, "pointermove", 193, 120);

    const vLine1 = overlays[0]!.querySelector<HTMLElement>('[data-trace-kit-crosshair="v"]')!;
    const vLine2 = overlays[1]!.querySelector<HTMLElement>('[data-trace-kit-crosshair="v"]')!;
    const vLine3 = overlays[2]!.querySelector<HTMLElement>('[data-trace-kit-crosshair="v"]')!;
    const vLine4 = overlays[3]!.querySelector<HTMLElement>('[data-trace-kit-crosshair="v"]')!;

    expect(vLine1.style.transform).toContain("translate3d(");
    expect(vLine2.style.transform).toContain("translate3d(");
    expect(vLine3.style.transform).toContain("translate3d(");
    expect(vLine4.style.transform).toContain("translate3d(");
    expect(overlays[3]!.style.display).not.toBe("none");

    // Sweep into Chart 3's NaN gap region [1568..1570 nm] AND outside Chart 4's [1555..1565 nm] window
    // 1569 nm is u = 19/40 = 0.475 => xCss = 64 + 0.475 * 516 = 309.1
    dispatchPointer(stage1, "pointermove", 309, 120);

    // Chart 4 hides its overlay when cursor is outside [1555..1565 nm]
    expect(overlays[3]!.style.display).toBe("none");

    // HUD shows GAP / NaN status for the gap sample
    expect(hudField(container, "chart-3-y")).toMatch(/GAP|NaN/i);

    // Zero canvas repaints during hover sweeps
    const renderCountsAfter = allRenderers.map((r) => r.renderCount);
    expect(renderCountsAfter).toEqual(renderCountsBefore);
    expect(hudField(container, "hover-repaints")).toBe("0");

    abortController.abort();
    await teardown();
  });

  it("supports syncMode, snapToSample, hideDuringGesture, engine swap, cross-tab BroadcastChannel toggle, and batched benchmark", async () => {
    const created: CreatedRenderers = { canvas2d: [], webgl2: [] };
    const bus = createCrosshairSyncBus({ groupId: "test-multi-controls" });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const panel = new Pane();
    const abortController = new AbortController();

    // Stub BroadcastChannel for cross-tab toggle verification
    let closedCount = 0;
    class FakeBroadcastChannel {
      readonly name: string;
      constructor(name: string) {
        this.name = name;
      }
      postMessage(): void {}
      addEventListener(): void {}
      removeEventListener(): void {}
      close(): void {
        closedCount += 1;
      }
    }
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);

    const teardown = await mountMultiChartSync(
      { container, panel, signal: abortController.signal },
      createHarness(created, { bus }),
    );

    const stages = Array.from(
      container.querySelectorAll<HTMLElement>('[data-role="sync-chart-stage"]'),
    );
    for (const stage of stages) {
      mockStageRect(stage, 600, 240);
    }

    // Sync mode toggle: x -> xy
    const syncModeSelect = container.querySelector<HTMLSelectElement>(
      'select[data-action="sync-mode-select"]',
    );
    expect(syncModeSelect).not.toBeNull();
    if (syncModeSelect !== null) {
      syncModeSelect.value = "xy";
      syncModeSelect.dispatchEvent(new Event("change"));
    }

    // snapToSample & hideDuringGesture toggles
    const snapToggle = container.querySelector<HTMLInputElement>(
      'input[data-action="snap-to-sample-toggle"]',
    );
    expect(snapToggle).not.toBeNull();
    if (snapToggle !== null) {
      snapToggle.checked = false;
      snapToggle.dispatchEvent(new Event("change"));
      snapToggle.checked = true;
      snapToggle.dispatchEvent(new Event("change"));
    }

    const hideToggle = container.querySelector<HTMLInputElement>(
      'input[data-action="hide-during-gesture-toggle"]',
    );
    expect(hideToggle).not.toBeNull();
    if (hideToggle !== null) {
      hideToggle.checked = false;
      hideToggle.dispatchEvent(new Event("change"));
      hideToggle.checked = true;
      hideToggle.dispatchEvent(new Event("change"));
    }

    // Engine swap on Chart 2 preserves exact overlay DOM node identity
    const chart2OverlayBefore = stages[1]!.querySelector('[data-trace-kit-overlay="crosshair"]');
    const chart2SelectionBefore = stages[1]!.querySelector('[data-trace-kit-overlay="selection"]');
    expect(chart2SelectionBefore).not.toBeNull();
    const swapBtn = container.querySelector<HTMLButtonElement>(
      'button[data-action="swap-engine"]',
    );
    expect(swapBtn).not.toBeNull();
    swapBtn?.click();
    const chart2OverlayAfter = stages[1]!.querySelector('[data-trace-kit-overlay="crosshair"]');
    const chart2SelectionAfter = stages[1]!.querySelector('[data-trace-kit-overlay="selection"]');
    expect(chart2OverlayAfter).toBe(chart2OverlayBefore);
    expect(chart2SelectionAfter).toBe(chart2SelectionBefore);

    // Cross-tab BroadcastChannel toggle on then off
    const crossTabToggle = container.querySelector<HTMLInputElement>(
      'input[data-action="cross-tab-toggle"]',
    );
    expect(crossTabToggle).not.toBeNull();
    if (crossTabToggle !== null) {
      crossTabToggle.checked = true;
      crossTabToggle.dispatchEvent(new Event("change"));
      expect(bus.listenerCount).toBe(5); // 4 charts + 1 broadcast bridge
      crossTabToggle.checked = false;
      crossTabToggle.dispatchEvent(new Event("change"));
      expect(closedCount).toBe(1);
      expect(bus.listenerCount).toBe(4);
    }

    // Batched N-iteration benchmark button
    const benchBtn = container.querySelector<HTMLButtonElement>(
      'button[data-action="run-benchmark"]',
    );
    expect(benchBtn).not.toBeNull();
    benchBtn?.click();
    expect(hudField(container, "bench-latency")).toMatch(/ms|µs|us/i);
    expect(Number(hudField(container, "bench-deliveries"))).toBeGreaterThanOrEqual(4_000);

    abortController.abort();
    await teardown();
  });

  it("unmounts cleanly with 0 net listeners, 0 pending rAFs, bus.listenerCount === 0, empty container, and idempotent double-unmount", async () => {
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

    class FakeBroadcastChannel {
      readonly name: string;
      readonly listeners = new Set<EventListener>();
      constructor(name: string) {
        this.name = name;
      }
      postMessage(): void {}
      addEventListener(_type: string, listener: EventListener): void {
        this.listeners.add(listener);
      }
      removeEventListener(_type: string, listener: EventListener): void {
        this.listeners.delete(listener);
      }
      close(): void {}
    }
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);

    const created: CreatedRenderers = { canvas2d: [], webgl2: [] };
    const bus = createCrosshairSyncBus({ groupId: "test-teardown" });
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
      const teardown = await mountMultiChartSync(
        { container, panel, signal: abortController.signal },
        createHarness(created, { bus }),
      );

      const stages = Array.from(
        container.querySelectorAll<HTMLElement>('[data-role="sync-chart-stage"]'),
      );
      for (const stage of stages) {
        mockStageRect(stage, 600, 240);
      }

    // Enable cross-tab sync, hover, and brush a range before unmounting
      const crossTabToggle = container.querySelector<HTMLInputElement>(
        'input[data-action="cross-tab-toggle"]',
      );
      if (crossTabToggle !== null) {
        crossTabToggle.checked = true;
        crossTabToggle.dispatchEvent(new Event("change"));
      }
      const dragModeSelect = container.querySelector<HTMLSelectElement>(
        'select[data-action="drag-mode-select"]',
      );
      if (dragModeSelect !== null) {
        dragModeSelect.value = "brush";
        dragModeSelect.dispatchEvent(new Event("change"));
      }
      dispatchPointer(stages[0]!, "pointerenter", 200, 120);
      dispatchPointer(stages[0]!, "pointermove", 220, 120);
      dispatchPointer(stages[0]!, "pointerdown", 120, 120);
      dispatchPointer(stages[0]!, "pointermove", 200, 120);
      dispatchPointer(stages[0]!, "pointerup", 200, 120);

      abortController.abort();
      await teardown();

      // Idempotent double-unmount
      await teardown();

      expect(container.children.length).toBe(0);
      expect(container.querySelectorAll("canvas")).toHaveLength(0);
      expect(container.querySelectorAll('[data-trace-kit-overlay="crosshair"]')).toHaveLength(0);
      expect(container.querySelectorAll('[data-trace-kit-overlay="selection"]')).toHaveLength(0);
      expect(bus.listenerCount).toBe(0);
      expect(bus.rangeListenerCount).toBe(0);
      expect(bus.disposed).toBe(true);
      expect(created.canvas2d.every((r) => r.disposeCount === 1)).toBe(true);
      expect(created.webgl2.every((r) => r.disposeCount === 1)).toBe(true);
      expect(addCount - removeCount).toBe(0);
      expect(rafActive).toBe(0);
    } finally {
      EventTarget.prototype.addEventListener = originalAdd;
      EventTarget.prototype.removeEventListener = originalRemove;
      window.requestAnimationFrame = originalRaf;
      window.cancelAnimationFrame = originalCaf;
    }
  });

  it("mounts 4 selection overlays beneath crosshair overlays, syncs brushed ranges with partial-overlap clipping, updates HUD & CSV export, clears selection, and keeps hover-repaints === 0", async () => {
    const created: CreatedRenderers = { canvas2d: [], webgl2: [] };
    const bus = createCrosshairSyncBus({ groupId: "test-multi-range" });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const panel = new Pane();
    const abortController = new AbortController();

    const teardown = await mountMultiChartSync(
      { container, panel, signal: abortController.signal },
      createHarness(created, { bus }),
    );

    const stages = Array.from(
      container.querySelectorAll<HTMLElement>('[data-role="sync-chart-stage"]'),
    );
    expect(stages).toHaveLength(4);
    for (const stage of stages) {
      mockStageRect(stage, 600, 240);
    }

    const selectionOverlays = Array.from(
      container.querySelectorAll<HTMLElement>('[data-trace-kit-overlay="selection"]'),
    );
    const crosshairOverlays = Array.from(
      container.querySelectorAll<HTMLElement>('[data-trace-kit-overlay="crosshair"]'),
    );
    expect(selectionOverlays).toHaveLength(4);
    expect(crosshairOverlays).toHaveLength(4);
    for (let i = 0; i < 4; i += 1) {
      const selZ = Number(selectionOverlays[i]!.style.zIndex);
      const xhZ = Number(crosshairOverlays[i]!.style.zIndex);
      expect(selZ).toBe(15);
      expect(xhZ).toBe(20);
      expect(selZ).toBeLessThan(xhZ);
    }

    // Initial HUD fields
    expect(hudField(container, "range-window")).toBe("—");
    expect(hudField(container, "brush-state")).toBe("idle");
    expect(hudField(container, "range-samples")).toBe("—");
    expect(hudField(container, "csv-export-status")).toBe("—");

    // Select Drag Mode = "brush" and Brush Mode = "xy"
    const dragModeSelect = container.querySelector<HTMLSelectElement>(
      'select[data-action="drag-mode-select"]',
    );
    const brushModeSelect = container.querySelector<HTMLSelectElement>(
      'select[data-action="brush-mode-select"]',
    );
    expect(dragModeSelect).not.toBeNull();
    expect(brushModeSelect).not.toBeNull();

    dragModeSelect!.value = "brush";
    dragModeSelect!.dispatchEvent(new Event("change"));
    brushModeSelect!.value = "xy";
    brushModeSelect!.dispatchEvent(new Event("change"));

    const allRenderers = [...created.canvas2d, ...created.webgl2];
    const renderCountsBefore = allRenderers.map((r) => r.renderCount);

    // Brush [1552..1560 nm] on Chart 1 (plotLeft=64, plotWidth=516, domain=[1550..1590]):
    // 1552 nm -> u = 2/40 = 0.05 -> xCss = 64 + 25.8 = 89.8
    // 1560 nm -> u = 10/40 = 0.25 -> xCss = 64 + 129 = 193
    const stage1 = stages[0]!;
    dispatchPointer(stage1, "pointerdown", 90, 60);
    dispatchPointer(stage1, "pointermove", 193, 150);
    expect(hudField(container, "brush-state")).toContain("brushing");

    dispatchPointer(stage1, "pointerup", 193, 150);

    // All 4 charts show selection bands via translate3d
    for (let i = 0; i < 4; i += 1) {
      expect(selectionOverlays[i]!.style.display).not.toBe("none");
      const band = selectionOverlays[i]!.querySelector<HTMLElement>(
        '[data-trace-kit-selection="band"]',
      )!;
      expect(band.style.transform).toContain("translate3d(");
      expect(band.getAttribute("data-trace-kit-selection-phase")).toBe("committed");
    }

    // Chart 4 (domain 1555..1565 nm) clips [1552..1560] to [1555..1560] => starts at relX = 0px, width ~ 50% of 516px
    const chart4Band = selectionOverlays[3]!.querySelector<HTMLElement>(
      '[data-trace-kit-selection="band"]',
    )!;
    expect(chart4Band.style.transform).toContain("translate3d(0px");
    const chart4Width = Number.parseFloat(chart4Band.style.width);
    expect(chart4Width).toBeGreaterThan(200);
    expect(chart4Width).toBeLessThan(300);

    // HUD reflects committed range, state, and resolveSampleWindow count
    expect(hudField(container, "range-window")).toContain("nm");
    expect(hudField(container, "brush-state")).toBe("selected");
    expect(hudField(container, "range-samples")).toMatch(/Ch1:\s*[1-9]\d*/);

    // Zero canvas repaints during brushing
    const renderCountsAfter = allRenderers.map((r) => r.renderCount);
    expect(renderCountsAfter).toEqual(renderCountsBefore);
    expect(hudField(container, "hover-repaints")).toBe("0");

    // Export CSV for active committed range
    const exportCsvBtn = container.querySelector<HTMLButtonElement>(
      'button[data-action="export-range-csv"]',
    );
    expect(exportCsvBtn).not.toBeNull();
    exportCsvBtn!.click();
    expect(hudField(container, "csv-export-status")).toMatch(/[1-9]\d*\s+rows/i);

    // Clear selection resets all 4 charts and HUD to idle
    const clearBtn = container.querySelector<HTMLButtonElement>(
      'button[data-action="clear-selection"]',
    );
    expect(clearBtn).not.toBeNull();
    clearBtn!.click();

    for (let i = 0; i < 4; i += 1) {
      expect(selectionOverlays[i]!.style.display).toBe("none");
    }
    expect(hudField(container, "range-window")).toBe("—");
    expect(hudField(container, "brush-state")).toBe("idle");
    expect(hudField(container, "range-samples")).toBe("—");

    abortController.abort();
    await teardown();
  });
});
