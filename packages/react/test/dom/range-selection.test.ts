import { createCrosshairSyncBus } from "@nmdevs/trace-kit-core";
import type { RangeSelectionEvent } from "@nmdevs/trace-kit-renderers/controller";
import { StrictMode, act, createElement, useRef } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TraceSpectrumViewer, useSpectrumEngine } from "../../src/index.js";
import type {
  SpectrumEngineHandle,
  SpectrumEngineReadyEvent,
  TraceRangeSelectionOptions,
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
  type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel",
  clientX: number,
  clientY: number,
  opts?: {
    pointerId?: number;
    button?: number;
    altKey?: boolean;
    shiftKey?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
  },
): PointerEvent {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    pointerId: opts?.pointerId ?? 1,
    pointerType: "mouse",
    button: opts?.button ?? 0,
    altKey: opts?.altKey ?? false,
    shiftKey: opts?.shiftKey ?? false,
    ctrlKey: opts?.ctrlKey ?? false,
    metaKey: opts?.metaKey ?? false,
  });
  if (typeof event.clientX !== "number") {
    Object.defineProperties(event, {
      clientX: { value: clientX, configurable: true },
      clientY: { value: clientY, configurable: true },
    });
  }
  return event;
}

describe("react range-selection-events integration (react-dom)", () => {
  it("keeps rangeSelection strictly opt-in (syncBus alone creates 0 RangeSelectionController and 0 selection overlay DOM)", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256);
    const bus = createCrosshairSyncBus({ groupId: "opt-in-only" });
    let capturedHandle: UseSpectrumEngineReturn | null = null;
    const onReady = vi.fn<(event: SpectrumEngineReadyEvent) => void>();

    function OptInHost() {
      const ref = useRef<HTMLDivElement | null>(null);
      capturedHandle = useSpectrumEngine(ref, {
        data: payload,
        syncBus: bus,
        platform: harness.platform,
        onReady,
      });
      return createElement("div", { ref, "data-testid": "host" });
    }

    const mounted = mountReact(createElement(OptInHost));
    act(() => {
      harness.raf.flushAll();
    });

    expect(capturedHandle).not.toBeNull();
    // Crosshair auto-enables on syncBus, but rangeSelection MUST NOT
    expect(capturedHandle!.crosshair).not.toBeNull();
    expect(capturedHandle!.rangeSelection).toBeNull();
    expect(capturedHandle!.rangeSelectionRef.current).toBeNull();
    expect(bus.rangeListenerCount).toBe(0);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onReady.mock.calls[0]![0].rangeSelection).toBeNull();
    expect(mounted.host.querySelectorAll('[data-trace-kit-overlay="selection"]').length).toBe(0);

    // SpectrumEngineSnapshot must exclude rangeSelection and rangeSelectionRef
    const snapshotKeys = Object.keys(capturedHandle!.getSnapshot());
    expect(snapshotKeys).not.toContain("rangeSelection");
    expect(snapshotKeys).not.toContain("rangeSelectionRef");

    mounted.unmount();
    bus.dispose();
  });

  it("auto-enables rangeSelection when dragMode is 'brush', respects rangeSelection={false} override, and coordinates trigger", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256);
    const bus = createCrosshairSyncBus({ groupId: "brush-auto" });
    const viewerRef: { current: SpectrumEngineHandle | null } = { current: null };
    const onReady = vi.fn<(event: SpectrumEngineReadyEvent) => void>();

    // 1. Auto-enabled via dragMode="brush" -> trigger: "primary"
    const mounted = mountReact(
      createElement(TraceSpectrumViewer, {
        ref: viewerRef,
        data: payload,
        syncBus: bus,
        dragMode: "brush",
        platform: harness.platform,
        onReady,
      }),
    );

    expect(viewerRef.current?.rangeSelection).not.toBeNull();
    expect(viewerRef.current?.rangeSelection?.bus).toBe(bus);
    expect(viewerRef.current?.rangeSelection?.enabled).toBe(true);
    expect(viewerRef.current?.rangeSelection?.trigger).toBe("primary");
    expect(bus.rangeListenerCount).toBe(1);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onReady.mock.calls[0]![0].rangeSelection).toBe(viewerRef.current?.rangeSelection);
    expect(mounted.host.querySelectorAll('[data-trace-kit-overlay="selection"]').length).toBe(1);
    mounted.unmount();
    expect(bus.rangeListenerCount).toBe(0);

    // 2. Explicitly disabled via rangeSelection={false} even with dragMode="brush"
    const disabledRef: { current: SpectrumEngineHandle | null } = { current: null };
    const disabledMounted = mountReact(
      createElement(TraceSpectrumViewer, {
        ref: disabledRef,
        data: payload,
        syncBus: bus,
        dragMode: "brush",
        rangeSelection: false,
        platform: harness.platform,
      }),
    );

    expect(disabledRef.current?.rangeSelection).toBeNull();
    expect(bus.rangeListenerCount).toBe(0);
    expect(
      disabledMounted.host.querySelectorAll('[data-trace-kit-overlay="selection"]').length,
    ).toBe(0);
    disabledMounted.unmount();

    // 3. interactive={false} with rangeSelection={true} defaults trigger to "primary"
    const nonInteractiveRef: { current: SpectrumEngineHandle | null } = { current: null };
    const nonInteractiveMounted = mountReact(
      createElement(TraceSpectrumViewer, {
        ref: nonInteractiveRef,
        data: payload,
        interactive: false,
        rangeSelection: true,
        platform: harness.platform,
      }),
    );
    expect(nonInteractiveRef.current?.rangeSelection?.trigger).toBe("primary");
    nonInteractiveMounted.unmount();

    // 4. Explicit trigger override in TraceRangeSelectionOptions wins over dragMode="brush"
    const explicitTriggerRef: { current: SpectrumEngineHandle | null } = { current: null };
    const explicitMounted = mountReact(
      createElement(TraceSpectrumViewer, {
        ref: explicitTriggerRef,
        data: payload,
        dragMode: "brush",
        rangeSelection: { trigger: "alt" },
        platform: harness.platform,
      }),
    );
    expect(explicitTriggerRef.current?.rangeSelection?.trigger).toBe("alt");
    explicitMounted.unmount();

    bus.dispose();
  });

  it("causes 0 React component re-renders and 0 useSyncExternalStore notifications across 50 local brush pointermove + 50 remote syncBus broadcasts", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256, { xStart: 0, xEnd: 100 });
    const bus = createCrosshairSyncBus({ groupId: "zero-rerender-range" });
    let renderCount = 0;
    let capturedHandle: UseSpectrumEngineReturn | null = null;
    const events: Array<{ active: boolean; phase: string; isLocal: boolean; xMin: number; xMax: number }> = [];

    function InstrumentedHost() {
      renderCount += 1;
      const ref = useRef<HTMLDivElement | null>(null);
      capturedHandle = useSpectrumEngine(ref, {
        data: payload,
        domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
        syncBus: bus,
        rangeSelection: true,
        dragMode: "brush",
        syncId: "local-brush",
        platform: harness.platform,
        onRangeChange(event: RangeSelectionEvent) {
          events.push({
            active: event.active,
            phase: event.phase,
            isLocal: event.isLocal,
            xMin: event.xMin,
            xMax: event.xMax,
          });
        },
      });
      return createElement("div", { ref, "data-testid": "brush-host" });
    }

    const mounted = mountReact(createElement(InstrumentedHost));
    act(() => {
      harness.raf.flushAll();
    });

    const hostEl = mounted.host.querySelector('[data-testid="brush-host"]') as HTMLDivElement;
    mockElementBoundingRect(hostEl, { left: 0, top: 0, width: 800, height: 400 });

    const storeSpy = vi.fn();
    const unsubscribe = capturedHandle!.subscribe(storeSpy);
    const baselineRenderCount = renderCount;

    // Local brush: pointerdown + 50 pointermove + pointerup inside plot area
    hostEl.dispatchEvent(createPointerEvent("pointerdown", 100, 180));
    for (let i = 1; i <= 50; i += 1) {
      hostEl.dispatchEvent(createPointerEvent("pointermove", 100 + i * 10, 180));
    }
    hostEl.dispatchEvent(createPointerEvent("pointerup", 600, 180));

    // 50 remote syncBus broadcasts
    for (let i = 0; i < 50; i += 1) {
      bus.publishRange("remote-peer", 10 + i * 0.5, 40 + i * 0.5, undefined, undefined, false, "brushing");
    }

    expect(events.length).toBeGreaterThanOrEqual(101);
    expect(events.some((e) => e.active && e.isLocal && e.phase === "brushing")).toBe(true);
    expect(events.some((e) => e.active && e.isLocal && e.phase === "committed")).toBe(true);
    expect(events.slice(-50).every((e) => e.active && !e.isLocal)).toBe(true);
    expect(storeSpy).toHaveBeenCalledTimes(0);
    expect(renderCount).toBe(baselineRenderCount);

    unsubscribe();
    mounted.unmount();
    bus.dispose();
  });

  it("supports dynamic dragMode, syncBus, rangeSelection options, and inline onRangeChange updates without tearing down SpectrumEngineController", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256, { xStart: 0, xEnd: 100 });
    const busA = createCrosshairSyncBus({ groupId: "rebind-range-a" });
    const busB = createCrosshairSyncBus({ groupId: "rebind-range-b" });
    let latestHandle: UseSpectrumEngineReturn | null = null;

    function DynamicHost(props: {
      dragMode?: UseSpectrumEngineOptions["dragMode"];
      syncBus?: UseSpectrumEngineOptions["syncBus"];
      rangeSelection?: UseSpectrumEngineOptions["rangeSelection"];
      onRangeChange?: UseSpectrumEngineOptions["onRangeChange"];
    }) {
      const ref = useRef<HTMLDivElement | null>(null);
      latestHandle = useSpectrumEngine(ref, {
        data: payload,
        domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
        dragMode: props.dragMode,
        syncBus: props.syncBus,
        rangeSelection: props.rangeSelection,
        onRangeChange: props.onRangeChange,
        platform: harness.platform,
      });
      return createElement("div", { ref, "data-testid": "dynamic-range-host" });
    }

    const cb1 = vi.fn<(e: RangeSelectionEvent) => void>();
    const mounted = mountReact(
      createElement(DynamicHost, {
        dragMode: "pan",
        syncBus: busA,
        rangeSelection: undefined,
        onRangeChange: cb1,
      }),
    );

    const initialController = latestHandle!.controllerRef.current!;
    expect(initialController).not.toBeNull();
    expect(latestHandle!.rangeSelectionRef.current).toBeNull();

    // Lazily attach via dragMode="brush"
    mounted.rerender(
      createElement(DynamicHost, {
        dragMode: "brush",
        syncBus: busA,
        rangeSelection: { mode: "xy", syncMode: "xy" } satisfies TraceRangeSelectionOptions,
        onRangeChange: cb1,
      }),
    );
    expect(latestHandle!.controllerRef.current).toBe(initialController);
    expect(latestHandle!.rangeSelectionRef.current).not.toBeNull();
    expect(latestHandle!.rangeSelectionRef.current!.bus).toBe(busA);
    expect(latestHandle!.rangeSelectionRef.current!.trigger).toBe("primary");
    expect(latestHandle!.rangeSelectionRef.current!.mode).toBe("xy");
    expect(busA.rangeListenerCount).toBe(1);

    // Swap syncBus to busB, switch dragMode back to "pan" (auto-sync trigger -> "alt"), swap callback
    const cb2 = vi.fn<(e: RangeSelectionEvent) => void>();
    mounted.rerender(
      createElement(DynamicHost, {
        dragMode: "pan",
        syncBus: busB,
        rangeSelection: { mode: "x", syncMode: "x" } satisfies TraceRangeSelectionOptions,
        onRangeChange: cb2,
      }),
    );

    expect(latestHandle!.controllerRef.current).toBe(initialController);
    expect(initialController.disposed).toBe(false);
    expect(harness.canvas2dRenderers.length).toBe(1);
    expect(busA.rangeListenerCount).toBe(0);
    expect(busB.rangeListenerCount).toBe(1);
    expect(latestHandle!.rangeSelectionRef.current!.bus).toBe(busB);
    expect(latestHandle!.rangeSelectionRef.current!.trigger).toBe("alt");
    expect(latestHandle!.rangeSelectionRef.current!.mode).toBe("x");

    // Remote broadcast on busB invokes latest cb2, never stale cb1
    busB.publishRange("peer", 20, 60);
    expect(cb2).toHaveBeenCalledTimes(1);
    expect(cb1).toHaveBeenCalledTimes(0);

    // Disable rangeSelection while swapping busB -> busA: zero listener leak on busB
    mounted.rerender(
      createElement(DynamicHost, {
        dragMode: "pan",
        syncBus: busA,
        rangeSelection: false,
        onRangeChange: cb2,
      }),
    );
    expect(latestHandle!.controllerRef.current).toBe(initialController);
    expect(latestHandle!.rangeSelectionRef.current?.enabled).toBe(false);
    expect(latestHandle!.rangeSelectionRef.current?.bus).toBe(busA);
    expect(busB.rangeListenerCount).toBe(0);

    mounted.unmount();
    expect(busA.rangeListenerCount).toBe(0);
    expect(busB.rangeListenerCount).toBe(0);
    busA.dispose();
    busB.dispose();
  });

  it("re-enabling rangeSelection while swapping syncBus A -> B emits zero stale busA events", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256, { xStart: 0, xEnd: 100 });
    const busA = createCrosshairSyncBus({ groupId: "range-swap-reenable-a" });
    const busB = createCrosshairSyncBus({ groupId: "range-swap-reenable-b" });
    let latestHandle: UseSpectrumEngineReturn | null = null;
    const events: Array<{ sourceId: string | null; xMin: number; xMax: number; active: boolean }> = [];

    function SwapHost(props: {
      syncBus: UseSpectrumEngineOptions["syncBus"];
      rangeSelection: UseSpectrumEngineOptions["rangeSelection"];
    }) {
      const ref = useRef<HTMLDivElement | null>(null);
      latestHandle = useSpectrumEngine(ref, {
        data: payload,
        domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
        syncBus: props.syncBus,
        rangeSelection: props.rangeSelection,
        syncId: "local-range-swap",
        platform: harness.platform,
        onRangeChange(event: RangeSelectionEvent) {
          events.push({
            sourceId: event.sourceId,
            xMin: event.xMin,
            xMax: event.xMax,
            active: event.active,
          });
        },
      });
      return createElement("div", { ref, "data-testid": "swap-range-host" });
    }

    const mounted = mountReact(createElement(SwapHost, { syncBus: busA, rangeSelection: true }));
    act(() => {
      harness.raf.flushAll();
    });
    const hostEl = mounted.host.querySelector('[data-testid="swap-range-host"]') as HTMLDivElement;
    mockElementBoundingRect(hostEl, { left: 0, top: 0, width: 800, height: 400 });

    // Disable while bound to busA
    mounted.rerender(createElement(SwapHost, { syncBus: busA, rangeSelection: false }));
    expect(latestHandle!.rangeSelectionRef.current?.enabled).toBe(false);

    // Publish distinct active ranges on both buses while disabled
    busA.publishRange("peer-a", 10, 30);
    busB.publishRange("peer-b", 60, 90);
    events.length = 0;

    // Re-enable and swap busA -> busB concurrently
    mounted.rerender(createElement(SwapHost, { syncBus: busB, rangeSelection: true }));

    expect(latestHandle!.rangeSelectionRef.current?.enabled).toBe(true);
    expect(latestHandle!.rangeSelectionRef.current?.bus).toBe(busB);
    expect(busA.rangeListenerCount).toBe(0);
    expect(busB.rangeListenerCount).toBe(1);
    expect(events.some((e) => e.sourceId === "peer-a")).toBe(false);
    const band = hostEl.querySelector<HTMLDivElement>('[data-trace-kit-selection="band"]');
    expect(band?.style.display).not.toBe("none");

    // Subsequent broadcasts on busA are ignored; busB updates flow cleanly
    busA.publishRange("peer-a", 12, 32);
    busB.publishRange("peer-b", 65, 95);
    expect(latestHandle!.rangeSelectionRef.current?.active).toBe(true);
    expect(events.some((e) => e.sourceId === "peer-a")).toBe(false);
    expect(events.some((e) => e.sourceId === "peer-b" && e.xMin === 65 && e.xMax === 95 && e.active)).toBe(true);

    mounted.unmount();
    busA.dispose();
    busB.dispose();
  });

  it("normalizes rangeSelection options on transitions to true / undefined / {} and skips setOptions on unrelated syncBus swaps", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256, { xStart: 0, xEnd: 100 });
    const busA = createCrosshairSyncBus({ groupId: "range-reset-opts-a" });
    const busB = createCrosshairSyncBus({ groupId: "range-reset-opts-b" });
    let latestHandle: UseSpectrumEngineReturn | null = null;

    function OptionsHost(props: {
      syncBus: UseSpectrumEngineOptions["syncBus"];
      dragMode?: UseSpectrumEngineOptions["dragMode"];
      rangeSelection?: UseSpectrumEngineOptions["rangeSelection"];
    }) {
      const ref = useRef<HTMLDivElement | null>(null);
      latestHandle = useSpectrumEngine(ref, {
        data: payload,
        domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
        syncBus: props.syncBus,
        dragMode: props.dragMode,
        rangeSelection: props.rangeSelection,
        syncId: "range-opts-host",
        platform: harness.platform,
      });
      return createElement("div", { ref, "data-testid": "range-opts-host" });
    }

    const customOptions: TraceRangeSelectionOptions = {
      mode: "xy",
      syncMode: "xy",
      liveSync: false,
      minBrushSizeCss: 12,
      clearOnEscape: false,
      clearOnClick: false,
    };

    const mounted = mountReact(
      createElement(OptionsHost, {
        syncBus: busA,
        dragMode: "brush",
        rangeSelection: customOptions,
      }),
    );
    act(() => {
      harness.raf.flushAll();
    });

    const rs = latestHandle!.rangeSelectionRef.current!;
    expect(rs).not.toBeNull();
    expect(rs.mode).toBe("xy");
    expect(rs.syncMode).toBe("xy");
    expect(rs.trigger).toBe("primary");

    const setOptionsSpy = vi.spyOn(rs, "setOptions");

    // Unrelated syncBus swap with identical rangeSelection reference must not call setOptions
    mounted.rerender(
      createElement(OptionsHost, {
        syncBus: busB,
        dragMode: "brush",
        rangeSelection: customOptions,
      }),
    );
    expect(rs.bus).toBe(busB);
    expect(setOptionsSpy).toHaveBeenCalledTimes(0);

    // Transition customOptions -> true resets options back to defaults
    mounted.rerender(
      createElement(OptionsHost, {
        syncBus: busB,
        dragMode: "brush",
        rangeSelection: true,
      }),
    );
    expect(setOptionsSpy).toHaveBeenCalledTimes(1);
    expect(rs.mode).toBe("x");
    expect(rs.syncMode).toBe("x");
    expect(rs.trigger).toBe("primary");

    // Transition true -> customOptions -> undefined (still enabled via dragMode="brush")
    mounted.rerender(
      createElement(OptionsHost, {
        syncBus: busB,
        dragMode: "brush",
        rangeSelection: customOptions,
      }),
    );
    expect(rs.mode).toBe("xy");

    setOptionsSpy.mockClear();
    mounted.rerender(
      createElement(OptionsHost, {
        syncBus: busB,
        dragMode: "brush",
        rangeSelection: undefined,
      }),
    );
    expect(setOptionsSpy).toHaveBeenCalledTimes(1);
    expect(rs.mode).toBe("x");
    expect(rs.syncMode).toBe("x");

    setOptionsSpy.mockRestore();
    mounted.unmount();
    busA.dispose();
    busB.dispose();
  });

  it("handles React.StrictMode double-mount cleanly and enforces strict 4-stage rangeSelection -> crosshair -> interaction -> controller teardown order", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256, { xStart: 0, xEnd: 100 });
    const busA = createCrosshairSyncBus({ groupId: "strict-range-a" });
    const busB = createCrosshairSyncBus({ groupId: "strict-range-b" });
    const viewerRef: { current: SpectrumEngineHandle | null } = { current: null };

    const mounted = mountReact(
      createElement(
        StrictMode,
        null,
        createElement(TraceSpectrumViewer, {
          ref: viewerRef,
          data: payload,
          syncBus: busA,
          rangeSelection: true,
          dragMode: "pan",
          platform: harness.platform,
        }),
      ),
    );

    act(() => {
      harness.raf.flushAll();
    });

    const surfaceEl = mounted.host.querySelector("[data-trace-kit-surface]") as HTMLDivElement;
    expect(busA.rangeListenerCount).toBe(1);
    expect(surfaceEl.querySelectorAll('[data-trace-kit-overlay="selection"]').length).toBe(1);
    expect(viewerRef.current!.rangeSelection?.trigger).toBe("alt");

    const ctrlBeforeSwap = viewerRef.current!.controller!;
    mounted.rerender(
      createElement(
        StrictMode,
        null,
        createElement(TraceSpectrumViewer, {
          ref: viewerRef,
          data: payload,
          syncBus: busB,
          rangeSelection: true,
          dragMode: "brush",
          platform: harness.platform,
        }),
      ),
    );

    expect(viewerRef.current!.controller).toBe(ctrlBeforeSwap);
    expect(busA.rangeListenerCount).toBe(0);
    expect(busB.rangeListenerCount).toBe(1);
    expect(viewerRef.current!.rangeSelection?.trigger).toBe("primary");
    expect(surfaceEl.querySelectorAll('[data-trace-kit-overlay="selection"]').length).toBe(1);

    const order: string[] = [];
    const rs = viewerRef.current!.rangeSelection!;
    const xh = viewerRef.current!.crosshair!;
    const inter = viewerRef.current!.interaction!;
    const ctrl = viewerRef.current!.controller!;
    const origRsDispose = rs.dispose.bind(rs);
    const origXhDispose = xh.dispose.bind(xh);
    const origInterDispose = inter.dispose.bind(inter);
    const origCtrlDispose = ctrl.dispose.bind(ctrl);

    vi.spyOn(rs, "dispose").mockImplementation(() => {
      order.push("rangeSelection:dispose");
      origRsDispose();
    });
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

    expect(order).toEqual([
      "rangeSelection:dispose",
      "crosshair:dispose",
      "interaction:dispose",
      "controller:dispose",
    ]);
    expect(busB.rangeListenerCount).toBe(0);
    expect(surfaceEl.querySelectorAll('[data-trace-kit-overlay="selection"]').length).toBe(0);

    busA.dispose();
    busB.dispose();
  });

  it("syncs two TraceSpectrumViewer instances via translate3d with 0 outer re-renders, preserves overlay identity across Canvas2D <-> WebGL2 swaps, and supports Escape on viewerRef", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256, { xStart: 0, xEnd: 100 });
    const bus = createCrosshairSyncBus({ groupId: "two-range-viewers" });
    const ref1: { current: SpectrumEngineHandle | null } = { current: null };
    const ref2: { current: SpectrumEngineHandle | null } = { current: null };
    const onRange1 = vi.fn<(e: RangeSelectionEvent) => void>();
    const onRange2 = vi.fn<(e: RangeSelectionEvent) => void>();
    let parentRenders = 0;

    function TwoViewers(props: { mode1?: "canvas2d" | "webgl2" }) {
      parentRenders += 1;
      return createElement(
        "div",
        null,
        createElement(
          TraceSpectrumViewer,
          {
            ref: ref1,
            id: "rv1",
            data: payload,
            mode: props.mode1 ?? "canvas2d",
            domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
            syncBus: bus,
            rangeSelection: true,
            dragMode: "brush",
            syncId: "rv1",
            onRangeChange: onRange1,
            renderOverlay: (snap) => createElement("span", { "data-testid": "slot-1" }, snap.activeKind),
            platform: harness.platform,
          },
          createElement("div", { "data-testid": "child-1" }, "Child 1"),
        ),
        createElement(TraceSpectrumViewer, {
          ref: ref2,
          id: "rv2",
          data: payload,
          domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
          syncBus: bus,
          rangeSelection: true,
          dragMode: "brush",
          syncId: "rv2",
          onRangeChange: onRange2,
          platform: harness.platform,
        }),
      );
    }

    const mounted = mountReact(createElement(TwoViewers, { mode1: "canvas2d" }));
    act(() => {
      harness.raf.flushAll();
    });

    const viewers = mounted.host.querySelectorAll("[data-trace-kit-viewer]");
    const surfaces = mounted.host.querySelectorAll("[data-trace-kit-surface]");
    expect(surfaces.length).toBe(2);
    const viewer1 = viewers[0] as HTMLDivElement;
    const surface1 = surfaces[0] as HTMLDivElement;
    const surface2 = surfaces[1] as HTMLDivElement;
    mockElementBoundingRect(surface1, { left: 0, top: 0, width: 800, height: 400 });
    mockElementBoundingRect(surface2, { left: 0, top: 420, width: 800, height: 400 });

    const selectionOverlay1BeforeSwap = surface1.querySelector('[data-trace-kit-overlay="selection"]') as HTMLDivElement;
    const crosshairOverlay1BeforeSwap = surface1.querySelector('[data-trace-kit-overlay="crosshair"]') as HTMLDivElement;
    expect(selectionOverlay1BeforeSwap).not.toBeNull();
    expect(crosshairOverlay1BeforeSwap).not.toBeNull();
    expect(Number(selectionOverlay1BeforeSwap.style.zIndex)).toBe(15);
    expect(Number(crosshairOverlay1BeforeSwap.style.zIndex)).toBe(20);

    const baselineRenders = parentRenders;
    const baselineCanvasRenders1 = harness.canvas2dRenderers[0]!.renderCount;
    const baselineCanvasRenders2 = harness.canvas2dRenderers[1]!.renderCount;

    // Drag 50-move brush on Viewer 1 and commit on pointerup
    surface1.dispatchEvent(createPointerEvent("pointerdown", 120, 180));
    for (let i = 1; i <= 50; i += 1) {
      surface1.dispatchEvent(createPointerEvent("pointermove", 120 + i * 8, 180));
    }
    surface1.dispatchEvent(createPointerEvent("pointerup", 520, 180));

    const band2 = surface2.querySelector<HTMLDivElement>('[data-trace-kit-selection="band"]');
    expect(band2).not.toBeNull();
    expect(band2!.style.transform).toContain("translate3d(");
    expect(band2!.getAttribute("data-trace-kit-selection-phase")).toBe("committed");
    expect(band2!.style.display).not.toBe("none");
    expect(onRange1).toHaveBeenCalled();
    expect(onRange2).toHaveBeenCalled();
    expect(parentRenders).toBe(baselineRenders);
    expect(harness.canvas2dRenderers[0]!.renderCount).toBe(baselineCanvasRenders1);
    expect(harness.canvas2dRenderers[1]!.renderCount).toBe(baselineCanvasRenders2);

    // Swap Canvas2D -> WebGL2 on Viewer 1: exact overlay DOM identities and siblings survive
    mounted.rerender(createElement(TwoViewers, { mode1: "webgl2" }));
    act(() => {
      harness.raf.flushAll();
    });
    expect(surface1.getAttribute("aria-hidden")).toBe("true");
    expect(surface1.querySelector('[data-trace-kit-overlay="selection"]')).toBe(selectionOverlay1BeforeSwap);
    expect(surface1.querySelector('[data-trace-kit-overlay="crosshair"]')).toBe(crosshairOverlay1BeforeSwap);
    expect(viewer1.querySelector("[data-trace-kit-slot-overlay]")).not.toBeNull();
    expect(viewer1.querySelector("[data-trace-kit-a11y-live]")).not.toBeNull();
    expect(viewer1.querySelector("[data-trace-kit-a11y-table]")).not.toBeNull();
    expect(viewer1.querySelector('[data-testid="child-1"]')).not.toBeNull();

    // Focus-scoped Escape on [data-trace-kit-viewer] clears committed selection on both viewers
    viewer1.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(bus.getRangeState().active).toBe(false);
    expect(ref1.current!.rangeSelection?.state).toBe("idle");
    expect(ref2.current!.rangeSelection?.state).toBe("idle");

    // Post-dispose nullness
    act(() => {
      ref1.current!.dispose();
    });
    expect(ref1.current!.rangeSelection).toBeNull();

    mounted.unmount();
    bus.dispose();
  });

  it("routes Escape dismissal via interactionOptions.keyboardTarget (custom EventTarget and null opt-out) on TraceSpectrumViewer", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256, { xStart: 0, xEnd: 100 });
    const customTarget = document.createElement("div");
    document.body.appendChild(customTarget);

    const customRef: { current: SpectrumEngineHandle | null } = { current: null };
    const customMounted = mountReact(
      createElement(TraceSpectrumViewer, {
        ref: customRef,
        data: payload,
        domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
        rangeSelection: true,
        dragMode: "brush",
        interactionOptions: { keyboardTarget: customTarget },
        platform: harness.platform,
      }),
    );
    act(() => {
      harness.raf.flushAll();
    });

    const customViewer = customMounted.host.querySelector("[data-trace-kit-viewer]") as HTMLDivElement;
    const customSurface = customMounted.host.querySelector("[data-trace-kit-surface]") as HTMLDivElement;
    mockElementBoundingRect(customSurface, { left: 0, top: 0, width: 800, height: 400 });

    // Commit a range selection via brush drag
    customSurface.dispatchEvent(createPointerEvent("pointerdown", 100, 180));
    customSurface.dispatchEvent(createPointerEvent("pointermove", 400, 180));
    customSurface.dispatchEvent(createPointerEvent("pointerup", 400, 180));
    expect(customRef.current!.rangeSelection?.active).toBe(true);
    expect(customRef.current!.rangeSelection?.state).toBe("selected");

    // Escape on viewer wrapper must NOT dismiss when keyboardTarget is overridden to customTarget
    customViewer.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(customRef.current!.rangeSelection?.active).toBe(true);
    expect(customRef.current!.rangeSelection?.state).toBe("selected");

    // Escape on customTarget MUST dismiss the committed selection
    customTarget.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(customRef.current!.rangeSelection?.active).toBe(false);
    expect(customRef.current!.rangeSelection?.state).toBe("idle");

    customMounted.unmount();
    customTarget.remove();

    // keyboardTarget: null must attach no Escape listener on viewer or surface
    const nullRef: { current: SpectrumEngineHandle | null } = { current: null };
    const nullMounted = mountReact(
      createElement(TraceSpectrumViewer, {
        ref: nullRef,
        data: payload,
        domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
        rangeSelection: true,
        dragMode: "brush",
        interactionOptions: { keyboardTarget: null },
        platform: harness.platform,
      }),
    );
    act(() => {
      harness.raf.flushAll();
    });

    const nullViewer = nullMounted.host.querySelector("[data-trace-kit-viewer]") as HTMLDivElement;
    const nullSurface = nullMounted.host.querySelector("[data-trace-kit-surface]") as HTMLDivElement;
    mockElementBoundingRect(nullSurface, { left: 0, top: 0, width: 800, height: 400 });

    nullSurface.dispatchEvent(createPointerEvent("pointerdown", 100, 180));
    nullSurface.dispatchEvent(createPointerEvent("pointermove", 400, 180));
    nullSurface.dispatchEvent(createPointerEvent("pointerup", 400, 180));
    expect(nullRef.current!.rangeSelection?.active).toBe(true);
    expect(nullRef.current!.rangeSelection?.state).toBe("selected");

    nullViewer.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    nullSurface.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(nullRef.current!.rangeSelection?.active).toBe(true);
    expect(nullRef.current!.rangeSelection?.state).toBe("selected");

    nullMounted.unmount();
  });

  it("hydrates SSR-rendered TraceSpectrumViewer with syncBus, rangeSelection={true}, and dragMode='brush' with 0 mismatch warnings", () => {
    enableReactActEnvironment();
    const harness = createMockPlatform();
    const payload = createTestPayload(64, { xOrigin: 1550, xStart: 0, xEnd: 10 });
    const bus = createCrosshairSyncBus({ groupId: "ssr-hydrate-range" });

    const element = createElement(TraceSpectrumViewer, {
      id: "hydrate-range",
      data: payload,
      domain: { xMin: 1550, xMax: 1560, yMin: -80, yMax: 0 },
      syncBus: bus,
      rangeSelection: true,
      dragMode: "brush",
      syncId: "r1",
      platform: harness.platform,
    });

    const ssrHtml = renderToString(element);
    expect(ssrHtml).not.toContain('data-trace-kit-overlay="selection"');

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
      expect(host.querySelectorAll('[data-trace-kit-overlay="selection"]').length).toBe(1);
      expect(bus.rangeListenerCount).toBe(1);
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
});
