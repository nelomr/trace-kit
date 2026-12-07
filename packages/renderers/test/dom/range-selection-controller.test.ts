/** @vitest-environment happy-dom */
import {
  AXIS_SIDE_LEFT,
  Y_SCALE_KIND_LINEAR,
  Y_SCALE_KIND_LOG,
  createCrosshairSyncBus,
  createViewportTransform,
  projectAbsoluteX,
  projectY,
  snapshotRangeState,
  type SpectrumDataPayload,
  type TraceCollection,
  type ViewportTransform,
  type YAxisRegistration,
} from "@nmdevs/trace-kit-core";
import { afterEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type { FigureRenderer, FigureRendererKind } from "../../src/figure-renderer.js";
import {
  createCrosshairController,
  createRangeSelectionController,
  createSpectrumEngineController,
  createViewportInteractionController,
  type BrushCancelReason,
  type BrushStateChangeEvent,
  type InteractionDragMode,
  type RangeSelectionEvent,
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
  #xOrigin = 1550;
  #xMin = 1550;
  #xMax = 1590;
  #yMin = -60;
  #yMax = 0;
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
    const primaryAxis =
      this.#yAxes !== undefined && this.#yAxes.length > 0 ? this.#yAxes[0] : undefined;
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
  readonly rectLeft: number;
  readonly rectTop: number;
  readonly totalRenders: () => number;
  readonly resetRenders: () => void;
}

const activeCleanups: Array<() => void> = [];

afterEach(() => {
  while (activeCleanups.length > 0) {
    activeCleanups.pop()?.();
  }
});

function createChart(
  options: {
    width?: number;
    height?: number;
    dpr?: number;
    mode?: "auto" | "canvas2d" | "webgl2";
    yAxes?: readonly YAxisRegistration[];
    rectLeft?: number;
    rectTop?: number;
    xMin?: number;
    xMax?: number;
    yMin?: number;
    yMax?: number;
  } = {},
): MountedChart {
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
    mode: options.mode ?? "canvas2d",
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
  const defaultYMin = options.yAxes?.[0]?.domainMin ?? -60;
  const defaultYMax = options.yAxes?.[0]?.domainMax ?? 0;
  controller.setDomain(
    options.xMin ?? 1550,
    options.xMax ?? 1590,
    options.yMin ?? defaultYMin,
    options.yMax ?? defaultYMax,
  );

  activeCleanups.push(() => {
    controller.dispose();
    container.remove();
  });

  return {
    container,
    controller,
    renderers,
    rectSpy,
    rectLeft,
    rectTop,
    totalRenders: () => renderers.reduce((sum, r) => sum + r.renderCount, 0),
    resetRenders: () => {
      for (const r of renderers) {
        r.renderCount = 0;
      }
    },
  };
}

function dispatchPointer(
  target: EventTarget,
  type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel" | "lostpointercapture",
  init: {
    clientX?: number;
    clientY?: number;
    pointerId?: number;
    button?: number;
    pointerType?: string;
    altKey?: boolean;
    shiftKey?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
  } = {},
): PointerEvent {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    pointerId: init.pointerId ?? 1,
    button: init.button ?? 0,
    pointerType: init.pointerType ?? "mouse",
    altKey: init.altKey ?? false,
    shiftKey: init.shiftKey ?? false,
    ctrlKey: init.ctrlKey ?? false,
    metaKey: init.metaKey ?? false,
  });
  target.dispatchEvent(event);
  return event;
}

function dispatchWheel(
  target: EventTarget,
  init: {
    clientX?: number;
    clientY?: number;
    deltaX?: number;
    deltaY?: number;
    deltaMode?: number;
    altKey?: boolean;
    shiftKey?: boolean;
    ctrlKey?: boolean;
  } = {},
): WheelEvent {
  const clientX = init.clientX ?? 0;
  const clientY = init.clientY ?? 0;
  const shiftKey = init.shiftKey ?? false;
  const altKey = init.altKey ?? false;
  const ctrlKey = init.ctrlKey ?? false;
  const event = new WheelEvent("wheel", {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    deltaX: init.deltaX ?? 0,
    deltaY: init.deltaY ?? 0,
    deltaMode: init.deltaMode ?? 0,
    shiftKey,
    altKey,
    ctrlKey,
  });
  if (typeof event.clientX !== "number") {
    Object.defineProperties(event, {
      clientX: { value: clientX, configurable: true },
      clientY: { value: clientY, configurable: true },
      shiftKey: { value: shiftKey, configurable: true },
      altKey: { value: altKey, configurable: true },
      ctrlKey: { value: ctrlKey, configurable: true },
    });
  }
  target.dispatchEvent(event);
  return event;
}

function cloneRangeEvent(ev: RangeSelectionEvent): RangeSelectionEvent {
  return {
    active: ev.active,
    phase: ev.phase,
    sourceId: ev.sourceId,
    isLocal: ev.isLocal,
    xMin: ev.xMin,
    xMax: ev.xMax,
    yMin: ev.yMin,
    yMax: ev.yMax,
    hasY: ev.hasY,
    seq: ev.seq,
  };
}

function parsePx(value: string): number {
  return Number.parseFloat(value);
}

function parseTranslate3d(transform: string): { x: number; y: number } {
  const match = /translate3d\(\s*([-\d.eE]+)px,\s*([-\d.eE]+)px,\s*0(?:px)?\s*\)/.exec(transform);
  if (match === null) {
    throw new Error(`Expected translate3d transform, got: ${transform}`);
  }
  return { x: Number(match[1]), y: Number(match[2]) };
}

