/** @vitest-environment happy-dom */
import {
  AXIS_SIDE_LEFT,
  Y_SCALE_KIND_LINEAR,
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
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FigureRenderer, FigureRendererKind } from "../../src/figure-renderer.js";
import {
  createMeasurementMarkerController,
  createRangeSelectionController,
  createSpectrumEngineController,
  createViewportInteractionController,
  type MarkerDragEvent,
  type MeasurementMarkerChangeEvent,
  type SpectrumEngineController,
} from "../../src/controller/index.js";

const PLOT_INSET_LEFT = 80;
const PLOT_INSET_RIGHT = 20;
const PLOT_INSET_TOP = 20;
const PLOT_INSET_BOTTOM = 50;

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

class DomStubRenderer implements FigureRenderer {
  readonly kind: FigureRendererKind;
  readonly #yAxes: readonly YAxisRegistration[] | undefined;
  #disposed = false;
  #width = 800;
  #height = 400;
  #dpr = 1;
  #xOrigin = 1550;
  #xMin = 1550;
  #xMax = 1560;
  #yMin = -60;
  #yMax = 0;
  #transform: ViewportTransform;
  renderCount = 0;

  constructor(kind: FigureRendererKind, yAxes?: readonly YAxisRegistration[]) {
    this.kind = kind;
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
    this.#transform = this.#computeTransform();
  }

  render(): void {
    if (!this.#disposed) this.renderCount += 1;
  }

  clear(): void {}
  setDecimation(): void {}
  dispose(): void {
    this.#disposed = true;
  }
}

function makeLorentzianCombPayload(
  centers: readonly number[],
  options?: {
    xStart?: number;
    xSpan?: number;
    sampleCount?: number;
    gamma?: number;
    baselineDbm?: number;
    peakHeightDb?: number;
    polarity?: "peak" | "valley";
  },
): SpectrumDataPayload {
  const xStart = options?.xStart ?? 1550;
  const xSpan = options?.xSpan ?? 10;
  const n = options?.sampleCount ?? 2001;
  const gamma = options?.gamma ?? 0.08;
  const halfGamma = gamma * 0.5;
  const baseline = options?.baselineDbm ?? -50;
  const height = options?.peakHeightDb ?? 40;
  const sign = options?.polarity === "valley" ? -1 : 1;

  const payload = createSpectrumDataPayload({
    capacity: n,
    xOrigin: xStart,
    xUnit: "nm",
    yUnit: "dBm",
  });
  for (let i = 0; i < n; i += 1) {
    const dx = (i / (n - 1)) * xSpan;
    const xAbs = xStart + dx;
    let accum = 0;
    for (let c = 0; c < centers.length; c += 1) {
      const dist = xAbs - centers[c]!;
      accum += 1 / (1 + (dist / halfGamma) * (dist / halfGamma));
    }
    payload.x[i] = dx;
    payload.y[i] = baseline + sign * height * accum;
  }
  commitPayloadRevision(payload, n);
  return payload;
}

function createHarness(yAxes?: readonly YAxisRegistration[]): {
  container: HTMLDivElement;
  controller: SpectrumEngineController;
  renderers: DomStubRenderer[];
  totalRenders: () => number;
  getRectCallCount: () => number;
} {
  const container = document.createElement("div");
  container.style.width = "800px";
  container.style.height = "400px";
  container.tabIndex = 0;
  document.body.appendChild(container);
  const rectSpy = vi.spyOn(container, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 800,
    bottom: 400,
    width: 800,
    height: 400,
    toJSON: () => ({}),
  });

  const renderers: DomStubRenderer[] = [];
  const controller = createSpectrumEngineController({
    container,
    initialWidth: 800,
    initialHeight: 400,
    initialDpr: 1,
    autoResize: false,
    ...(yAxes !== undefined ? { yAxes } : {}),
    createCanvas2DRenderer: () => {
      const r = new DomStubRenderer("canvas2d", yAxes);
      renderers.push(r);
      return r;
    },
    createWebGL2Renderer: () => {
      const r = new DomStubRenderer("webgl2", yAxes);
      renderers.push(r);
      return r;
    },
  });

