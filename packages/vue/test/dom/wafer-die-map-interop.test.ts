/** @vitest-environment happy-dom */
import {
  WAFER_DIE_STATUS_VALID,
  commitPayloadRevision,
  commitWaferMapRevision,
  createSpectrumDataPayload,
  createWaferGeometry,
  createWaferMapPayload,
  projectWaferMmToCss,
  type SpectrumDataPayload,
  type WaferMapPayload,
} from "@nmdevs/trace-kit-core";
import {
  createWaferMapController,
  type WaferMapController,
  type WaferRenderState,
  type WaferRenderer,
  type WaferSelectionEvent,
} from "@nmdevs/trace-kit-renderers/wafer";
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

function createTestWaferPayload(): WaferMapPayload {
  const geom = createWaferGeometry({
    diameterMm: 200,
    dieWidthMm: 20,
    dieHeightMm: 20,
    scribeXMm: 0.2,
    scribeYMm: 0.2,
    edgeExclusionMm: 3,
  });
  const rows = 5;
  const cols = 5;
  const count = rows * cols;
  const payload = createWaferMapPayload({
    geometry: geom,
    capacity: count,
    valueOrigin: 1550,
    metricName: "Resonance Wavelength",
    metricUnit: "nm",
  });
  let idx = 0;
  for (let r = -2; r <= 2; r += 1) {
    for (let c = -2; c <= 2; c += 1) {
      payload.rows[idx] = r;
      payload.cols[idx] = c;
      payload.xMm[idx] = c * geom.pitchXMm;
      payload.yMm[idx] = r * geom.pitchYMm;
      payload.values[idx] = 0.2 + idx * 0.025;
      payload.bins[idx] = (idx % 4) + 1;
      payload.status[idx] = WAFER_DIE_STATUS_VALID;
      idx += 1;
    }
  }
  commitWaferMapRevision(payload, idx);
  return payload;
}

function createLorentzianSpectrumForDie(
  peakOffsetNm: number,
  sampleCount = 201,
): SpectrumDataPayload {
  const payload = createSpectrumDataPayload({
    capacity: sampleCount,
    xOrigin: 1550,
    xUnit: "nm",
    yUnit: "dBm",
  });
  const halfGamma = 0.025;
  const peakPowerMw = 0.1;
  const floorPowerMw = 1e-7;
  const denom = Math.max(1, sampleCount - 1);
  for (let i = 0; i < sampleCount; i += 1) {
    const xRel = i / denom;
    const dx = xRel - peakOffsetNm;
    const lorentz = (halfGamma * halfGamma) / (dx * dx + halfGamma * halfGamma);
    const powerMw = floorPowerMw + (peakPowerMw - floorPowerMw) * lorentz;
    payload.x[i] = xRel;
    payload.y[i] = 10 * Math.log10(powerMw);
  }
  commitPayloadRevision(payload, sampleCount);
  return payload;
}

