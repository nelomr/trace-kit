/** @vitest-environment happy-dom */
import { createCrosshairSyncBus } from "@nmdevs/trace-kit-core";
import type { CrosshairReadoutEvent } from "@nmdevs/trace-kit-renderers/controller";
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
  TraceCrosshairOptions,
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

function createPointerEvent(
  type: "pointerenter" | "pointermove" | "pointerleave",
  clientX: number,
  clientY: number,
): PointerEvent {
  const event = new PointerEvent(type, {
    bubbles: type === "pointermove",
    cancelable: false,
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

describe("vue crosshair sync integration (happy-dom)", () => {
  it("keeps crosshair opt-in by default: crosshair.value === null and zero overlay DOM", () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128));
    let readyEvent: SpectrumEngineReadyEvent | null = null;
    let captured: UseSpectrumEngineReturn | null = null;

    const Host = defineComponent({
      setup() {
        const containerRef = shallowRef<HTMLDivElement | null>(null);
        captured = useSpectrumEngine(containerRef, {
          data: payload,
          mode: "canvas2d",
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
    expect(captured!.crosshair.value).toBeNull();
    expect(readyEvent).not.toBeNull();
    expect(readyEvent!.crosshair).toBeNull();
    expect(mountTarget.querySelector('[data-trace-kit-overlay="crosshair"]')).toBeNull();

    app.unmount();
  });

  it("auto-enables markRaw CrosshairController via syncBus and respects crosshair: false override", () => {
    const harnessA = createMockPlatform();
    const mountA = createMountedHost();
    const payload = markRaw(createTestPayload(128));
    const bus = createCrosshairSyncBus({ groupId: "vue-auto" });
    let readyA: SpectrumEngineReadyEvent | null = null;
    let handleA: UseSpectrumEngineReturn | null = null;

    const HostA = defineComponent({
      setup() {
        const containerRef = shallowRef<HTMLDivElement | null>(null);
        handleA = useSpectrumEngine(containerRef, {
          data: payload,
          mode: "canvas2d",
          platform: harnessA.platform,
          syncBus: bus,
          syncId: "chart-a",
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

    expect(handleA!.crosshair.value).not.toBeNull();
    expect(isProxy(handleA!.crosshair.value)).toBe(false);
    expect(isReactive(handleA!.crosshair.value)).toBe(false);
    expect(handleA!.crosshair.value!.bus).toBe(bus);
    expect(handleA!.crosshair.value!.sourceId).toBe("chart-a");
    expect(readyA!.crosshair).toBe(handleA!.crosshair.value);
    expect(mountA.querySelector('[data-trace-kit-overlay="crosshair"]')).not.toBeNull();

    // Explicit crosshair: false disables attachment even when syncBus is supplied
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
          platform: harnessB.platform,
          syncBus: bus,
          crosshair: false,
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

    expect(handleB!.crosshair.value).toBeNull();
    expect(readyB!.crosshair).toBeNull();
    expect(mountB.querySelector('[data-trace-kit-overlay="crosshair"]')).toBeNull();

    appA.unmount();
    appB.unmount();
    bus.dispose();
  });

  it("produces strictly 0 Vue component re-renders across 50 local pointermove and 50 remote bus broadcasts", () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128));
    const bus = createCrosshairSyncBus({ groupId: "vue-zero-rerender" });
    const onCrosshairChange = vi.fn<(event: CrosshairReadoutEvent) => void>();
    let renderCount = 0;
    let containerEl: HTMLDivElement | null = null;

    const Host = defineComponent({
      setup() {
        const containerRef = shallowRef<HTMLDivElement | null>(null);
        useSpectrumEngine(containerRef, {
          data: payload,
          domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
          mode: "canvas2d",
          initialWidth: 800,
          initialHeight: 400,
          initialDpr: 1,
          autoResize: false,
          platform: harness.platform,
          syncBus: bus,
          syncId: "local-vue",
          onCrosshairChange,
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
    onCrosshairChange.mockClear();

    // 50 local pointermove events across plot area (insetLeft=40..784)
    containerEl!.dispatchEvent(createPointerEvent("pointerenter", 100, 200));
    for (let i = 0; i < 50; i += 1) {
      const clientX = 60 + i * 12;
      containerEl!.dispatchEvent(createPointerEvent("pointermove", clientX, 180));
    }

    // 50 remote bus broadcasts
    for (let i = 0; i < 50; i += 1) {
      bus.publishCrosshair("peer-chart", 5 + i * 1.8, -50, true);
    }

    expect(onCrosshairChange).toHaveBeenCalledTimes(100);
    const vLine = containerEl!.querySelector<HTMLElement>('[data-trace-kit-crosshair="v"]');
    expect(vLine).not.toBeNull();
    expect(vLine!.style.transform).toContain("translate3d(");
    expect(renderCount).toBe(rendersAfterMount);

    app.unmount();
    bus.dispose();
  });

  it("rebinds syncBus, crosshair options, and syncId dynamically without tearing down SpectrumEngineController", async () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128));
    const busA = createCrosshairSyncBus({ groupId: "bus-a" });
    const busB = createCrosshairSyncBus({ groupId: "bus-b" });

    const syncBusRef = shallowRef<ReturnType<typeof createCrosshairSyncBus> | null>(busA);
    const crosshairOptRef = shallowRef<boolean | TraceCrosshairOptions | undefined>(undefined);
    const syncIdRef = shallowRef<string | undefined>("id-1");
    let handle: UseSpectrumEngineReturn | null = null;

    const Host = defineComponent({
      setup() {
        const containerRef = shallowRef<HTMLDivElement | null>(null);
        handle = useSpectrumEngine(containerRef, {
          data: payload,
          mode: "canvas2d",
          platform: harness.platform,
          syncBus: syncBusRef,
          crosshair: crosshairOptRef,
          syncId: syncIdRef,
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
    expect(handle!.crosshair.value?.bus).toBe(busA);
    expect(handle!.crosshair.value?.sourceId).toBe("id-1");

    // 1. Swap syncBus A -> B without controller teardown
    syncBusRef.value = busB;
    await nextTick();
    expect(handle!.controller.value).toBe(initialController);
    expect(handle!.crosshair.value?.bus).toBe(busB);
    expect(busA.listenerCount).toBe(0);
    expect(busB.listenerCount).toBe(1);

    // 2. Update crosshair options object (syncMode -> "xy")
    crosshairOptRef.value = { syncMode: "xy", snapToSample: false };
    await nextTick();
    expect(handle!.controller.value).toBe(initialController);
    expect(handle!.crosshair.value?.syncMode).toBe("xy");

    // 3. Disable via crosshair: false, then re-enable
    crosshairOptRef.value = false;
    await nextTick();
    expect(handle!.controller.value).toBe(initialController);
    expect(handle!.crosshair.value?.enabled).toBe(false);

    crosshairOptRef.value = true;
    await nextTick();
    expect(handle!.controller.value).toBe(initialController);
    expect(handle!.crosshair.value?.enabled).toBe(true);

    // 4. Update syncId: re-instantiates only CrosshairController, preserves controller & interaction
    const prevCrosshair = handle!.crosshair.value;
    syncIdRef.value = "id-2";
    await nextTick();
    expect(handle!.controller.value).toBe(initialController);
    expect(handle!.interaction.value).toBe(initialInteraction);
    expect(handle!.crosshair.value).not.toBe(prevCrosshair);
    expect(prevCrosshair!.disposed).toBe(true);
    expect(handle!.crosshair.value?.sourceId).toBe("id-2");
    expect(handle!.crosshair.value?.bus).toBe(busB);

    app.unmount();
    busA.dispose();
    busB.dispose();
  });

  it("enforces strict teardown order crosshair -> interaction -> controller and clears bus before unmount", () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128));
    const bus = createCrosshairSyncBus({ groupId: "teardown-order" });
    let handle: UseSpectrumEngineReturn | null = null;

    const Host = defineComponent({
      setup() {
        const containerRef = shallowRef<HTMLDivElement | null>(null);
        handle = useSpectrumEngine(containerRef, {
          data: payload,
          mode: "canvas2d",
          platform: harness.platform,
          syncBus: bus,
          syncId: "owner-chart",
        });
        return () => h("div", { ref: containerRef, style: { width: "800px", height: "400px" } });
      },
    });

    const app = createApp(Host);
    app.mount(mountTarget);
    harness.raf.flush();

    const controller = handle!.controller.value!;
    const interaction = handle!.interaction.value!;
    const crosshair = handle!.crosshair.value!;

    bus.publishCrosshair("owner-chart", 50, -40, true);
    expect(bus.getCrosshairState().active).toBe(true);

    const order: string[] = [];
    let busActiveAtControllerDispose = true;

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
      busActiveAtControllerDispose = bus.getCrosshairState().active;
      order.push("controller:dispose");
      origControllerDispose();
    });

    handle!.dispose();

    expect(order).toEqual(["crosshair:dispose", "interaction:dispose", "controller:dispose"]);
    expect(busActiveAtControllerDispose).toBe(false);
    expect(handle!.crosshair.value).toBeNull();
    expect(handle!.interaction.value).toBeNull();
    expect(handle!.controller.value).toBeNull();
    expect(bus.listenerCount).toBe(0);

    app.unmount();
    bus.dispose();
  });

  it("syncs two <TraceSpectrumViewer> instances with @crosshairChange, zero outer re-renders, and sibling DOM preservation", async () => {
    const harness1 = createMockPlatform();
    const harness2 = createMockPlatform();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128));
    const bus = createCrosshairSyncBus({ groupId: "two-viewers" });

    const viewer1Ref = shallowRef<ShallowUnwrapRef<SpectrumEngineHandle> | null>(null);
    const viewer2Ref = shallowRef<ShallowUnwrapRef<SpectrumEngineHandle> | null>(null);
    const readyEvents: SpectrumEngineReadyEvent[] = [];
    const viewer1Readouts: CrosshairReadoutEvent[] = [];
    const viewer2Readouts: CrosshairReadoutEvent[] = [];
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
                initialWidth: 800,
                initialHeight: 400,
                initialDpr: 1,
                autoResize: false,
                platform: harness1.platform,
                syncBus: bus,
                syncId: "viewer-1",
                onReady: (e: SpectrumEngineReadyEvent) => readyEvents.push(e),
                onCrosshairChange: (e: CrosshairReadoutEvent) => viewer1Readouts.push(e),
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
              initialWidth: 800,
              initialHeight: 400,
              initialDpr: 1,
              autoResize: false,
              platform: harness2.platform,
              syncBus: bus,
              syncId: "viewer-2",
              onReady: (e: SpectrumEngineReadyEvent) => readyEvents.push(e),
              onCrosshairChange: (e: CrosshairReadoutEvent) => viewer2Readouts.push(e),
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
      expect(ev.crosshair).not.toBeNull();
      expect(isProxy(ev.crosshair)).toBe(false);
      expect(isReactive(ev.crosshair)).toBe(false);
    }
    expect(viewer1Ref.value?.crosshair).not.toBeNull();
    expect(viewer2Ref.value?.crosshair).not.toBeNull();

    const surfaces = mountTarget.querySelectorAll<HTMLElement>("[data-trace-kit-surface]");
    expect(surfaces.length).toBe(2);
    const surface1 = surfaces[0]!;
    const surface2 = surfaces[1]!;
    mockElementBoundingRect(surface1, { left: 0, top: 0, width: 800, height: 400 });
    mockElementBoundingRect(surface2, { left: 0, top: 0, width: 800, height: 400 });

    const canvas1Before = surface1.querySelector("canvas");
    const overlay1Before = surface1.querySelector('[data-trace-kit-overlay="crosshair"]');
    expect(canvas1Before).not.toBeNull();
    expect(overlay1Before).not.toBeNull();

    const rendersBeforeSweep = parentRenders;
    viewer1Readouts.length = 0;
    viewer2Readouts.length = 0;

    surface1.dispatchEvent(createPointerEvent("pointerenter", 100, 200));
    for (let i = 0; i < 100; i += 1) {
      const clientX = 60 + i * 6;
      surface1.dispatchEvent(createPointerEvent("pointermove", clientX, 200));
    }

    expect(viewer1Readouts.length).toBe(100);
    expect(viewer2Readouts.length).toBe(100);
    expect(parentRenders).toBe(rendersBeforeSweep);

    const vLine1 = surface1.querySelector<HTMLElement>('[data-trace-kit-crosshair="v"]');
    const vLine2 = surface2.querySelector<HTMLElement>('[data-trace-kit-crosshair="v"]');
    expect(vLine1!.style.transform).toContain("translate3d(");
    expect(vLine2!.style.transform).toBe(vLine1!.style.transform);

    // Sibling DOM preservation when #overlay reactive state updates
    hudCounter.value += 1;
    await nextTick();
    expect(surface1.querySelector("canvas")).toBe(canvas1Before);
    expect(surface1.querySelector('[data-trace-kit-overlay="crosshair"]')).toBe(overlay1Before);

    app.unmount();
    expect(bus.listenerCount).toBe(0);
    bus.dispose();
  });

  it("unsubscribes immediately (listenerCount === 0) when syncBus transitions from busA to null", async () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128));
    const busA = createCrosshairSyncBus({ groupId: "bus-a-leak-check" });
    const syncBusRef = shallowRef<ReturnType<typeof createCrosshairSyncBus> | null>(busA);
    let handle: UseSpectrumEngineReturn | null = null;

    const Host = defineComponent({
      setup() {
        const containerRef = shallowRef<HTMLDivElement | null>(null);
        handle = useSpectrumEngine(containerRef, {
          data: payload,
          mode: "canvas2d",
          platform: harness.platform,
          syncBus: syncBusRef,
          syncId: "leak-chart",
        });
        return () => h("div", { ref: containerRef, style: { width: "800px", height: "400px" } });
      },
    });

    const app = createApp(Host);
    app.mount(mountTarget);
    harness.raf.flush();

    expect(handle!.crosshair.value).not.toBeNull();
    expect(handle!.crosshair.value!.bus).toBe(busA);
    expect(busA.listenerCount).toBe(1);

    syncBusRef.value = null;
    await nextTick();

    expect(busA.listenerCount).toBe(0);
    expect(handle!.crosshair.value!.bus).toBeNull();
    expect(handle!.crosshair.value!.enabled).toBe(false);

    app.unmount();
    busA.dispose();
  });

  it("emits zero stale busA events when re-enabling concurrently with a busA -> busB swap", async () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128));
    const busA = createCrosshairSyncBus({ groupId: "stale-bus-a" });
    const busB = createCrosshairSyncBus({ groupId: "fresh-bus-b" });

    const syncBusRef = shallowRef<ReturnType<typeof createCrosshairSyncBus> | null>(busA);
    const crosshairRef = shallowRef<boolean | TraceCrosshairOptions | undefined>(true);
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
          crosshair: crosshairRef,
          syncId: "swap-chart",
          onCrosshairChange(event) {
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

    // Publish active peer state on both buses, then disable crosshair
    busA.publishCrosshair("peer-a", 25, -20, true);
    busB.publishCrosshair("peer-b", 75, -60, true);

    crosshairRef.value = false;
    await nextTick();
    expect(handle!.crosshair.value!.enabled).toBe(false);

    seenSources.length = 0;

    // Concurrently swap busA -> busB and re-enable crosshair in the same tick
    syncBusRef.value = busB;
    crosshairRef.value = true;
    await nextTick();

    expect(seenSources).not.toContain("peer-a");
    expect(seenSources).toContain("peer-b");
    expect(handle!.crosshair.value!.bus).toBe(busB);
    expect(handle!.crosshair.value!.enabled).toBe(true);
    expect(busA.listenerCount).toBe(0);
    expect(busB.listenerCount).toBe(1);

    app.unmount();
    busA.dispose();
    busB.dispose();
  });

  it("resets all crosshair options including showHorizontal when transitioning from custom options back to true or {}", async () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128));
    const crosshairRef = shallowRef<boolean | TraceCrosshairOptions | undefined>({
      syncMode: "xy",
      snapToSample: false,
      showHorizontal: false,
      hideDuringGesture: false,
    });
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
          crosshair: crosshairRef,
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

    const crosshair = handle!.crosshair.value!;
    expect(crosshair.syncMode).toBe("xy");

    // Local pointer hover: with showHorizontal: false & snapToSample: false, hLine and dots are hidden
    containerEl!.dispatchEvent(createPointerEvent("pointerenter", 200, 200));
    containerEl!.dispatchEvent(createPointerEvent("pointermove", 200, 200));

    const hLine = containerEl!.querySelector<HTMLElement>('[data-trace-kit-crosshair="h"]');
    expect(hLine).not.toBeNull();
    expect(hLine!.style.display).toBe("none");
    expect(containerEl!.querySelectorAll('[data-trace-kit-crosshair="dot"]').length).toBe(0);

    const setOptionsSpy = vi.spyOn(crosshair, "setOptions");

    // Reset back to `true`: all defaults restored, including showHorizontal: undefined
    crosshairRef.value = true;
    await nextTick();

    expect(crosshair.syncMode).toBe("x");
    expect(setOptionsSpy).toHaveBeenLastCalledWith({
      syncMode: "x",
      snapToSample: true,
      showHorizontal: undefined,
      hideDuringGesture: true,
    });
    expect(hLine!.style.display).not.toBe("none");
    const dotsAfterTrue = containerEl!.querySelectorAll<HTMLElement>(
      '[data-trace-kit-crosshair="dot"]',
    );
    expect(dotsAfterTrue.length).toBeGreaterThan(0);
    expect(dotsAfterTrue[0]!.style.display).not.toBe("none");

    // Re-apply custom overrides, then reset back to `{}`
    crosshairRef.value = {
      syncMode: "xy",
      snapToSample: false,
      showHorizontal: false,
      hideDuringGesture: false,
    };
    await nextTick();
    expect(hLine!.style.display).toBe("none");

    crosshairRef.value = {};
    await nextTick();

    expect(crosshair.syncMode).toBe("x");
    expect(setOptionsSpy).toHaveBeenLastCalledWith({
      syncMode: "x",
      snapToSample: true,
      showHorizontal: undefined,
      hideDuringGesture: true,
    });
    expect(hLine!.style.display).not.toBe("none");

    app.unmount();
  });
});
