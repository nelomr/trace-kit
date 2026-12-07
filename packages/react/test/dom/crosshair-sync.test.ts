import { createCrosshairSyncBus } from "@nmdevs/trace-kit-core";
import type { CrosshairReadoutEvent } from "@nmdevs/trace-kit-renderers/controller";
import { StrictMode, act, createElement, useRef } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TraceSpectrumViewer, useSpectrumEngine } from "../../src/index.js";
import type {
  SpectrumEngineHandle,
  SpectrumEngineReadyEvent,
  TraceCrosshairOptions,
  UseSpectrumEngineOptions,
  UseSpectrumEngineReturn,
} from "../../src/types.js";
import {
  createMockPlatform,
  createMountedHost,
  createTestPayload,
  enableReactActEnvironment,
  mockElementBoundingRect,
  mountReact,
} from "./test-helpers.js";

function createPointerEvent(
  type: "pointerenter" | "pointermove" | "pointerleave",
  clientX: number,
  clientY: number,
): PointerEvent {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    pointerId: 1,
    pointerType: "mouse",
  });
  if (typeof event.clientX !== "number") {
    Object.defineProperties(event, {
      clientX: { value: clientX, configurable: true },
      clientY: { value: clientY, configurable: true },
    });
  }
  return event;
}

describe("react crosshair-sync-bus integration (react-dom)", () => {
  it("keeps crosshair opt-in by default (crosshair === null, crosshairRef.current === null, zero overlay DOM)", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256);
    let capturedHandle: UseSpectrumEngineReturn | null = null;
    const onReady = vi.fn<(event: SpectrumEngineReadyEvent) => void>();

    function DefaultHost() {
      const ref = useRef<HTMLDivElement | null>(null);
      capturedHandle = useSpectrumEngine(ref, {
        data: payload,
        platform: harness.platform,
        onReady,
      });
      return createElement("div", { ref, "data-testid": "host" });
    }

    const mounted = mountReact(createElement(DefaultHost));
    act(() => {
      harness.raf.flushAll();
    });

    expect(capturedHandle).not.toBeNull();
    expect(capturedHandle!.crosshair).toBeNull();
    expect(capturedHandle!.crosshairRef.current).toBeNull();
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onReady.mock.calls[0]![0].crosshair).toBeNull();
    expect(mounted.host.querySelectorAll('[data-trace-kit-overlay="crosshair"]').length).toBe(0);

    mounted.unmount();
  });

  it("auto-enables crosshair when syncBus is provided and respects crosshair={false} override", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256);
    const bus = createCrosshairSyncBus({ groupId: "auto-enable" });
    const viewerRef: { current: SpectrumEngineHandle | null } = { current: null };
    const onReady = vi.fn<(event: SpectrumEngineReadyEvent) => void>();

    // Auto-enabled via syncBus
    const mounted = mountReact(
      createElement(TraceSpectrumViewer, {
        ref: viewerRef,
        data: payload,
        syncBus: bus,
        platform: harness.platform,
        onReady,
      }),
    );

    expect(viewerRef.current?.crosshair).not.toBeNull();
    expect(viewerRef.current?.crosshair?.bus).toBe(bus);
    expect(viewerRef.current?.crosshair?.enabled).toBe(true);
    expect(bus.listenerCount).toBe(1);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onReady.mock.calls[0]![0].crosshair).toBe(viewerRef.current?.crosshair);
    expect(mounted.host.querySelectorAll('[data-trace-kit-overlay="crosshair"]').length).toBe(1);
    mounted.unmount();
    expect(bus.listenerCount).toBe(0);

    // Explicitly disabled via crosshair={false} even with syncBus
    const disabledRef: { current: SpectrumEngineHandle | null } = { current: null };
    const disabledMounted = mountReact(
      createElement(TraceSpectrumViewer, {
        ref: disabledRef,
        data: payload,
        syncBus: bus,
        crosshair: false,
        platform: harness.platform,
      }),
    );

    expect(disabledRef.current?.crosshair).toBeNull();
    expect(bus.listenerCount).toBe(0);
    expect(
      disabledMounted.host.querySelectorAll('[data-trace-kit-overlay="crosshair"]').length,
    ).toBe(0);

    disabledMounted.unmount();
    bus.dispose();
  });

  it("causes 0 React component re-renders and 0 useSyncExternalStore notifications across 50 local pointermove + 50 remote syncBus broadcasts", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256, { xStart: 0, xEnd: 100 });
    const bus = createCrosshairSyncBus({ groupId: "zero-rerender" });
    let renderCount = 0;
    let capturedHandle: UseSpectrumEngineReturn | null = null;
    const readouts: Array<{ active: boolean; isLocal: boolean; x: number }> = [];

    function InstrumentedHost() {
      renderCount += 1;
      const ref = useRef<HTMLDivElement | null>(null);
      capturedHandle = useSpectrumEngine(ref, {
        data: payload,
        domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
        syncBus: bus,
        syncId: "local-chart",
        platform: harness.platform,
        onCrosshairChange(event: CrosshairReadoutEvent) {
          readouts.push({ active: event.active, isLocal: event.isLocal, x: event.x });
        },
      });
      return createElement("div", { ref, "data-testid": "chart-host" });
    }

    const mounted = mountReact(createElement(InstrumentedHost));
    act(() => {
      harness.raf.flushAll();
    });

    const hostEl = mounted.host.querySelector('[data-testid="chart-host"]') as HTMLDivElement;
    mockElementBoundingRect(hostEl, { left: 0, top: 0, width: 800, height: 400 });

    const storeSpy = vi.fn();
    const unsubscribe = capturedHandle!.subscribe(storeSpy);
    const baselineRenderCount = renderCount;

    // 50 local pointermove events inside plot area (plotLeft=40..784, plotTop=16..368)
    hostEl.dispatchEvent(createPointerEvent("pointerenter", 100, 150));
    for (let i = 0; i < 50; i += 1) {
      const clientX = 60 + i * 12;
      hostEl.dispatchEvent(createPointerEvent("pointermove", clientX, 180));
    }

    // 50 remote syncBus broadcasts
    for (let i = 0; i < 50; i += 1) {
      bus.publishCrosshair("remote-peer", 10 + i * 1.5, -45, true);
    }

    expect(readouts.length).toBeGreaterThanOrEqual(100);
    expect(readouts.slice(0, 50).every((r) => r.active && r.isLocal)).toBe(true);
    expect(readouts.slice(-50).every((r) => r.active && !r.isLocal)).toBe(true);
    expect(storeSpy).toHaveBeenCalledTimes(0);
    expect(renderCount).toBe(baselineRenderCount);

    unsubscribe();
    mounted.unmount();
    bus.dispose();
  });

  it("supports dynamic syncBus, crosshair options, and inline onCrosshairChange updates without tearing down SpectrumEngineController", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256, { xStart: 0, xEnd: 100 });
    const busA = createCrosshairSyncBus({ groupId: "rebind-a" });
    const busB = createCrosshairSyncBus({ groupId: "rebind-b" });
    let latestHandle: UseSpectrumEngineReturn | null = null;

    function DynamicHost(props: {
      syncBus?: UseSpectrumEngineOptions["syncBus"];
      crosshair?: UseSpectrumEngineOptions["crosshair"];
      onCrosshairChange?: UseSpectrumEngineOptions["onCrosshairChange"];
    }) {
      const ref = useRef<HTMLDivElement | null>(null);
      latestHandle = useSpectrumEngine(ref, {
        data: payload,
        domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
        syncBus: props.syncBus,
        crosshair: props.crosshair,
        onCrosshairChange: props.onCrosshairChange,
        platform: harness.platform,
      });
      return createElement("div", { ref, "data-testid": "dynamic-host" });
    }

    const cb1 = vi.fn<(e: CrosshairReadoutEvent) => void>();
    const mounted = mountReact(
      createElement(DynamicHost, {
        syncBus: null,
        crosshair: undefined,
        onCrosshairChange: cb1,
      }),
    );

    const initialController = latestHandle!.controllerRef.current!;
    expect(initialController).not.toBeNull();
    expect(latestHandle!.crosshairRef.current).toBeNull();

    // Lazily enable via syncBus=busA
    mounted.rerender(
      createElement(DynamicHost, {
        syncBus: busA,
        crosshair: { syncMode: "x" } satisfies TraceCrosshairOptions,
        onCrosshairChange: cb1,
      }),
    );
    expect(latestHandle!.controllerRef.current).toBe(initialController);
    expect(latestHandle!.crosshairRef.current).not.toBeNull();
    expect(latestHandle!.crosshairRef.current!.bus).toBe(busA);
    expect(latestHandle!.crosshairRef.current!.syncMode).toBe("x");
    expect(busA.listenerCount).toBe(1);

    // Swap syncBus to busB, update syncMode to "xy", and swap inline callback
    const cb2 = vi.fn<(e: CrosshairReadoutEvent) => void>();
    mounted.rerender(
      createElement(DynamicHost, {
        syncBus: busB,
        crosshair: { syncMode: "xy", snapToSample: false } satisfies TraceCrosshairOptions,
        onCrosshairChange: cb2,
      }),
    );

    expect(latestHandle!.controllerRef.current).toBe(initialController);
    expect(initialController.disposed).toBe(false);
    expect(harness.canvas2dRenderers.length).toBe(1);
    expect(busA.listenerCount).toBe(0);
    expect(busB.listenerCount).toBe(1);
    expect(latestHandle!.crosshairRef.current!.bus).toBe(busB);
    expect(latestHandle!.crosshairRef.current!.syncMode).toBe("xy");

    // Remote broadcast on busB invokes latest cb2, not stale cb1
    busB.publishCrosshair("peer", 42, -50, true);
    expect(cb2).toHaveBeenCalledTimes(1);
    expect(cb1).toHaveBeenCalledTimes(0);

    // Disable crosshair dynamically without tearing down controller
    mounted.rerender(
      createElement(DynamicHost, {
        syncBus: busB,
        crosshair: false,
        onCrosshairChange: cb2,
      }),
    );
    expect(latestHandle!.controllerRef.current).toBe(initialController);
    expect(latestHandle!.crosshairRef.current?.enabled).toBe(false);

    mounted.unmount();
    expect(busA.listenerCount).toBe(0);
    expect(busB.listenerCount).toBe(0);
    busA.dispose();
    busB.dispose();
  });

  it("handles React.StrictMode double-mount cleanly and enforces strict crosshair -> interaction -> controller teardown order", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256, { xStart: 0, xEnd: 100 });
    const busA = createCrosshairSyncBus({ groupId: "strict-a" });
    const busB = createCrosshairSyncBus({ groupId: "strict-b" });
    const viewerRef: { current: SpectrumEngineHandle | null } = { current: null };

    const mounted = mountReact(
      createElement(
        StrictMode,
        null,
        createElement(TraceSpectrumViewer, {
          ref: viewerRef,
          data: payload,
          syncBus: busA,
          platform: harness.platform,
        }),
      ),
    );

    act(() => {
      harness.raf.flushAll();
    });

    const surfaceEl = mounted.host.querySelector("[data-trace-kit-surface]") as HTMLDivElement;
    expect(busA.listenerCount).toBe(1);
    expect(surfaceEl.querySelectorAll('[data-trace-kit-overlay="crosshair"]').length).toBe(1);

    const ctrlBeforeSwap = viewerRef.current!.controller!;
    mounted.rerender(
      createElement(
        StrictMode,
        null,
        createElement(TraceSpectrumViewer, {
          ref: viewerRef,
          data: payload,
          syncBus: busB,
          platform: harness.platform,
        }),
      ),
    );

    expect(viewerRef.current!.controller).toBe(ctrlBeforeSwap);
    expect(busA.listenerCount).toBe(0);
    expect(busB.listenerCount).toBe(1);
    expect(surfaceEl.querySelectorAll('[data-trace-kit-overlay="crosshair"]').length).toBe(1);

    const order: string[] = [];
    const xh = viewerRef.current!.crosshair!;
    const inter = viewerRef.current!.interaction!;
    const ctrl = viewerRef.current!.controller!;
    const origXhDispose = xh.dispose.bind(xh);
    const origInterDispose = inter.dispose.bind(inter);
    const origCtrlDispose = ctrl.dispose.bind(ctrl);

    vi.spyOn(xh, "dispose").mockImplementation(() => {
      order.push("crosshair:dispose");
      origXhDispose();
    });
    vi.spyOn(inter, "dispose").mockImplementation(() => {
      order.push("interaction:dispose");
      origInterDispose();
    });
    vi.spyOn(ctrl, "dispose").mockImplementation(() => {
      order.push("controller:dispose");
      origCtrlDispose();
    });

    mounted.unmount();

    expect(order).toEqual(["crosshair:dispose", "interaction:dispose", "controller:dispose"]);
    expect(busB.listenerCount).toBe(0);
    expect(surfaceEl.querySelectorAll('[data-trace-kit-overlay="crosshair"]').length).toBe(0);

    busA.dispose();
    busB.dispose();
  });

  it("syncs two TraceSpectrumViewer instances via translate3d with 0 outer re-renders", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256, { xStart: 0, xEnd: 100 });
    const bus = createCrosshairSyncBus({ groupId: "two-viewers" });
    const ref1: { current: SpectrumEngineHandle | null } = { current: null };
    const ref2: { current: SpectrumEngineHandle | null } = { current: null };
    const onCrosshair1 = vi.fn<(e: CrosshairReadoutEvent) => void>();
    const onCrosshair2 = vi.fn<(e: CrosshairReadoutEvent) => void>();
    let parentRenders = 0;

    function TwoViewers() {
      parentRenders += 1;
      return createElement(
        "div",
        null,
        createElement(TraceSpectrumViewer, {
          ref: ref1,
          id: "v1",
          data: payload,
          domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
          syncBus: bus,
          syncId: "v1",
          onCrosshairChange: onCrosshair1,
          platform: harness.platform,
        }),
        createElement(TraceSpectrumViewer, {
          ref: ref2,
          id: "v2",
          data: payload,
          domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
          syncBus: bus,
          syncId: "v2",
          onCrosshairChange: onCrosshair2,
          platform: harness.platform,
        }),
      );
    }

    const mounted = mountReact(createElement(TwoViewers));
    act(() => {
      harness.raf.flushAll();
    });

    const surfaces = mounted.host.querySelectorAll("[data-trace-kit-surface]");
    expect(surfaces.length).toBe(2);
    const surface1 = surfaces[0] as HTMLDivElement;
    const surface2 = surfaces[1] as HTMLDivElement;
    mockElementBoundingRect(surface1, { left: 0, top: 0, width: 800, height: 400 });
    mockElementBoundingRect(surface2, { left: 0, top: 420, width: 800, height: 400 });

    const baselineRenders = parentRenders;
    const baselineCanvasRenders1 = harness.canvas2dRenderers[0]!.renderCount;
    const baselineCanvasRenders2 = harness.canvas2dRenderers[1]!.renderCount;

    surface1.dispatchEvent(createPointerEvent("pointerenter", 200, 150));
    for (let i = 0; i < 100; i += 1) {
      surface1.dispatchEvent(createPointerEvent("pointermove", 80 + i * 6, 180));
    }

    const vLine2 = surface2.querySelector<HTMLDivElement>('[data-trace-kit-crosshair="v"]');
    expect(vLine2).not.toBeNull();
    expect(vLine2!.style.transform).toContain("translate3d(");
    expect(vLine2!.style.display).not.toBe("none");
    expect(onCrosshair1).toHaveBeenCalledTimes(100);
    expect(onCrosshair2).toHaveBeenCalledTimes(100);
    expect(parentRenders).toBe(baselineRenders);
    expect(harness.canvas2dRenderers[0]!.renderCount).toBe(baselineCanvasRenders1);
    expect(harness.canvas2dRenderers[1]!.renderCount).toBe(baselineCanvasRenders2);

    mounted.unmount();
    bus.dispose();
  });

  it("hydrates SSR-rendered TraceSpectrumViewer with syncBus and crosshair={true} with 0 mismatch warnings", () => {
    enableReactActEnvironment();
    const harness = createMockPlatform();
    const payload = createTestPayload(64, { xOrigin: 1550, xStart: 0, xEnd: 10 });
    const bus = createCrosshairSyncBus({ groupId: "ssr-hydrate" });

    const element = createElement(TraceSpectrumViewer, {
      id: "hydrate-xh",
      data: payload,
      domain: { xMin: 1550, xMax: 1560, yMin: -80, yMax: 0 },
      syncBus: bus,
      crosshair: true,
      syncId: "r1",
      platform: harness.platform,
    });

    const ssrHtml = renderToString(element);
    expect(ssrHtml).not.toContain('data-trace-kit-overlay="crosshair"');

    const host = createMountedHost();
    host.innerHTML = ssrHtml;

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const rootHolder: { current: Root | null } = { current: null };
    try {
      act(() => {
        rootHolder.current = hydrateRoot(host, element);
      });

      expect(consoleErrorSpy).not.toHaveBeenCalled();
      expect(consoleWarnSpy).not.toHaveBeenCalled();
      expect(host.querySelectorAll('[data-trace-kit-overlay="crosshair"]').length).toBe(1);
      expect(bus.listenerCount).toBe(1);
    } finally {
      consoleErrorSpy.mockRestore();
      consoleWarnSpy.mockRestore();
      if (rootHolder.current !== null) {
        const activeRoot = rootHolder.current;
        act(() => {
          activeRoot.unmount();
        });
      }
      host.remove();
      bus.dispose();
    }
  });

  it("re-instantiates only CrosshairController on syncId change and preserves overlay & siblings across Canvas2D <-> WebGL2 swaps", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256, { xStart: 0, xEnd: 100 });
    const bus = createCrosshairSyncBus({ groupId: "swap-and-id" });
    const viewerRef: { current: SpectrumEngineHandle | null } = { current: null };

    const mounted = mountReact(
      createElement(
        TraceSpectrumViewer,
        {
          ref: viewerRef,
          id: "swap-viewer",
          data: payload,
          mode: "canvas2d",
          syncBus: bus,
          syncId: "chart-alpha",
          renderOverlay: (snap) => createElement("span", { "data-testid": "slot-text" }, snap.activeKind),
          platform: harness.platform,
        },
        createElement("div", { "data-testid": "child-legend" }, "Legend"),
      ),
    );

    act(() => {
      harness.raf.flushAll();
    });

    const initialController = viewerRef.current!.controller!;
    const initialInteraction = viewerRef.current!.interaction!;
    const initialCrosshair = viewerRef.current!.crosshair!;
    expect(initialCrosshair.sourceId).toBe("chart-alpha");

    const surfaceEl = mounted.host.querySelector("[data-trace-kit-surface]") as HTMLDivElement;
    const overlayBeforeSwap = surfaceEl.querySelector('[data-trace-kit-overlay="crosshair"]');
    expect(overlayBeforeSwap).not.toBeNull();

    // Swap Canvas2D -> WebGL2: exact overlay node and sibling elements survive untouched
    mounted.rerender(
      createElement(
        TraceSpectrumViewer,
        {
          ref: viewerRef,
          id: "swap-viewer",
          data: payload,
          mode: "webgl2",
          syncBus: bus,
          syncId: "chart-alpha",
          renderOverlay: (snap) => createElement("span", { "data-testid": "slot-text" }, snap.activeKind),
          platform: harness.platform,
        },
        createElement("div", { "data-testid": "child-legend" }, "Legend"),
      ),
    );
    act(() => {
      harness.raf.flushAll();
    });

    expect(viewerRef.current!.controller).toBe(initialController);
    expect(viewerRef.current!.controller!.activeKind).toBe("webgl2");
    expect(surfaceEl.querySelector('[data-trace-kit-overlay="crosshair"]')).toBe(overlayBeforeSwap);
    expect(mounted.host.querySelector("[data-trace-kit-slot-overlay]")).not.toBeNull();
    expect(mounted.host.querySelector("[data-trace-kit-a11y-live]")).not.toBeNull();
    expect(mounted.host.querySelector("[data-trace-kit-a11y-table]")).not.toBeNull();
    expect(mounted.host.querySelector('[data-testid="child-legend"]')).not.toBeNull();

    // Changing syncId re-instantiates only CrosshairController, preserving controller & interaction
    mounted.rerender(
      createElement(
        TraceSpectrumViewer,
        {
          ref: viewerRef,
          id: "swap-viewer",
          data: payload,
          mode: "webgl2",
          syncBus: bus,
          syncId: "chart-beta",
          renderOverlay: (snap) => createElement("span", { "data-testid": "slot-text" }, snap.activeKind),
          platform: harness.platform,
        },
        createElement("div", { "data-testid": "child-legend" }, "Legend"),
      ),
    );

    expect(viewerRef.current!.controller).toBe(initialController);
    expect(viewerRef.current!.interaction).toBe(initialInteraction);
    expect(initialCrosshair.disposed).toBe(true);
    expect(viewerRef.current!.crosshair).not.toBe(initialCrosshair);
    expect(viewerRef.current!.crosshair?.sourceId).toBe("chart-beta");
    expect(bus.listenerCount).toBe(1);

    // Post-dispose nullness
    act(() => {
      viewerRef.current!.dispose();
    });
    expect(viewerRef.current!.crosshair).toBeNull();
    expect(bus.listenerCount).toBe(0);

    mounted.unmount();
    bus.dispose();
  });

  it("re-enabling crosshair while swapping syncBus A -> B emits zero stale busA events", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256, { xStart: 0, xEnd: 100 });
    const busA = createCrosshairSyncBus({ groupId: "swap-reenable-a" });
    const busB = createCrosshairSyncBus({ groupId: "swap-reenable-b" });
    let latestHandle: UseSpectrumEngineReturn | null = null;
    const events: Array<{ sourceId: string | null; x: number; active: boolean }> = [];

    function SwapHost(props: {
      syncBus: UseSpectrumEngineOptions["syncBus"];
      crosshair: UseSpectrumEngineOptions["crosshair"];
    }) {
      const ref = useRef<HTMLDivElement | null>(null);
      latestHandle = useSpectrumEngine(ref, {
        data: payload,
        domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
        syncBus: props.syncBus,
        crosshair: props.crosshair,
        syncId: "local-swap",
        platform: harness.platform,
        onCrosshairChange(event: CrosshairReadoutEvent) {
          events.push({ sourceId: event.sourceId, x: event.x, active: event.active });
        },
      });
      return createElement("div", { ref, "data-testid": "swap-host" });
    }

    const mounted = mountReact(
      createElement(SwapHost, { syncBus: busA, crosshair: true }),
    );
    act(() => {
      harness.raf.flushAll();
    });
    const hostEl = mounted.host.querySelector('[data-testid="swap-host"]') as HTMLDivElement;
    mockElementBoundingRect(hostEl, { left: 0, top: 0, width: 800, height: 400 });

    // Disable crosshair while still bound to busA
    mounted.rerender(createElement(SwapHost, { syncBus: busA, crosshair: false }));
    expect(latestHandle!.crosshairRef.current?.enabled).toBe(false);

    // Publish distinct active crosshair states on both buses while disabled
    busA.publishCrosshair("peer-a", 25, -40, true);
    busB.publishCrosshair("peer-b", 75, -20, true);
    events.length = 0;

    // Re-enable and swap busA -> busB concurrently
    mounted.rerender(createElement(SwapHost, { syncBus: busB, crosshair: true }));

    expect(latestHandle!.crosshairRef.current?.enabled).toBe(true);
    expect(latestHandle!.crosshairRef.current?.bus).toBe(busB);
    expect(busA.listenerCount).toBe(0);
    expect(busB.listenerCount).toBe(1);
    expect(events.some((e) => e.sourceId === "peer-a")).toBe(false);
    expect(events.some((e) => e.sourceId === "peer-b" && e.x === 75 && e.active)).toBe(true);

    mounted.unmount();
    busA.dispose();
    busB.dispose();
  });

  it("resets crosshair options (including showHorizontal) on transitions to true / undefined / {} and skips setOptions on unrelated syncBus swaps", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256, { xStart: 0, xEnd: 100 });
    const busA = createCrosshairSyncBus({ groupId: "reset-opts-a" });
    const busB = createCrosshairSyncBus({ groupId: "reset-opts-b" });
    let latestHandle: UseSpectrumEngineReturn | null = null;

    function OptionsHost(props: {
      syncBus: UseSpectrumEngineOptions["syncBus"];
      crosshair?: UseSpectrumEngineOptions["crosshair"];
    }) {
      const ref = useRef<HTMLDivElement | null>(null);
      latestHandle = useSpectrumEngine(ref, {
        data: payload,
        domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
        syncBus: props.syncBus,
        crosshair: props.crosshair,
        syncId: "opts-host",
        platform: harness.platform,
      });
      return createElement("div", { ref, "data-testid": "opts-host" });
    }

    const customOptions: TraceCrosshairOptions = {
      syncMode: "xy",
      snapToSample: false,
      showHorizontal: false,
      hideDuringGesture: false,
    };

    const mounted = mountReact(
      createElement(OptionsHost, { syncBus: busA, crosshair: customOptions }),
    );
    act(() => {
      harness.raf.flushAll();
    });

    const hostEl = mounted.host.querySelector('[data-testid="opts-host"]') as HTMLDivElement;
    mockElementBoundingRect(hostEl, { left: 0, top: 0, width: 800, height: 400 });

    const xh = latestHandle!.crosshairRef.current!;
    expect(xh).not.toBeNull();
    expect(xh.syncMode).toBe("xy");

    const hLine = hostEl.querySelector<HTMLDivElement>('[data-trace-kit-crosshair="h"]');
    expect(hLine).not.toBeNull();

    // Confirm showHorizontal: false hides horizontal line on local hover
    hostEl.dispatchEvent(createPointerEvent("pointerenter", 200, 150));
    hostEl.dispatchEvent(createPointerEvent("pointermove", 200, 180));
    expect(hLine!.style.display).toBe("none");

    const setOptionsSpy = vi.spyOn(xh, "setOptions");

    // Unrelated syncBus swap with identical crosshair reference must not call setOptions
    mounted.rerender(createElement(OptionsHost, { syncBus: busB, crosshair: customOptions }));
    expect(xh.bus).toBe(busB);
    expect(setOptionsSpy).toHaveBeenCalledTimes(0);

    const expectedDefaults = {
      syncMode: "x",
      snapToSample: true,
      showHorizontal: undefined,
      hideDuringGesture: true,
    };

    // 1. Transition customOptions -> true
    mounted.rerender(createElement(OptionsHost, { syncBus: busB, crosshair: true }));
    expect(setOptionsSpy).toHaveBeenCalledTimes(1);
    expect(setOptionsSpy).toHaveBeenLastCalledWith(expectedDefaults);
    expect(xh.syncMode).toBe("x");
    hostEl.dispatchEvent(createPointerEvent("pointermove", 240, 180));
    expect(hLine!.style.display).not.toBe("none");

    // Restore customOptions, then 2. Transition customOptions -> undefined (with syncBus)
    mounted.rerender(createElement(OptionsHost, { syncBus: busB, crosshair: customOptions }));
    hostEl.dispatchEvent(createPointerEvent("pointermove", 260, 180));
    expect(hLine!.style.display).toBe("none");

    setOptionsSpy.mockClear();
    mounted.rerender(createElement(OptionsHost, { syncBus: busB, crosshair: undefined }));
    expect(setOptionsSpy).toHaveBeenCalledTimes(1);
    expect(setOptionsSpy).toHaveBeenLastCalledWith(expectedDefaults);
    expect(xh.syncMode).toBe("x");
    hostEl.dispatchEvent(createPointerEvent("pointermove", 280, 180));
    expect(hLine!.style.display).not.toBe("none");

    // Restore customOptions, then 3. Transition customOptions -> {}
    mounted.rerender(createElement(OptionsHost, { syncBus: busB, crosshair: customOptions }));
    hostEl.dispatchEvent(createPointerEvent("pointermove", 300, 180));
    expect(hLine!.style.display).toBe("none");

    setOptionsSpy.mockClear();
    mounted.rerender(createElement(OptionsHost, { syncBus: busB, crosshair: {} }));
    expect(setOptionsSpy).toHaveBeenCalledTimes(1);
    expect(setOptionsSpy).toHaveBeenLastCalledWith(expectedDefaults);
    expect(xh.syncMode).toBe("x");
    hostEl.dispatchEvent(createPointerEvent("pointermove", 320, 180));
    expect(hLine!.style.display).not.toBe("none");

    setOptionsSpy.mockRestore();
    mounted.unmount();
    busA.dispose();
    busB.dispose();
  });
});
