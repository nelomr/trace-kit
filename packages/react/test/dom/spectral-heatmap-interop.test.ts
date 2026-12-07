/** @vitest-environment happy-dom */
import {
  allocateMatrixBuffer,
  commitMatrixRevision,
  createCrosshairSyncBus,
  createMatrixDataPayload,
  createSpectrumDataPayload,
  extractMatrixRowToPayload,
  getMatrixXAt,
  getMatrixYAt,
  projectAbsoluteX,
  projectY,
  type MatrixDataPayload,
  type SpectrumDataPayload,
} from "@nmdevs/trace-kit-core";
import {
  createHeatmapController,
  type HeatmapController,
  type HeatmapRenderState,
  type HeatmapRenderer,
  type HeatmapSliceEvent,
} from "@nmdevs/trace-kit-renderers/heatmap";
import { StrictMode, act, createElement, useEffect, useRef, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { TraceSpectrumViewer } from "../../src/trace-spectrum-viewer.js";
import type { SpectrumEngineHandle } from "../../src/types.js";
import { createMockPlatform, mountReact } from "./test-helpers.js";

function createTestMatrixPayload(rows = 12, cols = 24): MatrixDataPayload {
  const payload = createMatrixDataPayload({
    rows,
    cols,
    values: allocateMatrixBuffer(rows * cols),
    xStart: 0,
    xStep: 1 / (cols - 1),
    xOrigin: 1550,
    xUnit: "nm",
    yStart: 20,
    yStep: 5,
    yOrigin: 0,
    yUnit: "C",
    zUnit: "dBm",
  });
  for (let r = 0; r < rows; r += 1) {
    const base = r * payload.rowStride;
    for (let c = 0; c < cols; c += 1) {
      payload.values[base + c] = -60 + r * 2 + c * 0.5;
    }
  }
  commitMatrixRevision(payload);
  return payload;
}

function createStubHeatmapRenderer(): {
  readonly renderer: HeatmapRenderer;
  readonly getRenderCount: () => number;
  readonly getLastState: () => HeatmapRenderState | null;
  readonly isDisposed: () => boolean;
} {
  let renderCount = 0;
  let lastState: HeatmapRenderState | null = null;
  let disposed = false;

  const renderer: HeatmapRenderer = {
    kind: "canvas2d",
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

  return {
    renderer,
    getRenderCount: () => renderCount,
    getLastState: () => lastState,
    isDisposed: () => disposed,
  };
}

function configureBoundingRect(el: HTMLElement, width: number, height: number): void {
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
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
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("React <TraceSpectrumViewer /> + createHeatmapController interop (happy-dom)", () => {
  it("handles React 19 <StrictMode> double-effect mount/unmount/remount, updates 1D spectrum on slice click, syncs CrosshairSyncBus, and disposes cleanly", () => {
    const harness = createMockPlatform();
    const matrixPayload = createTestMatrixPayload(12, 24);
    const syncBus = createCrosshairSyncBus();
    const createdControllers: HeatmapController[] = [];
    const createdRenderers: Array<ReturnType<typeof createStubHeatmapRenderer>> = [];
    const sliceEvents: HeatmapSliceEvent[] = [];
    const observedSyncEvents: Array<{
      readonly sourceId: string | null;
      readonly active: boolean;
      readonly x: number;
    }> = [];

    const unsubObserver = syncBus.subscribeCrosshair((state) => {
      observedSyncEvents.push({
        sourceId: state.sourceId,
        active: state.active,
        x: state.x,
      });
    });

    let heatmapResizeObserversActive = 0;
    let activeHostListeners = 0;
    let instrumentedHost: HTMLElement | null = null;
    const viewerRef: { current: SpectrumEngineHandle | null } = { current: null };

    const slicePayload: SpectrumDataPayload = createSpectrumDataPayload({
      capacity: matrixPayload.cols,
      xOrigin: matrixPayload.xOrigin,
      xUnit: "nm",
      yUnit: "dBm",
    });
    extractMatrixRowToPayload(matrixPayload, 0, slicePayload);

    function ensureHostInstrumented(el: HTMLElement): void {
      if (instrumentedHost === el) return;
      instrumentedHost = el;
      configureBoundingRect(el, 500, 400);
      const origAdd = el.addEventListener.bind(el);
      const origRemove = el.removeEventListener.bind(el);
      el.addEventListener = ((
        type: string,
        listener: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions,
      ) => {
        activeHostListeners += 1;
        origAdd(type, listener, options);
      }) as HTMLElement["addEventListener"];
      el.removeEventListener = ((
        type: string,
        listener: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions,
      ) => {
        activeHostListeners -= 1;
        origRemove(type, listener, options);
      }) as HTMLElement["removeEventListener"];
    }

    function StrictHeatmapSpectrumWorkbench() {
      const heatmapHostRef = useRef<HTMLDivElement | null>(null);
      const heatmapCtrlRef = useRef<HeatmapController | null>(null);
      const [spectrumRevision, setSpectrumRevision] = useState<number>(slicePayload.revision);

      useEffect(() => {
        const host = heatmapHostRef.current;
        if (!host) return;
        ensureHostInstrumented(host);

        const stubHeatmap = createStubHeatmapRenderer();
        createdRenderers.push(stubHeatmap);

        const ctrl = createHeatmapController({
          container: host,
          payload: matrixPayload,
          mode: "canvas2d",
          sliceAxis: "row",
          initialWidth: 500,
          initialHeight: 400,
          initialDpr: 1,
          syncBus,
          syncSourceId: "heatmap-panel",
          createCanvas2DHeatmapRenderer: () => stubHeatmap.renderer,
          requestAnimationFrame: (cb) => harness.platform.requestAnimationFrame!(cb),
          cancelAnimationFrame: (id) => harness.platform.cancelAnimationFrame!(id),
          createResizeObserver: () => {
            heatmapResizeObserversActive += 1;
            return {
              observe() {},
              disconnect() {
                heatmapResizeObserversActive -= 1;
              },
            };
          },
          onSliceSelect: (ev) => {
            if (ev !== null) {
              sliceEvents.push(ev);
              extractMatrixRowToPayload(matrixPayload, ev.row, slicePayload);
              setSpectrumRevision(slicePayload.revision);
            }
          },
        });

        heatmapCtrlRef.current = ctrl;
        createdControllers.push(ctrl);

        return () => {
          ctrl.dispose();
          heatmapCtrlRef.current = null;
        };
      }, []);

      return createElement(
        "div",
        { className: "heatmap-spectrum-workbench" },
        createElement("div", { ref: heatmapHostRef, "data-testid": "heatmap-panel" }),
        createElement(TraceSpectrumViewer, {
          ref: viewerRef,
          data: slicePayload,
          revision: spectrumRevision,
          domain: { xMin: 1550, xMax: 1551, yMin: -70, yMax: 0 },
          mode: "canvas2d",
          syncBus,
          syncId: "spectrum-panel",
          crosshair: true,
          platform: harness.platform,
        }),
      );
    }

    const mounted = mountReact(
      createElement(StrictMode, null, createElement(StrictHeatmapSpectrumWorkbench)),
      1200,
      400,
    );
    act(() => {
      harness.raf.flushAll();
    });

    // StrictMode double-effect must dispose the first instance and leave exactly one active host
    expect(createdControllers.length).toBe(2);
    expect(createdControllers[0]!.disposed).toBe(true);
    expect(createdControllers[1]!.disposed).toBe(false);
    expect(createdRenderers[0]!.isDisposed()).toBe(true);
    expect(createdRenderers[1]!.isDisposed()).toBe(false);

    const liveHeatmapCtrl = createdControllers[1]!;
    const liveHeatmapRenderer = createdRenderers[1]!;
    const heatmapHosts = mounted.host.querySelectorAll<HTMLElement>(
      '[data-trace-kit-heatmap-host="true"]',
    );
    expect(heatmapHosts.length).toBe(1);
    expect(heatmapHosts[0]!.getAttribute("data-trace-kit-heatmap-engine")).toBe("canvas2d");
    expect(mounted.host.querySelectorAll('[data-trace-kit-heatmap-live="true"]').length).toBe(1);
    expect(mounted.host.querySelectorAll('[data-trace-kit-heatmap-layer="canvas2d"]').length).toBe(
      1,
    );
    expect(heatmapResizeObserversActive).toBe(1);
    expect(harness.resizeObservers.activeCount()).toBe(1);
    expect(viewerRef.current?.controller).not.toBeNull();

    const activeSpectrumRenderer =
      harness.canvas2dRenderers[harness.canvas2dRenderers.length - 1]!;
    const initialRenderCount = activeSpectrumRenderer.renderCount;
    expect(activeSpectrumRenderer.setDataCalls.length).toBeGreaterThanOrEqual(1);
    expect(initialRenderCount).toBeGreaterThanOrEqual(1);

    // Click a target cell (row 5, col 14) on the heatmap and verify 1D spectrum slice update
    const targetRow = 5;
    const targetCol = 14;
    const transform = liveHeatmapCtrl.getTransform();
    expect(transform).not.toBeNull();
    const clickX = projectAbsoluteX(transform!, getMatrixXAt(matrixPayload, targetCol));
    const clickY = projectY(transform!, getMatrixYAt(matrixPayload, targetRow));

    act(() => {
      heatmapHosts[0]!.dispatchEvent(
        new PointerEvent("pointermove", {
          clientX: clickX,
          clientY: clickY,
          pointerId: 1,
          bubbles: true,
        }),
      );
      heatmapHosts[0]!.dispatchEvent(
        new PointerEvent("pointerdown", {
          clientX: clickX,
          clientY: clickY,
          button: 0,
          pointerId: 1,
          bubbles: true,
        }),
      );
      heatmapHosts[0]!.dispatchEvent(
        new PointerEvent("pointerup", {
          clientX: clickX,
          clientY: clickY,
          button: 0,
          pointerId: 1,
          bubbles: true,
        }),
      );
    });
    act(() => {
      harness.raf.flushAll();
    });

    expect(sliceEvents.length).toBe(1);
    expect(sliceEvents[0]!.row).toBe(targetRow);
    expect(sliceEvents[0]!.col).toBe(targetCol);
    expect(sliceEvents[0]!.sliceAxis).toBe("row");
    expect(activeSpectrumRenderer.renderCount).toBeGreaterThan(initialRenderCount);
    expect(slicePayload.revision).toBe(2);
    expect(slicePayload.y[0]).toBeCloseTo(-60 + targetRow * 2, 5);

    // Verify CrosshairSyncBus X-cursor sync: heatmap -> bus and bus -> heatmap
    const heatmapPublished = observedSyncEvents.filter(
      (ev) => ev.sourceId === "heatmap-panel" && ev.active,
    );
    expect(heatmapPublished.length).toBeGreaterThanOrEqual(1);
    expect(heatmapPublished[heatmapPublished.length - 1]!.x).toBeCloseTo(
      getMatrixXAt(matrixPayload, targetCol),
      4,
    );

    const externalSyncX = 1550.375;
    act(() => {
      syncBus.publishCrosshair("spectrum-panel", externalSyncX);
      harness.raf.flushAll();
    });
    expect(liveHeatmapRenderer.getLastState()?.syncCursorX).toBeCloseTo(externalSyncX, 6);

    // Final unmount must dispose both controllers cleanly with zero leaked nodes/listeners
    mounted.unmount();
    unsubObserver();

    expect(liveHeatmapCtrl.disposed).toBe(true);
    expect(liveHeatmapRenderer.isDisposed()).toBe(true);
    expect(mounted.host.querySelectorAll('[data-trace-kit-heatmap-host="true"]').length).toBe(0);
    expect(mounted.host.querySelectorAll('[data-trace-kit-heatmap-live="true"]').length).toBe(0);
    expect(mounted.host.querySelectorAll("canvas").length).toBe(0);
    expect(activeHostListeners).toBe(0);
    expect(heatmapResizeObserversActive).toBe(0);
    expect(harness.resizeObservers.activeCount()).toBe(0);

    const renderCountAfterDispose = liveHeatmapRenderer.getRenderCount();
    syncBus.publishCrosshair("spectrum-panel", 1550.75);
    harness.raf.flushAll();
    expect(liveHeatmapRenderer.getRenderCount()).toBe(renderCountAfterDispose);
  });
});
