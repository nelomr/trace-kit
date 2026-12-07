/** @vitest-environment happy-dom */
import {
  AXIS_SIDE_LEFT,
  Y_SCALE_KIND_LINEAR,
  Y_SCALE_KIND_LOG,
  commitPayloadRevision,
  createCrosshairSyncBus,
  createSpectrumDataPayload,
  createTraceCollection,
  createViewportTransform,
  projectAbsoluteX,
  projectY,
  type SpectrumDataPayload,
  type TraceCollection,
  type ViewportTransform,
  type YAxisRegistration,
} from "@nmdevs/trace-kit-core";
import { afterEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type { FigureRenderer, FigureRendererKind } from "../../src/figure-renderer.js";
import {
  DEFAULT_CROSSHAIR_STYLE,
  createBrowserBroadcastBridge,
  createCrosshairController,
  createCrosshairOverlay,
  createSpectrumEngineController,
  type CrosshairReadoutEvent,
  type SpectrumEngineController,
} from "../../src/controller/index.js";

const PLOT_INSET_LEFT = 80;
const PLOT_INSET_RIGHT = 20;
const PLOT_INSET_TOP = 20;
const PLOT_INSET_BOTTOM = 50;

interface ResizableSurface {
  width: number;
  height: number;
}

class DomStubRenderer implements FigureRenderer {
  readonly kind: FigureRendererKind;
  readonly #surfaces: readonly ResizableSurface[];
  readonly #yAxes: readonly YAxisRegistration[] | undefined;
  #disposed = false;
  #width = 800;
  #height = 400;
  #dpr = 1;
  #xOrigin = 0;
  #xMin = 0;
  #xMax = 100;
  #yMin = -50;
  #yMax = 50;
  #transform: ViewportTransform;
  renderCount = 0;

  constructor(
    kind: FigureRendererKind,
    surfaces: readonly ResizableSurface[],
    yAxes?: readonly YAxisRegistration[],
  ) {
    this.kind = kind;
    this.#surfaces = surfaces;
    this.#yAxes = yAxes;
    if (yAxes !== undefined && yAxes.length > 0 && yAxes[0] !== undefined) {
      this.#yMin = yAxes[0].domainMin;
      this.#yMax = yAxes[0].domainMax;
    }
    this.#transform = this.#computeTransform();
  }

  #computeTransform(): ViewportTransform {
    const primaryAxis = this.#yAxes !== undefined && this.#yAxes.length > 0 ? this.#yAxes[0] : undefined;
    const yScaleKind = primaryAxis !== undefined ? primaryAxis.scaleKind : Y_SCALE_KIND_LINEAR;
    return createViewportTransform({
      cssWidth: this.#width,
      cssHeight: this.#height,
      dpr: this.#dpr,
      insetLeft: PLOT_INSET_LEFT,
      insetRight: PLOT_INSET_RIGHT,
      insetTop: PLOT_INSET_TOP,
      insetBottom: PLOT_INSET_BOTTOM,
      xDomainMin: this.#xMin,
      xDomainMax: this.#xMax,
      yDomainMin: this.#yMin,
      yDomainMax: this.#yMax,
      xOrigin: this.#xOrigin,
      yScaleKind,
    });
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  get transform(): ViewportTransform {
    return this.#transform;
  }

  setData(payload: SpectrumDataPayload): void {
    if (this.#disposed) return;
    this.#xOrigin = payload.xOrigin;
    this.#transform = this.#computeTransform();
  }

  setTraces(collection: TraceCollection): void {
    if (this.#disposed) return;
    this.#xOrigin = 0;
    this.#xMin = collection.xDomainMin;
    this.#xMax = collection.xDomainMax;
    this.#transform = this.#computeTransform();
  }

  setDomain(xMin: number, xMax: number, yMin: number, yMax: number): void {
    if (this.#disposed) return;
    this.#xMin = xMin;
    this.#xMax = xMax;
    this.#yMin = yMin;
    this.#yMax = yMax;
    this.#transform = this.#computeTransform();
  }

  resize(width: number, height: number, dpr: number): void {
    if (this.#disposed) return;
    this.#width = width;
    this.#height = height;
    this.#dpr = dpr;
    const devW = Math.round(width * dpr);
    const devH = Math.round(height * dpr);
    for (let i = 0; i < this.#surfaces.length; i += 1) {
      const surface = this.#surfaces[i];
      if (surface !== undefined) {
        surface.width = devW;
        surface.height = devH;
      }
    }
    this.#transform = this.#computeTransform();
  }

  render(): void {
    if (this.#disposed) return;
    this.renderCount += 1;
  }

  clear(): void {}
  setDecimation(): void {}

  dispose(): void {
    this.#disposed = true;
  }
}

interface MountedChart {
  readonly container: HTMLDivElement;
  readonly controller: SpectrumEngineController;
  readonly renderers: DomStubRenderer[];
  readonly rectSpy: MockInstance<() => DOMRect>;
  readonly totalRenders: () => number;
  readonly resetRenders: () => void;
}

const activeCleanups: Array<() => void> = [];

afterEach(() => {
  while (activeCleanups.length > 0) {
    activeCleanups.pop()?.();
  }
});

function createChart(options: {
  width?: number;
  height?: number;
  dpr?: number;
  mode?: "auto" | "canvas2d" | "webgl2";
  yAxes?: readonly YAxisRegistration[];
  rectLeft?: number;
  rectTop?: number;
}): MountedChart {
  const width = options.width ?? 800;
  const height = options.height ?? 400;
  const dpr = options.dpr ?? 1;
  const rectLeft = options.rectLeft ?? 100;
  const rectTop = options.rectTop ?? 50;

  const container = document.createElement("div");
  document.body.appendChild(container);
  const rectSpy = vi.spyOn(container, "getBoundingClientRect").mockImplementation(() => ({
    left: rectLeft,
    top: rectTop,
    right: rectLeft + width,
    bottom: rectTop + height,
    width,
    height,
    x: rectLeft,
    y: rectTop,
    toJSON: () => ({}),
  }));

  const renderers: DomStubRenderer[] = [];
  const controller = createSpectrumEngineController({
    container,
    mode: options.mode ?? "auto",
    autoResize: false,
    initialWidth: width,
    initialHeight: height,
    initialDpr: dpr,
    ...(options.yAxes !== undefined ? { yAxes: options.yAxes } : {}),
    createCanvas2DRenderer: (opts) => {
      const r = new DomStubRenderer("canvas2d", [opts.surface], opts.yAxes);
      renderers.push(r);
      return r;
    },
    createWebGL2Renderer: (opts) => {
      const r = new DomStubRenderer(
        "webgl2",
        [opts.surfaces.underlay, opts.surfaces.plot, opts.surfaces.overlay],
        opts.yAxes,
      );
      renderers.push(r);
      return r;
    },
  });

  activeCleanups.push(() => {
    controller.dispose();
    container.remove();
  });

  return {
    container,
    controller,
    renderers,
    rectSpy,
    totalRenders: () => renderers.reduce((sum, r) => sum + r.renderCount, 0),
    resetRenders: () => {
      for (const r of renderers) {
        r.renderCount = 0;
      }
    },
  };
}

function makePayload(
  xs: readonly number[],
  ys: readonly number[],
  xOrigin: number,
  yUnit = "dBm",
): SpectrumDataPayload {
  const payload = createSpectrumDataPayload({
    capacity: Math.max(1, xs.length),
    xOrigin,
    xUnit: "nm",
    yUnit,
  });
  for (let i = 0; i < xs.length; i += 1) {
    payload.x[i] = xs[i]! - xOrigin;
    payload.y[i] = ys[i]!;
  }
  if (xs.length > 0) {
    commitPayloadRevision(payload, xs.length);
  }
  return payload;
}

function dispatchPointer(
  target: EventTarget,
  type: "pointerenter" | "pointermove" | "pointerleave" | "pointercancel",
  clientX: number,
  clientY: number,
): void {
  const event = new PointerEvent(type, {
    bubbles: type !== "pointerenter" && type !== "pointerleave",
    clientX,
    clientY,
    pointerId: 1,
    pointerType: "mouse",
  });
  target.dispatchEvent(event);
}

function parseTranslate3d(transform: string): { x: number; y: number } {
  const match = /translate3d\(\s*([+-]?\d+(?:\.\d+)?)px\s*,\s*([+-]?\d+(?:\.\d+)?)px\s*,\s*0(?:px)?\s*\)/.exec(
    transform,
  );
  expect(match, `expected translate3d in "${transform}"`).not.toBeNull();
  return {
    x: Number.parseFloat(match![1]!),
    y: Number.parseFloat(match![2]!),
  };
}

describe("CrosshairOverlay and CrosshairController (DOM)", () => {
  it("mounts canonical data-trace-kit-* DOM, clips to plot area, uses translate3d, and emits zero tooltip text nodes", () => {
    const chart = createChart({ width: 800, height: 400, dpr: 1, rectLeft: 100, rectTop: 50 });
    const xs = Array.from({ length: 21 }, (_, i) => 1540 + i);
    const ys = xs.map((x) => -40 + (x - 1540));
    chart.controller.setData(makePayload(xs, ys, 1540));
    chart.controller.setDomain(1540, 1560, -50, 0);
    chart.resetRenders();

    const crosshair = createCrosshairController({
      controller: chart.controller,
    });
    activeCleanups.push(() => crosshair.dispose());

    const overlay = chart.container.querySelector<HTMLDivElement>(
      '[data-trace-kit-overlay="crosshair"]',
    );
    expect(overlay).not.toBeNull();
    // Trailing sibling after managed canvas
    expect(chart.container.lastElementChild).toBe(overlay);
    expect(overlay!.style.position).toBe("absolute");
    expect(overlay!.style.pointerEvents).toBe("none");
    expect(overlay!.style.overflow).toBe("hidden");
    expect(overlay!.style.zIndex).toBe(String(DEFAULT_CROSSHAIR_STYLE.zIndex));
    expect(overlay!.style.display).toBe("none");

    const vLine = overlay!.querySelector<HTMLDivElement>('[data-trace-kit-crosshair="v"]');
    const hLine = overlay!.querySelector<HTMLDivElement>('[data-trace-kit-crosshair="h"]');
    expect(vLine).not.toBeNull();
    expect(hLine).not.toBeNull();

    // Hover at physical x = 1550.0 (exact plot midpoint: cssX = 80 + 350 = 430 => clientX = 530)
    const devX = projectAbsoluteX(chart.controller.transform, 1550);
    const clientX = 100 + devX;
    const clientY = 50 + 20 + 165;
    dispatchPointer(chart.container, "pointerenter", clientX, clientY);
    dispatchPointer(chart.container, "pointermove", clientX, clientY);

    expect(overlay!.style.display).toBe("block");
    expect(vLine!.style.display).toBe("block");
    expect(hLine!.style.display).toBe("block");
    const vPos = parseTranslate3d(vLine!.style.transform);
    expect(vPos.x).toBeCloseTo(350, 3);
    expect(vPos.y).toBe(0);

    const hPos = parseTranslate3d(hLine!.style.transform);
    expect(hPos.x).toBe(0);
    expect(hPos.y).toBeCloseTo(165, 3);

    const dots = overlay!.querySelectorAll<HTMLDivElement>('[data-trace-kit-crosshair="dot"]');
    expect(dots.length).toBe(1);
    expect(dots[0]!.style.display).toBe("block");
    expect(dots[0]!.getAttribute("data-trace-kit-trace-id")).toBe("primary");
    parseTranslate3d(dots[0]!.style.transform);

    // Headless: zero floating text tooltip nodes
    expect(overlay!.textContent).toBe("");
    expect(chart.totalRenders()).toBe(0);
  });

  it("synchronizes 4 heterogeneous charts (Canvas2D linear, WebGL2 log10 with y<=0 hiding, multi-trace with NaN gap, zoomed window) with 0 repaints across 1,000 sweeps", () => {
    const bus = createCrosshairSyncBus({ groupId: "photonic-4" });
    activeCleanups.push(() => bus.dispose());

    // Chart 1: Canvas2D linear dBm [1540, 1560]
    const chart1 = createChart({
      mode: "canvas2d",
      width: 800,
      height: 400,
      dpr: 1,
      rectLeft: 0,
      rectTop: 0,
    });
    const xs1 = Array.from({ length: 21 }, (_, i) => 1540 + i);
    const ys1 = xs1.map((x) => -60 + (x - 1540) * 2);
    chart1.controller.setData(makePayload(xs1, ys1, 1540, "dBm"));
    chart1.controller.setDomain(1540, 1560, -80, 0);

    // Chart 2: WebGL2 log10 mW [1540, 1560], with y <= 0 at x = 1545 and positive at x = 1550
    const logAxes: readonly YAxisRegistration[] = [
      { id: "mw", scaleKind: Y_SCALE_KIND_LOG, domainMin: 0.01, domainMax: 100, side: AXIS_SIDE_LEFT },
    ];
    const chart2 = createChart({
      mode: "webgl2",
      yAxes: logAxes,
      width: 800,
      height: 400,
      dpr: 1,
      rectLeft: 0,
      rectTop: 0,
    });
    const ys2 = xs1.map((x) => (x === 1545 ? -1 : x === 1550 ? 10 : 1));
    chart2.controller.setData(makePayload(xs1, ys2, 1540, "mW"));
    chart2.controller.setDomain(1540, 1560, 0.01, 100);

    // Chart 3: Canvas2D multi-trace with linear + log10 Y axes and NaN gap at x = 1550 on trace-gap
    const multiAxes: readonly YAxisRegistration[] = [
      { id: "lin", scaleKind: Y_SCALE_KIND_LINEAR, domainMin: -10, domainMax: 10, side: AXIS_SIDE_LEFT },
      { id: "log", scaleKind: Y_SCALE_KIND_LOG, domainMin: 0.1, domainMax: 100, side: AXIS_SIDE_LEFT },
    ];
    const chart3 = createChart({
      mode: "canvas2d",
      yAxes: multiAxes,
      width: 800,
      height: 400,
      dpr: 1,
      rectLeft: 0,
      rectTop: 0,
    });
    const xs3 = Array.from({ length: 11 }, (_, i) => 1545 + i);
    const traceGap = makePayload(
      xs3,
      xs3.map((x) => (x === 1550 ? Number.NaN : 2)),
      1545,
      "rad",
    );
    const traceLog = makePayload(
      xs3,
      xs3.map(() => 10),
      1545,
      "mW",
    );
    const collection = createTraceCollection(
      [
        { id: "phase-gap", payload: traceGap, yAxisId: "lin", style: { color: "#ff0000" } },
        { id: "power-log", payload: traceLog, yAxisId: "log", style: { color: "#00ff00" } },
      ],
      multiAxes,
      1545,
      1555,
    );
    chart3.controller.setTraces(collection);
    chart3.controller.setDomain(1545, 1555, -10, 10);

    // Chart 4: Canvas2D independently zoomed [1552, 1558]
    const chart4 = createChart({
      mode: "canvas2d",
      width: 800,
      height: 400,
      dpr: 1,
      rectLeft: 0,
      rectTop: 0,
    });
    const xs4 = Array.from({ length: 7 }, (_, i) => 1552 + i);
    chart4.controller.setData(makePayload(xs4, xs4.map(() => 5), 1552, "ps"));
    chart4.controller.setDomain(1552, 1558, 0, 10);

    let lastReadout3: { active: boolean; isGap0: boolean; found1: boolean; entryCount: number } | null = null;
    let lastReadout4: { active: boolean; inBounds0: boolean; entryCount: number } | null = null;

    const xh1 = createCrosshairController({ controller: chart1.controller, bus, sourceId: "c1" });
    const xh2 = createCrosshairController({ controller: chart2.controller, bus, sourceId: "c2" });
    const xh3 = createCrosshairController({
      controller: chart3.controller,
      bus,
      sourceId: "c3",
      onReadout: (ev) => {
        lastReadout3 = {
          active: ev.active,
          isGap0: ev.entries[0]?.isGap ?? false,
          found1: ev.entries[1]?.found ?? false,
          entryCount: ev.entryCount,
        };
      },
    });
    const xh4 = createCrosshairController({
      controller: chart4.controller,
      bus,
      sourceId: "c4",
      onReadout: (ev) => {
        lastReadout4 = {
          active: ev.active,
          inBounds0: ev.entries[0]?.inBounds ?? true,
          entryCount: ev.entryCount,
        };
      },
    });
    activeCleanups.push(() => {
      xh1.dispose();
      xh2.dispose();
      xh3.dispose();
      xh4.dispose();
    });

    chart1.resetRenders();
    chart2.resetRenders();
    chart3.resetRenders();
    chart4.resetRenders();

    // Hover Chart 1 at physical x = 1550.0
    const hoverX1550 = projectAbsoluteX(chart1.controller.transform, 1550);
    dispatchPointer(chart1.container, "pointerenter", hoverX1550, 200);
    dispatchPointer(chart1.container, "pointermove", hoverX1550, 200);

    // Charts 1, 2, 3 show aligned vertical hairlines
    const v1 = chart1.container.querySelector<HTMLDivElement>('[data-trace-kit-crosshair="v"]')!;
    const v2 = chart2.container.querySelector<HTMLDivElement>('[data-trace-kit-crosshair="v"]')!;
    const v3 = chart3.container.querySelector<HTMLDivElement>('[data-trace-kit-crosshair="v"]')!;
    const overlay4 = chart4.container.querySelector<HTMLDivElement>('[data-trace-kit-overlay="crosshair"]')!;

    expect(v1.style.display).toBe("block");
    expect(v2.style.display).toBe("block");
    expect(v3.style.display).toBe("block");
    expect(parseTranslate3d(v1.style.transform).x).toBeCloseTo(
      projectAbsoluteX(chart1.controller.transform, 1550) - PLOT_INSET_LEFT,
      3,
    );
    expect(parseTranslate3d(v2.style.transform).x).toBeCloseTo(
      projectAbsoluteX(chart2.controller.transform, 1550) - PLOT_INSET_LEFT,
      3,
    );
    expect(parseTranslate3d(v3.style.transform).x).toBeCloseTo(
      projectAbsoluteX(chart3.controller.transform, 1550) - PLOT_INSET_LEFT,
      3,
    );

    // Chart 2 projects snap dot on log10 scale at y = 10
    const dot2 = chart2.container.querySelector<HTMLDivElement>('[data-trace-kit-crosshair="dot"]')!;
    expect(dot2.style.display).toBe("block");
    const expectedLogY = projectY(chart2.controller.transform, 10) - PLOT_INSET_TOP;
    expect(parseTranslate3d(dot2.style.transform).y + DEFAULT_CROSSHAIR_STYLE.dotRadius).toBeCloseTo(
      expectedLogY,
      2,
    );

    // Chart 3: trace 0 ("phase-gap") has NaN gap -> hidden; trace 1 ("power-log") -> visible with #00ff00
    const dots3 = Array.from(
      chart3.container.querySelectorAll<HTMLDivElement>('[data-trace-kit-crosshair="dot"]'),
    ).filter((d) => d.style.display === "block");
    expect(dots3.length).toBe(1);
    expect(dots3[0]!.getAttribute("data-trace-kit-trace-id")).toBe("power-log");
    expect(lastReadout3).toEqual({ active: true, isGap0: true, found1: true, entryCount: 2 });

    // Chart 4: 1550.0 is outside [1552, 1558] -> overlay hidden, onReadout reports active: true, inBounds: false
    expect(overlay4.style.display).toBe("none");
    expect(lastReadout4).toEqual({ active: true, inBounds0: false, entryCount: 1 });

    // Hover Chart 1 at physical x = 1545.0 -> Chart 2 has y = -1 on log10 axis -> snap dot hidden!
    const hoverX1545 = projectAbsoluteX(chart1.controller.transform, 1545);
    dispatchPointer(chart1.container, "pointermove", hoverX1545, 200);
    const visibleDots2 = Array.from(
      chart2.container.querySelectorAll<HTMLDivElement>('[data-trace-kit-crosshair="dot"]'),
    ).filter((d) => d.style.display === "block");
    expect(visibleDots2.length).toBe(0);

    // 1,000 synced pointermove sweeps across 4 charts -> strictly 0 canvas repaints!
    for (let i = 0; i < 1_000; i += 1) {
      const frac = (i % 100) / 100;
      const clientX = PLOT_INSET_LEFT + frac * (800 - PLOT_INSET_LEFT - PLOT_INSET_RIGHT);
      dispatchPointer(chart1.container, "pointermove", clientX, 200);
    }

    expect(chart1.totalRenders()).toBe(0);
    expect(chart2.totalRenders()).toBe(0);
    expect(chart3.totalRenders()).toBe(0);
    expect(chart4.totalRenders()).toBe(0);
  });

  it("caches getBoundingClientRect() during 500 steady pointermoves and refreshes only after scroll or resize", () => {
    const chart = createChart({ width: 800, height: 400, dpr: 1, rectLeft: 50, rectTop: 25 });
    chart.controller.setData(makePayload([0, 10], [0, 10], 0));
    chart.controller.setDomain(0, 10, 0, 10);

    const scrollTarget = new EventTarget();
    const crosshair = createCrosshairController({
      controller: chart.controller,
      scrollTarget,
    });
    activeCleanups.push(() => crosshair.dispose());

    const rectSpy = chart.rectSpy;
    rectSpy.mockClear();

    // 1 call on pointerenter
    dispatchPointer(chart.container, "pointerenter", 200, 150);
    expect(rectSpy).toHaveBeenCalledTimes(1);

    // 0 calls across 500 steady-state pointermove events
    for (let i = 0; i < 500; i += 1) {
      dispatchPointer(chart.container, "pointermove", 150 + (i % 400), 150);
    }
    expect(rectSpy).toHaveBeenCalledTimes(1);

    // Passive scroll sets rectDirty -> next pointermove refreshes exactly once
    scrollTarget.dispatchEvent(new Event("scroll"));
    dispatchPointer(chart.container, "pointermove", 300, 150);
    expect(rectSpy).toHaveBeenCalledTimes(2);

    // Resize layout change sets rectDirty -> next pointermove refreshes exactly once
    chart.controller.resize(900, 450, 1);
    dispatchPointer(chart.container, "pointermove", 320, 150);
    expect(rectSpy).toHaveBeenCalledTimes(3);
  });

  it("supports x vs xy sync modes, snapToSample, showHorizontal, peer domain/resize repositioning, and hideDuringGesture default", () => {
    const bus = createCrosshairSyncBus();
    activeCleanups.push(() => bus.dispose());

    const chartA = createChart({ width: 800, height: 400, dpr: 1, rectLeft: 0, rectTop: 0 });
    const chartB = createChart({ width: 800, height: 400, dpr: 1, rectLeft: 0, rectTop: 0 });
    chartA.controller.setData(makePayload([1540, 1550, 1560], [-60, -20, -60], 1540));
    chartA.controller.setDomain(1540, 1560, -80, 0);
    chartB.controller.setData(makePayload([1540, 1550, 1560], [-50, -30, -50], 1540));
    chartB.controller.setDomain(1540, 1560, -80, 0);

    const xhA = createCrosshairController({ controller: chartA.controller, bus, sourceId: "A" });
    const xhB = createCrosshairController({ controller: chartB.controller, bus, sourceId: "B" });
    activeCleanups.push(() => {
      xhA.dispose();
      xhB.dispose();
    });

    // Default syncMode is "x": peer B hides horizontal hairline
    expect(xhB.syncMode).toBe("x");
    const hoverX = projectAbsoluteX(chartA.controller.transform, 1550);
    const hoverY = projectY(chartA.controller.transform, -40);
    dispatchPointer(chartA.container, "pointerenter", hoverX, hoverY);
    dispatchPointer(chartA.container, "pointermove", hoverX, hoverY);

    const hA = chartA.container.querySelector<HTMLDivElement>('[data-trace-kit-crosshair="h"]')!;
    const hB = chartB.container.querySelector<HTMLDivElement>('[data-trace-kit-crosshair="h"]')!;
    const vB = chartB.container.querySelector<HTMLDivElement>('[data-trace-kit-crosshair="v"]')!;
    expect(hA.style.display).toBe("block");
    expect(hB.style.display).toBe("none");

    // Switching peer B to syncMode "xy" projects remote Y onto peer horizontal hairline
    xhB.setSyncMode("xy");
    expect(xhB.syncMode).toBe("xy");
    expect(hB.style.display).toBe("block");
    expect(parseTranslate3d(hB.style.transform).y).toBeCloseTo(
      projectY(chartB.controller.transform, -40) - PLOT_INSET_TOP,
      2,
    );

    // Switching peer B back to "x" with showHorizontal: true shows horizontal hairline at peer's snapped sample Y (-30)
    xhB.setOptions({ syncMode: "x", showHorizontal: true });
    expect(hB.style.display).toBe("block");
    expect(parseTranslate3d(hB.style.transform).y).toBeCloseTo(
      projectY(chartB.controller.transform, -30) - PLOT_INSET_TOP,
      2,
    );

    // Peer B domain zoom automatically repositions hairline with 0 extra canvas repaints
    chartB.resetRenders();
    chartB.controller.setDomain(1545, 1555, -80, 0);
    expect(chartB.totalRenders()).toBe(0);
    expect(parseTranslate3d(vB.style.transform).x).toBeCloseTo(
      projectAbsoluteX(chartB.controller.transform, 1550) - PLOT_INSET_LEFT,
      3,
    );

    // snapToSample: false tracks exact pointer X rather than snapping to nearest sample (1550)
    xhA.setOptions({ snapToSample: false });
    const unsnappedX = projectAbsoluteX(chartA.controller.transform, 1548);
    dispatchPointer(chartA.container, "pointermove", unsnappedX, hoverY);
    const vA = chartA.container.querySelector<HTMLDivElement>('[data-trace-kit-crosshair="v"]')!;
    expect(parseTranslate3d(vA.style.transform).x).toBeCloseTo(unsnappedX - PLOT_INSET_LEFT, 2);

    // Default hideDuringGesture: true suppresses overlay and bus publication while gestureActive === true
    const publishSpy = vi.spyOn(bus, "publishCrosshair");
    chartA.controller.setGestureActive(true);
    const overlayA = chartA.container.querySelector<HTMLDivElement>(
      '[data-trace-kit-overlay="crosshair"]',
    )!;
    expect(overlayA.style.display).toBe("none");
    dispatchPointer(chartA.container, "pointermove", hoverX, hoverY);
    expect(publishSpy).toHaveBeenCalledTimes(0);
    expect(overlayA.style.display).toBe("none");

    // Ending gesture resumes normal hover tracking
    chartA.controller.setGestureActive(false);
    dispatchPointer(chartA.container, "pointermove", hoverX, hoverY);
    expect(publishSpy).toHaveBeenCalledTimes(1);
    expect(overlayA.style.display).toBe("block");

    // Peer B pointerleave must NOT clear Chart A's active bus ownership
    dispatchPointer(chartB.container, "pointerleave", 0, 0);
    expect(bus.getCrosshairState().active).toBe(true);
    expect(bus.getCrosshairState().sourceId).toBe("A");

    // Moving Chart A pointer outside plot area (into left Y gutter) clears ownership and hides overlay
    dispatchPointer(chartA.container, "pointermove", 10, hoverY);
    expect(bus.getCrosshairState().active).toBe(false);
    expect(overlayA.style.display).toBe("none");

    // Opt-out hideDuringGesture: false allows hover emission while gestureActive === true
    xhA.setOptions({ hideDuringGesture: false });
    chartA.controller.setGestureActive(true);
    dispatchPointer(chartA.container, "pointermove", hoverX, hoverY);
    expect(bus.getCrosshairState().active).toBe(true);
    expect(overlayA.style.display).toBe("block");

    // Direct clear() releases ownership and hides overlay
    xhA.clear();
    expect(bus.getCrosshairState().active).toBe(false);
    expect(overlayA.style.display).toBe("none");
    chartA.controller.setGestureActive(false);
  });

  it("aligns hairlines accurately at DPR=2 and delivers inactive onReadout on pointerleave", () => {
    const chart = createChart({ width: 800, height: 400, dpr: 2, rectLeft: 40, rectTop: 20 });
    chart.controller.setData(makePayload([1540, 1550, 1560], [-60, -20, -60], 1540));
    chart.controller.setDomain(1540, 1560, -80, 0);

    const events: Array<{ active: boolean; sourceId: string | null; x: number; entryCount: number }> = [];
    const xh = createCrosshairController({
      controller: chart.controller,
      sourceId: "hidpi",
      onReadout: (ev) => {
        events.push({ active: ev.active, sourceId: ev.sourceId, x: ev.x, entryCount: ev.entryCount });
      },
    });
    activeCleanups.push(() => xh.dispose());

    // Physical x = 1550 is midpoint of plot: plotLeft=160px dev (80px CSS), plotWidth=1400px dev (700px CSS) -> CSS x = 80 + 350 = 430
    dispatchPointer(chart.container, "pointerenter", 40 + 430, 20 + 200);
    dispatchPointer(chart.container, "pointermove", 40 + 430, 20 + 200);

    const vLine = chart.container.querySelector<HTMLDivElement>('[data-trace-kit-crosshair="v"]')!;
    expect(vLine.style.display).toBe("block");
    expect(parseTranslate3d(vLine.style.transform).x).toBeCloseTo(350, 2);
    expect(events[events.length - 1]).toEqual({
      active: true,
      sourceId: "hidpi",
      x: 1550,
      entryCount: 1,
    });

    dispatchPointer(chart.container, "pointerleave", 0, 0);
    expect(events[events.length - 1]).toEqual({
      active: false,
      sourceId: null,
      x: Number.NaN,
      entryCount: 0,
    });
  });

  it("supports dynamic setBus / setEnabled without recreating canvases and survives Canvas2D <-> WebGL2 swaps with identical overlay element", () => {
    const busA = createCrosshairSyncBus({ groupId: "a" });
    const busB = createCrosshairSyncBus({ groupId: "b" });
    activeCleanups.push(() => {
      busA.dispose();
      busB.dispose();
    });

    const chart = createChart({ mode: "auto", width: 800, height: 400, dpr: 1, rectLeft: 0, rectTop: 0 });
    chart.controller.setData(makePayload([1540, 1550, 1560], [-40, -20, -40], 1540));
    chart.controller.setDomain(1540, 1560, -80, 0);

    const xh = createCrosshairController({ controller: chart.controller, bus: busA, sourceId: "chart-1" });
    activeCleanups.push(() => xh.dispose());

    const canvasBefore = chart.controller.canvases[0];
    const overlayEl = chart.container.querySelector<HTMLDivElement>(
      '[data-trace-kit-overlay="crosshair"]',
    )!;
    expect(overlayEl).not.toBeNull();

    // Activate on busA, then swap to busB
    busA.publishCrosshair("chart-1", 1550, -30, true);
    expect(busA.getCrosshairState().active).toBe(true);

    xh.setBus(busB);
    expect(busA.getCrosshairState().active).toBe(false);
    expect(xh.bus).toBe(busB);
    expect(chart.controller.canvases[0]).toBe(canvasBefore);

    busB.publishCrosshair("peer-b", 1555, -25, true);
    expect(overlayEl.style.display).toBe("block");

    // setEnabled(false) hides overlay and suppresses emission
    xh.setEnabled(false);
    expect(xh.enabled).toBe(false);
    expect(overlayEl.style.display).toBe("none");
    xh.setEnabled(true);
    expect(xh.enabled).toBe(true);

    // Swap Canvas2D -> WebGL2 -> Canvas2D: overlay element remains strictly === and last in DOM
    chart.controller.setMode("webgl2");
    expect(chart.controller.activeKind).toBe("webgl2");
    expect(chart.controller.canvases.length).toBe(3);
    expect(chart.container.querySelector('[data-trace-kit-overlay="crosshair"]')).toBe(overlayEl);
    expect(chart.container.lastElementChild).toBe(overlayEl);

    chart.controller.setMode("canvas2d");
    expect(chart.controller.activeKind).toBe("canvas2d");
    expect(chart.controller.canvases.length).toBe(1);
    expect(chart.container.querySelector('[data-trace-kit-overlay="crosshair"]')).toBe(overlayEl);
    expect(chart.container.lastElementChild).toBe(overlayEl);
  });

  it("handles createBrowserBroadcastBridge lazily (null when undefined, closes channel once on dispose when available)", () => {
    const bus = createCrosshairSyncBus({ groupId: "bc-test" });
    activeCleanups.push(() => bus.dispose());

    const originalBC = globalThis.BroadcastChannel;
    try {
      // 1. Unsupported environment
      Object.defineProperty(globalThis, "BroadcastChannel", {
        value: undefined,
        configurable: true,
        writable: true,
      });
      expect(createBrowserBroadcastBridge(bus, "trace-kit-sync")).toBeNull();

      // 2. Instrumented BroadcastChannel environment
      const createdNames: string[] = [];
      let closeCalls = 0;
      const listeners = new Set<(event: MessageEvent) => void>();

      class FakeBroadcastChannel {
        readonly name: string;
        constructor(name: string) {
          this.name = name;
          createdNames.push(name);
        }
        postMessage(): void {}
        addEventListener(type: string, listener: (event: MessageEvent) => void): void {
          if (type === "message") listeners.add(listener);
        }
        removeEventListener(type: string, listener: (event: MessageEvent) => void): void {
          if (type === "message") listeners.delete(listener);
        }
        close(): void {
          closeCalls += 1;
        }
      }

      Object.defineProperty(globalThis, "BroadcastChannel", {
        value: FakeBroadcastChannel,
        configurable: true,
        writable: true,
      });

      const bridge = createBrowserBroadcastBridge(bus, "trace-kit-sync");
      expect(bridge).not.toBeNull();
      expect(createdNames).toEqual(["trace-kit-sync"]);
      expect(listeners.size).toBe(1);

      bridge!.dispose();
      bridge!.dispose();
      expect(closeCalls).toBe(1);
      expect(listeners.size).toBe(0);
      expect(bridge!.disposed).toBe(true);
    } finally {
      Object.defineProperty(globalThis, "BroadcastChannel", {
        value: originalBC,
        configurable: true,
        writable: true,
      });
    }
  });

  it("makes CrosshairController.dispose() idempotent with 0 leaked listeners, 0 pending rAFs, 0 bus listeners, and 0 overlay nodes", () => {
    const bus = createCrosshairSyncBus();
    activeCleanups.push(() => bus.dispose());
    const chart = createChart({ width: 800, height: 400, dpr: 1, rectLeft: 0, rectTop: 0 });
    chart.controller.setData(makePayload([0, 10], [0, 10], 0));
    chart.controller.setDomain(0, 10, 0, 10);

    let netContainerListeners = 0;
    const origAdd = chart.container.addEventListener.bind(chart.container);
    const origRemove = chart.container.removeEventListener.bind(chart.container);
    vi.spyOn(chart.container, "addEventListener").mockImplementation((type, listener, opts) => {
      netContainerListeners += 1;
      origAdd(type, listener, opts);
    });
    vi.spyOn(chart.container, "removeEventListener").mockImplementation((type, listener, opts) => {
      netContainerListeners -= 1;
      origRemove(type, listener, opts);
    });

    const scrollTarget = new EventTarget();
    let netScrollListeners = 0;
    const origScrollAdd = scrollTarget.addEventListener.bind(scrollTarget);
    const origScrollRemove = scrollTarget.removeEventListener.bind(scrollTarget);
    vi.spyOn(scrollTarget, "addEventListener").mockImplementation((type, listener, opts) => {
      netScrollListeners += 1;
      origScrollAdd(type, listener, opts);
    });
    vi.spyOn(scrollTarget, "removeEventListener").mockImplementation((type, listener, opts) => {
      netScrollListeners -= 1;
      origScrollRemove(type, listener, opts);
    });

    const pendingRafs = new Set<number>();
    let nextRafId = 1;
    const readouts: CrosshairReadoutEvent[] = [];

    const xh = createCrosshairController({
      controller: chart.controller,
      bus,
      sourceId: "disposable",
      scrollTarget,
      requestAnimationFrame: () => {
        const id = nextRafId++;
        pendingRafs.add(id);
        return id;
      },
      cancelAnimationFrame: (id) => {
        pendingRafs.delete(id);
      },
      onReadout: (ev) => readouts.push({ ...ev }),
    });

    expect(bus.listenerCount).toBe(1);
    expect(netContainerListeners).toBeGreaterThan(0);
    expect(netScrollListeners).toBe(1);

    // Activate local hover
    dispatchPointer(chart.container, "pointerenter", 300, 150);
    dispatchPointer(chart.container, "pointermove", 300, 150);
    expect(bus.getCrosshairState().active).toBe(true);
    expect(bus.getCrosshairState().sourceId).toBe("disposable");

    const clearSpy = vi.spyOn(bus, "clearCrosshair");

    // Double dispose
    xh.dispose();
    xh.dispose();

    expect(xh.disposed).toBe(true);
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(bus.getCrosshairState().active).toBe(false);
    expect(bus.listenerCount).toBe(0);
    expect(netContainerListeners).toBe(0);
    expect(netScrollListeners).toBe(0);
    expect(pendingRafs.size).toBe(0);
    expect(chart.container.querySelector('[data-trace-kit-overlay="crosshair"]')).toBeNull();

    // Post-dispose calls are safe no-ops
    expect(() => {
      xh.setEnabled(true);
      xh.setBus(bus);
      xh.setSyncMode("xy");
      xh.setOptions({ snapToSample: false });
      xh.reposition();
      xh.clear();
    }).not.toThrow();
    expect(chart.container.querySelector('[data-trace-kit-overlay="crosshair"]')).toBeNull();
    expect(bus.listenerCount).toBe(0);
  });

  it("supports direct createCrosshairOverlay({ container, style }) options contract", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    activeCleanups.push(() => container.remove());

    const overlay = createCrosshairOverlay({
      container,
      style: { lineColor: "#ff00ff", zIndex: 42 },
    });

    expect(overlay.element.getAttribute("data-trace-kit-overlay")).toBe("crosshair");
    expect(overlay.element.style.zIndex).toBe("42");
    expect(overlay.disposed).toBe(false);

    overlay.setPlotRect(80, 20, 700, 330);
    overlay.setLines(true, 100, true, 50);
    overlay.setDot(0, 100, 50, "#00ff00", "t0");
    overlay.commitDots(1);
    expect(overlay.visible).toBe(true);

    overlay.hide();
    expect(overlay.visible).toBe(false);

    overlay.dispose();
    overlay.dispose();
    expect(overlay.disposed).toBe(true);
    expect(container.querySelector('[data-trace-kit-overlay="crosshair"]')).toBeNull();
  });
});
