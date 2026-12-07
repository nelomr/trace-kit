import {
  AXIS_SIDE_LEFT,
  Y_SCALE_KIND_LOG,
  commitPayloadRevision,
  createCrosshairSyncBus,
  createSpectrumDataPayload,
  projectAbsoluteX,
  type SpectrumDataPayload,
  type YAxisRegistration,
} from "@nmdevs/trace-kit-core";
import { ensureDefaultFont } from "@nmdevs/trace-kit-renderers/font";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { Canvas2DRenderer } from "../../src/canvas2d/canvas2d-renderer.js";
import type { FigureRenderer } from "../../src/figure-renderer.js";
import { WebGL2FigureRenderer } from "../../src/webgl2/webgl2-figure-renderer.js";
import {
  createCrosshairController,
  createRangeSelectionController,
  createSpectrumEngineController,
  createViewportInteractionController,
} from "../../src/controller/index.js";

const WIDTH = 440;
const HEIGHT = 260;
const DPR = 1;

function makeLinearPayload(sampleCount: number, xMin = 1550, xMax = 1590): SpectrumDataPayload {
  const payload = createSpectrumDataPayload({
    capacity: sampleCount,
    xOrigin: xMin,
    xUnit: "nm",
    yUnit: "dBm",
  });
  const span = xMax - xMin;
  for (let i = 0; i < sampleCount; i += 1) {
    const t = sampleCount > 1 ? i / (sampleCount - 1) : 0;
    payload.x[i] = t * span;
    payload.y[i] = -60 + 40 * Math.exp(-Math.pow((t - 0.5) / 0.14, 2));
  }
  commitPayloadRevision(payload, sampleCount);
  return payload;
}

function makeLogPowerPayload(sampleCount: number, xMin = 1550, xMax = 1590): SpectrumDataPayload {
  const payload = createSpectrumDataPayload({
    capacity: sampleCount,
    xOrigin: xMin,
    xUnit: "nm",
    yUnit: "mW",
  });
  const span = xMax - xMin;
  for (let i = 0; i < sampleCount; i += 1) {
    const t = sampleCount > 1 ? i / (sampleCount - 1) : 0;
    payload.x[i] = t * span;
    const exp = -3 + 3 * Math.exp(-Math.pow((t - 0.5) / 0.15, 2));
    payload.y[i] = 10 ** exp;
  }
  commitPayloadRevision(payload, sampleCount);
  return payload;
}

function wrapRenderCounter(renderer: FigureRenderer, onRender: () => void): FigureRenderer {
  const origRender = renderer.render.bind(renderer);
  renderer.render = () => {
    onRender();
    origRender();
  };
  return renderer;
}

function assertSelectionOverlayAboveCanvases(container: HTMLElement): HTMLDivElement {
  const overlays = container.querySelectorAll<HTMLDivElement>(
    '[data-trace-kit-overlay="selection"]',
  );
  expect(overlays.length).toBe(1);
  const overlay = overlays[0]!;
  const children = Array.from(container.children);
  const overlayIdx = children.indexOf(overlay);
  const canvases = Array.from(container.querySelectorAll("canvas"));
  expect(canvases.length).toBeGreaterThan(0);
  for (const canvas of canvases) {
    expect(overlayIdx).toBeGreaterThan(children.indexOf(canvas));
  }
  return overlay;
}

const cleanups: Array<() => void> = [];

function createMountedContainer(): HTMLDivElement {
  const container = document.createElement("div");
  container.style.width = `${WIDTH}px`;
  container.style.height = `${HEIGHT}px`;
  container.style.display = "inline-block";
  document.body.appendChild(container);
  cleanups.push(() => container.remove());
  return container;
}

beforeAll(async () => {
  await ensureDefaultFont();
});

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

