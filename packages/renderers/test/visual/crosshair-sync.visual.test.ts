import {
  AXIS_SIDE_LEFT,
  Y_SCALE_KIND_LINEAR,
  Y_SCALE_KIND_LOG,
  commitPayloadRevision,
  createCrosshairSyncBus,
  createSpectrumDataPayload,
  createTraceCollection,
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
  createSpectrumEngineController,
  createViewportInteractionController,
} from "../../src/controller/index.js";

const WIDTH = 440;
const HEIGHT = 260;
const DPR = 1;

function makeLinearPayload(sampleCount: number, xMin = 1550, xMax = 1560): SpectrumDataPayload {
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
    payload.y[i] = -60 + 40 * Math.exp(-Math.pow((t - 0.5) / 0.12, 2));
  }
  commitPayloadRevision(payload, sampleCount);
  return payload;
}

function makeLogPowerPayload(sampleCount: number, xMin = 1550, xMax = 1560): SpectrumDataPayload {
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
    const exp = -1 + 2.5 * Math.exp(-Math.pow((t - 0.5) / 0.15, 2));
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

function assertOverlayAboveCanvases(container: HTMLElement): HTMLDivElement {
  const overlays = container.querySelectorAll<HTMLDivElement>(
    '[data-trace-kit-overlay="crosshair"]',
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

describe("Crosshair sync real Chromium visual & compositor verification", () => {
  it("synchronizes 4 charts with plot-clipped translate3d hairlines, multi-axis snap dots, hideDuringGesture, engine swap survival, and 0 canvas repaints", () => {
    const bus = createCrosshairSyncBus({ groupId: "chromium-4" });
    cleanups.push(() => bus.dispose());

    let hoverRenders = 0;
    let countingHover = false;
    const countRender = (): void => {
      if (countingHover) hoverRenders += 1;
    };

    // Chart 1: Canvas2D linear dBm [1550, 1560]
    const c1El = createMountedContainer();
    const ctrl1 = createSpectrumEngineController({
      container: c1El,
      mode: "auto",
      autoResize: false,
      initialWidth: WIDTH,
      initialHeight: HEIGHT,
      initialDpr: DPR,
      createCanvas2DRenderer: (opts) => wrapRenderCounter(new Canvas2DRenderer(opts), countRender),
      createWebGL2Renderer: (opts) => wrapRenderCounter(new WebGL2FigureRenderer(opts), countRender),
    });
    ctrl1.setData(makeLinearPayload(1001, 1550, 1560));
    ctrl1.setDomain(1550, 1560, -80, 0);
    ctrl1.render();

    // Chart 2: WebGL2 log10 mW [1550, 1560] (100k samples -> real WebGL2)
    const logAxes: readonly YAxisRegistration[] = [
      { id: "mw", scaleKind: Y_SCALE_KIND_LOG, domainMin: 0.01, domainMax: 1000, side: AXIS_SIDE_LEFT },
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
    ctrl2.setData(makeLogPowerPayload(100_000, 1550, 1560));
    ctrl2.setDomain(1550, 1560, 0.01, 1000);
    ctrl2.render();

    // Chart 3: Canvas2D multi-trace with dual Y axes (linear + log10) and NaN gap at 1555
    const multiAxes: readonly YAxisRegistration[] = [
      { id: "lin", scaleKind: Y_SCALE_KIND_LINEAR, domainMin: -10, domainMax: 10, side: AXIS_SIDE_LEFT },
      { id: "log", scaleKind: Y_SCALE_KIND_LOG, domainMin: 0.1, domainMax: 100, side: AXIS_SIDE_LEFT },
    ];
    const c3El = createMountedContainer();
    const ctrl3 = createSpectrumEngineController({
      container: c3El,
      mode: "canvas2d",
      autoResize: false,
      initialWidth: WIDTH,
      initialHeight: HEIGHT,
      initialDpr: DPR,
      yAxes: multiAxes,
      createCanvas2DRenderer: (opts) => wrapRenderCounter(new Canvas2DRenderer(opts), countRender),
    });
    const gapPayload = createSpectrumDataPayload({ capacity: 101, xOrigin: 1550, xUnit: "nm", yUnit: "rad" });
    const logTracePayload = createSpectrumDataPayload({ capacity: 101, xOrigin: 1550, xUnit: "nm", yUnit: "mW" });
    for (let i = 0; i < 101; i += 1) {
      const xOffset = i * 0.1;
      gapPayload.x[i] = xOffset;
      gapPayload.y[i] = i === 50 ? Number.NaN : Math.sin(xOffset);
      logTracePayload.x[i] = xOffset;
      logTracePayload.y[i] = 10;
    }
    commitPayloadRevision(gapPayload, 101);
    commitPayloadRevision(logTracePayload, 101);
    ctrl3.setTraces(
      createTraceCollection(
        [
          { id: "phase-gap", payload: gapPayload, yAxisId: "lin", style: { color: "#f97316" } },
          { id: "power-log", payload: logTracePayload, yAxisId: "log", style: { color: "#22c55e" } },
        ],
        multiAxes,
        1550,
        1560,
      ),
    );
    ctrl3.render();

    // Chart 4: Canvas2D independently zoomed [1556, 1560]
    const c4El = createMountedContainer();
    const ctrl4 = createSpectrumEngineController({
      container: c4El,
      mode: "canvas2d",
      autoResize: false,
      initialWidth: WIDTH,
      initialHeight: HEIGHT,
      initialDpr: DPR,
      createCanvas2DRenderer: (opts) => wrapRenderCounter(new Canvas2DRenderer(opts), countRender),
    });
    ctrl4.setData(makeLinearPayload(401, 1556, 1560));
    ctrl4.setDomain(1556, 1560, -80, 0);
    ctrl4.render();

    const interaction1 = createViewportInteractionController({ controller: ctrl1 });
    const xh1 = createCrosshairController({ controller: ctrl1, bus, sourceId: "ch1" });
    const xh2 = createCrosshairController({ controller: ctrl2, bus, sourceId: "ch2" });
    const xh3 = createCrosshairController({ controller: ctrl3, bus, sourceId: "ch3" });
    const xh4 = createCrosshairController({ controller: ctrl4, bus, sourceId: "ch4" });
    cleanups.push(() => {
      xh1.dispose();
      xh2.dispose();
      xh3.dispose();
      xh4.dispose();
      interaction1.dispose();
      ctrl1.dispose();
      ctrl2.dispose();
      ctrl3.dispose();
      ctrl4.dispose();
    });

    // Enable zero-repaint gate during hover sweeps
    hoverRenders = 0;
    countingHover = true;

    const r1 = c1El.getBoundingClientRect();
    const t1 = ctrl1.transform;
    const targetClientX = r1.left + projectAbsoluteX(t1, 1555) / t1.dpr;
    const targetClientY = r1.top + (t1.plotTop + t1.plotHeight * 0.5) / t1.dpr;

    c1El.dispatchEvent(
      new PointerEvent("pointerenter", { clientX: targetClientX, clientY: targetClientY, pointerId: 1 }),
    );
    c1El.dispatchEvent(
      new PointerEvent("pointermove", { bubbles: true, clientX: targetClientX, clientY: targetClientY, pointerId: 1 }),
    );

    // Verify 4-chart alignment & plot clipping in real browser layout
    for (const [el, ctrl] of [
      [c1El, ctrl1],
      [c2El, ctrl2],
      [c3El, ctrl3],
    ] as const) {
      assertOverlayAboveCanvases(el);
      const containerRect = el.getBoundingClientRect();
      const t = ctrl.transform;
      const vLine = el.querySelector<HTMLDivElement>('[data-trace-kit-crosshair="v"]')!;
      expect(vLine.style.display).toBe("block");
      expect(vLine.style.transform).toContain("translate3d(");

      const vRect = vLine.getBoundingClientRect();
      const expectedLeft = containerRect.left + projectAbsoluteX(t, 1555) / t.dpr;
      expect(Math.abs(vRect.left - expectedLeft)).toBeLessThanOrEqual(1.5);

      const plotTopScreen = containerRect.top + t.plotTop / t.dpr;
      const plotBottomScreen = containerRect.top + (t.plotTop + t.plotHeight) / t.dpr;
      expect(vRect.top).toBeGreaterThanOrEqual(plotTopScreen - 1);
      expect(vRect.bottom).toBeLessThanOrEqual(plotBottomScreen + 1);
    }

    // Chart 3 multi-axis snap dots: phase-gap (NaN at 1555) hidden, power-log visible
    const visibleDots3 = Array.from(
      c3El.querySelectorAll<HTMLDivElement>('[data-trace-kit-crosshair="dot"]'),
    ).filter((d) => d.style.display === "block");
    expect(visibleDots3.length).toBe(1);
    expect(visibleDots3[0]!.getAttribute("data-trace-kit-trace-id")).toBe("power-log");

    // Chart 4 out of zoomed window [1556, 1560] -> hidden
    const overlay4 = c4El.querySelector<HTMLDivElement>('[data-trace-kit-overlay="crosshair"]')!;
    expect(overlay4.style.display).toBe("none");

    // 50 synced hover sweeps -> strictly 0 canvas repaints!
    for (let i = 0; i < 50; i += 1) {
      const frac = i / 49;
      const sweepX = r1.left + (t1.plotLeft + frac * t1.plotWidth) / t1.dpr;
      c1El.dispatchEvent(
        new PointerEvent("pointermove", { bubbles: true, clientX: sweepX, clientY: targetClientY, pointerId: 1 }),
      );
    }
    expect(hoverRenders).toBe(0);

    // hideDuringGesture during real drag-pan on Chart 1
    countingHover = false;
    const overlay1 = assertOverlayAboveCanvases(c1El);
    c1El.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
        clientX: targetClientX,
        clientY: targetClientY,
      }),
    );
    expect(ctrl1.gestureActive).toBe(true);
    expect(overlay1.style.display).toBe("none");
    c1El.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
        clientX: targetClientX + 20,
        clientY: targetClientY,
      }),
    );
    expect(overlay1.style.display).toBe("none");
    c1El.dispatchEvent(
      new PointerEvent("pointerup", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
        clientX: targetClientX + 20,
        clientY: targetClientY,
      }),
    );
    expect(ctrl1.gestureActive).toBe(false);

    // Canvas2D <-> WebGL2 <-> Canvas2D swap survival on Chart 1 with identical overlay element (===)
    const overlayRefBefore = c1El.querySelector<HTMLDivElement>(
      '[data-trace-kit-overlay="crosshair"]',
    )!;
    ctrl1.setMode("webgl2");
    expect(c1El.querySelector('[data-trace-kit-overlay="crosshair"]')).toBe(overlayRefBefore);
    assertOverlayAboveCanvases(c1El);

    ctrl1.setMode("canvas2d");
    expect(c1El.querySelector('[data-trace-kit-overlay="crosshair"]')).toBe(overlayRefBefore);
    assertOverlayAboveCanvases(c1El);

    // Post-swap hover still aligns and triggers 0 canvas repaints
    hoverRenders = 0;
    countingHover = true;
    const t1Post = ctrl1.transform;
    const postX = r1.left + (t1Post.plotLeft + t1Post.plotWidth * 0.5) / t1Post.dpr;
    c1El.dispatchEvent(
      new PointerEvent("pointermove", { bubbles: true, clientX: postX, clientY: targetClientY, pointerId: 1 }),
    );
    expect(overlayRefBefore.style.display).toBe("block");
    expect(hoverRenders).toBe(0);
  });
});
