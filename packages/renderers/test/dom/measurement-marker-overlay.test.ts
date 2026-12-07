/** @vitest-environment happy-dom */
import {
  Y_SCALE_KIND_LINEAR,
  createViewportTransform,
  type ViewportTransform,
} from "@nmdevs/trace-kit-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FigureRenderer, FigureRendererKind } from "../../src/figure-renderer.js";
import {
  DEFAULT_CROSSHAIR_STYLE,
  DEFAULT_MEASUREMENT_MARKER_STYLE,
  DEFAULT_RANGE_SELECTION_STYLE,
  createCrosshairOverlay,
  createMeasurementMarkerOverlay,
  createRangeSelectionOverlay,
  createSpectrumEngineController,
  type MarkerOverlayEntry,
} from "../../src/controller/index.js";

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

class StubRenderer implements FigureRenderer {
  readonly kind: FigureRendererKind;
  #disposed = false;
  #transform: ViewportTransform;
  renderCount = 0;

  constructor(kind: FigureRendererKind) {
    this.kind = kind;
    this.#transform = createViewportTransform({
      cssWidth: 800,
      cssHeight: 400,
      dpr: 1,
      insetLeft: 80,
      insetRight: 20,
      insetTop: 20,
      insetBottom: 50,
      xDomainMin: 1550,
      xDomainMax: 1590,
      yDomainMin: -60,
      yDomainMax: 0,
      xOrigin: 1550,
      yScaleKind: Y_SCALE_KIND_LINEAR,
    });
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  get transform(): ViewportTransform {
    return this.#transform;
  }

  setData(): void {}
  setTraces(): void {}
  setDomain(): void {}
  resize(): void {}
  render(): void {
    if (!this.#disposed) this.renderCount += 1;
  }
  clear(): void {}
  setDecimation(): void {}
  dispose(): void {
    this.#disposed = true;
  }
}

