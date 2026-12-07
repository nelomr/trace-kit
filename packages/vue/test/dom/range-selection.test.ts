/** @vitest-environment happy-dom */
import { createCrosshairSyncBus } from "@nmdevs/trace-kit-core";
import type {
  BrushStateChangeEvent,
  InteractionDragMode,
  RangeSelectionEvent,
} from "@nmdevs/trace-kit-renderers/controller";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createApp,
  defineComponent,
  h,
  isProxy,
  isReactive,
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
  TraceRangeSelectionOptions,
  TraceSpectrumViewerSlotProps,
  UseSpectrumEngineReturn,
} from "../../src/types.js";
import { useSpectrumEngine } from "../../src/use-spectrum-engine.js";
import {
  createMockPlatform,
  createMountedHost,
  createTestPayload,
  mockElementBoundingRect,
} from "./test-helpers.js";

afterEach(() => {
  document.body.innerHTML = "";
});

function createBrushPointerEvent(
  type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel",
  clientX: number,
  clientY: number,
  init?: { altKey?: boolean; shiftKey?: boolean; button?: number; pointerId?: number },
): PointerEvent {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    button: init?.button ?? 0,
    pointerId: init?.pointerId ?? 1,
    pointerType: "mouse",
    altKey: init?.altKey ?? false,
    shiftKey: init?.shiftKey ?? false,
  });
  if (typeof event.clientX !== "number") {
    Object.defineProperties(event, {
      clientX: { value: clientX, configurable: true },
      clientY: { value: clientY, configurable: true },
    });
  }
  return event;
}

