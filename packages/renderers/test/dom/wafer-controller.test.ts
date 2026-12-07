/** @vitest-environment happy-dom */
import {
  WAFER_DIE_STATUS_VALID,
  commitWaferMapRevision,
  createWaferGeometry,
  createWaferMapPayload,
  generateWaferGridPayload,
  projectWaferMmToCss,
  unprojectWaferCssToMm,
  type WaferMapPayload,
} from "@nmdevs/trace-kit-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { attachRecoveryHandle } from "../../src/webgl2/rehydrate.js";
import {
  DEFAULT_WAFER_HYSTERESIS,
  createWaferMapController,
  type WaferContextLostEvent,
  type WaferContextRestoredEvent,
  type WaferDieEvent,
  type WaferEngineChangeEvent,
  type WaferRenderState,
  type WaferRenderer,
  type WaferSelectionEvent,
  type WaferWebGL2FallbackEvent,
} from "../../src/wafer/index.js";

function makeSyntheticPayload(targetDies: number): WaferMapPayload {
  const cols = Math.ceil(Math.sqrt(targetDies));
  const rows = Math.ceil(targetDies / cols);
  const dieSize = Math.min(20, 180 / Math.max(rows, cols));
  const geom = createWaferGeometry({
    diameterMm: 300,
    dieWidthMm: dieSize,
    dieHeightMm: dieSize,
    scribeXMm: 0.1,
    scribeYMm: 0.1,
    edgeExclusionMm: 3,
  });
  const payload = createWaferMapPayload({
    geometry: geom,
    capacity: targetDies,
    valueOrigin: 1550,
    metricName: "Wavelength",
    metricUnit: "nm",
  });
  const halfR = Math.floor(rows / 2);
  const halfC = Math.floor(cols / 2);
  let idx = 0;
  for (let r = 0; r < rows && idx < targetDies; r += 1) {
    for (let c = 0; c < cols && idx < targetDies; c += 1) {
      const row = r - halfR;
      const col = c - halfC;
      payload.rows[idx] = row;
      payload.cols[idx] = col;
      payload.xMm[idx] = col * geom.pitchXMm;
      payload.yMm[idx] = row * geom.pitchYMm;
      payload.values[idx] = idx * 0.01;
      payload.bins[idx] = (idx % 4) + 1;
      payload.status[idx] = WAFER_DIE_STATUS_VALID;
      idx += 1;
    }
  }
  commitWaferMapRevision(payload, idx);
  return payload;
}

function makeStubRenderer(kind: "canvas2d" | "webgl2") {
  let renderCount = 0;
  let lastState: WaferRenderState | null = null;
  let disposed = false;
  let lost = false;
  let rehydrateCount = 0;

  const renderer: WaferRenderer = {
    kind,
    resize() {},
    setStyle() {},
    render(state) {
      renderCount += 1;
      lastState = state;
    },
    clear() {},
    dispose() {
      disposed = true;
    },
  };

  if (kind === "webgl2") {
    attachRecoveryHandle(renderer, {
      isContextLost: () => lost,
      rehydrate: () => {
        rehydrateCount += 1;
        lost = false;
      },
    });
  }

  return {
    renderer,
    get renderCount() {
      return renderCount;
    },
    get lastState() {
      return lastState;
    },
    get disposed() {
      return disposed;
    },
    get rehydrateCount() {
      return rehydrateCount;
    },
    setLost(next: boolean) {
      lost = next;
    },
  };
}

