/** @vitest-environment happy-dom */
import {
  allocateMatrixBuffer,
  createCrosshairSyncBus,
  createMatrixDataPayload,
  projectAbsoluteX,
  projectY,
  type MatrixDataPayload,
} from "@nmdevs/trace-kit-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_HEATMAP_HYSTERESIS,
  createHeatmapController,
  type HeatmapCellEvent,
  type HeatmapRenderer,
  type HeatmapSliceEvent,
  type HeatmapWebGL2FallbackEvent,
} from "../../src/heatmap/index.js";

const containers: HTMLElement[] = [];

function createContainer(w = 480, h = 320): HTMLDivElement {
  const el = document.createElement("div");
  el.style.width = `${w}px`;
  el.style.height = `${h}px`;
  el.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    right: w,
    bottom: h,
    width: w,
    height: h,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  document.body.appendChild(el);
  containers.push(el);
  return el;
}

function makePayload(rows: number, cols: number): MatrixDataPayload {
  const values = allocateMatrixBuffer(rows * cols);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      values[r * cols + c] = r * 100 + c;
    }
  }
  return createMatrixDataPayload({
    rows,
    cols,
    values,
    xStart: 1550,
    xStep: 0.5,
    yStart: 0,
    yStep: 1,
    xUnit: "nm",
    yUnit: "V",
    zUnit: "dBm",
  });
}

function createStubRenderer(kind: "canvas2d" | "webgl2"): {
  readonly renderer: HeatmapRenderer;
  readonly renderCount: number;
  readonly disposed: boolean;
} {
  let renderCount = 0;
  let disposed = false;
  const renderer: HeatmapRenderer = {
    kind,
    resize: () => {},
    setStyle: () => {},
    render: () => {
      renderCount += 1;
    },
    clear: () => {},
    dispose: () => {
      disposed = true;
    },
  };
  return {
    renderer,
    get renderCount() {
      return renderCount;
    },
    get disposed() {
      return disposed;
    },
  };
}

afterEach(() => {
  while (containers.length > 0) {
    containers.pop()?.remove();
  }
});

