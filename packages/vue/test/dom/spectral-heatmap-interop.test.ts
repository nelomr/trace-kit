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
import { afterEach, describe, expect, it } from "vitest";
import {
  createApp,
  defineComponent,
  h,
  markRaw,
  nextTick,
  onBeforeUnmount,
  onMounted,
  shallowRef,
  type ShallowUnwrapRef,
} from "vue";
import { TraceSpectrumViewer } from "../../src/trace-spectrum-viewer.js";
import type { SpectrumEngineHandle } from "../../src/types.js";
import { createMockPlatform, createMountedHost } from "./test-helpers.js";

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

function instrumentElementListeners(el: HTMLElement): {
  readonly getActiveCount: () => number;
} {
  let active = 0;
  const origAdd = el.addEventListener.bind(el);
  const origRemove = el.removeEventListener.bind(el);

  el.addEventListener = ((
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) => {
    active += 1;
    origAdd(type, listener, options);
  }) as HTMLElement["addEventListener"];

  el.removeEventListener = ((
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) => {
    active -= 1;
    origRemove(type, listener, options);
  }) as HTMLElement["removeEventListener"];

  return {
    getActiveCount: () => active,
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

describe("Vue <TraceSpectrumViewer> + createHeatmapController interop (happy-dom)", () => {
  it("composes via markRaw + shallowRef, updates 1D spectrum on slice click, syncs CrosshairSyncBus X-cursor, and disposes cleanly", async () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost(1200, 400);
    const matrixPayload = markRaw(createTestMatrixPayload(12, 24));
    const stubHeatmap = createStubHeatmapRenderer();
    const syncBus = markRaw(createCrosshairSyncBus());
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
    let listenerTracker: { readonly getActiveCount: () => number } | null = null;
    let exposedHeatmapCtrl: HeatmapController | null = null;

    const viewerRef = shallowRef<ShallowUnwrapRef<SpectrumEngineHandle> | null>(null);
    const slicePayload = markRaw(
      createSpectrumDataPayload({
        capacity: matrixPayload.cols,
        xOrigin: matrixPayload.xOrigin,
        xUnit: "nm",
        yUnit: "dBm",
      }),
    );
    extractMatrixRowToPayload(matrixPayload, 0, slicePayload);
    const spectrumPayload = shallowRef<SpectrumDataPayload>(slicePayload);
    const spectrumRevision = shallowRef<number>(slicePayload.revision);

    const Workbench = defineComponent({
      setup() {
        const heatmapHostRef = shallowRef<HTMLDivElement | null>(null);
        const heatmapCtrlRef = shallowRef<HeatmapController | null>(null);

        onMounted(() => {
          const host = heatmapHostRef.value;
          if (!host) return;
          configureBoundingRect(host, 500, 400);
          listenerTracker = instrumentElementListeners(host);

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
                spectrumRevision.value = slicePayload.revision;
              }
            },
          });

          heatmapCtrlRef.value = markRaw(ctrl);
          exposedHeatmapCtrl = ctrl;
        });

        onBeforeUnmount(() => {
          heatmapCtrlRef.value?.dispose();
          heatmapCtrlRef.value = null;
        });

        return () =>
          h("div", { class: "heatmap-spectrum-workbench" }, [
            h("div", {
              ref: heatmapHostRef,
              "data-testid": "heatmap-panel",
            }),
            h(TraceSpectrumViewer, {
              ref: viewerRef,
              data: spectrumPayload.value,
              revision: spectrumRevision.value,
              domain: { xMin: 1550, xMax: 1551, yMin: -70, yMax: 0 },
              mode: "canvas2d",
              syncBus,
              syncId: "spectrum-panel",
              crosshair: true,
              platform: harness.platform,
            }),
          ]);
      },
    });

    const app = createApp(Workbench);
    app.mount(mountTarget);
    harness.raf.flushAll();

    expect(exposedHeatmapCtrl).not.toBeNull();
    expect(viewerRef.value?.controller).not.toBeNull();
    expect(exposedHeatmapCtrl!.disposed).toBe(false);
    expect(stubHeatmap.getRenderCount()).toBeGreaterThanOrEqual(1);

    const heatmapHost = mountTarget.querySelector<HTMLElement>(
      '[data-trace-kit-heatmap-host="true"]',
    );
    expect(heatmapHost).not.toBeNull();
    expect(heatmapHost!.getAttribute("data-trace-kit-heatmap-engine")).toBe("canvas2d");
    expect(mountTarget.querySelector('[data-trace-kit-heatmap-live="true"]')).not.toBeNull();

    const spectrumRenderer = harness.canvas2dRenderers[0]!;
    const initialRenderCount = spectrumRenderer.renderCount;
    expect(spectrumRenderer.setDataCalls.length).toBeGreaterThanOrEqual(1);
    expect(initialRenderCount).toBeGreaterThanOrEqual(1);

    // Click a target cell (row 7, col 10) on the heatmap and verify 1D spectrum slice update
    const targetRow = 7;
    const targetCol = 10;
    const transform = exposedHeatmapCtrl!.getTransform();
    expect(transform).not.toBeNull();
    const clickX = projectAbsoluteX(transform!, getMatrixXAt(matrixPayload, targetCol));
    const clickY = projectY(transform!, getMatrixYAt(matrixPayload, targetRow));

    heatmapHost!.dispatchEvent(
      new PointerEvent("pointermove", {
        clientX: clickX,
        clientY: clickY,
        pointerId: 1,
        bubbles: true,
      }),
    );
    heatmapHost!.dispatchEvent(
      new PointerEvent("pointerdown", {
        clientX: clickX,
        clientY: clickY,
        button: 0,
        pointerId: 1,
        bubbles: true,
      }),
    );
    heatmapHost!.dispatchEvent(
      new PointerEvent("pointerup", {
        clientX: clickX,
        clientY: clickY,
        button: 0,
        pointerId: 1,
        bubbles: true,
      }),
    );

    await nextTick();
    harness.raf.flushAll();

    expect(sliceEvents.length).toBe(1);
    expect(sliceEvents[0]!.row).toBe(targetRow);
    expect(sliceEvents[0]!.col).toBe(targetCol);
    expect(sliceEvents[0]!.sliceAxis).toBe("row");

    expect(spectrumRenderer.renderCount).toBeGreaterThan(initialRenderCount);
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

    const externalSyncX = 1550.625;
    syncBus.publishCrosshair("spectrum-panel", externalSyncX);
    harness.raf.flushAll();
    expect(stubHeatmap.getLastState()?.syncCursorX).toBeCloseTo(externalSyncX, 6);

    // Unmount and verify clean disposal of both controllers with zero leaks
    app.unmount();
    unsubObserver();

    expect(exposedHeatmapCtrl!.disposed).toBe(true);
    expect(stubHeatmap.isDisposed()).toBe(true);
    expect(mountTarget.querySelector('[data-trace-kit-heatmap-host="true"]')).toBeNull();
    expect(mountTarget.querySelector('[data-trace-kit-heatmap-live="true"]')).toBeNull();
    expect(mountTarget.querySelectorAll("canvas").length).toBe(0);
    expect(listenerTracker!.getActiveCount()).toBe(0);
    expect(heatmapResizeObserversActive).toBe(0);
    expect(harness.resizeObservers.activeCount()).toBe(0);

    const renderCountAfterDispose = stubHeatmap.getRenderCount();
    syncBus.publishCrosshair("spectrum-panel", 1550.25);
    harness.raf.flushAll();
    expect(stubHeatmap.getRenderCount()).toBe(renderCountAfterDispose);
  });
});
