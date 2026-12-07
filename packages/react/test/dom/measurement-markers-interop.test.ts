/** @vitest-environment happy-dom */
import {
  commitPayloadRevision,
  createSpectrumDataPayload,
  type SpectrumDataPayload,
} from "@nmdevs/trace-kit-core";
import {
  createMeasurementMarkerController,
  type MeasurementMarkerController,
  type SpectrumEngineController,
} from "@nmdevs/trace-kit-renderers/controller";
import { StrictMode, act, createElement, useCallback, useEffect, useRef } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { TraceSpectrumViewer } from "../../src/trace-spectrum-viewer.js";
import type {
  SpectrumEngineHandle,
  SpectrumEngineReadyEvent,
} from "../../src/types.js";
import { createMockPlatform, mountReact } from "./test-helpers.js";

function createLorentzianPeakPayload(
  sampleCount = 1001,
  peakCenterOffset = 0.5,
  gamma = 0.05,
): SpectrumDataPayload {
  const payload = createSpectrumDataPayload({
    capacity: sampleCount,
    xOrigin: 1550,
    xUnit: "nm",
    yUnit: "dBm",
  });
  const halfGamma = gamma * 0.5;
  const peakPowerMw = 0.1; // -10 dBm
  const floorPowerMw = 1e-7; // -70 dBm
  const denom = Math.max(1, sampleCount - 1);
  for (let i = 0; i < sampleCount; i += 1) {
    const xRel = i / denom; // [0, 1] nm relative to 1550 nm
    const dx = xRel - peakCenterOffset;
    const lorentz = (halfGamma * halfGamma) / (dx * dx + halfGamma * halfGamma);
    const powerMw = floorPowerMw + (peakPowerMw - floorPowerMw) * lorentz;
    payload.x[i] = xRel;
    payload.y[i] = 10 * Math.log10(powerMw);
  }
  commitPayloadRevision(payload, sampleCount);
  return payload;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("React <TraceSpectrumViewer /> external MeasurementMarkerController interop (happy-dom)", () => {
  it("composes via onReady / useRef (zero useState) at zIndex 25, aligns across pan/zoom with 0 extra repaints, and tears down cleanly", () => {
    const harness = createMockPlatform();
    const payload = createLorentzianPeakPayload();
    const viewerRef: { current: SpectrumEngineHandle | null } = { current: null };
    const exposedMarkerCtrlRef: { current: MeasurementMarkerController | null } = { current: null };

    function Host() {
      const markerCtrlRef = useRef<MeasurementMarkerController | null>(null);

      const handleReady = useCallback((ev: SpectrumEngineReadyEvent) => {
        markerCtrlRef.current?.dispose();
        const nextCtrl = createMeasurementMarkerController({
          controller: ev.controller,
        });
        markerCtrlRef.current = nextCtrl;
        exposedMarkerCtrlRef.current = nextCtrl;
      }, []);

      useEffect(() => {
        return () => {
          markerCtrlRef.current?.dispose();
          markerCtrlRef.current = null;
        };
      }, []);

      return createElement(TraceSpectrumViewer, {
        ref: viewerRef,
        data: payload,
        domain: { xMin: 1550, xMax: 1551, yMin: -80, yMax: 0 },
        mode: "canvas2d",
        platform: harness.platform,
        onReady: handleReady,
      });
    }

    const mounted = mountReact(createElement(Host));
    act(() => {
      harness.raf.flushAll();
    });

    const controller = viewerRef.current?.controller ?? null;
    const markerCtrl = exposedMarkerCtrlRef.current;
    expect(controller).not.toBeNull();
    expect(markerCtrl).not.toBeNull();

    const surface = mounted.host.querySelector<HTMLElement>("[data-trace-kit-surface]")!;
    const overlayEl = surface.querySelector<HTMLDivElement>('[data-trace-kit-overlay="markers"]');
    expect(overlayEl).not.toBeNull();
    expect(overlayEl).toBe(markerCtrl!.overlay.element);
    expect(overlayEl!.style.zIndex).toBe("25");
    expect(surface.lastElementChild).toBe(overlayEl);

    const renderer = harness.canvas2dRenderers[0]!;
    const rendersBeforeMarkers = renderer.renderCount;

    const m1 = markerCtrl!.addMarker({ id: "M1", x: 1550.5, label: "Peak" });
    const m2 = markerCtrl!.addMarker({ id: "M2", x: 1550.7, label: "Skirt" });
    markerCtrl!.setDeltaPair("M1", "M2");

    expect(m1.found).toBe(true);
    expect(m2.found).toBe(true);
    expect(renderer.renderCount).toBe(rendersBeforeMarkers);

    const pin1 = overlayEl!.querySelector<HTMLElement>(
      '[data-trace-kit-marker="pin"][data-trace-kit-marker-id="M1"]',
    );
    expect(pin1).not.toBeNull();
    expect(pin1!.style.transform).toContain("translate3d(");

    // Pan/zoom viewport domain
    act(() => {
      controller!.setDomain(1550.25, 1550.75, -80, 0);
      harness.raf.flushAll();
    });

    const m1AfterZoom = markerCtrl!.getMarker("M1")!;
    expect(Object.is(m1AfterZoom.anchorX, m1.anchorX)).toBe(true);
    expect(Object.is(m1AfterZoom.y, m1.y)).toBe(true);
    expect(pin1!.style.transform).toContain("translate3d(");

    // Explicit reposition/sync must trigger 0 extra canvas repaints
    const rendersAfterZoom = renderer.renderCount;
    markerCtrl!.reposition();
    markerCtrl!.sync();
    expect(renderer.renderCount).toBe(rendersAfterZoom);

    mounted.unmount();

    expect(markerCtrl!.disposed).toBe(true);
    expect(mounted.host.querySelector('[data-trace-kit-overlay="markers"]')).toBeNull();
    expect(harness.resizeObservers.activeCount()).toBe(0);
    expect(() => {
      surface.dispatchEvent(new KeyboardEvent("keydown", { key: "]", bubbles: true }));
    }).not.toThrow();
  });

  it("handles React <StrictMode> double-invoke mount/cleanup with 1 live overlay and 0 leaked nodes", () => {
    const harness = createMockPlatform();
    const payload = createLorentzianPeakPayload();
    const createdControllers: MeasurementMarkerController[] = [];

    function StrictHost() {
      const markerCtrlRef = useRef<MeasurementMarkerController | null>(null);

      const handleReady = useCallback((ev: SpectrumEngineReadyEvent) => {
        markerCtrlRef.current?.dispose();
        const nextCtrl = createMeasurementMarkerController({
          controller: ev.controller,
        });
        markerCtrlRef.current = nextCtrl;
        createdControllers.push(nextCtrl);
      }, []);

      useEffect(() => {
        return () => {
          markerCtrlRef.current?.dispose();
          markerCtrlRef.current = null;
        };
      }, []);

      return createElement(TraceSpectrumViewer, {
        data: payload,
        domain: { xMin: 1550, xMax: 1551, yMin: -80, yMax: 0 },
        mode: "canvas2d",
        platform: harness.platform,
        onReady: handleReady,
      });
    }

    const mounted = mountReact(createElement(StrictMode, null, createElement(StrictHost)));
    act(() => {
      harness.raf.flushAll();
    });

    expect(createdControllers.length).toBe(2);
    expect(createdControllers[0]!.disposed).toBe(true);
    expect(createdControllers[1]!.disposed).toBe(false);

    const surface = mounted.host.querySelector<HTMLElement>("[data-trace-kit-surface]")!;
    const overlays = surface.querySelectorAll('[data-trace-kit-overlay="markers"]');
    expect(overlays.length).toBe(1);
    expect(surface.querySelectorAll("canvas").length).toBe(1);
    expect(harness.resizeObservers.activeCount()).toBe(1);

    const liveCtrl = createdControllers[1]!;
    const m1 = liveCtrl.addMarker({ id: "M1", x: 1550.5 });
    expect(m1.found).toBe(true);

    mounted.unmount();

    expect(liveCtrl.disposed).toBe(true);
    expect(surface.querySelectorAll('[data-trace-kit-overlay="markers"]').length).toBe(0);
    expect(surface.querySelectorAll("canvas").length).toBe(0);
    expect(harness.resizeObservers.activeCount()).toBe(0);
  });

  it("preserves overlay DOM identity (===) and bit-identical marker/FWHM/Q readouts across Canvas2D <-> WebGL2 swaps", () => {
    const harness = createMockPlatform();
    const payload = createLorentzianPeakPayload();
    const exposedMarkerCtrlRef: { current: MeasurementMarkerController | null } = { current: null };

    function Host(props: { readonly mode: "canvas2d" | "webgl2" }) {
      const markerCtrlRef = useRef<MeasurementMarkerController | null>(null);

      const handleReady = useCallback((ev: SpectrumEngineReadyEvent) => {
        markerCtrlRef.current?.dispose();
        const nextCtrl = createMeasurementMarkerController({
          controller: ev.controller,
        });
        markerCtrlRef.current = nextCtrl;
        exposedMarkerCtrlRef.current = nextCtrl;
      }, []);

      useEffect(() => {
        return () => {
          markerCtrlRef.current?.dispose();
          markerCtrlRef.current = null;
        };
      }, []);

      return createElement(TraceSpectrumViewer, {
        data: payload,
        domain: { xMin: 1550, xMax: 1551, yMin: -80, yMax: 0 },
        mode: props.mode,
        platform: harness.platform,
        onReady: handleReady,
      });
    }

    const mounted = mountReact(createElement(Host, { mode: "canvas2d" }));
    act(() => {
      harness.raf.flushAll();
    });

    const markerCtrl = exposedMarkerCtrlRef.current!;
    const surface = mounted.host.querySelector<HTMLElement>("[data-trace-kit-surface]")!;
    const overlayElBefore = markerCtrl.overlay.element;

    markerCtrl.addMarker({ id: "M1", x: 1550.5, label: "Peak" });
    markerCtrl.addMarker({ id: "M2", x: 1550.6, label: "Ref" });
    markerCtrl.setDeltaPair("M1", "M2");

    const m1Before = markerCtrl.getMarker("M1")!;
    const deltaBefore = markerCtrl.getDelta()!;
    const fwhmBefore = markerCtrl.extractFwhm("M1")!;
    const qBefore = markerCtrl.extractQFactor("M1")!;

    expect(fwhmBefore.valid).toBe(true);
    expect(qBefore.valid).toBe(true);
    expect(fwhmBefore.fwhm).toBeCloseTo(0.05, 3);

    // Swap Canvas2D -> WebGL2
    mounted.rerender(createElement(Host, { mode: "webgl2" }));
    act(() => {
      harness.raf.flushAll();
    });

    expect(harness.webgl2Renderers.length).toBe(1);
    expect(surface.querySelector('[data-trace-kit-overlay="markers"]')).toBe(overlayElBefore);
    expect(surface.lastElementChild).toBe(overlayElBefore);

    const m1Webgl = markerCtrl.getMarker("M1")!;
    const deltaWebgl = markerCtrl.getDelta()!;
    const fwhmWebgl = markerCtrl.extractFwhm("M1")!;
    const qWebgl = markerCtrl.extractQFactor("M1")!;

    expect(Object.is(m1Webgl.anchorX, m1Before.anchorX)).toBe(true);
    expect(Object.is(m1Webgl.y, m1Before.y)).toBe(true);
    expect(Object.is(deltaWebgl.dx, deltaBefore.dx)).toBe(true);
    expect(Object.is(deltaWebgl.deltaDb, deltaBefore.deltaDb)).toBe(true);
    expect(Object.is(fwhmWebgl.fwhm, fwhmBefore.fwhm)).toBe(true);
    expect(Object.is(qWebgl.qFactor, qBefore.qFactor)).toBe(true);

    // Swap WebGL2 -> Canvas2D
    mounted.rerender(createElement(Host, { mode: "canvas2d" }));
    act(() => {
      harness.raf.flushAll();
    });

    expect(surface.querySelector('[data-trace-kit-overlay="markers"]')).toBe(overlayElBefore);
    expect(surface.lastElementChild).toBe(overlayElBefore);

    const fwhmAfter = markerCtrl.extractFwhm("M1")!;
    const qAfter = markerCtrl.extractQFactor("M1")!;
    expect(Object.is(fwhmAfter.fwhm, fwhmBefore.fwhm)).toBe(true);
    expect(Object.is(qAfter.qFactor, qBefore.qFactor)).toBe(true);

    mounted.unmount();
  });

  it("re-evaluates pinned markers automatically on in-place commitPayloadRevision + controller.render()", () => {
    const harness = createMockPlatform();
    const payload = createLorentzianPeakPayload();
    const readyControllerRef: { current: SpectrumEngineController | null } = { current: null };
    const exposedMarkerCtrlRef: { current: MeasurementMarkerController | null } = { current: null };

    function Host() {
      const markerCtrlRef = useRef<MeasurementMarkerController | null>(null);

      const handleReady = useCallback((ev: SpectrumEngineReadyEvent) => {
        readyControllerRef.current = ev.controller;
        markerCtrlRef.current?.dispose();
        const nextCtrl = createMeasurementMarkerController({
          controller: ev.controller,
        });
        markerCtrlRef.current = nextCtrl;
        exposedMarkerCtrlRef.current = nextCtrl;
      }, []);

      useEffect(() => {
        return () => {
          markerCtrlRef.current?.dispose();
          markerCtrlRef.current = null;
        };
      }, []);

      return createElement(TraceSpectrumViewer, {
        data: payload,
        domain: { xMin: 1550, xMax: 1551, yMin: -80, yMax: 0 },
        mode: "canvas2d",
        platform: harness.platform,
        onReady: handleReady,
      });
    }

    const mounted = mountReact(createElement(Host));
    act(() => {
      harness.raf.flushAll();
    });

    const markerCtrl = exposedMarkerCtrlRef.current!;
    const m1Initial = markerCtrl.addMarker({ id: "M1", x: 1550.5 });
    expect(m1Initial.sourceRevision).toBe(1);
    const yInitial = m1Initial.y;

    // Mutate payload in place (-6 dB shift) and commit revision 2
    for (let i = 0; i < payload.sampleCount; i += 1) {
      payload.y[i] = (payload.y[i] ?? 0) - 6;
    }
    commitPayloadRevision(payload, payload.sampleCount);
    readyControllerRef.current!.render();

    const m1Updated = markerCtrl.getMarker("M1")!;
    expect(m1Updated.sourceRevision).toBe(2);
    expect(m1Updated.y).toBeCloseTo(yInitial - 6, 4);

    mounted.unmount();
  });
});