describe("ViewportInteractionController brush arbitration (Step 13.3)", () => {
  it("yields Alt+drag (default yieldAltDrag: true) and dragMode='brush' inside plot while Shift+drag still box-zooms across all modes", () => {
    const chart = createChart();
    const captureSpy = vi.fn();
    chart.container.setPointerCapture = captureSpy;
    chart.container.releasePointerCapture = vi.fn();

    const interaction = createViewportInteractionController({
      controller: chart.controller,
      dragMode: "pan",
    });
    activeCleanups.push(() => interaction.dispose());

    const plotX = chart.rectLeft + 200;
    const plotY = chart.rectTop + 150;

    // 1. dragMode: "pan" + Alt+pointerdown -> yields (idle, no capture, gestureActive false)
    dispatchPointer(chart.container, "pointerdown", {
      clientX: plotX,
      clientY: plotY,
      altKey: true,
    });
    expect(interaction.state).toBe("idle");
    expect(chart.controller.gestureActive).toBe(false);
    expect(captureSpy).not.toHaveBeenCalled();

    // 2. dragMode: "box-zoom" + Alt+pointerdown -> yields
    interaction.setDragMode("box-zoom");
    dispatchPointer(chart.container, "pointerdown", {
      clientX: plotX,
      clientY: plotY,
      altKey: true,
    });
    expect(interaction.state).toBe("idle");
    expect(chart.controller.gestureActive).toBe(false);
    expect(captureSpy).not.toHaveBeenCalled();

    // 3. dragMode: "brush" + unmodified pointerdown -> yields
    const brushMode: InteractionDragMode = "brush";
    interaction.setDragMode(brushMode);
    expect(interaction.dragMode).toBe("brush");
    dispatchPointer(chart.container, "pointerdown", {
      clientX: plotX,
      clientY: plotY,
    });
    expect(interaction.state).toBe("idle");
    expect(chart.controller.gestureActive).toBe(false);
    expect(captureSpy).not.toHaveBeenCalled();

    // 4. dragMode: "brush" + Shift+pointerdown -> still enters box-pending!
    dispatchPointer(chart.container, "pointerdown", {
      clientX: plotX,
      clientY: plotY,
      shiftKey: true,
    });
    expect(interaction.state).toBe("box-pending");
    expect(chart.controller.gestureActive).toBe(true);
    expect(captureSpy).toHaveBeenCalledTimes(1);
    dispatchPointer(chart.container, "pointerup", {
      clientX: plotX,
      clientY: plotY,
      shiftKey: true,
    });
    expect(interaction.state).toBe("idle");
    expect(chart.controller.gestureActive).toBe(false);
  });

  it("honors yieldAltDrag: false in pan/box-zoom modes and keeps x-gutter/y-gutter drags owned by ViewportInteractionController", () => {
    const chart = createChart();
    const interaction = createViewportInteractionController({
      controller: chart.controller,
      dragMode: "pan",
      yieldAltDrag: false,
    });
    activeCleanups.push(() => interaction.dispose());

    const plotX = chart.rectLeft + 200;
    const plotY = chart.rectTop + 150;

    // yieldAltDrag: false -> Alt+drag in pan mode starts panning
    dispatchPointer(chart.container, "pointerdown", {
      clientX: plotX,
      clientY: plotY,
      altKey: true,
    });
    expect(interaction.state).toBe("panning");
    expect(chart.controller.gestureActive).toBe(true);
    dispatchPointer(chart.container, "pointerup", {
      clientX: plotX,
      clientY: plotY,
      altKey: true,
    });
    expect(interaction.state).toBe("idle");

    // In dragMode: "brush", x-gutter and y-gutter drags stay owned by ViewportInteractionController
    interaction.setDragMode("brush");
    dispatchPointer(chart.container, "pointerdown", {
      clientX: chart.rectLeft + 200,
      clientY: chart.rectTop + 370,
    });
    expect(interaction.state).toBe("panning");
    dispatchPointer(chart.container, "pointerup", {
      clientX: chart.rectLeft + 200,
      clientY: chart.rectTop + 370,
    });
    expect(interaction.state).toBe("idle");

    dispatchPointer(chart.container, "pointerdown", {
      clientX: chart.rectLeft + 40,
      clientY: chart.rectTop + 150,
    });
    expect(interaction.state).toBe("panning");
    dispatchPointer(chart.container, "pointerup", {
      clientX: chart.rectLeft + 40,
      clientY: chart.rectTop + 150,
    });
    expect(interaction.state).toBe("idle");
  });

  it("cancels trailing wheel-settle timer and releases gestureActive before yielding to brush, and ignores wheel ticks while external gestureActive is true", () => {
    const chart = createChart();
    const timers = new Map<number, () => void>();
    let nextTimerId = 1;
    const clearedTimers: number[] = [];

    const interaction = createViewportInteractionController({
      controller: chart.controller,
      dragMode: "brush",
      settleDebounceMs: 120,
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      setTimeout: (cb) => {
        const id = nextTimerId++;
        timers.set(id, cb);
        return id;
      },
      clearTimeout: (id) => {
        clearedTimers.push(id);
        timers.delete(id);
      },
    });
    activeCleanups.push(() => interaction.dispose());

    const plotX = chart.rectLeft + 200;
    const plotY = chart.rectTop + 150;

    dispatchWheel(chart.container, {
      clientX: plotX,
      clientY: plotY,
      deltaY: -100,
    });
    expect(interaction.state).toBe("wheeling");
    expect(chart.controller.gestureActive).toBe(true);
    expect(timers.size).toBe(1);

    dispatchPointer(chart.container, "pointerdown", {
      clientX: plotX,
      clientY: plotY,
    });
    expect(interaction.state).toBe("idle");
    expect(chart.controller.gestureActive).toBe(false);
    expect(timers.size).toBe(0);
    expect(clearedTimers.length).toBeGreaterThanOrEqual(1);

    chart.controller.setGestureActive(true);
    const domainBeforeWheel = { ...chart.controller.domain };
    const wheelEvent = dispatchWheel(chart.container, {
      clientX: plotX,
      clientY: plotY,
      deltaY: -120,
    });
    expect(wheelEvent.defaultPrevented).toBe(true);
    expect(interaction.state).toBe("idle");
    expect(chart.controller.gestureActive).toBe(true);
    expect(chart.controller.domain).toEqual(domainBeforeWheel);

    chart.controller.setGestureActive(false);
  });
});