describe("MeasurementMarkerOverlay (Step 13.5)", () => {
  it("mounts canonical DOM hierarchy at zIndex 25 (> CrosshairOverlay 20 > RangeSelectionOverlay 15) with pooled translate3d nodes and interactive pin/badge handles", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    cleanups.push(() => container.remove());

    const rectSpy = vi.spyOn(container, "getBoundingClientRect");

    expect(Object.isFrozen(DEFAULT_MEASUREMENT_MARKER_STYLE)).toBe(true);
    expect(DEFAULT_MEASUREMENT_MARKER_STYLE.zIndex).toBe(25);
    expect(DEFAULT_MEASUREMENT_MARKER_STYLE.zIndex).toBeGreaterThan(DEFAULT_CROSSHAIR_STYLE.zIndex);
    expect(DEFAULT_CROSSHAIR_STYLE.zIndex).toBeGreaterThan(DEFAULT_RANGE_SELECTION_STYLE.zIndex);

    const selection = createRangeSelectionOverlay({ container });
    const crosshair = createCrosshairOverlay({ container });
    const markers = createMeasurementMarkerOverlay({ container });
    cleanups.push(() => {
      markers.dispose();
      crosshair.dispose();
      selection.dispose();
    });

    const root = container.querySelector<HTMLDivElement>('[data-trace-kit-overlay="markers"]');
    expect(root).toBe(markers.element);
    expect(root).not.toBeNull();
    expect(root!.style.position).toBe("absolute");
    expect(root!.style.pointerEvents).toBe("none");
    expect(root!.style.overflow).toBe("hidden");
    expect(root!.style.display).toBe("none");
    expect(root!.style.zIndex).toBe("25");
    expect(Number(root!.style.zIndex)).toBeGreaterThan(Number(crosshair.element.style.zIndex));
    expect(markers.visible).toBe(false);
    expect(markers.disposed).toBe(false);

    const clip = root!.querySelector<HTMLDivElement>('[data-trace-kit-marker="clip"]');
    expect(clip).not.toBeNull();
    expect(clip!.style.overflow).toBe("hidden");
    expect(clip!.style.pointerEvents).toBe("none");

    markers.setPlotRect(80, 20, 700, 330);
    expect(clip!.style.left).toBe("80px");
    expect(clip!.style.top).toBe("20px");
    expect(clip!.style.width).toBe("700px");
    expect(clip!.style.height).toBe("330px");

    const entries: MarkerOverlayEntry[] = [
      {
        id: "M1",
        kind: "peak",
        label: "M1",
        selected: true,
        visible: true,
        relXCss: 140,
        relYCss: 80,
        hasY: true,
      },
      {
        id: "M2",
        kind: "valley",
        label: "M2",
        selected: false,
        visible: true,
        relXCss: 320,
        relYCss: 210,
        hasY: true,
      },
    ];
    markers.syncMarkers(entries);
    expect(markers.visible).toBe(true);
    expect(root!.style.display).toBe("block");

    const lines = root!.querySelectorAll<HTMLDivElement>('[data-trace-kit-marker="line"]');
    const pins = root!.querySelectorAll<HTMLDivElement>('[data-trace-kit-marker="pin"]');
    const badges = root!.querySelectorAll<HTMLDivElement>('[data-trace-kit-marker="badge"]');
    expect(lines.length).toBe(2);
    expect(pins.length).toBe(2);
    expect(badges.length).toBe(2);

    const line0 = lines[0]!;
    const pin0 = pins[0]!;
    const badge0 = badges[0]!;

    expect(line0.getAttribute("data-trace-kit-marker-id")).toBe("M1");
    expect(line0.getAttribute("data-trace-kit-marker-kind")).toBe("peak");
    expect(line0.getAttribute("data-trace-kit-marker-selected")).toBe("true");
    expect(line0.style.pointerEvents).toBe("none");
    expect(line0.style.transform).toBe("translate3d(140px, 0px, 0)");

    expect(pin0.getAttribute("data-trace-kit-marker-id")).toBe("M1");
    expect(pin0.getAttribute("data-trace-kit-marker-kind")).toBe("peak");
    expect(pin0.getAttribute("data-trace-kit-marker-selected")).toBe("true");
    expect(pin0.style.pointerEvents).toBe("auto");
    expect(pin0.style.cursor).toBe("ew-resize");
    expect(pin0.style.transform).toContain("translate3d(");

    expect(badge0.getAttribute("data-trace-kit-marker-id")).toBe("M1");
    expect(badge0.getAttribute("data-trace-kit-marker-kind")).toBe("peak");
    expect(badge0.getAttribute("data-trace-kit-marker-selected")).toBe("true");
    expect(badge0.style.pointerEvents).toBe("auto");
    expect(badge0.style.cursor).toBe("ew-resize");
    expect(badge0.style.transform).toContain("translate3d(");
    expect(badge0.textContent).toBe("M1");

    // Re-syncing reuses exact same pooled DOM nodes without creating or destroying nodes
    markers.syncMarkers([
      {
        id: "M1",
        kind: "peak",
        label: "M1*",
        selected: false,
        visible: true,
        relXCss: 185,
        relYCss: 95,
        hasY: true,
      },
    ]);
    const linesAfter = root!.querySelectorAll<HTMLDivElement>('[data-trace-kit-marker="line"]');
    const pinsAfter = root!.querySelectorAll<HTMLDivElement>('[data-trace-kit-marker="pin"]');
    const badgesAfter = root!.querySelectorAll<HTMLDivElement>('[data-trace-kit-marker="badge"]');
    expect(linesAfter.length).toBe(2);
    expect(linesAfter[0]).toBe(line0);
    expect(pinsAfter[0]).toBe(pin0);
    expect(badgesAfter[0]).toBe(badge0);
    expect(line0.style.transform).toBe("translate3d(185px, 0px, 0)");
    expect(badge0.textContent).toBe("M1*");
    expect(badge0.getAttribute("data-trace-kit-marker-selected")).toBe("false");
    // Unused pooled slot is hidden via display: none (never removed)
    expect(linesAfter[1]!.style.display).toBe("none");
    expect(pinsAfter[1]!.style.display).toBe("none");
    expect(badgesAfter[1]!.style.display).toBe("none");

    // Delta bar & FWHM bar use translate3d and pointer-events: none
    markers.setDeltaBar({ visible: true, x1Css: 140, x2Css: 320, yCss: 40, label: "Δ0.8 nm" });
    markers.setFwhmBar({
      visible: true,
      leftXCss: 120,
      rightXCss: 160,
      halfLevelYCss: 115,
      label: "0.04 nm",
    });

    const deltaBar = root!.querySelector<HTMLDivElement>('[data-trace-kit-marker="delta-bar"]');
    const fwhmBar = root!.querySelector<HTMLDivElement>('[data-trace-kit-marker="fwhm-bar"]');
    expect(deltaBar).not.toBeNull();
    expect(fwhmBar).not.toBeNull();
    expect(deltaBar!.style.pointerEvents).toBe("none");
    expect(deltaBar!.style.display).toBe("block");
    expect(deltaBar!.style.transform).toBe("translate3d(140px, 40px, 0)");
    expect(deltaBar!.style.width).toBe("180px");
    expect(fwhmBar!.style.pointerEvents).toBe("none");
    expect(fwhmBar!.style.display).toBe("block");
    expect(fwhmBar!.style.transform).toBe("translate3d(120px, 115px, 0)");
    expect(fwhmBar!.style.width).toBe("40px");

    // Zero getBoundingClientRect() layout reads during all overlay updates
    expect(rectSpy).toHaveBeenCalledTimes(0);

    // Style patching updates zIndex
    markers.setStyle({ zIndex: 28 });
    expect(root!.style.zIndex).toBe("28");

    // hide() hides root and bars
    markers.hide();
    expect(markers.visible).toBe(false);
    expect(root!.style.display).toBe("none");
    expect(deltaBar!.style.display).toBe("none");
    expect(fwhmBar!.style.display).toBe("none");
  });

  it("survives Canvas2D <-> WebGL2 atomic swaps with identical DOM node (===) trailing all canvases and zero canvas repaints", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    cleanups.push(() => container.remove());

    const createdRenderers: StubRenderer[] = [];
    const controller = createSpectrumEngineController({
      container,
      initialWidth: 800,
      initialHeight: 400,
      initialDpr: 1,
      autoResize: false,
      createCanvas2DRenderer: () => {
        const r = new StubRenderer("canvas2d");
        createdRenderers.push(r);
        return r;
      },
      createWebGL2Renderer: () => {
        const r = new StubRenderer("webgl2");
        createdRenderers.push(r);
        return r;
      },
    });
    const selection = createRangeSelectionOverlay({ container });
    const crosshair = createCrosshairOverlay({ container });
    const markers = createMeasurementMarkerOverlay({ container });
    cleanups.push(() => {
      markers.dispose();
      crosshair.dispose();
      selection.dispose();
      controller.dispose();
    });

    const initialElement = markers.element;
    const totalRenders = (): number =>
      createdRenderers.reduce((sum, r) => sum + r.renderCount, 0);
    const rendersBeforeOverlay = totalRenders();

    markers.setPlotRect(80, 20, 700, 330);
    markers.syncMarkers([
      {
        id: "M1",
        kind: "point",
        label: "M1",
        selected: true,
        visible: true,
        relXCss: 100,
        relYCss: 120,
        hasY: true,
      },
      {
        id: "M2",
        kind: "point",
        label: "M2",
        selected: false,
        visible: true,
        relXCss: 260,
        relYCss: 150,
        hasY: true,
      },
    ]);
    markers.setDeltaBar({ visible: true, x1Css: 100, x2Css: 260, yCss: 50 });
    markers.setFwhmBar({ visible: true, leftXCss: 90, rightXCss: 110, halfLevelYCss: 140 });
    expect(totalRenders()).toBe(rendersBeforeOverlay);

    // Swap Canvas2D -> WebGL2 -> Canvas2D
    controller.setMode("webgl2");
    expect(controller.activeKind).toBe("webgl2");
    expect(markers.element).toBe(initialElement);
    let children = Array.from(container.children);
    let lastCanvasIdx = -1;
    for (let i = 0; i < children.length; i += 1) {
      if (children[i]!.tagName === "CANVAS") lastCanvasIdx = i;
    }
    expect(children.indexOf(markers.element)).toBeGreaterThan(lastCanvasIdx);

    controller.setMode("canvas2d");
    expect(controller.activeKind).toBe("canvas2d");
    expect(markers.element).toBe(initialElement);
    children = Array.from(container.children);
    lastCanvasIdx = -1;
    for (let i = 0; i < children.length; i += 1) {
      if (children[i]!.tagName === "CANVAS") lastCanvasIdx = i;
    }
    expect(children.indexOf(markers.element)).toBeGreaterThan(lastCanvasIdx);

    const rendersAfterSwaps = totalRenders();
    markers.syncMarkers([
      {
        id: "M1",
        kind: "point",
        label: "M1",
        selected: true,
        visible: true,
        relXCss: 200,
        relYCss: 100,
        hasY: true,
      },
    ]);
    expect(totalRenders()).toBe(rendersAfterSwaps);

    // Idempotent dispose() removes root and makes subsequent calls safe no-ops
    markers.dispose();
    markers.dispose();
    expect(markers.disposed).toBe(true);
    expect(markers.visible).toBe(false);
    expect(container.querySelector('[data-trace-kit-overlay="markers"]')).toBeNull();
    expect(() => {
      markers.setPlotRect(0, 0, 100, 100);
      markers.syncMarkers([]);
      markers.setDeltaBar(null);
      markers.setFwhmBar(null);
      markers.setStyle({ zIndex: 30 });
      markers.hide();
    }).not.toThrow();
  });
});
