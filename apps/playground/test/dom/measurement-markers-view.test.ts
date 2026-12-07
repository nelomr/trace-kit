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
  mountMeasurementMarkers,
  type MeasurementMarkersViewOptions,
} from "../../src/views/measurement-markers/mount.js";

const ALL_16_DATA_FIELDS = [
  "active-engine",
  "canvas-repaints",
  "marker-count",
  "m1-readout",
  "m2-readout",
  "delta-x",
  "delta-freq",
  "delta-y",
  "delta-db",
  "linear-ratio",
  "slope",
  "fwhm",
  "q-factor",
  "fsr",
  "fsr-ghz",
  "range-summary",
] as const;

class FakeRenderer implements FigureRenderer {
  readonly kind: FigureRendererKind;
  #disposed = false;
  #width = 760;
  #height = 360;
  #dpr = 1;
  #xMin = 1550;
  #xMax = 1554;
  #yMin = -25;
  #yMax = 2;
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
  overrides: Partial<MeasurementMarkersViewOptions> = {},
): MeasurementMarkersViewOptions {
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

function mockStageRect(stage: HTMLElement, width = 760, height = 360): void {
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

function getField(container: HTMLElement, field: string): string {
  const el = container.querySelector(`[data-field="${field}"]`);
  if (el === null) {
    throw new Error(`Missing telemetry field [data-field="${field}"]`);
  }
  return (el.textContent ?? "").trim();
}

function clickAction(container: HTMLElement, action: string): void {
  const el = container.querySelector<HTMLButtonElement>(`button[data-action="${action}"]`);
  if (el === null) {
    throw new Error(`Missing button [data-action="${action}"]`);
  }
  el.click();
}

function parseFirstNumber(text: string): number {
  const match = /-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/i.exec(text);
  return match !== null ? Number(match[0]) : Number.NaN;
}

describe("/measurement-markers route registration", () => {
  it("registers /measurement-markers additively via views/index.ts with zero shell/home edits and 12 total routes", async () => {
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

    const view = resolveView(asRoutePath("/measurement-markers"));
    expect(view).toBeDefined();
    expect(view?.label).toBe("Measurement Markers");
    expect(typeof view?.mount).toBe("function");

    const here = path.dirname(fileURLToPath(import.meta.url));
    const indexSrc = readFileSync(path.join(here, "../../src/views/index.ts"), "utf8");
    expect(indexSrc.match(/measurement-markers/g)?.length).toBe(1);

    for (const shellFile of ["router.ts", "registry.ts", "bootstrap.ts", "view.ts"]) {
      expect(readFileSync(path.join(here, "../../src/shell", shellFile), "utf8")).not.toContain(
        "measurement-markers",
      );
    }
    expect(readFileSync(path.join(here, "../../src/views/home/mount.ts"), "utf8")).not.toContain(
      "measurement-markers",
    );

    const homeContainer = document.createElement("div");
    const panel = new Pane();
    const abortController = new AbortController();
    const teardown = mountHome({
      container: homeContainer,
      panel,
      signal: abortController.signal,
    });
    const links = Array.from(homeContainer.querySelectorAll("a"));
    const markerLink = links.find((a) => a.getAttribute("href") === "#/measurement-markers");
    expect(markerLink).toBeDefined();
    expect(markerLink?.textContent).toContain("Measurement Markers");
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

describe("/measurement-markers workbench view", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("mounts on preset-ring-notch (100k dBm, WebGL2), mounts marker overlay at zIndex 25, and populates all 16 telemetry fields", async () => {
    const created: CreatedRenderers = { canvas2d: [], webgl2: [] };
    const bus = createCrosshairSyncBus({ groupId: "test-markers-mount" });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const panel = new Pane();
    const abortController = new AbortController();

    const teardown = await mountMeasurementMarkers(
      { container, panel, signal: abortController.signal },
      createHarness(created, { bus }),
    );

    const markersOverlay = container.querySelector<HTMLElement>(
      '[data-trace-kit-overlay="markers"]',
    );
    expect(markersOverlay).not.toBeNull();
    expect(Number(markersOverlay?.style.zIndex)).toBe(25);

    for (const field of ALL_16_DATA_FIELDS) {
      const value = getField(container, field);
      expect(value.length).toBeGreaterThan(0);
    }

    // 100,000 samples triggers WebGL2 auto-upgrade
    expect(getField(container, "active-engine")).toBe("webgl2");
    expect(created.webgl2.length).toBeGreaterThanOrEqual(1);
    expect(created.webgl2[0]?.lastPayload?.sampleCount).toBe(100_000);
    expect(getField(container, "canvas-repaints")).toBe("0");
    expect(getField(container, "marker-count")).toBe("2");

    // Analytical readouts are finite physical values matching ring-notch parameters
    const m1Text = getField(container, "m1-readout");
    const m2Text = getField(container, "m2-readout");
    expect(Number.isFinite(parseFirstNumber(m1Text))).toBe(true);
    expect(Number.isFinite(parseFirstNumber(m2Text))).toBe(true);

    const dx = parseFirstNumber(getField(container, "delta-x"));
    const dfreq = parseFirstNumber(getField(container, "delta-freq"));
    const fwhm = parseFirstNumber(getField(container, "fwhm"));
    const qFactor = parseFirstNumber(getField(container, "q-factor"));
    const fsr = parseFirstNumber(getField(container, "fsr"));
    const fsrGhz = parseFirstNumber(getField(container, "fsr-ghz"));

    expect(dx).toBeCloseTo(0.8, 2);
    expect(Math.abs(dfreq)).toBeGreaterThan(90);
    expect(fwhm).toBeCloseTo(0.04, 3);
    expect(qFactor).toBeGreaterThan(35_000);
    expect(qFactor).toBeLessThan(42_000);
    expect(fsr).toBeCloseTo(0.8, 2);
    expect(fsrGhz).toBeGreaterThan(95);
    expect(fsrGhz).toBeLessThan(105);

    expect(Number.isFinite(parseFirstNumber(getField(container, "delta-y")))).toBe(true);
    expect(Number.isFinite(parseFirstNumber(getField(container, "delta-db")))).toBe(true);
    expect(Number.isFinite(parseFirstNumber(getField(container, "linear-ratio")))).toBe(true);
    expect(Number.isFinite(parseFirstNumber(getField(container, "slope")))).toBe(true);

    await teardown();
  });

  it("supports preset-fp-comb, detect-peaks, peak/notch stepping, toggle-engine invariance, prominence slider, add/clear markers, and brushed detect-peaks-range with 0 canvas repaints on drag & step", async () => {
    const created: CreatedRenderers = { canvas2d: [], webgl2: [] };
    const bus = createCrosshairSyncBus({ groupId: "test-markers-controls" });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const panel = new Pane();
    const abortController = new AbortController();

    const teardown = await mountMeasurementMarkers(
      { container, panel, signal: abortController.signal },
      createHarness(created, { bus }),
    );

    const stage = container.querySelector<HTMLElement>('[data-role="markers-chart-stage"]');
    expect(stage).not.toBeNull();
    mockStageRect(stage!, 760, 360);

    // 1. Switch to preset-fp-comb (linear mW, 20k samples -> Canvas2D)
    clickAction(container, "preset-fp-comb");
    expect(getField(container, "active-engine")).toBe("canvas2d");
    expect(Number.isFinite(parseFirstNumber(getField(container, "delta-db")))).toBe(true);
    expect(Number.isFinite(parseFirstNumber(getField(container, "linear-ratio")))).toBe(true);
    const fpFsrGhz = parseFirstNumber(getField(container, "fsr-ghz"));
    expect(fpFsrGhz).toBeGreaterThan(95);
    expect(fpFsrGhz).toBeLessThan(106);

    // 2. Detect peaks and step next-peak / prev-peak with 0 canvas repaints
    clickAction(container, "detect-peaks");
    const m1BeforeStep = getField(container, "m1-readout");
    const renderCountsBeforeStep = [...created.canvas2d, ...created.webgl2].map(
      (r) => r.renderCount,
    );
    const repaintsBeforeStep = Number(getField(container, "canvas-repaints"));

    clickAction(container, "next-peak");
    const m1AfterNext = getField(container, "m1-readout");
    expect(m1AfterNext).not.toBe(m1BeforeStep);
    expect(Number(getField(container, "canvas-repaints"))).toBe(repaintsBeforeStep);
    expect([...created.canvas2d, ...created.webgl2].map((r) => r.renderCount)).toEqual(
      renderCountsBeforeStep,
    );

    clickAction(container, "prev-peak");
    expect(getField(container, "m1-readout")).toBe(m1BeforeStep);
    expect(Number(getField(container, "canvas-repaints"))).toBe(repaintsBeforeStep);

    // 3. Pin drag updates marker readout with 0 canvas repaints
    const pin = container.querySelector<HTMLElement>(
      '[data-trace-kit-marker="pin"][data-trace-kit-marker-id="m1"]',
    );
    expect(pin).not.toBeNull();
    const m1BeforeDrag = getField(container, "m1-readout");
    dispatchPointer(pin!, "pointerdown", 132, 120);
    dispatchPointer(pin!, "pointermove", 280, 120);
    dispatchPointer(pin!, "pointerup", 280, 120);
    expect(getField(container, "m1-readout")).not.toBe(m1BeforeDrag);
    expect(Number(getField(container, "canvas-repaints"))).toBe(repaintsBeforeStep);
    expect([...created.canvas2d, ...created.webgl2].map((r) => r.renderCount)).toEqual(
      renderCountsBeforeStep,
    );

    // Re-snap to detected peaks before testing engine toggle invariance
    clickAction(container, "detect-peaks");

    // 4. Toggle engine (Canvas2D <-> WebGL2) preserves overlay DOM identity & FWHM/Q/FSR readouts
    const overlayBeforeSwap = container.querySelector<HTMLElement>(
      '[data-trace-kit-overlay="markers"]',
    );
    const fwhmBeforeSwap = getField(container, "fwhm");
    const qBeforeSwap = getField(container, "q-factor");
    const fsrBeforeSwap = getField(container, "fsr");
    const fsrGhzBeforeSwap = getField(container, "fsr-ghz");

    clickAction(container, "toggle-engine");
    expect(getField(container, "active-engine")).toBe("webgl2");
    expect(container.querySelector<HTMLElement>('[data-trace-kit-overlay="markers"]')).toBe(
      overlayBeforeSwap,
    );
    expect(getField(container, "fwhm")).toBe(fwhmBeforeSwap);
    expect(getField(container, "q-factor")).toBe(qBeforeSwap);
    expect(getField(container, "fsr")).toBe(fsrBeforeSwap);
    expect(getField(container, "fsr-ghz")).toBe(fsrGhzBeforeSwap);

    // 5. Commit a brushed range via Alt+Drag and run detect-peaks-range
    dispatchPointer(stage!, "pointerdown", 110, 140, { altKey: true });
    dispatchPointer(stage!, "pointermove", 450, 140, { altKey: true });
    dispatchPointer(stage!, "pointerup", 450, 140, { altKey: true });

    clickAction(container, "detect-peaks-range");
    const rangeSummary = getField(container, "range-summary");
    expect(rangeSummary).toMatch(/peak/i);
    expect(parseFirstNumber(rangeSummary)).toBeGreaterThanOrEqual(1);

    // 6. Prominence slider updates cleanly without repainting canvas
    const slider = container.querySelector<HTMLInputElement>(
      'input[data-action="prominence-slider"]',
    );
    expect(slider).not.toBeNull();
    const repaintsBeforeSlider = Number(getField(container, "canvas-repaints"));
    slider!.value = "2";
    slider!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(Number(getField(container, "canvas-repaints"))).toBe(repaintsBeforeSlider);

    // 7. Add and clear markers
    const countBeforeAdd = Number(getField(container, "marker-count"));
    clickAction(container, "add-marker");
    expect(Number(getField(container, "marker-count"))).toBe(countBeforeAdd + 1);
    clickAction(container, "clear-markers");
    expect(getField(container, "marker-count")).toBe("0");

    // 8. Switch to preset-fbg-gap (50k dBm + NaN gap) and verify gap-safe behavior + notch stepping
    clickAction(container, "preset-fbg-gap");
    expect(Number(getField(container, "marker-count"))).toBe(2);
    expect(Number.isFinite(parseFirstNumber(getField(container, "m1-readout")))).toBe(true);

    // Drag m1 into the NaN gap region [1551.8..1552.2 nm] (center 1552.0 nm -> u = 0.5 -> xCss = 64 + 0.5 * 676 = 402)
    const gapPin = container.querySelector<HTMLElement>(
      '[data-trace-kit-marker="pin"][data-trace-kit-marker-id="m1"]',
    );
    expect(gapPin).not.toBeNull();
    dispatchPointer(gapPin!, "pointerdown", 165, 120);
    dispatchPointer(gapPin!, "pointermove", 402, 120);
    dispatchPointer(gapPin!, "pointerup", 402, 120);
    expect(getField(container, "m1-readout")).toContain("GAP / NaN");

    // Switch back to ring-notch and exercise next-notch / prev-notch
    clickAction(container, "preset-ring-notch");
    const notchBefore = getField(container, "m1-readout");
    clickAction(container, "next-notch");
    expect(getField(container, "m1-readout")).not.toBe(notchBefore);
    clickAction(container, "prev-notch");
    expect(getField(container, "m1-readout")).toBe(notchBefore);

    await teardown();
  });

  it("unmounts cleanly with net-zero listeners and animation frames, removes marker overlay, and handles double-unmount", async () => {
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

    const created: CreatedRenderers = { canvas2d: [], webgl2: [] };
    const bus = createCrosshairSyncBus({ groupId: "test-markers-teardown" });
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
      const teardown = await mountMeasurementMarkers(
        { container, panel, signal: abortController.signal },
        createHarness(created, { bus }),
      );

      const stage = container.querySelector<HTMLElement>('[data-role="markers-chart-stage"]');
      expect(stage).not.toBeNull();
      mockStageRect(stage!, 760, 360);

      // Exercise hover, brush, and pin drag before unmounting
      dispatchPointer(stage!, "pointerenter", 240, 140);
      dispatchPointer(stage!, "pointermove", 280, 140);
      dispatchPointer(stage!, "pointerdown", 140, 140, { altKey: true });
      dispatchPointer(stage!, "pointermove", 320, 140, { altKey: true });
      dispatchPointer(stage!, "pointerup", 320, 140, { altKey: true });

      abortController.abort();
      await teardown();
      // Idempotent double-unmount
      await teardown();

      expect(container.children.length).toBe(0);
      expect(container.querySelectorAll("canvas")).toHaveLength(0);
      expect(container.querySelectorAll('[data-trace-kit-overlay="markers"]')).toHaveLength(0);
      expect(container.querySelectorAll('[data-trace-kit-overlay="crosshair"]')).toHaveLength(0);
      expect(container.querySelectorAll('[data-trace-kit-overlay="selection"]')).toHaveLength(0);
      expect(bus.listenerCount).toBe(0);
      expect(bus.rangeListenerCount).toBe(0);
      expect(bus.disposed).toBe(false);
      expect(created.canvas2d.every((r) => r.disposeCount === 1)).toBe(true);
      expect(created.webgl2.every((r) => r.disposeCount === 1)).toBe(true);
      expect(addCount - removeCount).toBe(0);
      expect(rafActive).toBe(0);
    } finally {
      bus.dispose();
      EventTarget.prototype.addEventListener = originalAdd;
      EventTarget.prototype.removeEventListener = originalRemove;
      window.requestAnimationFrame = originalRaf;
      window.cancelAnimationFrame = originalCaf;
    }
  });
});