describe("RangeSelectionController (Step 13.3)", () => {
  it("completes idle -> armed -> brushing -> selected with normalized physical X bounds and gestureActive discipline", () => {
    const chart = createChart();
    const bus = createCrosshairSyncBus({ groupId: "brush-basic" });
    activeCleanups.push(() => bus.dispose());

    const states: BrushStateChangeEvent[] = [];
    const ranges: RangeSelectionEvent[] = [];
    const rangeCtrl = createRangeSelectionController({
      controller: chart.controller,
      bus,
      sourceId: "chart-1",
      trigger: "primary",
      mode: "x",
      onStateChange: (ev) => states.push({ ...ev }),
      onRangeChange: (ev) => ranges.push(cloneRangeEvent(ev)),
    });
    activeCleanups.push(() => rangeCtrl.dispose());

    expect(rangeCtrl.state).toBe("idle");
    expect(rangeCtrl.sourceId).toBe("chart-1");
    expect(rangeCtrl.mode).toBe("x");
    expect(rangeCtrl.syncMode).toBe("x");
    expect(rangeCtrl.trigger).toBe("primary");
    expect(rangeCtrl.enabled).toBe(true);
    expect(rangeCtrl.active).toBe(false);
    expect(rangeCtrl.disposed).toBe(false);

    chart.resetRenders();
    const x0 = chart.rectLeft + PLOT_INSET_LEFT + 100;
    const y0 = chart.rectTop + PLOT_INSET_TOP + 100;
    dispatchPointer(chart.container, "pointerdown", { clientX: x0, clientY: y0, pointerId: 1 });
    expect(rangeCtrl.state).toBe("armed");
    expect(chart.controller.gestureActive).toBe(true);

    dispatchPointer(chart.container, "pointermove", {
      clientX: x0 + 60,
      clientY: y0 + 10,
      pointerId: 1,
    });
    expect(rangeCtrl.state).toBe("brushing");
    expect(chart.controller.gestureActive).toBe(true);
    expect(bus.getRangeState().phase).toBe("brushing");

    dispatchPointer(chart.container, "pointerup", {
      clientX: x0 + 140,
      clientY: y0 + 10,
      pointerId: 1,
    });
    expect(rangeCtrl.state).toBe("selected");
    expect(rangeCtrl.active).toBe(true);
    expect(chart.controller.gestureActive).toBe(false);
    expect(chart.totalRenders()).toBe(0);

    expect(states).toEqual([
      { previousState: "idle", state: "armed", cancelReason: null },
      { previousState: "armed", state: "brushing", cancelReason: null },
      { previousState: "brushing", state: "selected", cancelReason: null },
    ]);

    const committed = ranges.at(-1)!;
    expect(committed.active).toBe(true);
    expect(committed.phase).toBe("committed");
    expect(committed.isLocal).toBe(true);
    expect(committed.hasY).toBe(false);
    expect(committed.xMin).toBeGreaterThanOrEqual(1550);
    expect(committed.xMax).toBeLessThanOrEqual(1590);
    expect(committed.xMin).toBeLessThan(committed.xMax);
    expect(Number.isNaN(committed.yMin)).toBe(true);
    expect(Number.isNaN(committed.yMax)).toBe(true);

    const band = chart.container.querySelector<HTMLDivElement>('[data-trace-kit-selection="band"]')!;
    expect(band.getAttribute("data-trace-kit-selection-phase")).toBe("committed");
  });

  it("enforces axis-aware drag threshold (vertical jitter in 'x' mode never brushes) and clearOnClick true vs false on sub-threshold", () => {
    const chart = createChart();
    const bus = createCrosshairSyncBus({ groupId: "sub-threshold" });
    activeCleanups.push(() => bus.dispose());

    const states: BrushStateChangeEvent[] = [];
    const rangeCtrl = createRangeSelectionController({
      controller: chart.controller,
      bus,
      sourceId: "c1",
      trigger: "primary",
      mode: "x",
      minBrushSizeCss: 4,
      onStateChange: (ev) => states.push({ ...ev }),
    });
    activeCleanups.push(() => rangeCtrl.dispose());

    // Vertical-only jitter (|dx|=1 < 4, |dy|=70) in "x" mode must stay armed and cancel sub-threshold
    const startX = chart.rectLeft + 200;
    const startY = chart.rectTop + 150;
    dispatchPointer(chart.container, "pointerdown", { clientX: startX, clientY: startY });
    dispatchPointer(chart.container, "pointermove", { clientX: startX + 1, clientY: startY + 70 });
    expect(rangeCtrl.state).toBe("armed");
    dispatchPointer(chart.container, "pointerup", { clientX: startX + 1, clientY: startY + 70 });
    expect(rangeCtrl.state).toBe("idle");
    expect(bus.getRangeState().active).toBe(false);
    expect(states).toEqual([
      { previousState: "idle", state: "armed", cancelReason: null },
      { previousState: "armed", state: "cancelled", cancelReason: "sub-threshold" },
      { previousState: "cancelled", state: "idle", cancelReason: null },
    ]);

    // Commit a selection, then sub-threshold click with clearOnClick: true (default) dismisses it
    expect(rangeCtrl.setRange(1560, 1570)).toBe(true);
    expect(rangeCtrl.state).toBe("selected");
    states.length = 0;

    dispatchPointer(chart.container, "pointerdown", { clientX: startX, clientY: startY });
    dispatchPointer(chart.container, "pointermove", { clientX: startX + 2, clientY: startY });
    dispatchPointer(chart.container, "pointerup", { clientX: startX + 2, clientY: startY });
    expect(states).toEqual([
      { previousState: "selected", state: "armed", cancelReason: null },
      { previousState: "armed", state: "cancelled", cancelReason: "sub-threshold" },
      { previousState: "cancelled", state: "idle", cancelReason: null },
    ]);
    expect(bus.getRangeState().active).toBe(false);
    expect(chart.controller.gestureActive).toBe(false);

    // With clearOnClick: false, sub-threshold click preserves prior committed selection
    rangeCtrl.setOptions({ clearOnClick: false });
    expect(rangeCtrl.setRange(1560, 1570)).toBe(true);
    states.length = 0;

    dispatchPointer(chart.container, "pointerdown", { clientX: startX, clientY: startY });
    dispatchPointer(chart.container, "pointermove", { clientX: startX + 2, clientY: startY });
    dispatchPointer(chart.container, "pointerup", { clientX: startX + 2, clientY: startY });
    expect(states).toEqual([
      { previousState: "selected", state: "armed", cancelReason: null },
      { previousState: "armed", state: "cancelled", cancelReason: "sub-threshold" },
      { previousState: "cancelled", state: "selected", cancelReason: null },
    ]);
    expect(bus.getRangeState().active).toBe(true);
    expect(bus.getRangeState().xMin).toBe(1560);
    expect(bus.getRangeState().xMax).toBe(1570);
  });

  it("handles all 4 drag quadrants, outside-plot clamping, and Y_SCALE_KIND_LOG in 'xy' mode", () => {
    const logAxes: readonly YAxisRegistration[] = [
      { id: "mw", scaleKind: Y_SCALE_KIND_LOG, domainMin: 1e-6, domainMax: 1, side: AXIS_SIDE_LEFT },
    ];
    const chart = createChart({ yAxes: logAxes });
    const events: RangeSelectionEvent[] = [];
    const rangeCtrl = createRangeSelectionController({
      controller: chart.controller,
      trigger: "primary",
      mode: "xy",
      onRangeChange: (ev) => events.push(cloneRangeEvent(ev)),
    });
    activeCleanups.push(() => rangeCtrl.dispose());

    const x1 = chart.rectLeft + PLOT_INSET_LEFT + 120;
    const x2 = chart.rectLeft + PLOT_INSET_LEFT + 320;
    const y1 = chart.rectTop + PLOT_INSET_TOP + 60;
    const y2 = chart.rectTop + PLOT_INSET_TOP + 220;

    // Test all 4 drag directions produce identical normalized physical bounds
    const quadrants = [
      [x1, y1, x2, y2], // TL -> BR
      [x2, y1, x1, y2], // TR -> BL
      [x1, y2, x2, y1], // BL -> TR
      [x2, y2, x1, y1], // BR -> TL
    ] as const;

    const committedBounds: Array<{ xMin: number; xMax: number; yMin: number; yMax: number }> = [];
    for (const [sx, sy, ex, ey] of quadrants) {
      dispatchPointer(chart.container, "pointerdown", { clientX: sx, clientY: sy });
      dispatchPointer(chart.container, "pointermove", { clientX: ex, clientY: ey });
      dispatchPointer(chart.container, "pointerup", { clientX: ex, clientY: ey });
      const last = events.at(-1)!;
      expect(last.phase).toBe("committed");
      expect(last.hasY).toBe(true);
      expect(last.xMin).toBeLessThan(last.xMax);
      expect(last.yMin).toBeGreaterThan(0);
      expect(last.yMin).toBeLessThan(last.yMax);
      committedBounds.push({
        xMin: last.xMin,
        xMax: last.xMax,
        yMin: last.yMin,
        yMax: last.yMax,
      });
    }
    for (let i = 1; i < committedBounds.length; i += 1) {
      expect(committedBounds[i]!.xMin).toBeCloseTo(committedBounds[0]!.xMin, 9);
      expect(committedBounds[i]!.xMax).toBeCloseTo(committedBounds[0]!.xMax, 9);
      expect(committedBounds[i]!.yMin).toBeCloseTo(committedBounds[0]!.yMin, 9);
      expect(committedBounds[i]!.yMax).toBeCloseTo(committedBounds[0]!.yMax, 9);
    }

    // Outside-plot clamping: start inside bottom-right, drag past top-left outside plot
    dispatchPointer(chart.container, "pointerdown", {
      clientX: chart.rectLeft + PLOT_INSET_LEFT + 500,
      clientY: chart.rectTop + PLOT_INSET_TOP + 280,
    });
    dispatchPointer(chart.container, "pointermove", {
      clientX: chart.rectLeft - 50,
      clientY: chart.rectTop - 40,
    });
    dispatchPointer(chart.container, "pointerup", {
      clientX: chart.rectLeft - 50,
      clientY: chart.rectTop - 40,
    });
    const clamped = events.at(-1)!;
    expect(clamped.phase).toBe("committed");
    expect(clamped.xMin).toBeCloseTo(1550, 9);
    expect(clamped.xMax).toBeLessThanOrEqual(1590);
    expect(clamped.yMin).toBeGreaterThanOrEqual(1e-6);
    expect(clamped.yMax).toBeCloseTo(1, 9);
  });

  it("emits all 9 BrushCancelReason values with unified abort teardown and clears peer liveSync previews", () => {
    const bus = createCrosshairSyncBus({ groupId: "abort-all-9" });
    activeCleanups.push(() => bus.dispose());

    const chart1 = createChart();
    const chart2 = createChart();
    const fakeWindow = new EventTarget();
    const observedReasons: BrushCancelReason[] = [];

    const rs2 = createRangeSelectionController({
      controller: chart2.controller,
      bus,
      sourceId: "peer-2",
    });
    activeCleanups.push(() => rs2.dispose());

    const createChart1Brush = () =>
      createRangeSelectionController({
        controller: chart1.controller,
        bus,
        sourceId: "src-1",
        trigger: "primary",
        mode: "xy",
        liveSync: true,
        windowTarget: fakeWindow,
        onStateChange: (ev) => {
          if (ev.state === "cancelled" && ev.cancelReason !== null) {
            observedReasons.push(ev.cancelReason);
          }
        },
      });

    const rs1 = createChart1Brush();
    const overlay2 = chart2.container.querySelector<HTMLDivElement>(
      '[data-trace-kit-overlay="selection"]',
    )!;

    const startBrushing = (endDx = 80, endDy = 40): void => {
      const sx = chart1.rectLeft + PLOT_INSET_LEFT + 100;
      const sy = chart1.rectTop + PLOT_INSET_TOP + 80;
      dispatchPointer(chart1.container, "pointerdown", { clientX: sx, clientY: sy, pointerId: 7 });
      dispatchPointer(chart1.container, "pointermove", {
        clientX: sx + endDx,
        clientY: sy + endDy,
        pointerId: 7,
      });
      expect(rs1.state).toBe("brushing");
      expect(chart1.controller.gestureActive).toBe(true);
      expect(overlay2.style.display).toBe("block");
    };

    const assertCleanAbort = (): void => {
      expect(rs1.state).toBe("idle");
      expect(chart1.controller.gestureActive).toBe(false);
      expect(bus.getRangeState().active).toBe(false);
      expect(overlay2.style.display).toBe("none");
    };

    // 1. "escape"
    startBrushing();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    assertCleanAbort();

    // 2. "pointer-cancel"
    startBrushing();
    dispatchPointer(chart1.container, "pointercancel", { pointerId: 7 });
    assertCleanAbort();

    // 3. "lost-pointer-capture"
    startBrushing();
    dispatchPointer(chart1.container, "lostpointercapture", { pointerId: 7 });
    assertCleanAbort();

    // 4. "blur"
    startBrushing();
    fakeWindow.dispatchEvent(new Event("blur"));
    assertCleanAbort();

    // 5. "programmatic"
    startBrushing();
    rs1.cancel();
    assertCleanAbort();

    // 6. "disabled"
    startBrushing();
    rs1.setEnabled(false);
    assertCleanAbort();
    rs1.setEnabled(true);

    // 7. "zero-extent" (enter brushing via horizontal move, then return pointer to exact startX on pointerup)
    const sx = chart1.rectLeft + PLOT_INSET_LEFT + 100;
    const sy = chart1.rectTop + PLOT_INSET_TOP + 80;
    dispatchPointer(chart1.container, "pointerdown", { clientX: sx, clientY: sy, pointerId: 7 });
    dispatchPointer(chart1.container, "pointermove", { clientX: sx + 80, clientY: sy + 40, pointerId: 7 });
    expect(rs1.state).toBe("brushing");
    dispatchPointer(chart1.container, "pointerup", { clientX: sx, clientY: sy + 40, pointerId: 7 });
    assertCleanAbort();

    // 8. "sub-threshold"
    dispatchPointer(chart1.container, "pointerdown", { clientX: sx, clientY: sy, pointerId: 7 });
    dispatchPointer(chart1.container, "pointerup", { clientX: sx + 1, clientY: sy + 1, pointerId: 7 });
    assertCleanAbort();

    // 9. "dispose"
    startBrushing();
    rs1.dispose();
    assertCleanAbort();

    expect(observedReasons).toEqual([
      "escape",
      "pointer-cancel",
      "lost-pointer-capture",
      "blur",
      "programmatic",
      "disabled",
      "zero-extent",
      "sub-threshold",
      "dispose",
    ]);
  });

  it("verifies all 9 disjoint arbitration matrix rows with ViewportInteractionController & CrosshairController, plus wheel-settle yield in both registration orders", () => {
    const plotOffsetX = PLOT_INSET_LEFT + 150;
    const plotOffsetY = PLOT_INSET_TOP + 100;

    // Matrix rows 1-8 with ViewportInteractionController + CrosshairController + RangeSelectionController
    const rows: ReadonlyArray<{
      dragMode: InteractionDragMode;
      trigger: "alt" | "primary";
      shiftKey: boolean;
      altKey: boolean;
      expectedInter: "panning" | "box-pending" | "idle";
      expectedBrush: "idle" | "armed";
    }> = [
      { dragMode: "pan", trigger: "alt", shiftKey: false, altKey: false, expectedInter: "panning", expectedBrush: "idle" },
      { dragMode: "pan", trigger: "alt", shiftKey: true, altKey: false, expectedInter: "box-pending", expectedBrush: "idle" },
      { dragMode: "pan", trigger: "alt", shiftKey: false, altKey: true, expectedInter: "idle", expectedBrush: "armed" },
      { dragMode: "box-zoom", trigger: "alt", shiftKey: false, altKey: false, expectedInter: "box-pending", expectedBrush: "idle" },
      { dragMode: "box-zoom", trigger: "alt", shiftKey: false, altKey: true, expectedInter: "idle", expectedBrush: "armed" },
      { dragMode: "brush", trigger: "primary", shiftKey: false, altKey: false, expectedInter: "idle", expectedBrush: "armed" },
      { dragMode: "brush", trigger: "primary", shiftKey: false, altKey: true, expectedInter: "idle", expectedBrush: "armed" },
      { dragMode: "brush", trigger: "primary", shiftKey: true, altKey: false, expectedInter: "box-pending", expectedBrush: "idle" },
    ];

    for (const row of rows) {
      const chart = createChart();
      const inter = createViewportInteractionController({
        controller: chart.controller,
        dragMode: row.dragMode,
      });
      const xh = createCrosshairController({ controller: chart.controller, hideDuringGesture: true });
      const rs = createRangeSelectionController({
        controller: chart.controller,
        trigger: row.trigger,
      });
      activeCleanups.push(() => {
        rs.dispose();
        xh.dispose();
        inter.dispose();
      });

      const x = chart.rectLeft + plotOffsetX;
      const y = chart.rectTop + plotOffsetY;
      // Hover first so crosshair is visible
      dispatchPointer(chart.container, "pointermove", { clientX: x, clientY: y, pointerId: 10 });
      const xhOverlay = chart.container.querySelector<HTMLDivElement>(
        '[data-trace-kit-overlay="crosshair"]',
      )!;
      expect(xhOverlay.style.display).toBe("block");

      dispatchPointer(chart.container, "pointerdown", {
        clientX: x,
        clientY: y,
        pointerId: 1,
        shiftKey: row.shiftKey,
        altKey: row.altKey,
      });
      expect(inter.state).toBe(row.expectedInter);
      expect(rs.state).toBe(row.expectedBrush);
      expect(chart.controller.gestureActive).toBe(true);
      // Crosshair auto-hides during gesture via hideDuringGesture: true
      expect(xhOverlay.style.display).toBe("none");

      dispatchPointer(chart.container, "pointerup", {
        clientX: x,
        clientY: y,
        pointerId: 1,
        shiftKey: row.shiftKey,
        altKey: row.altKey,
      });
      expect(chart.controller.gestureActive).toBe(false);
    }

    // Row 9: standalone (no ViewportInteractionController) with trigger: "primary"
    const standalone = createChart();
    const rsStandalone = createRangeSelectionController({
      controller: standalone.controller,
      trigger: "primary",
    });
    activeCleanups.push(() => rsStandalone.dispose());
    dispatchPointer(standalone.container, "pointerdown", {
      clientX: standalone.rectLeft + plotOffsetX,
      clientY: standalone.rectTop + plotOffsetY,
    });
    expect(rsStandalone.state).toBe("armed");
    dispatchPointer(standalone.container, "pointerup", {
      clientX: standalone.rectLeft + plotOffsetX + 60,
      clientY: standalone.rectTop + plotOffsetY,
    });

    // Wheel-settle yield race in BOTH listener registration orders (interaction-first and brush-first)
    for (const brushFirst of [false, true]) {
      const chart = createChart();
      const timers = new Map<number, () => void>();
      let tid = 1;
      let rs: ReturnType<typeof createRangeSelectionController>;
      let inter: ReturnType<typeof createViewportInteractionController>;

      if (brushFirst) {
        rs = createRangeSelectionController({ controller: chart.controller, trigger: "primary" });
        inter = createViewportInteractionController({
          controller: chart.controller,
          dragMode: "brush",
          settleDebounceMs: 120,
          requestAnimationFrame: () => 1,
          cancelAnimationFrame: () => {},
          setTimeout: (cb) => {
            const id = tid++;
            timers.set(id, cb);
            return id;
          },
          clearTimeout: (id) => {
            timers.delete(id);
          },
        });
      } else {
        inter = createViewportInteractionController({
          controller: chart.controller,
          dragMode: "brush",
          settleDebounceMs: 120,
          requestAnimationFrame: () => 1,
          cancelAnimationFrame: () => {},
          setTimeout: (cb) => {
            const id = tid++;
            timers.set(id, cb);
            return id;
          },
          clearTimeout: (id) => {
            timers.delete(id);
          },
        });
        rs = createRangeSelectionController({ controller: chart.controller, trigger: "primary" });
      }
      activeCleanups.push(() => {
        rs.dispose();
        inter.dispose();
      });

      const x = chart.rectLeft + plotOffsetX;
      const y = chart.rectTop + plotOffsetY;
      dispatchWheel(chart.container, { clientX: x, clientY: y, deltaY: -80 });
      expect(inter.state).toBe("wheeling");
      expect(timers.size).toBe(1);

      // Brush starts before 120ms wheel-settle expires
      dispatchPointer(chart.container, "pointerdown", { clientX: x, clientY: y, pointerId: 1 });
      expect(inter.state).toBe("idle");
      expect(rs.state).toBe("armed");
      expect(timers.size).toBe(0);
      expect(chart.controller.gestureActive).toBe(true);

      dispatchPointer(chart.container, "pointermove", { clientX: x + 80, clientY: y, pointerId: 1 });
      expect(rs.state).toBe("brushing");
      expect(chart.controller.gestureActive).toBe(true);

      // Mid-brush wheel tick is ignored (domain unchanged)
      const domainBefore = { ...chart.controller.domain };
      dispatchWheel(chart.container, { clientX: x + 40, clientY: y, deltaY: -120 });
      expect(chart.controller.domain).toEqual(domainBefore);
      expect(chart.controller.gestureActive).toBe(true);

      dispatchPointer(chart.container, "pointerup", { clientX: x + 80, clientY: y, pointerId: 1 });
      expect(rs.state).toBe("selected");
      expect(chart.controller.gestureActive).toBe(false);
    }
  });

  it("performs 0 getBoundingClientRect() calls across 50 pointermove events and ignores extra simultaneous pointers", () => {
    const chart = createChart();
    const rs = createRangeSelectionController({
      controller: chart.controller,
      trigger: "primary",
    });
    activeCleanups.push(() => rs.dispose());

    chart.rectSpy.mockClear();
    const sx = chart.rectLeft + PLOT_INSET_LEFT + 50;
    const sy = chart.rectTop + PLOT_INSET_TOP + 100;

    dispatchPointer(chart.container, "pointerdown", { clientX: sx, clientY: sy, pointerId: 1 });
    expect(chart.rectSpy).toHaveBeenCalledTimes(1);

    // Extra simultaneous pointer 2 must be ignored completely
    dispatchPointer(chart.container, "pointerdown", { clientX: sx + 300, clientY: sy, pointerId: 2 });
    dispatchPointer(chart.container, "pointermove", { clientX: sx + 350, clientY: sy, pointerId: 2 });
    dispatchPointer(chart.container, "pointerup", { clientX: sx + 350, clientY: sy, pointerId: 2 });
    expect(rs.state).toBe("armed");

    // 50 pointermove events on pointer 1 -> 0 additional getBoundingClientRect calls
    for (let i = 1; i <= 50; i += 1) {
      dispatchPointer(chart.container, "pointermove", {
        clientX: sx + i * 4,
        clientY: sy,
        pointerId: 1,
      });
    }
    expect(chart.rectSpy).toHaveBeenCalledTimes(1);
    expect(rs.state).toBe("brushing");

    dispatchPointer(chart.container, "pointerup", {
      clientX: sx + 200,
      clientY: sy,
      pointerId: 1,
    });
    expect(rs.state).toBe("selected");
  });

  it("respects liveSync: false (local brushing only, publishing to bus on commit)", () => {
    const bus = createCrosshairSyncBus({ groupId: "commit-only" });
    activeCleanups.push(() => bus.dispose());

    const chart1 = createChart();
    const chart2 = createChart();
    const rs1 = createRangeSelectionController({
      controller: chart1.controller,
      bus,
      sourceId: "c1",
      trigger: "primary",
      liveSync: false,
    });
    const rs2 = createRangeSelectionController({
      controller: chart2.controller,
      bus,
      sourceId: "c2",
    });
    activeCleanups.push(() => {
      rs1.dispose();
      rs2.dispose();
    });

    const band1 = chart1.container.querySelector<HTMLDivElement>('[data-trace-kit-selection="band"]')!;
    const overlay2 = chart2.container.querySelector<HTMLDivElement>('[data-trace-kit-overlay="selection"]')!;

    const sx = chart1.rectLeft + PLOT_INSET_LEFT + 80;
    const sy = chart1.rectTop + PLOT_INSET_TOP + 100;
    dispatchPointer(chart1.container, "pointerdown", { clientX: sx, clientY: sy });
    for (let i = 1; i <= 10; i += 1) {
      dispatchPointer(chart1.container, "pointermove", { clientX: sx + i * 10, clientY: sy });
      expect(band1.getAttribute("data-trace-kit-selection-phase")).toBe("brushing");
      expect(bus.getRangeState().active).toBe(false);
      expect(overlay2.style.display).toBe("none");
    }

    dispatchPointer(chart1.container, "pointerup", { clientX: sx + 100, clientY: sy });
    expect(bus.getRangeState().active).toBe(true);
    expect(bus.getRangeState().phase).toBe("committed");
    expect(overlay2.style.display).toBe("block");
    expect(rs2.state).toBe("selected");
  });

  it("handles focus-scoped Escape on keyboardTarget in 'selected' state while ignoring nested <input>", () => {
    const bus = createCrosshairSyncBus({ groupId: "esc-focus" });
    activeCleanups.push(() => bus.dispose());

    const viewer = document.createElement("div");
    viewer.tabIndex = 0;
    const input = document.createElement("input");
    viewer.appendChild(input);
    document.body.appendChild(viewer);
    activeCleanups.push(() => viewer.remove());

    const chart = createChart();
    const rs = createRangeSelectionController({
      controller: chart.controller,
      bus,
      sourceId: "c1",
      keyboardTarget: viewer,
      clearOnEscape: true,
    });
    activeCleanups.push(() => rs.dispose());

    expect(rs.setRange(1560, 1570)).toBe(true);
    expect(rs.state).toBe("selected");

    // Escape on nested <input> must be ignored
    const inputEsc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    input.dispatchEvent(inputEsc);
    expect(rs.state).toBe("selected");
    expect(bus.getRangeState().active).toBe(true);

    // Escape directly on keyboardTarget dismisses committed selection and clears bus
    const viewerEsc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    viewer.dispatchEvent(viewerEsc);
    expect(viewerEsc.defaultPrevented).toBe(true);
    expect(rs.state).toBe("idle");
    expect(bus.getRangeState().active).toBe(false);
  });

  it("clamps deep-zoom 40,000x ranges in domain space (width <= plotWidthCss), clips partial overlaps & log10 Y, and hides disjoint ranges", () => {
    const bus = createCrosshairSyncBus({ groupId: "deep-zoom" });
    activeCleanups.push(() => bus.dispose());

    // 40,000x zoomed peer chart: [1560.000, 1560.001], plotWidth = 800 - 80 - 20 = 700
    const deepChart = createChart({ xMin: 1560.0, xMax: 1560.001, yMin: -60, yMax: 0 });
    const rsDeep = createRangeSelectionController({
      controller: deepChart.controller,
      bus,
      sourceId: "deep",
    });
    activeCleanups.push(() => rsDeep.dispose());

    bus.publishRange("src", 1550, 1590, Number.NaN, Number.NaN, false, "committed");
    const deepOverlay = deepChart.container.querySelector<HTMLDivElement>(
      '[data-trace-kit-overlay="selection"]',
    )!;
    const deepBand = deepChart.container.querySelector<HTMLDivElement>(
      '[data-trace-kit-selection="band"]',
    )!;
    expect(deepOverlay.style.display).toBe("block");
    const pos = parseTranslate3d(deepBand.style.transform);
    expect(pos.x).toBeCloseTo(0, 6);
    expect(parsePx(deepBand.style.width)).toBeCloseTo(700, 6);
    expect(parsePx(deepBand.style.width)).toBeLessThanOrEqual(700);

    // Pan peer to disjoint [1600, 1610] -> overlay hides
    deepChart.controller.setDomain(1600, 1610, -60, 0);
    expect(deepOverlay.style.display).toBe("none");

    // Partial overlap on zoomed log10 Y peer chart [1555, 1565] x [1e-4, 1e0]
    const logAxes: readonly YAxisRegistration[] = [
      { id: "mw", scaleKind: Y_SCALE_KIND_LOG, domainMin: 1e-4, domainMax: 1, side: AXIS_SIDE_LEFT },
    ];
    const logChart = createChart({
      yAxes: logAxes,
      xMin: 1555,
      xMax: 1565,
      yMin: 1e-4,
      yMax: 1,
    });
    const rsLog = createRangeSelectionController({
      controller: logChart.controller,
      bus,
      sourceId: "log-peer",
      syncMode: "xy",
    });
    activeCleanups.push(() => rsLog.dispose());

    // [1550, 1560] x [-10, 1e-2]: left half of plot X, lower half of log10 plot Y
    bus.publishRange("src", 1550, 1560, -10, 1e-2, true, "committed");
    const logOverlay = logChart.container.querySelector<HTMLDivElement>(
      '[data-trace-kit-overlay="selection"]',
    )!;
    const logBand = logChart.container.querySelector<HTMLDivElement>(
      '[data-trace-kit-selection="band"]',
    )!;
    expect(logOverlay.style.display).toBe("block");
    const logPos = parseTranslate3d(logBand.style.transform);
    const plotW = logChart.controller.transform.plotWidth;
    const plotH = logChart.controller.transform.plotHeight;
    expect(logPos.x).toBeCloseTo(0, 5);
    expect(parsePx(logBand.style.width)).toBeCloseTo(plotW * 0.5, 5);
    expect(logPos.y).toBeCloseTo(plotH * 0.5, 5);
    expect(parsePx(logBand.style.height)).toBeCloseTo(plotH * 0.5, 5);

    // Entirely negative Y [-10, -1] on log10 Y -> hides cleanly without NaN
    bus.publishRange("src", 1550, 1560, -10, -1, true, "committed");
    expect(logOverlay.style.display).toBe("none");
  });

  it("repositions pixel-locked across pan/zoom/resize/swap via subscribeLayoutChange with 0 extra canvas repaints", () => {
    const chart = createChart({ xMin: 1550, xMax: 1590, yMin: -60, yMax: 0 });
    const rangeEvents: RangeSelectionEvent[] = [];
    const rs = createRangeSelectionController({
      controller: chart.controller,
      onRangeChange: (ev) => rangeEvents.push(cloneRangeEvent(ev)),
    });
    activeCleanups.push(() => rs.dispose());

    expect(rs.setRange(1560, 1570)).toBe(true);
    const countAfterCommit = rangeEvents.length;
    const overlayBefore = chart.container.querySelector<HTMLDivElement>(
      '[data-trace-kit-overlay="selection"]',
    )!;
    const band = chart.container.querySelector<HTMLDivElement>('[data-trace-kit-selection="band"]')!;

    chart.resetRenders();
    // Pan & zoom to [1555, 1575] -> [1560, 1570] now occupies [25%, 75%] of plot width
    chart.controller.setDomain(1555, 1575, -60, 0);
    const t = chart.controller.transform;
    const expectedX = projectAbsoluteX(t, 1560) - t.plotLeft;
    const expectedW = projectAbsoluteX(t, 1570) - projectAbsoluteX(t, 1560);
    expect(parseTranslate3d(band.style.transform).x).toBeCloseTo(expectedX, 5);
    expect(parsePx(band.style.width)).toBeCloseTo(expectedW, 5);
    // Pure layout reposition does not spam onRangeChange and causes 0 extra repaints
    expect(rangeEvents.length).toBe(countAfterCommit);
    expect(chart.totalRenders()).toBe(0);

    // Resize & swap Canvas2D -> WebGL2 -> Canvas2D preserves DOM identity and alignment
    chart.controller.resize(1000, 500, 1);
    const tResized = chart.controller.transform;
    expect(parsePx(band.style.width)).toBeCloseTo(
      projectAbsoluteX(tResized, 1570) - projectAbsoluteX(tResized, 1560),
      5,
    );
    chart.controller.setMode("webgl2");
    expect(chart.container.querySelector('[data-trace-kit-overlay="selection"]')).toBe(overlayBefore);
    chart.controller.setMode("canvas2d");
    expect(chart.container.querySelector('[data-trace-kit-overlay="selection"]')).toBe(overlayBefore);
    expect(band.style.display).toBe("block");

    // Verify Y projection check too
    expect(rs.setRange(1560, 1570, -45, -15, true)).toBe(true);
    const tY = chart.controller.transform;
    expect(parseTranslate3d(band.style.transform).y).toBeCloseTo(projectY(tY, -15) - tY.plotTop, 5);
    expect(parsePx(band.style.height)).toBeCloseTo(projectY(tY, -45) - projectY(tY, -15), 5);
  });

  it("supports programmatic setRange (including 5th hasY arg), unconditional clear(), setBus, initial bus sync, and balanced listener removal on idempotent dispose()", () => {
    const busA = createCrosshairSyncBus({ groupId: "bus-a" });
    const busB = createCrosshairSyncBus({ groupId: "bus-b" });
    activeCleanups.push(() => {
      busA.dispose();
      busB.dispose();
    });

    // Seed busA before controller attaches -> controller initializes directly into "selected"
    busA.publishRange("remote-origin", 1555, 1565, Number.NaN, Number.NaN, false, "committed");

    const chart = createChart();
    const kbTarget = new EventTarget();
    const scrollTarget = new EventTarget();
    const winTarget = new EventTarget();

    let added = 0;
    let removed = 0;
    const instrument = (target: EventTarget): void => {
      const origAdd = target.addEventListener.bind(target);
      const origRemove = target.removeEventListener.bind(target);
      target.addEventListener = (...args: Parameters<EventTarget["addEventListener"]>) => {
        added += 1;
        return origAdd(...args);
      };
      target.removeEventListener = (...args: Parameters<EventTarget["removeEventListener"]>) => {
        removed += 1;
        return origRemove(...args);
      };
    };
    instrument(chart.container);
    instrument(kbTarget);
    instrument(scrollTarget);
    instrument(winTarget);
    instrument(document);

    const rs = createRangeSelectionController({
      controller: chart.controller,
      bus: busA,
      sourceId: "local-1",
      keyboardTarget: kbTarget,
      scrollTarget,
      windowTarget: winTarget,
      trigger: "primary",
    });

    expect(rs.state).toBe("selected");
    expect(rs.active).toBe(true);
    expect(busA.getRangeState().sourceId).toBe("remote-origin");
    expect(busA.rangeListenerCount).toBe(1);

    // clear() with no arguments clears bus unconditionally even when owned by "remote-origin"
    rs.clear();
    expect(busA.getRangeState().active).toBe(false);
    expect(rs.state).toBe("idle");

    // setRange validates bad inputs and returns false without mutating state
    expect(rs.setRange(Number.NaN, 1560)).toBe(false);
    expect(rs.setRange(1560, 1560)).toBe(false);
    expect(rs.state).toBe("idle");

    // setRange with inverted bounds and explicit hasY = false ignores Y
    expect(rs.setRange(1580, 1560, -40, -10, false)).toBe(true);
    const snapNoY = snapshotRangeState(busA.getRangeState());
    expect(snapNoY.xMin).toBe(1560);
    expect(snapNoY.xMax).toBe(1580);
    expect(snapNoY.hasY).toBe(false);

    // setRange with explicit hasY = true normalizes inverted Y
    expect(rs.setRange(1580, 1560, -10, -40, true)).toBe(true);
    const snapWithY = snapshotRangeState(busA.getRangeState());
    expect(snapWithY.hasY).toBe(true);
    expect(snapWithY.yMin).toBe(-40);
    expect(snapWithY.yMax).toBe(-10);

    // setBus switches cleanly, clears owned range on busA, projects busB's active range
    busB.publishRange("other", 1570, 1585, Number.NaN, Number.NaN, false, "committed");
    rs.setBus(busB);
    expect(busA.rangeListenerCount).toBe(0);
    expect(busA.getRangeState().active).toBe(false);
    expect(busB.rangeListenerCount).toBe(1);
    expect(rs.bus).toBe(busB);
    expect(rs.state).toBe("selected");

    // Mode / syncMode / trigger setters
    rs.setMode("xy");
    rs.setSyncMode("xy");
    rs.setTrigger("alt");
    expect(rs.mode).toBe("xy");
    expect(rs.syncMode).toBe("xy");
    expect(rs.trigger).toBe("alt");

    // Start a drag and dispose mid-drag, then dispose again (idempotent)
    rs.setTrigger("primary");
    dispatchPointer(chart.container, "pointerdown", {
      clientX: chart.rectLeft + PLOT_INSET_LEFT + 100,
      clientY: chart.rectTop + PLOT_INSET_TOP + 100,
      pointerId: 3,
    });
    dispatchPointer(chart.container, "pointermove", {
      clientX: chart.rectLeft + PLOT_INSET_LEFT + 160,
      clientY: chart.rectTop + PLOT_INSET_TOP + 140,
      pointerId: 3,
    });
    expect(rs.state).toBe("brushing");

    rs.dispose();
    rs.dispose();

    expect(rs.disposed).toBe(true);
    expect(chart.controller.gestureActive).toBe(false);
    expect(busB.rangeListenerCount).toBe(0);
    expect(chart.container.querySelector('[data-trace-kit-overlay="selection"]')).toBeNull();
    expect(removed).toBe(added);
    expect(rs.setRange(1560, 1570)).toBe(false);
  });

  it("keeps state idle, active false, and overlay hidden when constructed with enabled: false on a pre-active bus", () => {
    const bus = createCrosshairSyncBus({ groupId: "disabled-init" });
    activeCleanups.push(() => bus.dispose());
    bus.publishRange("remote-origin", 1555, 1565, Number.NaN, Number.NaN, false, "committed");

    const chart = createChart();
    const ranges: RangeSelectionEvent[] = [];
    const rs = createRangeSelectionController({
      controller: chart.controller,
      bus,
      sourceId: "local-disabled",
      enabled: false,
      onRangeChange: (ev) => ranges.push(cloneRangeEvent(ev)),
    });
    activeCleanups.push(() => rs.dispose());

    const band = chart.container.querySelector<HTMLDivElement>(
      '[data-trace-kit-selection="band"]',
    )!;
    expect(rs.enabled).toBe(false);
    expect(rs.state).toBe("idle");
    expect(rs.active).toBe(false);
    expect(band.style.display).toBe("none");
    expect(ranges).toHaveLength(0);
  });

  it("transitions selected -> idle on setEnabled(false) and stays idle/inactive on setEnabled(true) after bus.clearRange()", () => {
    const bus = createCrosshairSyncBus({ groupId: "disable-clear-enable" });
    activeCleanups.push(() => bus.dispose());

    const chart = createChart();
    const states: BrushStateChangeEvent[] = [];
    const ranges: RangeSelectionEvent[] = [];
    const rs = createRangeSelectionController({
      controller: chart.controller,
      bus,
      sourceId: "local-1",
      onStateChange: (ev) => states.push({ ...ev }),
      onRangeChange: (ev) => ranges.push(cloneRangeEvent(ev)),
    });
    activeCleanups.push(() => rs.dispose());

    expect(rs.setRange(1560, 1570)).toBe(true);
    expect(rs.state).toBe("selected");
    expect(rs.active).toBe(true);
    states.length = 0;
    ranges.length = 0;

    rs.setEnabled(false);
    expect(rs.state).toBe("idle");
    expect(rs.active).toBe(false);
    expect(states).toEqual([{ previousState: "selected", state: "idle", cancelReason: null }]);
    expect(ranges).toHaveLength(1);
    expect(ranges[0]!.active).toBe(false);

    bus.clearRange();
    states.length = 0;
    ranges.length = 0;

    rs.setEnabled(true);
    expect(rs.state).toBe("idle");
    expect(rs.active).toBe(false);
    expect(states).toHaveLength(0);
    expect(ranges).toHaveLength(0);
  });

  it("reconciles state, active, onRangeChange, and Escape dismissal on setEnabled(true) after setBus(busB) while disabled", () => {
    const busA = createCrosshairSyncBus({ groupId: "reconcile-a" });
    const busB = createCrosshairSyncBus({ groupId: "reconcile-b" });
    activeCleanups.push(() => {
      busA.dispose();
      busB.dispose();
    });
    busB.publishRange("remote-b", 1562, 1578, Number.NaN, Number.NaN, false, "committed");

    const chart = createChart();
    const kbTarget = new EventTarget();
    const states: BrushStateChangeEvent[] = [];
    const ranges: RangeSelectionEvent[] = [];
    const rs = createRangeSelectionController({
      controller: chart.controller,
      bus: busA,
      sourceId: "local-1",
      keyboardTarget: kbTarget,
      onStateChange: (ev) => states.push({ ...ev }),
      onRangeChange: (ev) => ranges.push(cloneRangeEvent(ev)),
    });
    activeCleanups.push(() => rs.dispose());

    rs.setEnabled(false);
    rs.setBus(busB);
    expect(rs.state).toBe("idle");
    expect(rs.active).toBe(false);
    states.length = 0;
    ranges.length = 0;

    rs.setEnabled(true);
    expect(rs.state).toBe("selected");
    expect(rs.active).toBe(true);
    expect(states).toEqual([{ previousState: "idle", state: "selected", cancelReason: null }]);
    expect(ranges).toHaveLength(1);
    expect(ranges[0]!.active).toBe(true);
    expect(ranges[0]!.phase).toBe("committed");
    expect(ranges[0]!.xMin).toBe(1562);
    expect(ranges[0]!.xMax).toBe(1578);

    const band = chart.container.querySelector<HTMLDivElement>(
      '[data-trace-kit-selection="band"]',
    )!;
    expect(band.style.display).toBe("block");

    // Escape dismissal must work now that controller reconciled into "selected"
    const esc = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    kbTarget.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    expect(rs.state).toBe("idle");
    expect(rs.active).toBe(false);
    expect(busB.getRangeState().active).toBe(false);
  });

  it("clears bus and settles to idle when onStateChange throws on 'cancelled' during abort", () => {
    const bus = createCrosshairSyncBus({ groupId: "abort-throw-safe" });
    activeCleanups.push(() => bus.dispose());

    const chart1 = createChart();
    const chart2 = createChart();
    const rs2 = createRangeSelectionController({
      controller: chart2.controller,
      bus,
      sourceId: "peer-2",
    });
    activeCleanups.push(() => rs2.dispose());

    const rs1 = createRangeSelectionController({
      controller: chart1.controller,
      bus,
      sourceId: "src-1",
      trigger: "primary",
      liveSync: true,
      onStateChange: (ev) => {
        if (ev.state === "cancelled") {
          throw new Error("boom in onStateChange");
        }
      },
    });
    activeCleanups.push(() => rs1.dispose());

    const sx = chart1.rectLeft + PLOT_INSET_LEFT + 100;
    const sy = chart1.rectTop + PLOT_INSET_TOP + 80;
    dispatchPointer(chart1.container, "pointerdown", { clientX: sx, clientY: sy, pointerId: 9 });
    dispatchPointer(chart1.container, "pointermove", {
      clientX: sx + 80,
      clientY: sy + 20,
      pointerId: 9,
    });
    expect(rs1.state).toBe("brushing");
    expect(bus.getRangeState().active).toBe(true);
    expect(rs2.active).toBe(true);

    expect(() => rs1.cancel("programmatic")).toThrow("boom in onStateChange");
    expect(rs1.state).toBe("idle");
    expect(rs1.active).toBe(false);
    expect(chart1.controller.gestureActive).toBe(false);
    expect(bus.getRangeState().active).toBe(false);
    expect(rs2.active).toBe(false);
  });
});
