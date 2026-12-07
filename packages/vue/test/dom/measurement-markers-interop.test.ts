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
import { afterEach, describe, expect, it } from "vitest";
import {
  createApp,
  defineComponent,
  h,
  markRaw,
  nextTick,
  ref,
  shallowRef,
  type ShallowUnwrapRef,
} from "vue";
import { TraceSpectrumViewer } from "../../src/trace-spectrum-viewer.js";
import type {
  SpectrumEngineHandle,
  SpectrumEngineReadyEvent,
} from "../../src/types.js";
import { createMockPlatform, createMountedHost } from "./test-helpers.js";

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

describe("Vue <TraceSpectrumViewer> external MeasurementMarkerController interop (happy-dom)", () => {
  it("composes via @ready / handle.controller at zIndex 25, aligns across pan/zoom with 0 extra repaints, and tears down cleanly", () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost(800, 400);
    const payload = markRaw(createLorentzianPeakPayload());
    const viewerRef = shallowRef<ShallowUnwrapRef<SpectrumEngineHandle> | null>(null);

    let readyController: SpectrumEngineController | null = null;
    let markerCtrl: MeasurementMarkerController | null = null;

    const Host = defineComponent({
      setup() {
        return () =>
          h(TraceSpectrumViewer, {
            ref: viewerRef,
            data: payload,
            domain: { xMin: 1550, xMax: 1551, yMin: -80, yMax: 0 },
            mode: "canvas2d",
            platform: harness.platform,
            onReady: (ev: SpectrumEngineReadyEvent) => {
              readyController = ev.controller;
              markerCtrl = createMeasurementMarkerController({
                controller: ev.controller,
              });
            },
          });
      },
    });

    const app = createApp(Host);
    app.mount(mountTarget);
    harness.raf.flushAll();

    expect(readyController).not.toBeNull();
    expect(viewerRef.value?.controller).toBe(readyController);
    expect(markerCtrl).not.toBeNull();

    const surface = mountTarget.querySelector<HTMLElement>("[data-trace-kit-surface]");
    expect(surface).not.toBeNull();
    const overlayEl = surface!.querySelector<HTMLDivElement>('[data-trace-kit-overlay="markers"]');
    expect(overlayEl).not.toBeNull();
    expect(overlayEl).toBe(markerCtrl!.overlay.element);
    expect(overlayEl!.style.zIndex).toBe("25");
    expect(surface!.lastElementChild).toBe(overlayEl);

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
    const transformBeforeZoom = pin1!.style.transform;
    expect(transformBeforeZoom).toContain("translate3d(");

    // Pan/zoom viewport domain
    readyController!.setDomain(1550.25, 1550.75, -80, 0);
    harness.raf.flushAll();

    const m1AfterZoom = markerCtrl!.getMarker("M1");
    expect(m1AfterZoom).not.toBeNull();
    expect(Object.is(m1AfterZoom!.anchorX, m1.anchorX)).toBe(true);
    expect(Object.is(m1AfterZoom!.y, m1.y)).toBe(true);
    expect(pin1!.style.transform).toContain("translate3d(");

    // Explicit reposition/sync must trigger 0 extra canvas repaints
    const rendersAfterZoom = renderer.renderCount;
    markerCtrl!.reposition();
    markerCtrl!.sync();
    expect(renderer.renderCount).toBe(rendersAfterZoom);

    // Teardown
    markerCtrl!.dispose();
    markerCtrl!.dispose(); // idempotent
    app.unmount();

    expect(markerCtrl!.disposed).toBe(true);
    expect(mountTarget.querySelector('[data-trace-kit-overlay="markers"]')).toBeNull();
    expect(harness.resizeObservers.activeCount()).toBe(0);
    expect(() => {
      surface!.dispatchEvent(new KeyboardEvent("keydown", { key: "]", bubbles: true }));
    }).not.toThrow();
  });

  it("preserves overlay DOM identity (===) and bit-identical marker/FWHM/Q readouts across Canvas2D <-> WebGL2 swaps", async () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost(800, 400);
    const payload = markRaw(createLorentzianPeakPayload());
    const mode = ref<"canvas2d" | "webgl2">("canvas2d");

    let markerCtrl: MeasurementMarkerController | null = null;

    const Host = defineComponent({
      setup() {
        return () =>
          h(TraceSpectrumViewer, {
            data: payload,
            domain: { xMin: 1550, xMax: 1551, yMin: -80, yMax: 0 },
            mode: mode.value,
            platform: harness.platform,
            onReady: (ev: SpectrumEngineReadyEvent) => {
              markerCtrl = createMeasurementMarkerController({
                controller: ev.controller,
              });
            },
          });
      },
    });

    const app = createApp(Host);
    app.mount(mountTarget);
    harness.raf.flushAll();

    expect(markerCtrl).not.toBeNull();
    const surface = mountTarget.querySelector<HTMLElement>("[data-trace-kit-surface]")!;
    const overlayElBefore = markerCtrl!.overlay.element;

    markerCtrl!.addMarker({ id: "M1", x: 1550.5, label: "Peak" });
    markerCtrl!.addMarker({ id: "M2", x: 1550.6, label: "Ref" });
    markerCtrl!.setDeltaPair("M1", "M2");

    const m1Before = markerCtrl!.getMarker("M1")!;
    const deltaBefore = markerCtrl!.getDelta()!;
    const fwhmBefore = markerCtrl!.extractFwhm("M1")!;
    const qBefore = markerCtrl!.extractQFactor("M1")!;

    expect(fwhmBefore.valid).toBe(true);
    expect(qBefore.valid).toBe(true);
    expect(fwhmBefore.fwhm).toBeCloseTo(0.05, 3);

    // Swap Canvas2D -> WebGL2
    mode.value = "webgl2";
    await nextTick();
    harness.raf.flushAll();

    expect(harness.webgl2Renderers.length).toBe(1);
    expect(surface.querySelector('[data-trace-kit-overlay="markers"]')).toBe(overlayElBefore);
    expect(surface.lastElementChild).toBe(overlayElBefore);

    const m1Webgl = markerCtrl!.getMarker("M1")!;
    const deltaWebgl = markerCtrl!.getDelta()!;
    const fwhmWebgl = markerCtrl!.extractFwhm("M1")!;
    const qWebgl = markerCtrl!.extractQFactor("M1")!;

    expect(Object.is(m1Webgl.anchorX, m1Before.anchorX)).toBe(true);
    expect(Object.is(m1Webgl.y, m1Before.y)).toBe(true);
    expect(Object.is(deltaWebgl.dx, deltaBefore.dx)).toBe(true);
    expect(Object.is(deltaWebgl.deltaDb, deltaBefore.deltaDb)).toBe(true);
    expect(Object.is(fwhmWebgl.fwhm, fwhmBefore.fwhm)).toBe(true);
    expect(Object.is(qWebgl.qFactor, qBefore.qFactor)).toBe(true);

    // Swap WebGL2 -> Canvas2D
    mode.value = "canvas2d";
    await nextTick();
    harness.raf.flushAll();

    expect(surface.querySelector('[data-trace-kit-overlay="markers"]')).toBe(overlayElBefore);
    expect(surface.lastElementChild).toBe(overlayElBefore);

    const fwhmAfter = markerCtrl!.extractFwhm("M1")!;
    const qAfter = markerCtrl!.extractQFactor("M1")!;
    expect(Object.is(fwhmAfter.fwhm, fwhmBefore.fwhm)).toBe(true);
    expect(Object.is(qAfter.qFactor, qBefore.qFactor)).toBe(true);

    markerCtrl!.dispose();
    app.unmount();
  });

  it("re-evaluates pinned markers automatically on in-place commitPayloadRevision + controller.render()", () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost(800, 400);
    const payload = markRaw(createLorentzianPeakPayload());

    let readyController: SpectrumEngineController | null = null;
    let markerCtrl: MeasurementMarkerController | null = null;

    const Host = defineComponent({
      setup() {
        return () =>
          h(TraceSpectrumViewer, {
            data: payload,
            domain: { xMin: 1550, xMax: 1551, yMin: -80, yMax: 0 },
            mode: "canvas2d",
            platform: harness.platform,
            onReady: (ev: SpectrumEngineReadyEvent) => {
              readyController = ev.controller;
              markerCtrl = createMeasurementMarkerController({
                controller: ev.controller,
              });
            },
          });
      },
    });

    const app = createApp(Host);
    app.mount(mountTarget);
    harness.raf.flushAll();

    const m1Initial = markerCtrl!.addMarker({ id: "M1", x: 1550.5 });
    expect(m1Initial.sourceRevision).toBe(1);
    const yInitial = m1Initial.y;

    // Mutate payload in place (-6 dB shift) and commit revision 2
    for (let i = 0; i < payload.sampleCount; i += 1) {
      payload.y[i] = (payload.y[i] ?? 0) - 6;
    }
    commitPayloadRevision(payload, payload.sampleCount);
    readyController!.render();

    const m1Updated = markerCtrl!.getMarker("M1")!;
    expect(m1Updated.sourceRevision).toBe(2);
    expect(m1Updated.y).toBeCloseTo(yInitial - 6, 4);

    markerCtrl!.dispose();
    app.unmount();
  });
});