describe("createHeatmapController (DOM)", () => {
  it("applies cell-count hysteresis in auto mode and latches Canvas2D fallback until retryWebGL2()", () => {
    expect(DEFAULT_HEATMAP_HYSTERESIS).toEqual({
      upThreshold: 65_536,
      downThreshold: 49_152,
    });

    const container = createContainer();
    let allowWebGL2 = true;
    const fallbacks: HeatmapWebGL2FallbackEvent[] = [];

    const controller = createHeatmapController({
      container,
      mode: "auto",
      payload: makePayload(100, 100), // 10,000 cells -> canvas2d
      initialWidth: 480,
      initialHeight: 320,
      autoResize: false,
      onWebGL2Fallback: (ev) => fallbacks.push(ev),
      createCanvas2DHeatmapRenderer: () => createStubRenderer("canvas2d").renderer,
      createWebGL2HeatmapRenderer: () => {
        if (!allowWebGL2) {
          throw new TypeError("WebGL2 unavailable");
        }
        return createStubRenderer("webgl2").renderer;
      },
    });

    expect(controller.activeKind).toBe("canvas2d");
    expect(container.getAttribute("data-trace-kit-heatmap-host")).toBe("true");
    expect(container.querySelectorAll("[data-trace-kit-heatmap-layer='canvas2d']")).toHaveLength(1);

    // Promote at 256x256 = 65,536 cells
    controller.setPayload(makePayload(256, 256));
    expect(controller.activeKind).toBe("webgl2");
    expect(container.querySelectorAll("[data-trace-kit-heatmap-layer]")).toHaveLength(3);

    // Hold inside hysteresis band (240x240 = 57,600 cells)
    controller.setPayload(makePayload(240, 240));
    expect(controller.activeKind).toBe("webgl2");

    // Demote below 49,152 (200x200 = 40,000 cells)
    controller.setPayload(makePayload(200, 200));
    expect(controller.activeKind).toBe("canvas2d");

    // Now fail WebGL2 acquisition -> latches fallback
    allowWebGL2 = false;
    controller.setPayload(makePayload(256, 256));
    expect(controller.activeKind).toBe("canvas2d");
    expect(controller.webgl2Fallback).toBe(true);
    expect(fallbacks).toHaveLength(1);
    expect(fallbacks[0]!.reason).toBe("heatmap-webgl2-fallback");

    // Explicit mode: "webgl2" stays latched until retryWebGL2()
    controller.setMode("webgl2");
    expect(controller.activeKind).toBe("canvas2d");
    expect(controller.retryWebGL2()).toBe(false);
    expect(controller.activeKind).toBe("canvas2d");

    // WebGL2 recovers -> retryWebGL2() succeeds
    allowWebGL2 = true;
    expect(controller.retryWebGL2()).toBe(true);
    expect(controller.activeKind).toBe("webgl2");
    expect(controller.webgl2Fallback).toBe(false);

    controller.dispose();
    expect(controller.disposed).toBe(true);
    controller.dispose(); // idempotent
  });

  it("handles hover, click slice selection, independent X/Y wheel zoom, drag pan, Shift-drag box-zoom, and dblclick reset", () => {
    const container = createContainer(480, 320);
    const payload = makePayload(16, 32);
    const hovers: Array<HeatmapCellEvent | null> = [];
    const slices: Array<HeatmapSliceEvent | null> = [];

    const controller = createHeatmapController({
      container,
      mode: "canvas2d",
      payload,
      sliceAxis: "row",
      initialWidth: 480,
      initialHeight: 320,
      initialDpr: 1,
      autoResize: false,
      onCellHover: (ev) => hovers.push(ev),
      onSliceSelect: (ev) => slices.push(ev),
      createCanvas2DHeatmapRenderer: () => createStubRenderer("canvas2d").renderer,
    });

    const initialDomain = controller.getDomain();
    const t = controller.getTransform()!;
    const cellX = projectAbsoluteX(t, 1550 + 5 * 0.5);
    const cellY = projectY(t, 4);

    // Hover cell (row=4, col=5)
    container.dispatchEvent(
      new PointerEvent("pointermove", { clientX: cellX, clientY: cellY, pointerId: 1 }),
    );
    expect(hovers.length).toBeGreaterThanOrEqual(1);
    const lastHover = hovers[hovers.length - 1]!;
    expect(lastHover.row).toBe(4);
    expect(lastHover.col).toBe(5);
    expect(lastHover.value).toBe(405);

    // Click cell -> onSliceSelect
    container.dispatchEvent(
      new PointerEvent("pointerdown", { clientX: cellX, clientY: cellY, button: 0, pointerId: 1 }),
    );
    container.dispatchEvent(
      new PointerEvent("pointerup", { clientX: cellX, clientY: cellY, button: 0, pointerId: 1 }),
    );
    expect(slices).toHaveLength(1);
    expect(slices[0]!.row).toBe(4);
    expect(slices[0]!.col).toBe(5);
    expect(slices[0]!.sliceAxis).toBe("row");

    // Wheel zoom in (both axes)
    container.dispatchEvent(
      new WheelEvent("wheel", { clientX: cellX, clientY: cellY, deltaY: -200, cancelable: true }),
    );
    const zoomedXY = controller.getDomain();
    expect(zoomedXY.xMax - zoomedXY.xMin).toBeLessThan(initialDomain.xMax - initialDomain.xMin);
    expect(zoomedXY.yMax - zoomedXY.yMin).toBeLessThan(initialDomain.yMax - initialDomain.yMin);

    // Shift-wheel zoom X-only
    const shiftWheel = new WheelEvent("wheel", {
      clientX: cellX,
      clientY: cellY,
      deltaY: -150,
      shiftKey: true,
      cancelable: true,
    });
    Object.defineProperty(shiftWheel, "shiftKey", { value: true });
    container.dispatchEvent(shiftWheel);
    const zoomedX = controller.getDomain();
    expect(zoomedX.xMax - zoomedX.xMin).toBeLessThan(zoomedXY.xMax - zoomedXY.xMin);
    expect(zoomedX.yMin).toBe(zoomedXY.yMin);
    expect(zoomedX.yMax).toBe(zoomedXY.yMax);

    // Alt-wheel zoom Y-only
    const altWheel = new WheelEvent("wheel", {
      clientX: cellX,
      clientY: cellY,
      deltaY: -150,
      altKey: true,
      cancelable: true,
    });
    Object.defineProperty(altWheel, "altKey", { value: true });
    container.dispatchEvent(altWheel);
    const zoomedY = controller.getDomain();
    expect(zoomedY.yMax - zoomedY.yMin).toBeLessThan(zoomedX.yMax - zoomedX.yMin);
    expect(zoomedY.xMin).toBe(zoomedX.xMin);
    expect(zoomedY.xMax).toBe(zoomedX.xMax);

    // Double-click resets to full domain
    container.dispatchEvent(new MouseEvent("dblclick"));
    expect(controller.getDomain()).toEqual(initialDomain);

    // Shift-drag box-zoom narrows domain
    container.dispatchEvent(
      new PointerEvent("pointerdown", {
        clientX: t.plotLeft + 20,
        clientY: t.plotTop + 20,
        button: 0,
        shiftKey: true,
        pointerId: 2,
      }),
    );
    container.dispatchEvent(
      new PointerEvent("pointermove", {
        clientX: t.plotLeft + 120,
        clientY: t.plotTop + 100,
        shiftKey: true,
        pointerId: 2,
      }),
    );
    container.dispatchEvent(
      new PointerEvent("pointerup", {
        clientX: t.plotLeft + 120,
        clientY: t.plotTop + 100,
        button: 0,
        shiftKey: true,
        pointerId: 2,
      }),
    );
    const boxDomain = controller.getDomain();
    expect(boxDomain.xMax - boxDomain.xMin).toBeLessThan(initialDomain.xMax - initialDomain.xMin);

    // Pointer leave clears hover
    container.dispatchEvent(new PointerEvent("pointerleave"));
    expect(hovers[hovers.length - 1]).toBeNull();

    controller.dispose();
  });

  it("synchronizes X cursor bidirectionally over CrosshairSyncBus without echo loops", () => {
    const container = createContainer(480, 320);
    const bus = createCrosshairSyncBus();
    const peerSpy = vi.fn();
    bus.subscribeCrosshair(peerSpy);

    const payload = makePayload(8, 16);
    const controller = createHeatmapController({
      container,
      mode: "canvas2d",
      payload,
      syncBus: bus,
      syncSourceId: "hm-1",
      initialWidth: 480,
      initialHeight: 320,
      initialDpr: 1,
      autoResize: false,
      createCanvas2DHeatmapRenderer: () => createStubRenderer("canvas2d").renderer,
    });

    const t = controller.getTransform()!;
    const cellX = projectAbsoluteX(t, 1552.5); // col 5
    const cellY = projectY(t, 3);
    container.dispatchEvent(
      new PointerEvent("pointermove", { clientX: cellX, clientY: cellY, pointerId: 1 }),
    );
    expect(peerSpy).toHaveBeenCalled();
    expect(bus.getCrosshairState().sourceId).toBe("hm-1");
    expect(bus.getCrosshairState().x).toBe(1552.5);

    const seqBeforePeer = bus.getCrosshairState().seq;
    bus.publishCrosshair("slice-1d", 1554.0, -12, true);
    // Heatmap must not echo back
    expect(bus.getCrosshairState().seq).toBe(seqBeforePeer + 1);
    expect(bus.getCrosshairState().sourceId).toBe("slice-1d");

    controller.dispose();
    expect(bus.listenerCount).toBe(1); // only peerSpy remains
    bus.dispose();
  });

  it("supports focus-scoped keyboard navigation, aria-live announcements, and ignores unfocused keys", () => {
    const container = createContainer(480, 320);
    const payload = makePayload(4, 4);
    const slices: Array<HeatmapSliceEvent | null> = [];

    const controller = createHeatmapController({
      container,
      mode: "canvas2d",
      payload,
      initialWidth: 480,
      initialHeight: 320,
      autoResize: false,
      onSliceSelect: (ev) => slices.push(ev),
      createCanvas2DHeatmapRenderer: () => createStubRenderer("canvas2d").renderer,
    });

    expect(container.getAttribute("tabindex")).toBe("0");
    expect(container.getAttribute("role")).toBe("img");
    expect(container.getAttribute("aria-label")).toBe("Spectral heatmap");
    const live = container.querySelector("[data-trace-kit-heatmap-live]");
    expect(live).not.toBeNull();
    expect(live!.getAttribute("aria-live")).toBe("polite");

    // Unfocused: must not fire
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(slices).toHaveLength(0);

    // Focus host -> ArrowRight (col 0->1), ArrowDown (row 0->1), Enter -> selects (1, 1)
    container.focus();
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", cancelable: true }));
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", cancelable: true }));
    expect(live!.textContent).toContain("row 1");
    expect(live!.textContent).toContain("col 1");

    container.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
    expect(slices).toHaveLength(1);
    expect(slices[0]!.row).toBe(1);
    expect(slices[0]!.col).toBe(1);

    // Keyboard zoom in (+) and reset (0)
    const fullDomain = controller.getDomain();
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "+", cancelable: true }));
    expect(controller.getDomain().xMax - controller.getDomain().xMin).toBeLessThan(
      fullDomain.xMax - fullDomain.xMin,
    );
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "0", cancelable: true }));
    expect(controller.getDomain()).toEqual(fullDomain);

    controller.dispose();
    expect(container.querySelector("[data-trace-kit-heatmap-live]")).toBeNull();
  });
});