describe("vue range selection integration (happy-dom)", () => {
  it("keeps rangeSelection strictly opt-in: syncBus alone creates 0 RangeSelectionController and 0 overlay DOM", () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128));
    const bus = createCrosshairSyncBus({ groupId: "vue-range-opt-in" });
    let readyEvent: SpectrumEngineReadyEvent | null = null;
    let captured: UseSpectrumEngineReturn | null = null;

    const Host = defineComponent({
      setup() {
        const containerRef = shallowRef<HTMLDivElement | null>(null);
        captured = useSpectrumEngine(containerRef, {
          data: payload,
          mode: "canvas2d",
          dragMode: "pan",
          syncBus: bus,
          syncId: "chart-opt-in",
          platform: harness.platform,
          onReady(event) {
            readyEvent = event;
          },
        });
        return () => h("div", { ref: containerRef, style: { width: "800px", height: "400px" } });
      },
    });

    const app = createApp(Host);
    app.mount(mountTarget);
    harness.raf.flush();

    expect(captured).not.toBeNull();
    expect(captured!.isReady.value).toBe(true);
    expect(captured!.crosshair.value).not.toBeNull();
    expect(captured!.rangeSelection.value).toBeNull();
    expect(readyEvent).not.toBeNull();
    expect(readyEvent!.rangeSelection).toBeNull();
    expect(bus.rangeListenerCount).toBe(0);
    expect(mountTarget.querySelector('[data-trace-kit-overlay="selection"]')).toBeNull();

    app.unmount();
    bus.dispose();
  });

  it("auto-enables markRaw RangeSelectionController with primary trigger when dragMode is 'brush' and honors rangeSelection: false override", () => {
    const harnessA = createMockPlatform();
    const mountA = createMountedHost();
    const payload = markRaw(createTestPayload(128));
    const bus = createCrosshairSyncBus({ groupId: "vue-brush-auto" });
    let readyA: SpectrumEngineReadyEvent | null = null;
    let handleA: UseSpectrumEngineReturn | null = null;

    const HostA = defineComponent({
      setup() {
        const containerRef = shallowRef<HTMLDivElement | null>(null);
        handleA = useSpectrumEngine(containerRef, {
          data: payload,
          mode: "canvas2d",
          dragMode: "brush",
          syncBus: bus,
          syncId: "chart-brush",
          platform: harnessA.platform,
          onReady(event) {
            readyA = event;
          },
        });
        return () => h("div", { ref: containerRef, style: { width: "800px", height: "400px" } });
      },
    });

    const appA = createApp(HostA);
    appA.mount(mountA);
    harnessA.raf.flush();

    expect(handleA!.rangeSelection.value).not.toBeNull();
    expect(isProxy(handleA!.rangeSelection.value)).toBe(false);
    expect(isReactive(handleA!.rangeSelection.value)).toBe(false);
    expect(handleA!.rangeSelection.value!.bus).toBe(bus);
    expect(handleA!.rangeSelection.value!.sourceId).toBe("chart-brush");
    expect(handleA!.rangeSelection.value!.trigger).toBe("primary");
    expect(readyA!.rangeSelection).toBe(handleA!.rangeSelection.value);
    expect(mountA.querySelector('[data-trace-kit-overlay="selection"]')).not.toBeNull();
    expect(bus.rangeListenerCount).toBe(1);

    // Explicit rangeSelection: false disables even when dragMode === "brush" and syncBus is provided
    const harnessB = createMockPlatform();
    const mountB = createMountedHost();
    let readyB: SpectrumEngineReadyEvent | null = null;
    let handleB: UseSpectrumEngineReturn | null = null;

    const HostB = defineComponent({
      setup() {
        const containerRef = shallowRef<HTMLDivElement | null>(null);
        handleB = useSpectrumEngine(containerRef, {
          data: payload,
          mode: "canvas2d",
          dragMode: "brush",
          syncBus: bus,
          rangeSelection: false,
          platform: harnessB.platform,
          onReady(event) {
            readyB = event;
          },
        });
        return () => h("div", { ref: containerRef, style: { width: "800px", height: "400px" } });
      },
    });

    const appB = createApp(HostB);
    appB.mount(mountB);
    harnessB.raf.flush();

    expect(handleB!.rangeSelection.value).toBeNull();
    expect(readyB!.rangeSelection).toBeNull();
    expect(mountB.querySelector('[data-trace-kit-overlay="selection"]')).toBeNull();
    expect(bus.rangeListenerCount).toBe(1);

    appA.unmount();
    appB.unmount();
    expect(bus.rangeListenerCount).toBe(0);
    bus.dispose();
  });

  it("coordinates trigger automatically from dragMode and interactive unless explicitly overridden", async () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128));
    const interactiveRef = shallowRef(false);
    const dragModeRef = shallowRef<InteractionDragMode>("pan");
    const rangeOptRef = shallowRef<boolean | TraceRangeSelectionOptions | undefined>(true);
    let handle: UseSpectrumEngineReturn | null = null;

    const Host = defineComponent({
      setup() {
        const containerRef = shallowRef<HTMLDivElement | null>(null);
        handle = useSpectrumEngine(containerRef, {
          data: payload,
          mode: "canvas2d",
          interactive: interactiveRef,
          dragMode: dragModeRef,
          rangeSelection: rangeOptRef,
          platform: harness.platform,
        });
        return () => h("div", { ref: containerRef, style: { width: "800px", height: "400px" } });
      },
    });

    const app = createApp(Host);
    app.mount(mountTarget);
    harness.raf.flush();

    const initialController = handle!.controller.value;
    // interactive: false + dragMode: "pan" -> trigger "primary"
    expect(handle!.rangeSelection.value?.trigger).toBe("primary");

    // interactive: true + dragMode: "pan" -> trigger "alt"
    interactiveRef.value = true;
    await nextTick();
    expect(handle!.controller.value).toBe(initialController);
    expect(handle!.rangeSelection.value?.trigger).toBe("alt");

    // explicit trigger override wins over dragMode: "brush"
    rangeOptRef.value = { trigger: "alt" };
    dragModeRef.value = "brush";
    await nextTick();
    expect(handle!.controller.value).toBe(initialController);
    expect(handle!.rangeSelection.value?.trigger).toBe("alt");

    app.unmount();
  });

  it("lazily attaches on dragMode 'brush', rebinds syncBus/rangeSelection/syncId without tearing down SpectrumEngineController", async () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128));
    const busA = createCrosshairSyncBus({ groupId: "range-bus-a" });
    const busB = createCrosshairSyncBus({ groupId: "range-bus-b" });

    const dragModeRef = shallowRef<InteractionDragMode>("pan");
    const syncBusRef = shallowRef<ReturnType<typeof createCrosshairSyncBus> | null>(busA);
    const rangeOptRef = shallowRef<boolean | TraceRangeSelectionOptions | undefined>(undefined);
    const syncIdRef = shallowRef<string | undefined>("rs-1");
    let handle: UseSpectrumEngineReturn | null = null;

    const Host = defineComponent({
      setup() {
        const containerRef = shallowRef<HTMLDivElement | null>(null);
        handle = useSpectrumEngine(containerRef, {
          data: payload,
          mode: "canvas2d",
          dragMode: dragModeRef,
          syncBus: syncBusRef,
          rangeSelection: rangeOptRef,
          syncId: syncIdRef,
          platform: harness.platform,
        });
        return () => h("div", { ref: containerRef, style: { width: "800px", height: "400px" } });
      },
    });

    const app = createApp(Host);
    app.mount(mountTarget);
    harness.raf.flush();

    const initialController = handle!.controller.value;
    const initialInteraction = handle!.interaction.value;
    expect(initialController).not.toBeNull();
    expect(handle!.rangeSelection.value).toBeNull();
    expect(busA.rangeListenerCount).toBe(0);

    // 1. Switch dragMode "pan" -> "brush": lazily attaches RangeSelectionController with primary trigger
    dragModeRef.value = "brush";
    await nextTick();
    expect(handle!.controller.value).toBe(initialController);
    expect(handle!.interaction.value).toBe(initialInteraction);
    expect(handle!.interaction.value?.dragMode).toBe("brush");
    expect(handle!.rangeSelection.value).not.toBeNull();
    expect(handle!.rangeSelection.value?.trigger).toBe("primary");
    expect(handle!.rangeSelection.value?.bus).toBe(busA);
    expect(handle!.rangeSelection.value?.sourceId).toBe("rs-1");
    expect(busA.rangeListenerCount).toBe(1);

    // 2. Keep rangeSelection active via rangeSelection: true and switch dragMode back to "pan"
    rangeOptRef.value = true;
    dragModeRef.value = "pan";
    await nextTick();
    expect(handle!.controller.value).toBe(initialController);
    expect(handle!.interaction.value?.dragMode).toBe("pan");
    expect(handle!.rangeSelection.value?.trigger).toBe("alt");
    expect(handle!.rangeSelection.value?.enabled).toBe(true);

    // 3. Swap syncBus A -> B without controller teardown
    syncBusRef.value = busB;
    await nextTick();
    expect(handle!.controller.value).toBe(initialController);
    expect(handle!.rangeSelection.value?.bus).toBe(busB);
    expect(busA.rangeListenerCount).toBe(0);
    expect(busB.rangeListenerCount).toBe(1);

    // 4. Update rangeSelection options object and reset back to true / {}
    const stateSpy = vi.fn<(ev: BrushStateChangeEvent) => void>();
    const setOptionsSpy = vi.spyOn(handle!.rangeSelection.value!, "setOptions");
    rangeOptRef.value = {
      mode: "xy",
      syncMode: "xy",
      liveSync: false,
      minBrushSizeCss: 12,
      clearOnEscape: false,
      clearOnClick: false,
      onStateChange: stateSpy,
    };
    await nextTick();
    expect(handle!.rangeSelection.value?.mode).toBe("xy");
    expect(handle!.rangeSelection.value?.syncMode).toBe("xy");

    rangeOptRef.value = true;
    await nextTick();
    expect(handle!.rangeSelection.value?.mode).toBe("x");
    expect(handle!.rangeSelection.value?.syncMode).toBe("x");
    expect(setOptionsSpy).toHaveBeenLastCalledWith({
      mode: "x",
      syncMode: "x",
      trigger: "alt",
      liveSync: true,
      minBrushSizeCss: 4,
      clearOnEscape: true,
      clearOnClick: true,
      onStateChange: undefined,
    });

    // 5. Disable via rangeSelection: false and concurrently detach busB -> null (zero listener leak)
    rangeOptRef.value = false;
    syncBusRef.value = null;
    await nextTick();
    expect(handle!.controller.value).toBe(initialController);
    expect(handle!.rangeSelection.value?.enabled).toBe(false);
    expect(handle!.rangeSelection.value?.bus).toBeNull();
    expect(busB.rangeListenerCount).toBe(0);

    // 6. Re-enable with busB and update syncId: re-instantiates only RangeSelectionController
    syncBusRef.value = busB;
    rangeOptRef.value = true;
    await nextTick();
    const prevRange = handle!.rangeSelection.value;
    syncIdRef.value = "rs-2";
    await nextTick();
    expect(handle!.controller.value).toBe(initialController);
    expect(handle!.interaction.value).toBe(initialInteraction);
    expect(handle!.rangeSelection.value).not.toBe(prevRange);
    expect(prevRange!.disposed).toBe(true);
    expect(handle!.rangeSelection.value?.sourceId).toBe("rs-2");
    expect(handle!.rangeSelection.value?.bus).toBe(busB);

    app.unmount();
    busA.dispose();
    busB.dispose();
  });

  it("emits zero stale busA events when re-enabling concurrently with a busA -> busB swap", async () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128));
    const busA = createCrosshairSyncBus({ groupId: "range-stale-a" });
    const busB = createCrosshairSyncBus({ groupId: "range-fresh-b" });

    const syncBusRef = shallowRef<ReturnType<typeof createCrosshairSyncBus> | null>(busA);
    const rangeRef = shallowRef<boolean | TraceRangeSelectionOptions | undefined>(true);
    const seenSources: Array<string | null> = [];
    let handle: UseSpectrumEngineReturn | null = null;
    let containerEl: HTMLDivElement | null = null;

    const Host = defineComponent({
      setup() {
        const containerRef = shallowRef<HTMLDivElement | null>(null);
        handle = useSpectrumEngine(containerRef, {
          data: payload,
          domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
          mode: "canvas2d",
          initialWidth: 800,
          initialHeight: 400,
          initialDpr: 1,
          autoResize: false,
          platform: harness.platform,
          syncBus: syncBusRef,
          rangeSelection: rangeRef,
          syncId: "swap-range-chart",
          onRangeChange(event) {
            if (event.active) {
              seenSources.push(event.sourceId);
            }
          },
        });
        return () =>
          h("div", {
            ref: (el) => {
              containerEl = el instanceof HTMLDivElement ? el : null;
              containerRef.value = containerEl;
            },
            style: { width: "800px", height: "400px" },
          });
      },
    });

    const app = createApp(Host);
    app.mount(mountTarget);
    harness.raf.flush();
    mockElementBoundingRect(containerEl!, { left: 0, top: 0, width: 800, height: 400 });

    busA.publishRange("peer-a", 10, 30, undefined, undefined, false, "committed");
    busB.publishRange("peer-b", 60, 80, undefined, undefined, false, "committed");

    rangeRef.value = false;
    await nextTick();
    expect(handle!.rangeSelection.value!.enabled).toBe(false);

    seenSources.length = 0;

    // Concurrently swap busA -> busB and re-enable rangeSelection in the same tick
    syncBusRef.value = busB;
    rangeRef.value = true;
    await nextTick();

    expect(seenSources).not.toContain("peer-a");
    expect(handle!.rangeSelection.value!.bus).toBe(busB);
    expect(handle!.rangeSelection.value!.enabled).toBe(true);
    expect(busA.rangeListenerCount).toBe(0);
    expect(busB.rangeListenerCount).toBe(1);

    app.unmount();
    busA.dispose();
    busB.dispose();
  });

  it("produces strictly 0 Vue component re-renders across 50 local brush pointermove and 50 remote bus broadcasts, and enforces 4-stage teardown", () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128));
    const bus = createCrosshairSyncBus({ groupId: "vue-range-zero-rerender" });
    const receivedPhases: string[] = [];
    let renderCount = 0;
    let containerEl: HTMLDivElement | null = null;
    let handle: UseSpectrumEngineReturn | null = null;

    const Host = defineComponent({
      setup() {
        const containerRef = shallowRef<HTMLDivElement | null>(null);
        handle = useSpectrumEngine(containerRef, {
          data: payload,
          domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
          mode: "canvas2d",
          dragMode: "brush",
          initialWidth: 800,
          initialHeight: 400,
          initialDpr: 1,
          autoResize: false,
          platform: harness.platform,
          syncBus: bus,
          rangeSelection: true,
          syncId: "local-brush-vue",
          onRangeChange(event) {
            receivedPhases.push(event.phase);
          },
        });
        return () => {
          renderCount += 1;
          return h("div", {
            ref: (el) => {
              containerEl = el instanceof HTMLDivElement ? el : null;
              containerRef.value = containerEl;
            },
            style: { width: "800px", height: "400px" },
          });
        };
      },
    });

    const app = createApp(Host);
    app.mount(mountTarget);
    harness.raf.flush();

    expect(containerEl).not.toBeNull();
    mockElementBoundingRect(containerEl!, { left: 0, top: 0, width: 800, height: 400 });

    const rendersAfterMount = renderCount;
    receivedPhases.length = 0;

    // 50 local brush pointermove events + pointerup commit
    containerEl!.dispatchEvent(createBrushPointerEvent("pointerdown", 120, 180));
    for (let i = 1; i <= 50; i += 1) {
      containerEl!.dispatchEvent(createBrushPointerEvent("pointermove", 120 + i * 8, 180));
    }
    containerEl!.dispatchEvent(createBrushPointerEvent("pointerup", 520, 180));

    expect(receivedPhases).toContain("brushing");
    expect(receivedPhases).toContain("committed");

    const countAfterLocal = receivedPhases.length;

    // 50 remote bus range broadcasts
    for (let i = 0; i < 50; i += 1) {
      bus.publishRange("peer-chart", 10 + i * 0.5, 40 + i * 0.5, undefined, undefined, false, "brushing");
    }

    expect(receivedPhases.length).toBe(countAfterLocal + 50);
    expect(renderCount).toBe(rendersAfterMount);

    // Re-commit local range so we can verify owned bus range is cleared before controller.dispose()
    handle!.rangeSelection.value!.setRange(20, 60);
    expect(bus.getRangeState().active).toBe(true);

    // Strict 4-stage teardown order: rangeSelection -> crosshair -> interaction -> controller
    const controller = handle!.controller.value!;
    const interaction = handle!.interaction.value!;
    const crosshair = handle!.crosshair.value!;
    const rangeSelection = handle!.rangeSelection.value!;

    const order: string[] = [];
    let rangeActiveAtControllerDispose = true;

    const origRangeDispose = rangeSelection.dispose.bind(rangeSelection);
    vi.spyOn(rangeSelection, "dispose").mockImplementation(() => {
      order.push("rangeSelection:dispose");
      origRangeDispose();
    });

    const origCrosshairDispose = crosshair.dispose.bind(crosshair);
    vi.spyOn(crosshair, "dispose").mockImplementation(() => {
      order.push("crosshair:dispose");
      origCrosshairDispose();
    });

    const origInteractionDispose = interaction.dispose.bind(interaction);
    vi.spyOn(interaction, "dispose").mockImplementation(() => {
      order.push("interaction:dispose");
      origInteractionDispose();
    });

    const origControllerDispose = controller.dispose.bind(controller);
    vi.spyOn(controller, "dispose").mockImplementation(() => {
      rangeActiveAtControllerDispose = bus.getRangeState().active;
      order.push("controller:dispose");
      origControllerDispose();
    });

    handle!.dispose();

    expect(order).toEqual([
      "rangeSelection:dispose",
      "crosshair:dispose",
      "interaction:dispose",
      "controller:dispose",
    ]);
    expect(rangeActiveAtControllerDispose).toBe(false);
    expect(handle!.rangeSelection.value).toBeNull();
    expect(handle!.crosshair.value).toBeNull();
    expect(handle!.interaction.value).toBeNull();
    expect(handle!.controller.value).toBeNull();
    expect(bus.rangeListenerCount).toBe(0);
    expect(bus.listenerCount).toBe(0);

    app.unmount();
    bus.dispose();
  });

  it("syncs two <TraceSpectrumViewer> instances via @rangeChange with zero outer re-renders, sibling DOM isolation, and viewer Escape", async () => {
    const harness1 = createMockPlatform();
    const harness2 = createMockPlatform();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128));
    const bus = createCrosshairSyncBus({ groupId: "two-range-viewers" });

    const viewer1Ref = shallowRef<ShallowUnwrapRef<SpectrumEngineHandle> | null>(null);
    const viewer2Ref = shallowRef<ShallowUnwrapRef<SpectrumEngineHandle> | null>(null);
    const readyEvents: SpectrumEngineReadyEvent[] = [];
    const viewer1Ranges: Array<{ active: boolean; phase: string; xMin: number; xMax: number }> = [];
    const viewer2Ranges: Array<{ active: boolean; phase: string; xMin: number; xMax: number }> = [];
    const hudCounter = ref(0);
    let parentRenders = 0;

    const Host = defineComponent({
      setup() {
        return () => {
          parentRenders += 1;
          return h("div", [
            h(
              TraceSpectrumViewer,
              {
                ref: viewer1Ref,
                data: payload,
                domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
                mode: "canvas2d",
                dragMode: "brush",
                initialWidth: 800,
                initialHeight: 400,
                initialDpr: 1,
                autoResize: false,
                platform: harness1.platform,
                syncBus: bus,
                rangeSelection: true,
                syncId: "viewer-1",
                onReady: (e: SpectrumEngineReadyEvent) => readyEvents.push(e),
                onRangeChange: (e: RangeSelectionEvent) =>
                  viewer1Ranges.push({ active: e.active, phase: e.phase, xMin: e.xMin, xMax: e.xMax }),
              },
              {
                overlay: (slotProps: TraceSpectrumViewerSlotProps) =>
                  h("span", { "data-testid": "hud" }, `hud:${hudCounter.value}:${String(slotProps.isReady)}`),
                default: () => h("span", { "data-testid": "default-slot" }, "footer"),
              },
            ),
            h(TraceSpectrumViewer, {
              ref: viewer2Ref,
              data: payload,
              domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
              mode: "canvas2d",
              dragMode: "brush",
              initialWidth: 800,
              initialHeight: 400,
              initialDpr: 1,
              autoResize: false,
              platform: harness2.platform,
              syncBus: bus,
              rangeSelection: true,
              syncId: "viewer-2",
              onReady: (e: SpectrumEngineReadyEvent) => readyEvents.push(e),
              onRangeChange: (e: RangeSelectionEvent) =>
                viewer2Ranges.push({ active: e.active, phase: e.phase, xMin: e.xMin, xMax: e.xMax }),
            }),
          ]);
        };
      },
    });

    const app = createApp(Host);
    app.mount(mountTarget);
    harness1.raf.flush();
    harness2.raf.flush();

    expect(readyEvents.length).toBe(2);
    for (const ev of readyEvents) {
      expect(ev.rangeSelection).not.toBeNull();
      expect(isProxy(ev.rangeSelection)).toBe(false);
      expect(isReactive(ev.rangeSelection)).toBe(false);
    }
    expect(viewer1Ref.value?.rangeSelection).not.toBeNull();
    expect(viewer2Ref.value?.rangeSelection).not.toBeNull();

    const viewers = mountTarget.querySelectorAll<HTMLElement>("[data-trace-kit-viewer]");
    const surfaces = mountTarget.querySelectorAll<HTMLElement>("[data-trace-kit-surface]");
    expect(surfaces.length).toBe(2);
    const viewer1El = viewers[0]!;
    const surface1 = surfaces[0]!;
    const surface2 = surfaces[1]!;
    mockElementBoundingRect(surface1, { left: 0, top: 0, width: 800, height: 400 });
    mockElementBoundingRect(surface2, { left: 0, top: 0, width: 800, height: 400 });

    const canvas1Before = surface1.querySelector("canvas");
    const selectionOverlay1 = surface1.querySelector<HTMLElement>('[data-trace-kit-overlay="selection"]');
    const crosshairOverlay1 = surface1.querySelector<HTMLElement>('[data-trace-kit-overlay="crosshair"]');
    expect(canvas1Before).not.toBeNull();
    expect(selectionOverlay1).not.toBeNull();
    expect(crosshairOverlay1).not.toBeNull();
    expect(Number(selectionOverlay1!.style.zIndex)).toBe(15);
    expect(Number(crosshairOverlay1!.style.zIndex)).toBe(20);

    const rendersBeforeBrush = parentRenders;
    viewer1Ranges.length = 0;
    viewer2Ranges.length = 0;

    // Drag a 50-move brush on Viewer 1 and commit on pointerup
    surface1.dispatchEvent(createBrushPointerEvent("pointerdown", 150, 200));
    for (let i = 1; i <= 50; i += 1) {
      surface1.dispatchEvent(createBrushPointerEvent("pointermove", 150 + i * 6, 200));
    }
    surface1.dispatchEvent(createBrushPointerEvent("pointerup", 450, 200));

    expect(parentRenders).toBe(rendersBeforeBrush);
    expect(viewer1Ranges.at(-1)?.phase).toBe("committed");
    expect(viewer2Ranges.at(-1)?.phase).toBe("committed");
    expect(viewer2Ranges.at(-1)?.xMin).toBeCloseTo(viewer1Ranges.at(-1)!.xMin, 6);
    expect(viewer2Ranges.at(-1)?.xMax).toBeCloseTo(viewer1Ranges.at(-1)!.xMax, 6);

    const band2 = surface2.querySelector<HTMLElement>('[data-trace-kit-selection="band"]');
    expect(band2).not.toBeNull();
    expect(band2!.style.transform).toContain("translate3d(");
    expect(band2!.getAttribute("data-trace-kit-selection-phase")).toBe("committed");

    // Sibling DOM preservation across #overlay reactive update
    hudCounter.value += 1;
    await nextTick();
    expect(surface1.querySelector("canvas")).toBe(canvas1Before);
    expect(surface1.querySelector('[data-trace-kit-overlay="selection"]')).toBe(selectionOverlay1);
    expect(surface1.querySelector('[data-trace-kit-overlay="crosshair"]')).toBe(crosshairOverlay1);

    // Focus-scoped Escape on outer [data-trace-kit-viewer] clears committed range across both viewers
    viewer1El.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(bus.getRangeState().active).toBe(false);
    expect(viewer1Ranges.at(-1)?.active).toBe(false);
    expect(viewer2Ranges.at(-1)?.active).toBe(false);

    app.unmount();
    expect(bus.rangeListenerCount).toBe(0);
    bus.dispose();
  });

  it("routes Escape dismissal on <TraceSpectrumViewer> to interactionOptions.keyboardTarget and attaches no Escape listener when null", () => {
    const payload = markRaw(createTestPayload(128));

    // 1. Explicit interactionOptions.keyboardTarget routes Escape to customEl (not surface or viewer)
    const harnessCustom = createMockPlatform();
    const mountCustom = createMountedHost();
    const customTarget = document.createElement("div");
    document.body.appendChild(customTarget);
    const busCustom = createCrosshairSyncBus({ groupId: "vue-range-custom-kb" });
    const rangesCustom: Array<{ active: boolean; phase: string }> = [];

    const CustomHost = defineComponent({
      setup() {
        return () =>
          h(TraceSpectrumViewer, {
            data: payload,
            domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
            mode: "canvas2d",
            dragMode: "brush",
            initialWidth: 800,
            initialHeight: 400,
            initialDpr: 1,
            autoResize: false,
            platform: harnessCustom.platform,
            syncBus: busCustom,
            rangeSelection: true,
            syncId: "viewer-custom-kb",
            interactionOptions: { keyboardTarget: customTarget },
            onRangeChange: (e: RangeSelectionEvent) =>
              rangesCustom.push({ active: e.active, phase: e.phase }),
          });
      },
    });

    const appCustom = createApp(CustomHost);
    appCustom.mount(mountCustom);
    harnessCustom.raf.flush();

    const viewerCustom = mountCustom.querySelector<HTMLElement>("[data-trace-kit-viewer]")!;
    const surfaceCustom = mountCustom.querySelector<HTMLElement>("[data-trace-kit-surface]")!;
    mockElementBoundingRect(surfaceCustom, { left: 0, top: 0, width: 800, height: 400 });

    surfaceCustom.dispatchEvent(createBrushPointerEvent("pointerdown", 150, 200));
    surfaceCustom.dispatchEvent(createBrushPointerEvent("pointermove", 350, 200));
    surfaceCustom.dispatchEvent(createBrushPointerEvent("pointerup", 350, 200));
    expect(busCustom.getRangeState().active).toBe(true);
    expect(rangesCustom.at(-1)?.phase).toBe("committed");

    // Escape on aria-hidden surface or outer viewer MUST NOT dismiss
    surfaceCustom.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    expect(busCustom.getRangeState().active).toBe(true);

    viewerCustom.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    expect(busCustom.getRangeState().active).toBe(true);

    // Escape on customTarget dismisses the committed selection
    customTarget.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    expect(busCustom.getRangeState().active).toBe(false);
    expect(rangesCustom.at(-1)?.active).toBe(false);

    appCustom.unmount();
    expect(busCustom.rangeListenerCount).toBe(0);
    busCustom.dispose();

    // 2. Explicit interactionOptions.keyboardTarget: null attaches no Escape listener
    const harnessNull = createMockPlatform();
    const mountNull = createMountedHost();
    const busNull = createCrosshairSyncBus({ groupId: "vue-range-null-kb" });
    const rangesNull: Array<{ active: boolean; phase: string }> = [];

    const NullHost = defineComponent({
      setup() {
        return () =>
          h(TraceSpectrumViewer, {
            data: payload,
            domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
            mode: "canvas2d",
            dragMode: "brush",
            initialWidth: 800,
            initialHeight: 400,
            initialDpr: 1,
            autoResize: false,
            platform: harnessNull.platform,
            syncBus: busNull,
            rangeSelection: true,
            syncId: "viewer-null-kb",
            interactionOptions: { keyboardTarget: null },
            onRangeChange: (e: RangeSelectionEvent) =>
              rangesNull.push({ active: e.active, phase: e.phase }),
          });
      },
    });

    const appNull = createApp(NullHost);
    appNull.mount(mountNull);
    harnessNull.raf.flush();

    const viewerNull = mountNull.querySelector<HTMLElement>("[data-trace-kit-viewer]")!;
    const surfaceNull = mountNull.querySelector<HTMLElement>("[data-trace-kit-surface]")!;
    mockElementBoundingRect(surfaceNull, { left: 0, top: 0, width: 800, height: 400 });

    surfaceNull.dispatchEvent(createBrushPointerEvent("pointerdown", 150, 200));
    surfaceNull.dispatchEvent(createBrushPointerEvent("pointermove", 350, 200));
    surfaceNull.dispatchEvent(createBrushPointerEvent("pointerup", 350, 200));
    expect(busNull.getRangeState().active).toBe(true);
    expect(rangesNull.at(-1)?.phase).toBe("committed");

    surfaceNull.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    viewerNull.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    expect(busNull.getRangeState().active).toBe(true);
    expect(rangesNull.at(-1)?.active).toBe(true);

    appNull.unmount();
    expect(busNull.rangeListenerCount).toBe(0);
    busNull.dispose();
  });
});