function createStubWaferRenderer(): {
  readonly renderer: WaferRenderer;
  readonly getRenderCount: () => number;
  readonly getLastState: () => WaferRenderState | null;
  readonly isDisposed: () => boolean;
} {
  let renderCount = 0;
  let lastState: WaferRenderState | null = null;
  let disposed = false;

  const renderer: WaferRenderer = {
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
    options?: boolean | EventListenerOptions,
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

describe("Vue <TraceSpectrumViewer> + createWaferMapController interop (happy-dom)", () => {
  it("composes via markRaw + shallowRef, updates spectrum payload on die click, and disposes both cleanly on unmount", async () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost(1200, 400);
    const waferPayload = markRaw(createTestWaferPayload());
    const stubWafer = createStubWaferRenderer();
    const selectionEvents: WaferSelectionEvent[] = [];

    let waferResizeObserversActive = 0;
    let listenerTracker: { readonly getActiveCount: () => number } | null = null;
    let exposedWaferCtrl: WaferMapController | null = null;

    const viewerRef = shallowRef<ShallowUnwrapRef<SpectrumEngineHandle> | null>(null);
    const spectrumPayload = shallowRef<SpectrumDataPayload>(
      markRaw(createLorentzianSpectrumForDie(0.5)),
    );

    const Workbench = defineComponent({
      setup() {
        const waferHostRef = shallowRef<HTMLDivElement | null>(null);
        const waferCtrlRef = shallowRef<WaferMapController | null>(null);

        onMounted(() => {
          const host = waferHostRef.value;
          if (!host) return;
          configureBoundingRect(host, 400, 400);
          listenerTracker = instrumentElementListeners(host);

          const ctrl = createWaferMapController({
            container: host,
            payload: waferPayload,
            mode: "canvas2d",
            initialWidth: 400,
            initialHeight: 400,
            initialDpr: 1,
            createCanvas2DWaferRenderer: () => stubWafer.renderer,
            requestAnimationFrame: (cb) => harness.platform.requestAnimationFrame!(cb),
            cancelAnimationFrame: (id) => harness.platform.cancelAnimationFrame!(id),
            createResizeObserver: () => {
              waferResizeObserversActive += 1;
              return {
                observe() {},
                disconnect() {
                  waferResizeObserversActive -= 1;
                },
              };
            },
            onDieSelect: (ev) => {
              selectionEvents.push(ev);
              if (ev.primaryDie !== null) {
                const offsetNm = ev.primaryDie.value - 1550;
                spectrumPayload.value = markRaw(createLorentzianSpectrumForDie(offsetNm));
              }
            },
          });

          waferCtrlRef.value = markRaw(ctrl);
          exposedWaferCtrl = ctrl;
        });

        onBeforeUnmount(() => {
          waferCtrlRef.value?.dispose();
          waferCtrlRef.value = null;
        });

        return () =>
          h("div", { class: "wafer-spectrum-workbench" }, [
            h("div", {
              ref: waferHostRef,
              "data-testid": "wafer-panel",
            }),
            h(TraceSpectrumViewer, {
              ref: viewerRef,
              data: spectrumPayload.value,
              domain: { xMin: 1550, xMax: 1551, yMin: -80, yMax: 0 },
              mode: "canvas2d",
              platform: harness.platform,
            }),
          ]);
      },
    });

    const app = createApp(Workbench);
    app.mount(mountTarget);
    harness.raf.flushAll();

    expect(exposedWaferCtrl).not.toBeNull();
    expect(viewerRef.value?.controller).not.toBeNull();
    expect(exposedWaferCtrl!.disposed).toBe(false);
    expect(stubWafer.getRenderCount()).toBeGreaterThanOrEqual(1);

    const waferHost = mountTarget.querySelector<HTMLElement>('[data-trace-kit-wafer-host="true"]');
    expect(waferHost).not.toBeNull();
    expect(waferHost!.getAttribute("data-trace-kit-wafer-engine")).toBe("canvas2d");
    expect(
      mountTarget.querySelector('[data-trace-kit-wafer-live="true"]'),
    ).not.toBeNull();

    const spectrumRenderer = harness.canvas2dRenderers[0]!;
    const initialSetDataCount = spectrumRenderer.setDataCalls.length;
    expect(initialSetDataCount).toBeGreaterThanOrEqual(1);

    // Click a specific die on the wafer map and verify live spectrum update
    const targetDieIndex = 14;
    const transform = exposedWaferCtrl!.getTransform();
    expect(transform).not.toBeNull();
    const clickPt = { x: 0, y: 0 };
    projectWaferMmToCss(
      transform!,
      waferPayload.xMm[targetDieIndex]!,
      waferPayload.yMm[targetDieIndex]!,
      clickPt,
    );

    waferHost!.dispatchEvent(
      new PointerEvent("pointerdown", {
        clientX: clickPt.x,
        clientY: clickPt.y,
        button: 0,
        pointerId: 1,
        bubbles: true,
      }),
    );
    waferHost!.dispatchEvent(
      new PointerEvent("pointerup", {
        clientX: clickPt.x,
        clientY: clickPt.y,
        button: 0,
        pointerId: 1,
        bubbles: true,
      }),
    );

    await nextTick();
    harness.raf.flushAll();

    expect(selectionEvents.length).toBe(1);
    expect(selectionEvents[0]!.trigger).toBe("pointer");
    expect(selectionEvents[0]!.primaryDie?.dieIndex).toBe(targetDieIndex);
    expect(exposedWaferCtrl!.getSelectedIndices()).toEqual([targetDieIndex]);

    expect(spectrumRenderer.setDataCalls.length).toBe(initialSetDataCount + 1);
    const updatedSpectrum = spectrumRenderer.setDataCalls[spectrumRenderer.setDataCalls.length - 1]!;
    expect(updatedSpectrum).toBe(spectrumPayload.value);
    expect(updatedSpectrum.revision).toBe(1);

    // Unmount and verify clean disposal of both controllers with zero leaks
    app.unmount();

    expect(exposedWaferCtrl!.disposed).toBe(true);
    expect(stubWafer.isDisposed()).toBe(true);
    expect(mountTarget.querySelector('[data-trace-kit-wafer-host="true"]')).toBeNull();
    expect(mountTarget.querySelector('[data-trace-kit-wafer-live="true"]')).toBeNull();
    expect(mountTarget.querySelectorAll("canvas").length).toBe(0);
    expect(listenerTracker!.getActiveCount()).toBe(0);
    expect(waferResizeObserversActive).toBe(0);
    expect(harness.resizeObservers.activeCount()).toBe(0);
  });
});