function createHostContainer(width = 400, height = 400): HTMLDivElement {
  const el = document.createElement("div");
  Object.defineProperty(el, "getBoundingClientRect", {
    value: () => ({
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      width,
      height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
  });
  Object.defineProperty(el, "clientWidth", { value: width, configurable: true });
  Object.defineProperty(el, "clientHeight", { value: height, configurable: true });
  document.body.appendChild(el);
  return el;
}

const cleanupContainers: HTMLElement[] = [];

afterEach(() => {
  while (cleanupContainers.length > 0) {
    cleanupContainers.pop()?.remove();
  }
});

describe("WaferMapController", () => {
  it("mounts host ARIA/data attributes, live region, and layer canvases for Canvas2D and WebGL2", () => {
    const container = createHostContainer();
    cleanupContainers.push(container);
    const c2dStub = makeStubRenderer("canvas2d");
    const glStub = makeStubRenderer("webgl2");

    const controller = createWaferMapController({
      container,
      mode: "canvas2d",
      autoResize: false,
      initialWidth: 400,
      initialHeight: 400,
      createCanvas2DWaferRenderer: () => c2dStub.renderer,
      createWebGL2WaferRenderer: () => glStub.renderer,
    });

    expect(container.getAttribute("data-trace-kit-wafer-host")).toBe("true");
    expect(container.getAttribute("data-trace-kit-wafer-engine")).toBe("canvas2d");
    expect(container.getAttribute("role")).toBe("application");
    expect(container.getAttribute("tabindex")).toBe("0");
    expect(container.getAttribute("aria-label")).toBe("Wafer die map");

    const live = container.querySelector('[data-trace-kit-wafer-live="true"]');
    expect(live).not.toBeNull();
    expect(live!.getAttribute("role")).toBe("status");
    expect(live!.getAttribute("aria-live")).toBe("polite");
    expect(live!.getAttribute("aria-atomic")).toBe("true");

    expect(controller.canvases).toHaveLength(1);
    expect(controller.canvases[0]!.getAttribute("data-trace-kit-wafer-layer")).toBe("canvas2d");

    // Switch to webgl2 -> 3 layers (underlay, plot, overlay)
    controller.setMode("webgl2");
    expect(controller.activeKind).toBe("webgl2");
    expect(container.getAttribute("data-trace-kit-wafer-engine")).toBe("webgl2");
    expect(controller.canvases).toHaveLength(3);
    expect(controller.canvases.map((c) => c.getAttribute("data-trace-kit-wafer-layer"))).toEqual([
      "underlay",
      "plot",
      "overlay",
    ]);
    expect(controller.canvases[2]!.style.pointerEvents).toBe("none");

    controller.dispose();
  });

  it("auto mode respects { upThreshold: 4000, downThreshold: 3000 } hysteresis across 1200 -> 3500 -> 4500 -> 3500 -> 2500", () => {
    expect(DEFAULT_WAFER_HYSTERESIS).toEqual({ upThreshold: 4000, downThreshold: 3000 });

    const container = createHostContainer();
    cleanupContainers.push(container);
    const changes: WaferEngineChangeEvent[] = [];

    const controller = createWaferMapController({
      container,
      mode: "auto",
      payload: makeSyntheticPayload(1200),
      autoResize: false,
      initialWidth: 400,
      initialHeight: 400,
      onEngineChange: (e) => changes.push(e),
      createCanvas2DWaferRenderer: () => makeStubRenderer("canvas2d").renderer,
      createWebGL2WaferRenderer: () => makeStubRenderer("webgl2").renderer,
    });

    expect(controller.activeKind).toBe("canvas2d");
    const initChanges = changes.length;

    controller.setPayload(makeSyntheticPayload(3500));
    expect(controller.activeKind).toBe("canvas2d");
    expect(changes.length).toBe(initChanges);

    controller.setPayload(makeSyntheticPayload(4500));
    expect(controller.activeKind).toBe("webgl2");
    expect(container.getAttribute("data-trace-kit-wafer-engine")).toBe("webgl2");
    expect(changes.length).toBe(initChanges + 1);
    expect(changes[changes.length - 1]!.reason).toBe("hysteresis");

    controller.setPayload(makeSyntheticPayload(3500));
    expect(controller.activeKind).toBe("webgl2");
    expect(changes.length).toBe(initChanges + 1);

    controller.setPayload(makeSyntheticPayload(2500));
    expect(controller.activeKind).toBe("canvas2d");
    expect(container.getAttribute("data-trace-kit-wafer-engine")).toBe("canvas2d");
    expect(changes.length).toBe(initChanges + 2);
    expect(changes[changes.length - 1]!.reason).toBe("hysteresis");

    controller.dispose();
  });

  it("latches deterministic Canvas2D fallback on WebGL2 failure until retryWebGL2() succeeds, and handles webglcontextlost/restored", () => {
    const container = createHostContainer();
    cleanupContainers.push(container);
    const fallbacks: WaferWebGL2FallbackEvent[] = [];
    const lostEvents: WaferContextLostEvent[] = [];
    const restoredEvents: WaferContextRestoredEvent[] = [];
    let allowWebGL2 = false;
    let glStub = makeStubRenderer("webgl2");

    const controller = createWaferMapController({
      container,
      mode: "webgl2",
      payload: makeSyntheticPayload(5000),
      autoResize: false,
      initialWidth: 400,
      initialHeight: 400,
      onWebGL2Fallback: (e) => fallbacks.push(e),
      onContextLost: (e) => lostEvents.push(e),
      onContextRestored: (e) => restoredEvents.push(e),
      createCanvas2DWaferRenderer: () => makeStubRenderer("canvas2d").renderer,
      createWebGL2WaferRenderer: () => {
        if (!allowWebGL2) {
          throw new TypeError("getContext('webgl2') returned null");
        }
        glStub = makeStubRenderer("webgl2");
        return glStub.renderer;
      },
    });

    expect(controller.activeKind).toBe("canvas2d");
    expect(controller.webgl2Fallback).toBe(true);
    expect(fallbacks).toHaveLength(1);
    expect(fallbacks[0]!.reason).toBe("wafer-webgl2-fallback");

    // Latch persists across setPayload
    controller.setPayload(makeSyntheticPayload(6000));
    expect(controller.activeKind).toBe("canvas2d");
    expect(controller.webgl2Fallback).toBe(true);
    expect(fallbacks).toHaveLength(1);

    // retryWebGL2 while still unavailable stays latched and returns false
    expect(controller.retryWebGL2()).toBe(false);
    expect(controller.webgl2Fallback).toBe(true);

    // Become available and retryWebGL2 -> succeeds!
    allowWebGL2 = true;
    expect(controller.retryWebGL2()).toBe(true);
    expect(controller.webgl2Fallback).toBe(false);
    expect(controller.activeKind).toBe("webgl2");

    // Context loss & restore on plot canvas
    const plotCanvas = controller.canvases[1]!;
    glStub.setLost(true);
    const lostEvent = new Event("webglcontextlost", { cancelable: true });
    plotCanvas.dispatchEvent(lostEvent);
    expect(lostEvent.defaultPrevented).toBe(true);
    expect(controller.contextLost).toBe(true);
    expect(lostEvents).toHaveLength(1);

    // Restore
    const restoredEvent = new Event("webglcontextrestored");
    plotCanvas.dispatchEvent(restoredEvent);
    expect(controller.contextLost).toBe(false);
    expect(glStub.rehydrateCount).toBe(1);
    expect(restoredEvents).toHaveLength(1);
    expect(restoredEvents[0]!.restoreCount).toBe(1);

    // Context lost then setMode('canvas2d') exits suspended contextLost state
    glStub.setLost(true);
    plotCanvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    expect(controller.contextLost).toBe(true);
    controller.setMode("canvas2d");
    expect(controller.contextLost).toBe(false);
    expect(controller.activeKind).toBe("canvas2d");

    controller.dispose();
  });

  it("coalesces multiple mutations into one rAF render, observes ResizeObserver, and handles hover/click/Shift+click/drag/wheel/dblclick", () => {
    const container = createHostContainer(400, 400);
    cleanupContainers.push(container);
    const c2dStub = makeStubRenderer("canvas2d");

    const rafQueue = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    let resizeCb:
      | ((
          entries: ReadonlyArray<{
            readonly contentRect: { readonly width: number; readonly height: number };
          }>,
        ) => void)
      | null = null;
    const roDisconnect = vi.fn();

    const hovers: Array<WaferDieEvent | null> = [];
    const selects: WaferSelectionEvent[] = [];

    const geom = createWaferGeometry({
      diameterMm: 200,
      dieWidthMm: 30,
      dieHeightMm: 30,
      scribeXMm: 2,
      scribeYMm: 2,
      edgeExclusionMm: 0,
    });
    const payload = generateWaferGridPayload(geom, { valueOrigin: 1550, metricUnit: "nm" });
    for (let i = 0; i < payload.dieCount; i += 1) {
      payload.values[i] = i * 0.5;
    }
    commitWaferMapRevision(payload);

    const controller = createWaferMapController({
      container,
      mode: "canvas2d",
      payload,
      initialWidth: 400,
      initialHeight: 400,
      onDieHover: (e) => hovers.push(e),
      onDieSelect: (e) => selects.push(e),
      createCanvas2DWaferRenderer: () => c2dStub.renderer,
      requestAnimationFrame: (cb) => {
        const id = nextRafId++;
        rafQueue.set(id, cb);
        return id;
      },
      cancelAnimationFrame: (id) => {
        rafQueue.delete(id);
      },
      createResizeObserver: (cb) => {
        resizeCb = cb;
        return {
          observe() {},
          disconnect: roDisconnect,
        };
      },
    });

    // Coalescing: multiple requests schedule only 1 rAF
    const baseRenders = c2dStub.renderCount;
    controller.requestRender();
    controller.setColorScale({ preset: "plasma" });
    controller.setViewport({ zoom: 1 });
    expect(rafQueue.size).toBe(1);
    for (const [id, cb] of [...rafQueue.entries()]) {
      rafQueue.delete(id);
      cb(16);
    }
    expect(c2dStub.renderCount).toBe(baseRenders + 1);

    // ResizeObserver triggers resize + scheduled render
    expect(resizeCb).not.toBeNull();
    resizeCb!([{ contentRect: { width: 500, height: 500 } }]);
    expect(controller.getTransform()!.cssWidth).toBe(500);
    controller.renderNow();

    const transform = controller.getTransform()!;
    const ptA = { x: 0, y: 0 };
    const ptB = { x: 0, y: 0 };
    const idxA = Math.floor(payload.dieCount / 2);
    const idxB = idxA + 1;
    projectWaferMmToCss(transform, payload.xMm[idxA]!, payload.yMm[idxA]!, ptA);
    projectWaferMmToCss(transform, payload.xMm[idxB]!, payload.yMm[idxB]!, ptB);

    // Hover die A
    container.dispatchEvent(new PointerEvent("pointermove", { clientX: ptA.x, clientY: ptA.y }));
    expect(controller.hoveredDieIndex).toBe(idxA);
    expect(hovers[hovers.length - 1]!.dieIndex).toBe(idxA);
    expect(hovers[hovers.length - 1]!.value).toBeCloseTo(1550 + payload.values[idxA]!, 5);

    // Click die A -> single select [idxA]
    container.dispatchEvent(
      new PointerEvent("pointerdown", { button: 0, pointerId: 1, clientX: ptA.x, clientY: ptA.y }),
    );
    container.dispatchEvent(
      new PointerEvent("pointerup", { button: 0, pointerId: 1, clientX: ptA.x, clientY: ptA.y }),
    );
    expect(controller.getSelectedIndices()).toEqual([idxA]);
    expect(selects[selects.length - 1]!.trigger).toBe("pointer");
    expect(selects[selects.length - 1]!.primaryDie!.dieIndex).toBe(idxA);

    // Shift+Click die B -> multi-select [idxA, idxB]
    container.dispatchEvent(
      new PointerEvent("pointerdown", {
        button: 0,
        pointerId: 1,
        clientX: ptB.x,
        clientY: ptB.y,
        shiftKey: true,
      }),
    );
    container.dispatchEvent(
      new PointerEvent("pointerup", {
        button: 0,
        pointerId: 1,
        clientX: ptB.x,
        clientY: ptB.y,
        shiftKey: true,
      }),
    );
    expect(controller.getSelectedIndices()).toEqual([idxA, idxB]);

    // Drag pan >= 4 CSS px does NOT alter selection
    const panBefore = controller.viewport.panXMm;
    container.dispatchEvent(
      new PointerEvent("pointerdown", { button: 0, pointerId: 2, clientX: 250, clientY: 250 }),
    );
    container.dispatchEvent(
      new PointerEvent("pointermove", { button: 0, pointerId: 2, clientX: 290, clientY: 270 }),
    );
    container.dispatchEvent(
      new PointerEvent("pointerup", { button: 0, pointerId: 2, clientX: 290, clientY: 270 }),
    );
    expect(controller.viewport.panXMm).not.toBe(panBefore);
    expect(controller.getSelectedIndices()).toEqual([idxA, idxB]);

    // Wheel zoom keeps physical mm point under cursor stationary
    const preZoomT = controller.getTransform()!;
    const cursorX = 300;
    const cursorY = 180;
    const anchorBefore = unprojectWaferCssToMm(preZoomT, cursorX, cursorY, { x: 0, y: 0 });
    const wheelEv = new WheelEvent("wheel", {
      clientX: cursorX,
      clientY: cursorY,
      deltaY: -120,
      cancelable: true,
    });
    if (typeof wheelEv.clientX !== "number") {
      Object.defineProperties(wheelEv, {
        clientX: { value: cursorX, configurable: true },
        clientY: { value: cursorY, configurable: true },
      });
    }
    container.dispatchEvent(wheelEv);
    expect(wheelEv.defaultPrevented).toBe(true);
    expect(controller.viewport.zoom).toBeGreaterThan(preZoomT.zoom);
    const anchorAfter = unprojectWaferCssToMm(controller.getTransform()!, cursorX, cursorY, {
      x: 0,
      y: 0,
    });
    expect(Math.abs(anchorAfter.x - anchorBefore.x)).toBeLessThan(1e-6);
    expect(Math.abs(anchorAfter.y - anchorBefore.y)).toBeLessThan(1e-6);

    // Double-click resets viewport to fit
    container.dispatchEvent(new MouseEvent("dblclick"));
    expect(controller.viewport).toEqual({ zoom: 1, panXMm: 0, panYMm: 0 });

    // Pointer leave fires onDieHover(null)
    container.dispatchEvent(new PointerEvent("pointerleave"));
    expect(controller.hoveredDieIndex).toBe(-1);
    expect(hovers[hovers.length - 1]).toBeNull();

    // Programmatic selection APIs
    controller.setSelectedIndices([idxB]);
    expect(controller.getSelectedIndices()).toEqual([idxB]);
    controller.clearSelection();
    expect(controller.getSelectedIndices()).toEqual([]);

    controller.dispose();
    expect(roDisconnect).toHaveBeenCalledTimes(1);
  });

  it("supports focus-scoped keyboard navigation skipping empty wafer holes, updating ARIA live region, and idempotent dispose()", () => {
    const container = createHostContainer(400, 400);
    cleanupContainers.push(container);
    const c2dStub = makeStubRenderer("canvas2d");

    // Deliberate hole at (row=0, col=1): populate (0,0) and (0,2)
    const geom = createWaferGeometry({ diameterMm: 200, dieWidthMm: 20, dieHeightMm: 20 });
    const payload = createWaferMapPayload({
      geometry: geom,
      capacity: 2,
      valueOrigin: 1550,
      metricName: "IL",
      metricUnit: "dB",
    });
    payload.rows[0] = 0;
    payload.cols[0] = 0;
    payload.xMm[0] = 0;
    payload.yMm[0] = 0;
    payload.values[0] = -1.2;
    payload.bins[0] = 1;
    payload.status[0] = WAFER_DIE_STATUS_VALID;

    payload.rows[1] = 0;
    payload.cols[1] = 2;
    payload.xMm[1] = 40;
    payload.yMm[1] = 0;
    payload.values[1] = -2.4;
    payload.bins[1] = 2;
    payload.status[1] = WAFER_DIE_STATUS_VALID;
    commitWaferMapRevision(payload, 2);

    const selects: WaferSelectionEvent[] = [];
    const addedListeners: string[] = [];
    const removedListeners: string[] = [];
    const origAdd = container.addEventListener.bind(container);
    const origRemove = container.removeEventListener.bind(container);
    container.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => {
      addedListeners.push(type);
      origAdd(type, listener, opts);
    }) as typeof container.addEventListener;
    container.removeEventListener = ((type: string, listener: EventListenerOrEventListenerObject, opts?: boolean | EventListenerOptions) => {
      removedListeners.push(type);
      origRemove(type, listener, opts);
    }) as typeof container.removeEventListener;

    const pendingRafs = new Set<number>();
    let rafId = 1;
    const controller = createWaferMapController({
      container,
      mode: "canvas2d",
      payload,
      autoResize: false,
      initialWidth: 400,
      initialHeight: 400,
      onDieSelect: (e) => selects.push(e),
      createCanvas2DWaferRenderer: () => c2dStub.renderer,
      requestAnimationFrame: () => {
        const id = rafId++;
        pendingRafs.add(id);
        return id;
      },
      cancelAnimationFrame: (id) => {
        pendingRafs.delete(id);
      },
    });

    // Focus host
    container.focus();
    expect(document.activeElement).toBe(container);

    // Home focuses center die (row=0, col=0 => idx 0)
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", cancelable: true }));
    expect(controller.focusedDieIndex).toBe(0);

    // ArrowRight skips empty hole at (0, 1) and lands directly on (0, 2) => idx 1
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", cancelable: true }));
    expect(controller.focusedDieIndex).toBe(1);

    // Enter selects focused die with trigger: "keyboard" and updates ARIA live region
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
    expect(controller.getSelectedIndices()).toEqual([1]);
    expect(selects[selects.length - 1]!.trigger).toBe("keyboard");

    const liveText =
      container.querySelector('[data-trace-kit-wafer-live="true"]')?.textContent ?? "";
    expect(liveText).toContain("0");
    expect(liveText).toContain("2");
    expect(liveText).toContain("1 selected");

    // '+' zooms in, '0' resets viewport
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "+", cancelable: true }));
    expect(controller.viewport.zoom).toBeGreaterThan(1);
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "0", cancelable: true }));
    expect(controller.viewport.zoom).toBe(1);

    // Escape clears selection
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    expect(controller.getSelectedIndices()).toEqual([]);

    // Schedule a pending rAF before dispose to prove cancellation
    controller.requestRender();
    expect(pendingRafs.size).toBe(1);

    controller.dispose();
    controller.dispose(); // idempotent

    expect(controller.disposed).toBe(true);
    expect(pendingRafs.size).toBe(0);
    expect(removedListeners.sort()).toEqual(addedListeners.sort());
    expect(container.querySelectorAll("canvas")).toHaveLength(0);
    expect(container.querySelector('[data-trace-kit-wafer-live="true"]')).toBeNull();
    expect(c2dStub.disposed).toBe(true);
  });
});