  cleanups.push(() => {
    controller.dispose();
    container.remove();
  });

  return {
    container,
    controller,
    renderers,
    totalRenders: () => renderers.reduce((sum, r) => sum + r.renderCount, 0),
    getRectCallCount: () => rectSpy.mock.calls.length,
  };
}

function makePointerEvent(
  type: string,
  init: {
    clientX: number;
    clientY: number;
    pointerId?: number;
    button?: number;
    ctrlKey?: boolean;
    metaKey?: boolean;
    shiftKey?: boolean;
    altKey?: boolean;
  },
): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX,
    clientY: init.clientY,
    pointerId: init.pointerId ?? 1,
    button: init.button ?? 0,
    ctrlKey: init.ctrlKey ?? false,
    metaKey: init.metaKey ?? false,
    shiftKey: init.shiftKey ?? false,
    altKey: init.altKey ?? false,
    pointerType: "mouse",
  });
}

describe("MeasurementMarkerController (Step 13.5)", () => {
  it("drags marker pin with stopPropagation() so ViewportInteractionController and RangeSelectionController never pan or brush, latches gestureActive, and triggers 0 canvas repaints", () => {
    const { controller, totalRenders, getRectCallCount } = createHarness();
    const payload = makeLorentzianCombPayload([1552, 1555, 1558]);
    controller.setData(payload);
    controller.setDomain(1550, 1560, -60, 0);
    controller.render();

    const viewport = createViewportInteractionController({ controller });
    const range = createRangeSelectionController({ controller });
    const dragEvents: MarkerDragEvent[] = [];
    const changeEvents: MeasurementMarkerChangeEvent[] = [];
    const markers = createMeasurementMarkerController({
      controller,
      onDrag: (e) => dragEvents.push({ ...e }),
      onChange: (e) => changeEvents.push({ ...e, markers: [...e.markers] }),
    });
    cleanups.push(() => {
      markers.dispose();
      range.dispose();
      viewport.dispose();
    });

    const m1 = markers.addMarker({ id: "M1", x: 1552.0 });
    expect(m1.found).toBe(true);
    expect(m1.anchorX).toBeCloseTo(1552.0, 6);

    const pin = markers.overlay.element.querySelector<HTMLDivElement>(
      '[data-trace-kit-marker="pin"][data-trace-kit-marker-id="M1"]',
    );
    expect(pin).not.toBeNull();

    const domainBefore = { ...controller.domain };
    const rendersBefore = totalRenders();

    // Plot X starts at 80 px, width = 700 px for [1550, 1560] => 70 px/nm.
    // 1552.0 nm => clientX = 80 + 2 * 70 = 220 px.
    pin!.dispatchEvent(makePointerEvent("pointerdown", { clientX: 220, clientY: 120, pointerId: 7 }));
    expect(markers.dragging).toBe(true);
    expect(controller.gestureActive).toBe(true);
    expect(range.state).toBe("idle");
    expect(dragEvents.length).toBe(1);
    expect(dragEvents[0]!.phase).toBe("start");

    const rectCallsAfterDown = getRectCallCount();

    // Move +70 px (+1.0 nm -> 1553.0 nm)
    pin!.dispatchEvent(makePointerEvent("pointermove", { clientX: 290, clientY: 130, pointerId: 7 }));
    // Zero getBoundingClientRect() calls during pointermove
    expect(getRectCallCount()).toBe(rectCallsAfterDown);
    expect(controller.domain).toEqual(domainBefore);
    expect(markers.getMarker("M1")!.anchorX).toBeCloseTo(1553.0, 4);
    expect(totalRenders()).toBe(rendersBefore);

    pin!.dispatchEvent(makePointerEvent("pointerup", { clientX: 290, clientY: 130, pointerId: 7 }));
    expect(markers.dragging).toBe(false);
    expect(controller.gestureActive).toBe(false);
    expect(controller.domain).toEqual(domainBefore);
    expect(range.active).toBe(false);
    expect(totalRenders()).toBe(rendersBefore);
    expect(dragEvents[dragEvents.length - 1]!.phase).toBe("end");
    expect(markers.getMarker("M1")!.anchorX).toBeCloseTo(1553.0, 4);

    // Escape during drag cancels and restores pre-drag anchorX
    pin!.dispatchEvent(makePointerEvent("pointerdown", { clientX: 290, clientY: 130, pointerId: 8 }));
    pin!.dispatchEvent(makePointerEvent("pointermove", { clientX: 430, clientY: 130, pointerId: 8 }));
    expect(markers.getMarker("M1")!.anchorX).toBeCloseTo(1555.0, 4);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(markers.dragging).toBe(false);
    expect(controller.gestureActive).toBe(false);
    expect(markers.getMarker("M1")!.anchorX).toBeCloseTo(1553.0, 4);
    expect(dragEvents[dragEvents.length - 1]!.phase).toBe("cancel");

    // lostpointercapture cleanly ends drag and releases gestureActive
    pin!.dispatchEvent(makePointerEvent("pointerdown", { clientX: 290, clientY: 130, pointerId: 9 }));
    expect(controller.gestureActive).toBe(true);
    pin!.dispatchEvent(makePointerEvent("lostpointercapture", { clientX: 290, clientY: 130, pointerId: 9 }));
    expect(markers.dragging).toBe(false);
    expect(controller.gestureActive).toBe(false);
    expect(changeEvents.length).toBeGreaterThan(0);
  });

  it("enforces default 'manual' placement trigger and supports opt-in 'mod-click' and 'click'", () => {
    const h1 = createHarness();
    const payload = makeLorentzianCombPayload([1552, 1555, 1558]);
    h1.controller.setData(payload);
    h1.controller.setDomain(1550, 1560, -60, 0);

    const manualCtrl = createMeasurementMarkerController({ controller: h1.controller });
    cleanups.push(() => manualCtrl.dispose());
    expect(manualCtrl.placementTrigger).toBe("manual");

    // Plain click and Ctrl+Click both place 0 markers under default "manual"
    h1.container.dispatchEvent(makePointerEvent("pointerdown", { clientX: 220, clientY: 120 }));
    h1.container.dispatchEvent(makePointerEvent("pointerup", { clientX: 220, clientY: 120 }));
    h1.container.dispatchEvent(
      makePointerEvent("pointerdown", { clientX: 290, clientY: 120, ctrlKey: true }),
    );
    h1.container.dispatchEvent(
      makePointerEvent("pointerup", { clientX: 290, clientY: 120, ctrlKey: true }),
    );
    expect(manualCtrl.getMarkers().length).toBe(0);

    // Switch to "mod-click": ignores plain, Shift+Click, Alt+Click; places on Ctrl+Click
    manualCtrl.setPlacementTrigger("mod-click");
    h1.container.dispatchEvent(makePointerEvent("pointerdown", { clientX: 220, clientY: 120 }));
    h1.container.dispatchEvent(makePointerEvent("pointerup", { clientX: 220, clientY: 120 }));
    h1.container.dispatchEvent(
      makePointerEvent("pointerdown", { clientX: 220, clientY: 120, ctrlKey: true, shiftKey: true }),
    );
    h1.container.dispatchEvent(
      makePointerEvent("pointerup", { clientX: 220, clientY: 120, ctrlKey: true, shiftKey: true }),
    );
    h1.container.dispatchEvent(
      makePointerEvent("pointerdown", { clientX: 220, clientY: 120, ctrlKey: true, altKey: true }),
    );
    h1.container.dispatchEvent(
      makePointerEvent("pointerup", { clientX: 220, clientY: 120, ctrlKey: true, altKey: true }),
    );
    expect(manualCtrl.getMarkers().length).toBe(0);

    h1.container.dispatchEvent(
      makePointerEvent("pointerdown", { clientX: 220, clientY: 120, ctrlKey: true }),
    );
    h1.container.dispatchEvent(
      makePointerEvent("pointerup", { clientX: 220, clientY: 120, ctrlKey: true }),
    );
    expect(manualCtrl.getMarkers().length).toBe(1);
    expect(manualCtrl.getMarkers()[0]!.anchorX).toBeCloseTo(1552.0, 3);

    // Switch to "click": places on sub-threshold (<= 4 px) plain click, ignores > 4 px drag
    manualCtrl.setPlacementTrigger("click");
    h1.container.dispatchEvent(makePointerEvent("pointerdown", { clientX: 300, clientY: 120 }));
    h1.container.dispatchEvent(makePointerEvent("pointerup", { clientX: 320, clientY: 120 }));
    expect(manualCtrl.getMarkers().length).toBe(1);

    h1.container.dispatchEvent(makePointerEvent("pointerdown", { clientX: 430, clientY: 120 }));
    h1.container.dispatchEvent(makePointerEvent("pointerup", { clientX: 432, clientY: 121 }));
    expect(manualCtrl.getMarkers().length).toBe(2);
    expect(manualCtrl.getMarkers()[1]!.anchorX).toBeCloseTo(1555.0285, 2);
  });

  it("supports '[' / ']' keyboard peak stepping and Delete/Backspace removal while ignoring interactive form targets", () => {
    const { container, controller, totalRenders } = createHarness();
    const payload = makeLorentzianCombPayload([1552.0, 1555.0, 1558.0]);
    controller.setData(payload);
    controller.setDomain(1550, 1560, -60, 0);
    controller.render();

    const markers = createMeasurementMarkerController({ controller });
    cleanups.push(() => markers.dispose());

    markers.addMarker({ id: "M1", x: 1555.0, kind: "peak" });
    markers.selectMarker("M1");
    const rendersBefore = totalRenders();

    // "]" steps to peak 3 (~1558.0 nm)
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "]", bubbles: true }));
    expect(markers.getMarker("M1")!.anchorX).toBeCloseTo(1558.0, 2);
    expect(totalRenders()).toBe(rendersBefore);

    // "]" at rightmost peak returns null (stays at 1558.0 nm)
    expect(markers.stepMarker("M1", 1)).toBeNull();
    expect(markers.getMarker("M1")!.anchorX).toBeCloseTo(1558.0, 2);

    // "[" steps back to peak 2 (~1555.0 nm)
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "[", bubbles: true }));
    expect(markers.getMarker("M1")!.anchorX).toBeCloseTo(1555.0, 2);

    // Interactive form element inside container is ignored
    const input = document.createElement("input");
    container.appendChild(input);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
    expect(markers.getMarker("M1")).not.toBeNull();
    input.remove();

    // Delete removes selected marker and hides overlay nodes
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
    expect(markers.getMarker("M1")).toBeNull();
    expect(markers.getMarkers().length).toBe(0);
    expect(markers.overlay.visible).toBe(false);
  });

  it("re-evaluates automatically on in-place commitPayloadRevision + render(), domain/resize/swap, and projects dual-Y multi-trace markers accurately", () => {
    const yAxes: YAxisRegistration[] = [
      { id: "left", side: AXIS_SIDE_LEFT, scaleKind: Y_SCALE_KIND_LINEAR, domainMin: -60, domainMax: 0 },
      { id: "right", side: 1, scaleKind: Y_SCALE_KIND_LINEAR, domainMin: 0, domainMax: 100 },
    ];
    const { controller } = createHarness(yAxes);
    const payload = createSpectrumDataPayload({
      capacity: 101,
      xOrigin: 1550,
      xUnit: "nm",
      yUnit: "dBm",
    });
    for (let i = 0; i < 101; i += 1) {
      payload.x[i] = i * 0.1;
      payload.y[i] = -15;
    }
    commitPayloadRevision(payload, 101);
    controller.setData(payload);
    controller.setDomain(1550, 1560, -60, 0);
    controller.render();

    const markers = createMeasurementMarkerController({ controller });
    cleanups.push(() => markers.dispose());

    const m1 = markers.addMarker({ id: "M1", x: 1550.5 });
    expect(m1.y).toBeCloseTo(-15, 6);
    expect(m1.sourceRevision).toBe(payload.revision);

    // Mutate payload in place, commitPayloadRevision, and render()
    for (let i = 0; i < 101; i += 1) {
      payload.y[i] = -28;
    }
    commitPayloadRevision(payload, 101);
    controller.render();

    const updated = markers.getMarker("M1")!;
    expect(updated.sourceRevision).toBe(payload.revision);
    expect(updated.y).toBeCloseTo(-28, 6);

    // Engine swap preserves overlay DOM node (===) and exact readout
    const overlayEl = markers.overlay.element;
    controller.setMode("webgl2");
    expect(markers.overlay.element).toBe(overlayEl);
    expect(markers.getMarker("M1")!.y).toBeCloseTo(-28, 6);

    // Dual-Y multi-trace projection: trace B bound to "right" [0, 100] at y=50 projects to exact vertical midpoint of plot
    const traceA = createSpectrumDataPayload({ capacity: 11, xOrigin: 1550, xUnit: "nm", yUnit: "dBm" });
    const traceB = createSpectrumDataPayload({ capacity: 11, xOrigin: 1550, xUnit: "nm", yUnit: "mW" });
    for (let i = 0; i < 11; i += 1) {
      traceA.x[i] = i;
      traceA.y[i] = -30;
      traceB.x[i] = i;
      traceB.y[i] = 50;
    }
    commitPayloadRevision(traceA, 11);
    commitPayloadRevision(traceB, 11);
    const collection = createTraceCollection(
      [
        { id: "trace-a", payload: traceA, yAxisId: "left", style: {} },
        { id: "trace-b", payload: traceB, yAxisId: "right", style: {} },
      ],
      yAxes,
      1550,
      1560,
    );
    controller.setTraces(collection);

    markers.clearMarkers();
    const mB = markers.addMarker({ id: "MB", x: 1555, traceId: "trace-b" });
    expect(mB.found).toBe(true);
    expect(mB.y).toBeCloseTo(50, 6);

    const pinB = markers.overlay.element.querySelector<HTMLDivElement>(
      '[data-trace-kit-marker="pin"][data-trace-kit-marker-id="MB"]',
    );
    expect(pinB).not.toBeNull();
    // Plot height = 400 - 20 - 50 = 330 px -> y = 50 in [0, 100] => relY = 165 px, pin radius = 5 -> 160 px
    expect(pinB!.style.transform).toContain("160px, 0)");

    // sync() and reposition() share the same zero-repaint path
    markers.sync();
    markers.reposition();
    expect(markers.getMarker("MB")!.y).toBeCloseTo(50, 6);
  });

  it("integrates CrosshairSyncBus brushed range for detectPeaksInRange, computes delta/FWHM/Q/FSR (including valleys), and disposes idempotently", () => {
    const { controller } = createHarness();
    const centers = [1551, 1552, 1553, 1554, 1555, 1556, 1557, 1558, 1559];
    const peakPayload = makeLorentzianCombPayload(centers, {
      xStart: 1550,
      xSpan: 10,
      sampleCount: 4001,
      gamma: 0.06,
      baselineDbm: -60,
      peakHeightDb: 50,
      polarity: "peak",
    });
    controller.setData(peakPayload);
    controller.setDomain(1550, 1560, -70, 0);

    const bus = createCrosshairSyncBus();
    cleanups.push(() => bus.dispose());

    const markers = createMeasurementMarkerController({ controller, bus });
    cleanups.push(() => markers.dispose());

    // Commit brushed range [1552.5, 1555.5] -> should find only peaks at 1553, 1554, 1555
    bus.publishRange("brush-1", 1552.5, 1555.5, Number.NaN, Number.NaN, false, "committed");
    const ranged = markers.detectPeaksInRange({ minProminence: 5 });
    expect(ranged.count).toBe(3);
    for (let i = 0; i < ranged.count; i += 1) {
      expect(ranged.peaks[i]!.refinedX).toBeGreaterThanOrEqual(1552.5);
      expect(ranged.peaks[i]!.refinedX).toBeLessThanOrEqual(1555.5);
    }

    // Explicit range override ignores bus range
    const explicit = markers.detectPeaksInRange({ minProminence: 5, xMin: 1556.5, xMax: 1558.5 });
    expect(explicit.count).toBe(2);
    expect(explicit.peaks[0]!.refinedX).toBeCloseTo(1557, 2);
    expect(explicit.peaks[1]!.refinedX).toBeCloseTo(1558, 2);

    // Pairwise delta + delta-bar + FWHM + Q + FSR
    markers.addMarker({ id: "M1", x: 1553.0, kind: "peak" });
    markers.addMarker({ id: "M2", x: 1554.0, kind: "peak" });
    markers.setDeltaPair("M1", "M2");

    const delta = markers.getDelta();
    expect(delta).not.toBeNull();
    expect(delta!.valid).toBe(true);
    expect(delta!.dx).toBeCloseTo(1.0, 4);
    expect(delta!.deltaFrequencyHz).toBeLessThan(0);

    const fwhm = markers.extractFwhm("M1");
    expect(fwhm).not.toBeNull();
    expect(fwhm!.valid).toBe(true);
    expect(fwhm!.fwhm).toBeGreaterThan(0);

    const q = markers.extractQFactor("M1");
    expect(q).not.toBeNull();
    expect(q!.valid).toBe(true);
    expect(q!.qFactor).toBeGreaterThan(1000);

    const fsr = markers.extractFsr({ minProminence: 5 });
    expect(fsr.valid).toBe(true);
    expect(fsr.meanFsr).toBeCloseTo(1.0, 2);

    // Valley/notch FWHM auto-derives passband baseline when omitted
    const notchPayload = makeLorentzianCombPayload([1553.0, 1555.0], {
      xStart: 1550,
      xSpan: 10,
      sampleCount: 4001,
      gamma: 0.08,
      baselineDbm: 0,
      peakHeightDb: 20,
      polarity: "valley",
    });
    controller.setData(notchPayload);
    markers.updateMarker("M1", { x: 1553.0, kind: "valley" });
    const notchFwhm = markers.extractFwhm("M1");
    expect(notchFwhm).not.toBeNull();
    expect(notchFwhm!.valid).toBe(true);
    expect(notchFwhm!.fwhm).toBeGreaterThan(0);

    // Verify expected projection uses core projectAbsoluteX / projectY consistency
    const t = controller.transform;
    expect(Number.isFinite(projectAbsoluteX(t, 1553.0))).toBe(true);
    expect(Number.isFinite(projectY(t, -20))).toBe(true);

    // Idempotent dispose() releases active drag gesture and leaves safe no-ops
    const pin = markers.overlay.element.querySelector<HTMLDivElement>(
      '[data-trace-kit-marker="pin"][data-trace-kit-marker-id="M1"]',
    );
    pin!.dispatchEvent(makePointerEvent("pointerdown", { clientX: 290, clientY: 120, pointerId: 12 }));
    expect(controller.gestureActive).toBe(true);

    markers.dispose();
    markers.dispose();
    expect(markers.disposed).toBe(true);
    expect(markers.dragging).toBe(false);
    expect(controller.gestureActive).toBe(false);
    expect(() => {
      markers.setEnabled(false);
      markers.setPlacementTrigger("click");
      markers.updateMarker("M1", { x: 1554 });
      markers.removeMarker("M1");
      markers.clearMarkers();
      markers.selectMarker("M1");
      markers.setDeltaPair("M1", "M2");
      markers.reposition();
      markers.sync();
    }).not.toThrow();
  });
});