describe("Range selection real Chromium visual & compositor verification (Step 13.3)", () => {
  it("renders zIndex 15 < 20 selection overlay, syncs X/XY brushing via translate3d, clips deep-zoom partial overlaps, survives Canvas2D<->WebGL2 swaps (===), and triggers 0 canvas repaints", () => {
    const bus = createCrosshairSyncBus({ groupId: "chromium-range" });
    cleanups.push(() => bus.dispose());

    let brushRenders = 0;
    let countingBrush = false;
    const countRender = (): void => {
      if (countingBrush) brushRenders += 1;
    };

    // Chart 1: Canvas2D linear dBm [1550, 1590]
    const c1El = createMountedContainer();
    const ctrl1 = createSpectrumEngineController({
      container: c1El,
      mode: "canvas2d",
      autoResize: false,
      initialWidth: WIDTH,
      initialHeight: HEIGHT,
      initialDpr: DPR,
      createCanvas2DRenderer: (opts) => wrapRenderCounter(new Canvas2DRenderer(opts), countRender),
      createWebGL2Renderer: (opts) => wrapRenderCounter(new WebGL2FigureRenderer(opts), countRender),
    });
    ctrl1.setData(makeLinearPayload(1001, 1550, 1590));
    ctrl1.setDomain(1550, 1590, -80, 0);
    ctrl1.render();

    // Chart 2: WebGL2 log10 mW [1550, 1590] (100k samples -> real WebGL2)
    const logAxes: readonly YAxisRegistration[] = [
      { id: "mw", scaleKind: Y_SCALE_KIND_LOG, domainMin: 1e-4, domainMax: 1, side: AXIS_SIDE_LEFT },
    ];
    const c2El = createMountedContainer();
    const ctrl2 = createSpectrumEngineController({
      container: c2El,
      mode: "auto",
      autoResize: false,
      initialWidth: WIDTH,
      initialHeight: HEIGHT,
      initialDpr: DPR,
      yAxes: logAxes,
      createCanvas2DRenderer: (opts) => wrapRenderCounter(new Canvas2DRenderer(opts), countRender),
      createWebGL2Renderer: (opts) => wrapRenderCounter(new WebGL2FigureRenderer(opts), countRender),
    });
    ctrl2.setData(makeLogPowerPayload(100_000, 1550, 1590));
    ctrl2.setDomain(1550, 1590, 1e-4, 1);
    ctrl2.render();

    // Chart 3: Deeply zoomed peer [1565, 1575] (partial-overlap clipping test)
    const c3El = createMountedContainer();
    const ctrl3 = createSpectrumEngineController({
      container: c3El,
      mode: "canvas2d",
      autoResize: false,
      initialWidth: WIDTH,
      initialHeight: HEIGHT,
      initialDpr: DPR,
      createCanvas2DRenderer: (opts) => wrapRenderCounter(new Canvas2DRenderer(opts), countRender),
    });
    ctrl3.setData(makeLinearPayload(401, 1565, 1575));
    ctrl3.setDomain(1565, 1575, -80, 0);
    ctrl3.render();

    const inter1 = createViewportInteractionController({ controller: ctrl1, dragMode: "pan" });
    const xh1 = createCrosshairController({ controller: ctrl1, bus, sourceId: "c1" });
    const rs1 = createRangeSelectionController({
      controller: ctrl1,
      bus,
      sourceId: "c1",
      mode: "x",
      syncMode: "x",
      trigger: "alt",
    });
    const rs2 = createRangeSelectionController({
      controller: ctrl2,
      bus,
      sourceId: "c2",
      mode: "xy",
      syncMode: "xy",
      trigger: "primary",
    });
    const rs3 = createRangeSelectionController({
      controller: ctrl3,
      bus,
      sourceId: "c3",
      mode: "x",
      syncMode: "x",
      trigger: "alt",
    });

    cleanups.push(() => {
      rs1.dispose();
      rs2.dispose();
      rs3.dispose();
      xh1.dispose();
      inter1.dispose();
      ctrl1.dispose();
      ctrl2.dispose();
      ctrl3.dispose();
    });

    // Verify zIndex layering: selection (15) < crosshair (20)
    const selOverlay1 = assertSelectionOverlayAboveCanvases(c1El);
    const xhOverlay1 = c1El.querySelector<HTMLDivElement>('[data-trace-kit-overlay="crosshair"]')!;
    expect(Number(getComputedStyle(selOverlay1).zIndex)).toBe(15);
    expect(Number(getComputedStyle(xhOverlay1).zIndex)).toBe(20);
    expect(Number(getComputedStyle(selOverlay1).zIndex)).toBeLessThan(
      Number(getComputedStyle(xhOverlay1).zIndex),
    );

    // Enable zero-repaint gate during Alt+drag X brush on Chart 1 (1560 -> 1570)
    brushRenders = 0;
    countingBrush = true;

    const r1 = c1El.getBoundingClientRect();
    const t1 = ctrl1.transform;
    const xStart = r1.left + projectAbsoluteX(t1, 1560) / t1.dpr;
    const xEnd = r1.left + projectAbsoluteX(t1, 1570) / t1.dpr;
    const yMid = r1.top + (t1.plotTop + t1.plotHeight * 0.5) / t1.dpr;

    c1El.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
        altKey: true,
        clientX: xStart,
        clientY: yMid,
      }),
    );
    expect(inter1.state).toBe("idle");
    expect(rs1.state).toBe("armed");

    for (let i = 1; i <= 20; i += 1) {
      const frac = i / 20;
      c1El.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          cancelable: true,
          button: 0,
          pointerId: 1,
          pointerType: "mouse",
          altKey: true,
          clientX: xStart + (xEnd - xStart) * frac,
          clientY: yMid,
        }),
      );
    }
    expect(rs1.state).toBe("brushing");
    const band1 = c1El.querySelector<HTMLDivElement>('[data-trace-kit-selection="band"]')!;
    expect(band1.getAttribute("data-trace-kit-selection-phase")).toBe("brushing");
    expect(band1.style.transform).toContain("translate3d(");

    c1El.dispatchEvent(
      new PointerEvent("pointerup", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
        altKey: true,
        clientX: xEnd,
        clientY: yMid,
      }),
    );
    expect(rs1.state).toBe("selected");
    expect(band1.getAttribute("data-trace-kit-selection-phase")).toBe("committed");

    // Chart 3 ([1565, 1575]) receives [1560, 1570] -> left half partial-overlap clip, width <= plotWidth
    const band3 = c3El.querySelector<HTMLDivElement>('[data-trace-kit-selection="band"]')!;
    const band3Rect = band3.getBoundingClientRect();
    const plotW3 = ctrl3.transform.plotWidth / ctrl3.transform.dpr;
    expect(band3Rect.width).toBeGreaterThan(plotW3 * 0.45);
    expect(band3Rect.width).toBeLessThanOrEqual(plotW3 * 0.55);

    // XY brush on Chart 2 (WebGL2 log10 Y) using primary trigger
    const r2 = c2El.getBoundingClientRect();
    const t2 = ctrl2.transform;
    const x2Start = r2.left + projectAbsoluteX(t2, 1562) / t2.dpr;
    const x2End = r2.left + projectAbsoluteX(t2, 1578) / t2.dpr;
    const y2Top = r2.top + (t2.plotTop + t2.plotHeight * 0.25) / t2.dpr;
    const y2Bot = r2.top + (t2.plotTop + t2.plotHeight * 0.75) / t2.dpr;

    c2El.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 2,
        pointerType: "mouse",
        clientX: x2Start,
        clientY: y2Top,
      }),
    );
    c2El.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 2,
        pointerType: "mouse",
        clientX: x2End,
        clientY: y2Bot,
      }),
    );
    c2El.dispatchEvent(
      new PointerEvent("pointerup", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 2,
        pointerType: "mouse",
        clientX: x2End,
        clientY: y2Bot,
      }),
    );
    expect(rs2.state).toBe("selected");
    expect(bus.getRangeState().hasY).toBe(true);
    expect(bus.getRangeState().yMin).toBeGreaterThan(0);
    expect(bus.getRangeState().yMin).toBeLessThan(bus.getRangeState().yMax);

    const band2 = c2El.querySelector<HTMLDivElement>('[data-trace-kit-selection="band"]')!;
    const band2Rect = band2.getBoundingClientRect();
    const plotH2 = t2.plotHeight / t2.dpr;
    expect(band2Rect.height).toBeGreaterThan(plotH2 * 0.4);
    expect(band2Rect.height).toBeLessThan(plotH2 * 0.6);

    // Strictly 0 canvas repaints across all brushing & sync updates!
    expect(brushRenders).toBe(0);

    // Canvas2D <-> WebGL2 <-> Canvas2D swap survival on Chart 1 with strict === DOM node identity
    countingBrush = false;
    ctrl1.setMode("webgl2");
    expect(c1El.querySelector('[data-trace-kit-overlay="selection"]')).toBe(selOverlay1);
    assertSelectionOverlayAboveCanvases(c1El);
    expect(selOverlay1.style.display).toBe("block");

    ctrl1.setMode("canvas2d");
    expect(c1El.querySelector('[data-trace-kit-overlay="selection"]')).toBe(selOverlay1);
    assertSelectionOverlayAboveCanvases(c1El);
    expect(selOverlay1.style.display).toBe("block");

    // Deep-zoom 40,000x clamp on Chart 3
    ctrl3.setDomain(1566.0, 1566.001, -80, 0);
    const deepWidth3 = band3.getBoundingClientRect().width;
    expect(deepWidth3).toBeGreaterThan(0);
    expect(deepWidth3).toBeLessThanOrEqual(plotW3 + 1);
  });
});
