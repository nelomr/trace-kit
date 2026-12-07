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
import { StrictMode, act, createElement, useEffect, useRef, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { TraceSpectrumViewer } from "../../src/trace-spectrum-viewer.js";
import type { SpectrumEngineHandle } from "../../src/types.js";
import { createMockPlatform, mountReact } from "./test-helpers.js";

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

describe("React <TraceSpectrumViewer /> + createWaferMapController interop (happy-dom)", () => {
  it("handles React 19 <StrictMode> double-effect mount/unmount/remount, updates spectrum on die click, and disposes both cleanly", () => {
    const harness = createMockPlatform();
    const waferPayload = createTestWaferPayload();
    const createdControllers: WaferMapController[] = [];
    const createdRenderers: Array<ReturnType<typeof createStubWaferRenderer>> = [];
    const selectionEvents: WaferSelectionEvent[] = [];

    let waferResizeObserversActive = 0;
    let activeHostListeners = 0;
    let instrumentedHost: HTMLElement | null = null;
    const viewerRef: { current: SpectrumEngineHandle | null } = { current: null };

    function ensureHostInstrumented(el: HTMLElement): void {
      if (instrumentedHost === el) return;
      instrumentedHost = el;
      configureBoundingRect(el, 400, 400);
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
        options?: boolean | EventListenerOptions,
      ) => {
        activeHostListeners -= 1;
        origRemove(type, listener, options);
      }) as HTMLElement["removeEventListener"];
    }

    function StrictWaferSpectrumWorkbench() {
      const waferHostRef = useRef<HTMLDivElement | null>(null);
      const waferCtrlRef = useRef<WaferMapController | null>(null);
      const [spectrumPayload, setSpectrumPayload] = useState<SpectrumDataPayload>(() =>
        createLorentzianSpectrumForDie(0.5),
      );

      useEffect(() => {
        const host = waferHostRef.current;
        if (!host) return;
        ensureHostInstrumented(host);

        const stubWafer = createStubWaferRenderer();
        createdRenderers.push(stubWafer);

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
              setSpectrumPayload(createLorentzianSpectrumForDie(offsetNm));
            }
          },
        });

        waferCtrlRef.current = ctrl;
        createdControllers.push(ctrl);

        return () => {
          ctrl.dispose();
          waferCtrlRef.current = null;
        };
      }, []);

      return createElement(
        "div",
        { className: "wafer-spectrum-workbench" },
        createElement("div", { ref: waferHostRef, "data-testid": "wafer-panel" }),
        createElement(TraceSpectrumViewer, {
          ref: viewerRef,
          data: spectrumPayload,
          domain: { xMin: 1550, xMax: 1551, yMin: -80, yMax: 0 },
          mode: "canvas2d",
          platform: harness.platform,
        }),
      );
    }

    const mounted = mountReact(
      createElement(StrictMode, null, createElement(StrictWaferSpectrumWorkbench)),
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

    const liveWaferCtrl = createdControllers[1]!;
    const waferHosts = mounted.host.querySelectorAll<HTMLElement>(
      '[data-trace-kit-wafer-host="true"]',
    );
    expect(waferHosts.length).toBe(1);
    expect(waferHosts[0]!.getAttribute("data-trace-kit-wafer-engine")).toBe("canvas2d");
    expect(mounted.host.querySelectorAll('[data-trace-kit-wafer-live="true"]').length).toBe(1);
    expect(mounted.host.querySelectorAll('[data-trace-kit-wafer-layer="canvas2d"]').length).toBe(1);
    expect(waferResizeObserversActive).toBe(1);
    expect(harness.resizeObservers.activeCount()).toBe(1);
    expect(viewerRef.current?.controller).not.toBeNull();

    const activeSpectrumRenderer =
      harness.canvas2dRenderers[harness.canvas2dRenderers.length - 1]!;
    const initialSetDataCount = activeSpectrumRenderer.setDataCalls.length;
    expect(initialSetDataCount).toBeGreaterThanOrEqual(1);

    // Click a specific die on the wafer map and verify live spectrum update
    const targetDieIndex = 10;
    const transform = liveWaferCtrl.getTransform();
    expect(transform).not.toBeNull();
    const clickPt = { x: 0, y: 0 };
    projectWaferMmToCss(
      transform!,
      waferPayload.xMm[targetDieIndex]!,
      waferPayload.yMm[targetDieIndex]!,
      clickPt,
    );

    act(() => {
      waferHosts[0]!.dispatchEvent(
        new PointerEvent("pointerdown", {
          clientX: clickPt.x,
          clientY: clickPt.y,
          button: 0,
          pointerId: 1,
          bubbles: true,
        }),
      );
      waferHosts[0]!.dispatchEvent(
        new PointerEvent("pointerup", {
          clientX: clickPt.x,
          clientY: clickPt.y,
          button: 0,
          pointerId: 1,
          bubbles: true,
        }),
      );
      harness.raf.flushAll();
    });

    expect(selectionEvents.length).toBe(1);
    expect(selectionEvents[0]!.trigger).toBe("pointer");
    expect(selectionEvents[0]!.primaryDie?.dieIndex).toBe(targetDieIndex);
    expect(liveWaferCtrl.getSelectedIndices()).toEqual([targetDieIndex]);
    expect(activeSpectrumRenderer.setDataCalls.length).toBe(initialSetDataCount + 1);

    // Final unmount must dispose both controllers cleanly with zero leaked nodes/listeners
    mounted.unmount();

    expect(liveWaferCtrl.disposed).toBe(true);
    expect(createdRenderers[1]!.isDisposed()).toBe(true);
    expect(mounted.host.querySelectorAll('[data-trace-kit-wafer-host="true"]').length).toBe(0);
    expect(mounted.host.querySelectorAll('[data-trace-kit-wafer-live="true"]').length).toBe(0);
    expect(mounted.host.querySelectorAll("canvas").length).toBe(0);
    expect(activeHostListeners).toBe(0);
    expect(waferResizeObserversActive).toBe(0);
    expect(harness.resizeObservers.activeCount()).toBe(0);
  });
});
