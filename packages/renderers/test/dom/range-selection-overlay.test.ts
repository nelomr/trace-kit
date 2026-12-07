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
  DEFAULT_RANGE_SELECTION_STYLE,
  createCrosshairOverlay,
  createRangeSelectionOverlay,
  createSpectrumEngineController,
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

describe("RangeSelectionOverlay (Step 13.3)", () => {
  it("mounts canonical DOM hierarchy with zIndex 15 (< CrosshairOverlay 20), translate3d positioning, and phase styling", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    cleanups.push(() => container.remove());

    expect(Object.isFrozen(DEFAULT_RANGE_SELECTION_STYLE)).toBe(true);
    expect(DEFAULT_RANGE_SELECTION_STYLE.zIndex).toBe(15);
    expect(DEFAULT_RANGE_SELECTION_STYLE.zIndex).toBeLessThan(DEFAULT_CROSSHAIR_STYLE.zIndex);

    const selection = createRangeSelectionOverlay({ container });
    const crosshair = createCrosshairOverlay({ container });
    cleanups.push(() => {
      selection.dispose();
      crosshair.dispose();
    });

    const root = container.querySelector<HTMLDivElement>('[data-trace-kit-overlay="selection"]');
    expect(root).toBe(selection.element);
    expect(root).not.toBeNull();
    expect(root!.style.position).toBe("absolute");
    expect(root!.style.pointerEvents).toBe("none");
    expect(root!.style.overflow).toBe("hidden");
    expect(root!.style.display).toBe("none");
    expect(Number(root!.style.zIndex)).toBe(15);
    expect(Number(root!.style.zIndex)).toBeLessThan(Number(crosshair.element.style.zIndex));
    expect(selection.visible).toBe(false);
    expect(selection.disposed).toBe(false);

    const clip = root!.querySelector<HTMLDivElement>('[data-trace-kit-selection="clip"]');
    const band = root!.querySelector<HTMLDivElement>('[data-trace-kit-selection="band"]');
    expect(clip).not.toBeNull();
    expect(band).not.toBeNull();
    expect(clip!.style.overflow).toBe("hidden");
    expect(band!.style.boxSizing).toBe("border-box");
    expect(band!.style.willChange).toBe("transform");
    expect(band!.style.display).toBe("none");

    selection.setPlotRect(60, 20, 600, 300);
    expect(clip!.style.left).toBe("60px");
    expect(clip!.style.top).toBe("20px");
    expect(clip!.style.width).toBe("600px");
    expect(clip!.style.height).toBe("300px");

    selection.setBand(100, 0, 150, 300, "brushing");
    expect(selection.visible).toBe(true);
    expect(root!.style.display).toBe("block");
    expect(band!.style.display).toBe("block");
    expect(band!.style.transform).toBe("translate3d(100px, 0px, 0)");
    expect(band!.style.width).toBe("150px");
    expect(band!.style.height).toBe("300px");
    expect(band!.getAttribute("data-trace-kit-selection-phase")).toBe("brushing");
    expect(band!.style.backgroundColor).toBe(DEFAULT_RANGE_SELECTION_STYLE.brushingFillColor);

    selection.setBand(100, 0, 150, 300, "committed");
    expect(band!.getAttribute("data-trace-kit-selection-phase")).toBe("committed");
    expect(band!.style.backgroundColor).toBe(DEFAULT_RANGE_SELECTION_STYLE.fillColor);

    // Invalid / negative geometry hides cleanly
    selection.setBand(Number.NaN, 0, 100, 100, "committed");
    expect(selection.visible).toBe(false);
    expect(root!.style.display).toBe("none");
    expect(band!.style.display).toBe("none");
  });

  it("dirty-tracks setPlotRect and setBand so identical calls perform zero redundant DOM style writes", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    cleanups.push(() => container.remove());

    const overlay = createRangeSelectionOverlay({ container });
    cleanups.push(() => overlay.dispose());

    const clip = overlay.element.querySelector<HTMLDivElement>('[data-trace-kit-selection="clip"]')!;
    const band = overlay.element.querySelector<HTMLDivElement>('[data-trace-kit-selection="band"]')!;

    overlay.setPlotRect(60, 20, 600, 300);
    overlay.setBand(100, 10, 150, 200, "brushing");

    const clipWrites: string[] = [];
    const bandWrites: string[] = [];
    const rawClipStyle = clip.style;
    const rawBandStyle = band.style;
    const clipStyleProxy = new Proxy(rawClipStyle, {
      set(target, prop, value, receiver) {
        clipWrites.push(String(prop));
        return Reflect.set(target, prop, value, receiver);
      },
    });
    const bandStyleProxy = new Proxy(rawBandStyle, {
      set(target, prop, value, receiver) {
        bandWrites.push(String(prop));
        return Reflect.set(target, prop, value, receiver);
      },
    });
    Object.defineProperty(clip, "style", { configurable: true, get: () => clipStyleProxy });
    Object.defineProperty(band, "style", { configurable: true, get: () => bandStyleProxy });
    const bandAttrSpy = vi.spyOn(band, "setAttribute");

    // Duplicate identical calls -> 0 DOM style/attribute writes
    overlay.setPlotRect(60, 20, 600, 300);
    overlay.setBand(100, 10, 150, 200, "brushing");

    expect(clipWrites).toEqual([]);
    expect(bandWrites).toEqual([]);
    expect(bandAttrSpy).not.toHaveBeenCalled();

    // Changing only phase updates phase attribute & phase styles without rewriting transform/width/height
    overlay.setBand(100, 10, 150, 200, "committed");
    expect(bandWrites).toEqual(["backgroundColor", "border"]);
    const phaseCalls = bandAttrSpy.mock.calls.filter(
      ([attr]) => attr === "data-trace-kit-selection-phase",
    );
    expect(phaseCalls).toEqual([["data-trace-kit-selection-phase", "committed"]]);
  });

  it("updates style in place via setStyle without recreating DOM nodes, triggers 0 canvas repaints across 100 updates, survives Canvas2D<->WebGL2 swaps with === identity, and disposes idempotently", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    cleanups.push(() => container.remove());

    const renderers: StubRenderer[] = [];
    const controller = createSpectrumEngineController({
      container,
      mode: "canvas2d",
      autoResize: false,
      initialWidth: 800,
      initialHeight: 400,
      initialDpr: 1,
      createCanvas2DRenderer: () => {
        const r = new StubRenderer("canvas2d");
        renderers.push(r);
        return r;
      },
      createWebGL2Renderer: () => {
        const r = new StubRenderer("webgl2");
        renderers.push(r);
        return r;
      },
    });
    cleanups.push(() => controller.dispose());

    const overlay = createRangeSelectionOverlay({ container });
    const rootBefore = overlay.element;
    const bandBefore = rootBefore.querySelector<HTMLDivElement>('[data-trace-kit-selection="band"]')!;

    overlay.setPlotRect(80, 20, 700, 330);
    for (const r of renderers) r.renderCount = 0;

    // 100 compositor updates -> 0 canvas repaints
    for (let i = 0; i < 100; i += 1) {
      overlay.setBand(i * 2, 0, 120 + i, 330, i < 99 ? "brushing" : "committed");
    }
    expect(renderers.reduce((sum, r) => sum + r.renderCount, 0)).toBe(0);

    // In-place style update preserves exact DOM element identity
    overlay.setStyle({
      fillColor: "rgba(16, 185, 129, 0.25)",
      borderColor: "rgb(16, 185, 129)",
      borderWidth: 2,
      zIndex: 18,
    });
    expect(overlay.element).toBe(rootBefore);
    expect(rootBefore.querySelector('[data-trace-kit-selection="band"]')).toBe(bandBefore);
    expect(rootBefore.style.zIndex).toBe("18");
    expect(bandBefore.style.backgroundColor).toBe("rgba(16, 185, 129, 0.25)");

    // Survives Canvas2D -> WebGL2 -> Canvas2D swaps with strict === identity above all canvases
    controller.setMode("webgl2");
    expect(container.querySelector('[data-trace-kit-overlay="selection"]')).toBe(rootBefore);
    const childrenWebGL = Array.from(container.children);
    const canvasesWebGL = Array.from(container.querySelectorAll("canvas"));
    expect(canvasesWebGL.length).toBe(3);
    for (const canvas of canvasesWebGL) {
      expect(childrenWebGL.indexOf(rootBefore)).toBeGreaterThan(childrenWebGL.indexOf(canvas));
    }

    controller.setMode("canvas2d");
    expect(container.querySelector('[data-trace-kit-overlay="selection"]')).toBe(rootBefore);
    expect(container.querySelectorAll("canvas").length).toBe(1);

    // Idempotent dispose removes overlay without touching managed canvases
    overlay.dispose();
    overlay.dispose();
    expect(overlay.disposed).toBe(true);
    expect(overlay.visible).toBe(false);
    expect(container.querySelector('[data-trace-kit-overlay="selection"]')).toBeNull();
    expect(container.querySelectorAll("canvas").length).toBe(1);

    // Late calls after dispose are safe no-ops
    overlay.setPlotRect(0, 0, 100, 100);
    overlay.setBand(10, 10, 50, 50, "committed");
    overlay.setStyle({ zIndex: 99 });
    overlay.hide();
    expect(overlay.visible).toBe(false);
  });
});
