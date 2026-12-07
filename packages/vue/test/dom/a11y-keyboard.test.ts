/** @vitest-environment happy-dom */
import {
  commitPayloadRevision,
  createSpectrumDataPayload,
  projectA11yTable,
} from "@nmdevs/trace-kit-core";
import type {
  ViewportDomain,
  ViewportMutationReason,
} from "@nmdevs/trace-kit-renderers/controller";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createApp,
  createSSRApp,
  defineComponent,
  h,
  markRaw,
  nextTick,
  ref,
  shallowRef,
  type ShallowUnwrapRef,
} from "vue";
import { renderToString } from "vue/server-renderer";
import { TraceSpectrumViewer } from "../../src/trace-spectrum-viewer.js";
import type {
  SpectrumEngineHandle,
  TraceSpectrumViewerSlotProps,
  UseSpectrumEngineReturn,
} from "../../src/types.js";
import { useSpectrumEngine } from "../../src/use-spectrum-engine.js";
import {
  createMockPlatform,
  createMountedHost,
  createTestPayload,
  createTestTraceCollection,
  mockElementBoundingRect,
} from "./test-helpers.js";

interface ManualTimerQueue {
  readonly setTimeout: (callback: () => void, ms: number) => number;
  readonly clearTimeout: (handle: number) => void;
  advanceBy(ms: number): void;
  pendingCount(): number;
  scheduledDelays(): readonly number[];
}

function createManualTimers(): ManualTimerQueue {
  let now = 0;
  let nextId = 1;
  const scheduledDelaysLog: number[] = [];
  const tasks = new Map<number, { readonly fireAt: number; readonly cb: () => void }>();

  return {
    setTimeout(callback: () => void, ms: number): number {
      const delay = Math.max(0, ms);
      scheduledDelaysLog.push(delay);
      const id = nextId++;
      tasks.set(id, { fireAt: now + delay, cb: callback });
      return id;
    },
    clearTimeout(handle: number): void {
      tasks.delete(handle);
    },
    advanceBy(ms: number): void {
      const target = now + Math.max(0, ms);
      while (true) {
        let nextDueId: number | null = null;
        let nextDueTime = Number.POSITIVE_INFINITY;
        for (const [id, entry] of tasks.entries()) {
          if (entry.fireAt <= target && entry.fireAt < nextDueTime) {
            nextDueTime = entry.fireAt;
            nextDueId = id;
          }
        }
        if (nextDueId === null) break;
        const entry = tasks.get(nextDueId);
        tasks.delete(nextDueId);
        now = nextDueTime;
        entry?.cb();
      }
      now = target;
    },
    pendingCount(): number {
      return tasks.size;
    },
    scheduledDelays(): readonly number[] {
      return scheduledDelaysLog;
    },
  };
}

function isInsideAriaHidden(el: Element | null, boundary: Element): boolean {
  let cur: Element | null = el;
  while (cur !== null && cur !== boundary) {
    if (cur.getAttribute("aria-hidden") === "true") {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("vue-dom accessibility, semantic table, and focus-scoped keyboard control (happy-dom)", () => {
  it("applies default outer ARIA region semantics, shields surface with aria-hidden, exposes overlay & table, and preserves consumer overrides", () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128, { xStart: 1549.5, xEnd: 1550.5 }));

    const app = createApp(
      defineComponent({
        setup() {
          return () =>
            h(
              TraceSpectrumViewer,
              {
                id: "osa-1",
                data: payload,
                platform: harness.platform,
              },
              {
                overlay: () =>
                  h(
                    "button",
                    { "data-testid": "overlay-btn", style: { pointerEvents: "auto" } },
                    "Peak Hold",
                  ),
              },
            );
        },
      }),
    );

    app.mount(mountTarget);
    harness.raf.flush();

    const viewer = mountTarget.querySelector<HTMLElement>("[data-trace-kit-viewer]")!;
    const surface = viewer.querySelector<HTMLElement>("[data-trace-kit-surface]")!;
    const overlayBtn = viewer.querySelector<HTMLElement>('[data-testid="overlay-btn"]')!;
    const a11yTable = viewer.querySelector<HTMLElement>("[data-trace-kit-a11y-table]")!;
    const a11yLive = viewer.querySelector<HTMLElement>("[data-trace-kit-a11y-live]")!;

    expect(viewer.getAttribute("role")).toBe("region");
    expect(viewer.getAttribute("role")).not.toBe("img");
    expect(viewer.getAttribute("aria-roledescription")).toBe("interactive spectrum chart");
    expect(viewer.getAttribute("aria-label")).toBe("Spectrum chart");
    expect(viewer.getAttribute("aria-describedby")).toBe("osa-1-a11y-summary");
    expect(viewer.querySelector("#osa-1-a11y-summary")).not.toBeNull();

    // Inner surface shielded with aria-hidden="true" and never focusable
    expect(surface.getAttribute("aria-hidden")).toBe("true");
    expect(surface.getAttribute("tabindex")).toBeNull();
    expect(surface.querySelectorAll("canvas").length).toBe(1);

    // Overlay control, live region, and semantic table remain outside any aria-hidden subtree
    expect(isInsideAriaHidden(overlayBtn, viewer)).toBe(false);
    expect(isInsideAriaHidden(a11yTable, viewer)).toBe(false);
    expect(isInsideAriaHidden(a11yLive, viewer)).toBe(false);

    app.unmount();

    // Explicit consumer ARIA attribute overrides MUST be respected rather than overwritten.
    const overrideTarget = createMountedHost();
    const overrideApp = createApp(
      defineComponent({
        setup() {
          return () =>
            h(TraceSpectrumViewer, {
              id: "osa-override",
              data: payload,
              role: "group",
              "aria-label": "Custom Optical Monitor",
              "aria-describedby": "consumer-desc-id",
              platform: harness.platform,
            });
        },
      }),
    );

    overrideApp.mount(overrideTarget);
    const overrideViewer = overrideTarget.querySelector<HTMLElement>("[data-trace-kit-viewer]")!;
    expect(overrideViewer.getAttribute("role")).toBe("group");
    expect(overrideViewer.getAttribute("aria-label")).toBe("Custom Optical Monitor");
    expect(overrideViewer.getAttribute("aria-describedby")).toBe("consumer-desc-id");

    overrideApp.unmount();
  });

  it("gates tabindex per WCAG 2.4.3 across all 4 interactive/keyboard/a11y configurations", () => {
    const payload = markRaw(createTestPayload(64));

    const cases: ReadonlyArray<{
      readonly name: string;
      readonly props: Record<string, unknown>;
      readonly expectedTabIndex: string | null;
    }> = [
      { name: "default interactive", props: { data: payload }, expectedTabIndex: "0" },
      {
        name: "interactive: false",
        props: { data: payload, interactive: false },
        expectedTabIndex: null,
      },
      {
        name: "interactionOptions: { keyboard: false }",
        props: { data: payload, interactionOptions: { keyboard: false } },
        expectedTabIndex: null,
      },
      { name: "a11y: false", props: { data: payload, a11y: false }, expectedTabIndex: null },
    ];

    for (const tc of cases) {
      const harness = createMockPlatform();
      const target = createMountedHost();
      const app = createApp(
        defineComponent({
          setup() {
            return () =>
              h(TraceSpectrumViewer, {
                ...tc.props,
                platform: harness.platform,
              });
          },
        }),
      );
      app.mount(target);

      const viewer = target.querySelector<HTMLElement>("[data-trace-kit-viewer]")!;
      const surface = viewer.querySelector<HTMLElement>("[data-trace-kit-surface]")!;
      expect(viewer.getAttribute("tabindex"), tc.name).toBe(tc.expectedTabIndex);
      expect(surface.getAttribute("tabindex"), `${tc.name} surface`).toBeNull();

      app.unmount();
    }
  });

  it("enforces sibling order (surface -> slot-overlay -> a11y -> #default) and preserves exact <canvas> identity across overlay and debounced a11y refreshes", async () => {
    const harness = createMockPlatform();
    const timers = createManualTimers();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(256, { xStart: 0, xEnd: 100 }));
    const hudTick = ref(0);

    const app = createApp(
      defineComponent({
        setup() {
          return () =>
            h(
              TraceSpectrumViewer,
              {
                data: payload,
                domain: { xMin: 0, xMax: 100, yMin: -80, yMax: -20 },
                a11y: {
                  debounceMs: 300,
                  setTimeout: timers.setTimeout,
                  clearTimeout: timers.clearTimeout,
                },
                platform: harness.platform,
              },
              {
                overlay: (sp: TraceSpectrumViewerSlotProps) =>
                  h("span", { "data-testid": "hud" }, `tick:${hudTick.value}:ready:${String(sp.isReady)}`),
                default: () => h("footer", { "data-testid": "trailing-default" }, "Foot"),
              },
            );
        },
      }),
    );

    app.mount(mountTarget);
    harness.raf.flush();
    await nextTick();

    const viewer = mountTarget.querySelector<HTMLElement>("[data-trace-kit-viewer]")!;
    const surface = viewer.querySelector<HTMLElement>("[data-trace-kit-surface]")!;
    const overlay = viewer.querySelector<HTMLElement>("[data-trace-kit-slot-overlay]")!;
    const a11yRoot = viewer.querySelector<HTMLElement>("[data-trace-kit-a11y]")!;
    const trailingDefault = viewer.querySelector<HTMLElement>('[data-testid="trailing-default"]')!;

    expect(viewer.children[0]).toBe(surface);
    expect(viewer.children[1]).toBe(overlay);
    expect(viewer.children[2]).toBe(a11yRoot);
    expect(viewer.children[3]).toBe(trailingDefault);

    const canvasBefore = surface.querySelector("canvas");
    expect(canvasBefore).not.toBeNull();
    const initialCaption = viewer.querySelector("[data-trace-kit-a11y-table] caption")?.textContent;

    // 1. Update overlay reactive state
    hudTick.value = 5;
    await nextTick();
    expect(overlay.querySelector('[data-testid="hud"]')?.textContent).toBe("tick:5:ready:true");

    // 2. Dispatch keyboard pan and flush debounce timer to refresh A11yRegion
    viewer.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    await nextTick();
    timers.advanceBy(300);
    await nextTick();

    const updatedCaption = viewer.querySelector("[data-trace-kit-a11y-table] caption")?.textContent;
    expect(updatedCaption).not.toBe(initialCaption);
    expect(surface.querySelector("canvas")).toBe(canvasBefore);

    app.unmount();
  });

  it("supports focus-scoped keyboard navigation (ArrowRight, Shift+ArrowLeft, +, -, Home, 0) on outer viewer with keyboard/reset reasons", async () => {
    const harness = createMockPlatform();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(256, { xStart: 0, xEnd: 100 }));
    const viewerRef = shallowRef<ShallowUnwrapRef<SpectrumEngineHandle> | null>(null);
    const domainEvents: Array<{ readonly domain: ViewportDomain; readonly reason: ViewportMutationReason }> = [];
    const homeDomain: ViewportDomain = { xMin: 0, xMax: 100, yMin: -80, yMax: -20 };

    const app = createApp(
      defineComponent({
        setup() {
          return () =>
            h(TraceSpectrumViewer, {
              ref: viewerRef,
              data: payload,
              domain: homeDomain,
              homeDomain,
              platform: harness.platform,
              onDomainChange: (d: ViewportDomain, r: ViewportMutationReason) => {
                domainEvents.push({ domain: d, reason: r });
              },
            });
        },
      }),
    );

    app.mount(mountTarget);
    harness.raf.flush();

    const viewer = mountTarget.querySelector<HTMLElement>("[data-trace-kit-viewer]")!;
    const controller = viewerRef.value!.controller!;

    // 1. ArrowRight -> +10% pan X, reason: "keyboard"
    viewer.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect(controller.domain.xMin).toBeCloseTo(10, 6);
    expect(controller.domain.xMax).toBeCloseTo(110, 6);
    expect(domainEvents.at(-1)?.reason).toBe("keyboard");

    // 2. Shift+ArrowLeft -> -2% fine pan X, reason: "keyboard"
    viewer.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", shiftKey: true, bubbles: true, cancelable: true }),
    );
    expect(controller.domain.xMin).toBeCloseTo(8, 6);
    expect(controller.domain.xMax).toBeCloseTo(108, 6);
    expect(domainEvents.at(-1)?.reason).toBe("keyboard");

    // 3. "+" -> zoom in 0.8x around center (58), span 100 -> 80
    viewer.dispatchEvent(new KeyboardEvent("keydown", { key: "+", bubbles: true, cancelable: true }));
    expect(controller.domain.xMax - controller.domain.xMin).toBeCloseTo(80, 6);
    expect(domainEvents.at(-1)?.reason).toBe("keyboard");

    // 4. "-" -> zoom out 1.25x around center (58), span 80 -> 100
    viewer.dispatchEvent(new KeyboardEvent("keydown", { key: "-", bubbles: true, cancelable: true }));
    expect(controller.domain.xMax - controller.domain.xMin).toBeCloseTo(100, 6);
    expect(domainEvents.at(-1)?.reason).toBe("keyboard");

    // 5. Home -> resetDomain, reason: "reset"
    viewer.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
    expect(controller.domain.xMin).toBeCloseTo(0, 6);
    expect(controller.domain.xMax).toBeCloseTo(100, 6);
    expect(domainEvents.at(-1)?.reason).toBe("reset");

    // 6. Pan again then "0" -> resetDomain, reason: "reset"
    viewer.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect(controller.domain.xMin).toBeCloseTo(10, 6);
    viewer.dispatchEvent(new KeyboardEvent("keydown", { key: "0", bubbles: true, cancelable: true }));
    expect(controller.domain.xMin).toBeCloseTo(0, 6);
    expect(controller.domain.xMax).toBeCloseTo(100, 6);
    expect(domainEvents.at(-1)?.reason).toBe("reset");

    await nextTick();
    app.unmount();
  });

  it("coalesces rapid keyboard bursts into a single debounced aria-live='polite' announcement and announces WebGL2 context loss, restoration, and fallback", async () => {
    const harness = createMockPlatform({ webgl2ShouldFail: true });
    const timers = createManualTimers();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128, { xStart: 1549.5, xEnd: 1550.5 }));
    const viewerRef = shallowRef<ShallowUnwrapRef<SpectrumEngineHandle> | null>(null);

    const app = createApp(
      defineComponent({
        setup() {
          return () =>
            h(TraceSpectrumViewer, {
              ref: viewerRef,
              data: payload,
              mode: "webgl2",
              domain: { xMin: 1549.5, xMax: 1550.5, yMin: -80, yMax: -20 },
              a11y: {
                debounceMs: 300,
                setTimeout: timers.setTimeout,
                clearTimeout: timers.clearTimeout,
              },
              platform: harness.platform,
            });
        },
      }),
    );

    app.mount(mountTarget);
    harness.raf.flush();
    await nextTick();

    const viewer = mountTarget.querySelector<HTMLElement>("[data-trace-kit-viewer]")!;
    const live = viewer.querySelector<HTMLElement>("[data-trace-kit-a11y-live]")!;
    expect(live.getAttribute("aria-live")).toBe("polite");
    expect(live.getAttribute("aria-atomic")).toBe("true");
    // Initial text before any debounce flush stays empty to match SSR/hydration.
    expect(live.textContent).toBe("");

    // Flush post-mount fallback settle timer -> reports WebGL2 fallback status.
    timers.advanceBy(300);
    await nextTick();
    expect(live.textContent).toContain("WebGL2 fallback");

    // Track live-region text mutations across a 5-step rapid burst within 100 ms.
    const liveBeforeBurst = live.textContent;
    for (let i = 0; i < 5; i += 1) {
      viewer.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
      await nextTick();
      timers.advanceBy(20);
      await nextTick();
    }

    // Still within 300 ms of the last step: zero intermediate live updates.
    expect(live.textContent).toBe(liveBeforeBurst);

    timers.advanceBy(250);
    await nextTick();
    expect(live.textContent).toBe(liveBeforeBurst);

    // At 300 ms after the final step: single coalesced announcement for the final domain.
    timers.advanceBy(50);
    await nextTick();
    expect(live.textContent).not.toBe(liveBeforeBurst);
    expect(live.textContent).toContain("Viewport updated:");

    // Switch to WebGL2 and trigger contextLost -> contextRestored.
    harness.setWebGL2ShouldFail(false);
    expect(viewerRef.value!.retryWebGL2()).toBe(true);
    await nextTick();
    timers.advanceBy(300);
    await nextTick();

    const plotCanvas = viewerRef.value!.controller!.canvases[1]!;
    plotCanvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    await nextTick();
    // Urgent 0 ms timer for context loss
    timers.advanceBy(0);
    await nextTick();
    expect(live.textContent).toContain("context lost");

    plotCanvas.dispatchEvent(new Event("webglcontextrestored"));
    await nextTick();
    timers.advanceBy(0);
    await nextTick();
    expect(live.textContent).toContain("context restored");

    app.unmount();
    expect(timers.pendingCount()).toBe(0);
  });

  it("renders frozen inline sr-only styles and bounded rows on [data-trace-kit-a11y-table] and defers updates while gestureState !== 'idle'", async () => {
    const harness = createMockPlatform();
    const timers = createManualTimers();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(10_000, { xStart: 1545, xEnd: 1555 }));
    const domain: ViewportDomain = { xMin: 1545, xMax: 1555, yMin: -80, yMax: -20 };

    const app = createApp(
      defineComponent({
        setup() {
          return () =>
            h(TraceSpectrumViewer, {
              id: "osa-table",
              data: payload,
              domain,
              a11y: {
                label: "C-band OSA",
                maxRows: 24,
                debounceMs: 300,
                setTimeout: timers.setTimeout,
                clearTimeout: timers.clearTimeout,
              },
              interactionOptions: {
                requestAnimationFrame: harness.raf.requestAnimationFrame,
                cancelAnimationFrame: harness.raf.cancelAnimationFrame,
              },
              platform: harness.platform,
            });
        },
      }),
    );

    app.mount(mountTarget);
    harness.raf.flush();
    await nextTick();

    const viewer = mountTarget.querySelector<HTMLElement>("[data-trace-kit-viewer]")!;
    const surface = viewer.querySelector<HTMLElement>("[data-trace-kit-surface]")!;
    const tableContainer = viewer.querySelector<HTMLElement>("[data-trace-kit-a11y-table]")!;
    expect(tableContainer).not.toBeNull();
    expect(surface.contains(tableContainer)).toBe(false);

    // Inline sr-only styles directly on [data-trace-kit-a11y-table] (zero CSS import)
    expect(tableContainer.style.position).toBe("absolute");
    expect(tableContainer.style.width).toBe("1px");
    expect(tableContainer.style.height).toBe("1px");
    expect(tableContainer.style.overflow).toBe("hidden");

    const table = tableContainer.querySelector("table")!;
    expect(table).not.toBeNull();
    const caption = table.querySelector("caption")!;
    expect(caption.textContent).toBeTruthy();

    const headers = Array.from(table.querySelectorAll('thead th[scope="col"]')).map(
      (th) => th.textContent,
    );
    expect(headers.some((hText) => hText?.includes("nm"))).toBe(true);
    expect(headers.some((hText) => hText?.includes("dBm"))).toBe(true);
    expect(table.querySelectorAll("tbody tr").length).toBeLessThanOrEqual(24);
    expect(table.querySelectorAll("tbody tr").length).toBeGreaterThan(0);

    // Exact projection parity check against @nmdevs/trace-kit-core projectA11yTable
    const expectedProjection = projectA11yTable(payload, domain, { maxRows: 24 });
    expect(caption.textContent).toBe(expectedProjection.caption);
    const renderedRows = Array.from(table.querySelectorAll("tbody tr")).map((tr) =>
      Array.from(tr.querySelectorAll("td")).map((td) => td.textContent),
    );
    expect(renderedRows.length).toBe(expectedProjection.rows.length);
    expect(renderedRows[0]![0]).toBe(expectedProjection.rows[0]!.xText);

    // Continuous pointer drag (20 pointermove frames): 0 table updates during drag,
    // 0 at pointerup + 100 ms, exactly 1 commit at pointerup + 300 ms.
    mockElementBoundingRect(surface, { left: 0, top: 0, width: 800, height: 400 });
    const captionBeforeDrag = caption.textContent;
    let captionChanges = 0;
    let lastSeenCaption = captionBeforeDrag;

    surface.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 1,
        button: 0,
        buttons: 1,
        clientX: 400,
        clientY: 200,
        bubbles: true,
      }),
    );

    for (let i = 1; i <= 20; i += 1) {
      surface.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          button: 0,
          buttons: 1,
          clientX: 400 - i * 8,
          clientY: 200,
          bubbles: true,
        }),
      );
      harness.raf.flush();
      await nextTick();
      timers.advanceBy(50);
      await nextTick();
      const cur = tableContainer.querySelector("caption")!.textContent;
      if (cur !== lastSeenCaption) {
        captionChanges += 1;
        lastSeenCaption = cur;
      }
    }
    expect(captionChanges).toBe(0);

    surface.dispatchEvent(
      new PointerEvent("pointerup", {
        pointerId: 1,
        button: 0,
        buttons: 0,
        clientX: 240,
        clientY: 200,
        bubbles: true,
      }),
    );
    await nextTick();

    // pointerup + 100 ms: still 0 updates
    timers.advanceBy(100);
    await nextTick();
    expect(tableContainer.querySelector("caption")!.textContent).toBe(captionBeforeDrag);

    // pointerup + 300 ms: commits updated domain projection
    timers.advanceBy(200);
    await nextTick();
    expect(tableContainer.querySelector("caption")!.textContent).not.toBe(captionBeforeDrag);
    expect(tableContainer.querySelectorAll("tbody tr").length).toBeLessThanOrEqual(24);

    app.unmount();
  });

  it("keeps outer viewer at 0 re-renders and sr-only table frozen with 0 DOM mutations across 60 Hz Path A streaming, then refreshes cleanly on revision bump", async () => {
    const harness = createMockPlatform();
    const timers = createManualTimers();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128, { capacity: 128, xStart: 0, xEnd: 100 }));
    const revisionRef = ref(payload.revision);
    const viewerRef = shallowRef<ShallowUnwrapRef<SpectrumEngineHandle> | null>(null);
    let parentRenderCount = 0;

    const app = createApp(
      defineComponent({
        setup() {
          return () => {
            parentRenderCount += 1;
            return h(TraceSpectrumViewer, {
              ref: viewerRef,
              data: payload,
              revision: revisionRef.value,
              domain: { xMin: 0, xMax: 100, yMin: -80, yMax: 0 },
              a11y: {
                debounceMs: 300,
                setTimeout: timers.setTimeout,
                clearTimeout: timers.clearTimeout,
              },
              platform: harness.platform,
            });
          };
        },
      }),
    );

    app.mount(mountTarget);
    harness.raf.flush();
    await nextTick();

    const tableContainer = mountTarget.querySelector<HTMLElement>("[data-trace-kit-a11y-table]")!;
    const initialTableHtml = tableContainer.innerHTML;
    const rendersBeforeStream = parentRenderCount;

    let domMutations = 0;
    const observer = new MutationObserver((records) => {
      domMutations += records.length;
    });
    observer.observe(tableContainer, { subtree: true, childList: true, characterData: true, attributes: true });

    // 60 consecutive Path A in-place mutations + commitPayloadRevision + requestRender
    for (let frame = 0; frame < 60; frame += 1) {
      for (let i = 0; i < payload.sampleCount; i += 1) {
        payload.y[i] = -10 + frame * 0.1 - i * 0.01;
      }
      commitPayloadRevision(payload, payload.sampleCount);
      viewerRef.value!.requestRender();
      harness.raf.flush();
      timers.advanceBy(16);
    }
    await nextTick();
    // Even after letting >300ms pass without a discrete revision/domain trigger, table stayed frozen.
    timers.advanceBy(400);
    await nextTick();

    expect(parentRenderCount).toBe(rendersBeforeStream);
    expect(domMutations).toBe(0);
    expect(tableContainer.innerHTML).toBe(initialTableHtml);

    // Stream pauses: consumer bumps scalar revision prop -> refreshes table after debounceMs.
    revisionRef.value = payload.revision;
    await nextTick();
    timers.advanceBy(300);
    await nextTick();

    expect(tableContainer.innerHTML).not.toBe(initialTableHtml);
    expect(domMutations).toBeGreaterThan(0);

    observer.disconnect();
    app.unmount();
  });

  it("omits all a11y DOM nodes and schedules zero timers when :a11y is false while preserving normal rendering", async () => {
    const harness = createMockPlatform();
    const timers = createManualTimers();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(64));

    const app = createApp(
      defineComponent({
        setup() {
          return () =>
            h(TraceSpectrumViewer, {
              data: payload,
              a11y: false,
              platform: harness.platform,
            });
        },
      }),
    );

    app.mount(mountTarget);
    harness.raf.flush();
    await nextTick();

    const viewer = mountTarget.querySelector<HTMLElement>("[data-trace-kit-viewer]")!;
    const surface = viewer.querySelector<HTMLElement>("[data-trace-kit-surface]")!;
    expect(viewer.querySelector("[data-trace-kit-a11y]")).toBeNull();
    expect(viewer.querySelector("[data-trace-kit-a11y-live]")).toBeNull();
    expect(viewer.querySelector("[data-trace-kit-a11y-table]")).toBeNull();
    expect(viewer.getAttribute("tabindex")).toBeNull();
    expect(surface.getAttribute("aria-hidden")).toBe("true");
    expect(surface.querySelectorAll("canvas").length).toBe(1);
    expect(harness.canvas2dRenderers[0]!.renderCount).toBeGreaterThanOrEqual(1);
    expect(timers.pendingCount()).toBe(0);

    app.unmount();
    expect(timers.pendingCount()).toBe(0);
  });

  it("hydrates SSR HTML containing populated a11y table and #overlay/#default slots via createSSRApp with zero Vue warnings", async () => {
    const harness = createMockPlatform();
    const payload = createSpectrumDataPayload({
      capacity: 16,
      xOrigin: 1550,
      xUnit: "nm",
      yUnit: "dBm",
    });
    for (let i = 0; i < 16; i += 1) {
      payload.x[i] = i * 0.05;
      payload.y[i] = -55 + i * 2;
    }
    commitPayloadRevision(payload, 16);
    const rawPayload = markRaw(payload);
    const domain: ViewportDomain = { xMin: 1550, xMax: 1550.75, yMin: -60, yMax: -10 };

    const makeApp = (
      onRef?: (handle: ShallowUnwrapRef<SpectrumEngineHandle> | null) => void,
    ) =>
      createSSRApp(
        defineComponent({
          setup() {
            return () =>
              h(
                TraceSpectrumViewer,
                {
                  id: "ssr-osa",
                  data: rawPayload,
                  domain,
                  a11y: { label: "C-band OSA", maxRows: 16 },
                  platform: harness.platform,
                  ref: (inst) => {
                    onRef?.((inst as ShallowUnwrapRef<SpectrumEngineHandle> | null) ?? null);
                  },
                },
                {
                  overlay: (p: TraceSpectrumViewerSlotProps) =>
                    h("span", { class: "hud" }, `mode:${p.mode}`),
                  default: (p: TraceSpectrumViewerSlotProps) =>
                    h("div", { class: "footer-note" }, `ready:${String(p.isReady)}`),
                },
              );
          },
        }),
      );

    const ssrHtml = await renderToString(makeApp());
    expect(ssrHtml).toContain("data-trace-kit-a11y-table");
    expect(ssrHtml).toContain("<caption>");
    expect(ssrHtml).toContain("<tbody>");

    const host = createMountedHost();
    host.innerHTML = ssrHtml;
    const serverTableHtml = host.querySelector("[data-trace-kit-a11y-table]")!.innerHTML;

    let hydratedHandle: ShallowUnwrapRef<SpectrumEngineHandle> | null = null;
    const warnHandler = vi.fn();
    const consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const clientApp = makeApp((hndl) => {
        if (hndl !== null) hydratedHandle = hndl;
      });
      clientApp.config.warnHandler = warnHandler;
      clientApp.mount(host);
      await nextTick();

      expect(warnHandler).toHaveBeenCalledTimes(0);
      expect(consoleWarnSpy).not.toHaveBeenCalled();
      expect(hydratedHandle).not.toBeNull();
      expect(hydratedHandle!.isReady).toBe(true);

      const surface = host.querySelector<HTMLElement>("[data-trace-kit-surface]")!;
      expect(surface.getAttribute("aria-hidden")).toBe("true");
      expect(surface.querySelectorAll("canvas").length).toBe(1);

      const postHydrationTableHtml = host.querySelector("[data-trace-kit-a11y-table]")!.innerHTML;
      expect(postHydrationTableHtml).toBe(serverTableHtml);

      clientApp.unmount();
    } finally {
      consoleWarnSpy.mockRestore();
    }
  });

  it("resolves useSpectrumEngine keyboardTarget strictly post-mount, defaults to container when omitted, and skips listener on null", () => {
    const payload = markRaw(createTestPayload(64, { xStart: 0, xEnd: 100 }));
    const domain: ViewportDomain = { xMin: 0, xMax: 100, yMin: -80, yMax: -20 };

    // 1. Custom keyboardTarget ref resolved post-mount
    const harness1 = createMockPlatform();
    const target1 = createMountedHost();
    let handle1: UseSpectrumEngineReturn | null = null;
    const app1 = createApp(
      defineComponent({
        setup() {
          const outerRef = shallowRef<HTMLDivElement | null>(null);
          const surfaceRef = shallowRef<HTMLDivElement | null>(null);
          handle1 = useSpectrumEngine(surfaceRef, {
            data: payload,
            domain,
            keyboardTarget: outerRef,
            platform: harness1.platform,
          });
          return () =>
            h("div", { ref: outerRef, "data-testid": "outer" }, [
              h("div", { ref: surfaceRef, "data-testid": "surface" }),
            ]);
        },
      }),
    );
    app1.mount(target1);
    const outerEl = target1.querySelector<HTMLElement>('[data-testid="outer"]')!;
    outerEl.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect(handle1!.controller.value!.domain.xMin).toBeCloseTo(10, 6);
    app1.unmount();

    // 2. Omitted keyboardTarget defaults cleanly to controller.container
    const harness2 = createMockPlatform();
    const target2 = createMountedHost();
    let handle2: UseSpectrumEngineReturn | null = null;
    const app2 = createApp(
      defineComponent({
        setup() {
          const surfaceRef = shallowRef<HTMLDivElement | null>(null);
          handle2 = useSpectrumEngine(surfaceRef, {
            data: payload,
            domain,
            platform: harness2.platform,
          });
          return () => h("div", { ref: surfaceRef, "data-testid": "surface" });
        },
      }),
    );
    app2.mount(target2);
    const surfaceEl2 = target2.querySelector<HTMLElement>('[data-testid="surface"]')!;
    surfaceEl2.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect(handle2!.controller.value!.domain.xMin).toBeCloseTo(10, 6);
    app2.unmount();

    // 3. Explicit null keyboardTarget attaches no keyboard listener
    const harness3 = createMockPlatform();
    const target3 = createMountedHost();
    let handle3: UseSpectrumEngineReturn | null = null;
    const app3 = createApp(
      defineComponent({
        setup() {
          const surfaceRef = shallowRef<HTMLDivElement | null>(null);
          handle3 = useSpectrumEngine(surfaceRef, {
            data: payload,
            domain,
            keyboardTarget: null,
            platform: harness3.platform,
          });
          return () => h("div", { ref: surfaceRef, "data-testid": "surface" });
        },
      }),
    );
    app3.mount(target3);
    const surfaceEl3 = target3.querySelector<HTMLElement>('[data-testid="surface"]')!;
    surfaceEl3.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect(handle3!.controller.value!.domain.xMin).toBeCloseTo(0, 6);
    app3.unmount();
  });

  it("keeps aria-live='polite' silent after debounceMs on healthy uncontrolled initial mount while table projection updates, then announces user pan", async () => {
    const harness = createMockPlatform();
    const timers = createManualTimers();
    const mountTarget = createMountedHost();
    const traces = markRaw(createTestTraceCollection(1549.5, 1550.5, 128));

    const app = createApp(
      defineComponent({
        setup() {
          return () =>
            h(TraceSpectrumViewer, {
              id: "osa-uncontrolled",
              traces,
              mode: "webgl2",
              // Intentionally omit :domain so useSpectrumEngine populates trace extent
              // and activeKind="webgl2" on onMounted
              a11y: {
                maxRows: 16,
                debounceMs: 300,
                setTimeout: timers.setTimeout,
                clearTimeout: timers.clearTimeout,
              },
              platform: harness.platform,
            });
        },
      }),
    );

    app.mount(mountTarget);
    harness.raf.flush();
    await nextTick();

    const viewer = mountTarget.querySelector<HTMLElement>("[data-trace-kit-viewer]")!;
    const live = viewer.querySelector<HTMLElement>("[data-trace-kit-a11y-live]")!;
    const tableContainer = viewer.querySelector<HTMLElement>("[data-trace-kit-a11y-table]")!;

    expect(live.textContent).toBe("");

    // Advance past debounceMs after uncontrolled mount: zero spurious aria-live chatter.
    timers.advanceBy(300);
    await nextTick();

    expect(live.textContent).toBe("");
    const expectedProjection = projectA11yTable(traces, { xMin: 1549.5, xMax: 1550.5 }, { maxRows: 16 });
    expect(tableContainer.querySelector("caption")?.textContent).toBe(expectedProjection.caption);
    expect(tableContainer.querySelectorAll("tbody tr").length).toBe(expectedProjection.rows.length);

    // Subsequent explicit user keyboard pan still updates table AND announces via aria-live.
    viewer.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    await nextTick();
    timers.advanceBy(300);
    await nextTick();

    expect(live.textContent).toContain("Viewport updated:");
    expect(tableContainer.querySelector("caption")?.textContent).not.toBe(expectedProjection.caption);

    app.unmount();
    expect(timers.pendingCount()).toBe(0);
  });

  it("refreshes [data-trace-kit-a11y-table] silently on revision bumps, maxRows updates, and normal activeKind switches without aria-live chatter", async () => {
    const harness = createMockPlatform();
    const timers = createManualTimers();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(128, { capacity: 128, xStart: 0, xEnd: 100 }));
    const revisionRef = ref(payload.revision);
    const maxRowsRef = ref(16);
    const modeRef = ref<"canvas2d" | "webgl2">("canvas2d");

    const app = createApp(
      defineComponent({
        setup() {
          return () =>
            h(TraceSpectrumViewer, {
              data: payload,
              revision: revisionRef.value,
              mode: modeRef.value,
              domain: { xMin: 0, xMax: 100, yMin: -80, yMax: 0 },
              a11y: {
                maxRows: maxRowsRef.value,
                debounceMs: 300,
                setTimeout: timers.setTimeout,
                clearTimeout: timers.clearTimeout,
              },
              platform: harness.platform,
            });
        },
      }),
    );

    app.mount(mountTarget);
    harness.raf.flush();
    await nextTick();
    timers.advanceBy(300);
    await nextTick();

    const viewer = mountTarget.querySelector<HTMLElement>("[data-trace-kit-viewer]")!;
    const live = viewer.querySelector<HTMLElement>("[data-trace-kit-a11y-live]")!;
    const tableContainer = viewer.querySelector<HTMLElement>("[data-trace-kit-a11y-table]")!;

    expect(live.textContent).toBe("");
    const htmlBeforeRevision = tableContainer.innerHTML;
    expect(tableContainer.querySelectorAll("tbody tr").length).toBeGreaterThan(8);

    // 1. Stream-pause revision bump: refreshes table silently without aria-live announcement.
    for (let i = 0; i < payload.sampleCount; i += 1) {
      payload.y[i] = -15 - i * 0.05;
    }
    commitPayloadRevision(payload, payload.sampleCount);
    revisionRef.value = payload.revision;
    await nextTick();
    timers.advanceBy(300);
    await nextTick();

    expect(tableContainer.innerHTML).not.toBe(htmlBeforeRevision);
    expect(live.textContent).toBe("");

    // 2. maxRows prop update: refreshes table row count silently without aria-live announcement.
    maxRowsRef.value = 6;
    await nextTick();
    timers.advanceBy(300);
    await nextTick();

    expect(tableContainer.querySelectorAll("tbody tr").length).toBeLessThanOrEqual(6);
    expect(tableContainer.querySelectorAll("tbody tr").length).toBeGreaterThan(0);
    expect(live.textContent).toBe("");

    // 3. Normal activeKind switch (canvas2d -> webgl2 without webgl2Fallback): silent refresh.
    modeRef.value = "webgl2";
    await nextTick();
    harness.raf.flush();
    await nextTick();
    timers.advanceBy(300);
    await nextTick();

    expect(live.textContent).toBe("");

    // 4. Coalescing a silent maxRows update onto an in-flight live domain change MUST preserve
    // pendingIncludeLive so the debounced commit still announces the viewport change.
    viewer.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    await nextTick();
    timers.advanceBy(100);
    maxRowsRef.value = 10;
    await nextTick();
    timers.advanceBy(300);
    await nextTick();

    expect(tableContainer.querySelectorAll("tbody tr").length).toBeLessThanOrEqual(10);
    expect(live.textContent).toContain("Viewport updated:");

    app.unmount();
    expect(timers.pendingCount()).toBe(0);
  });

  it("cancels an in-flight debounce timer with its paired clearTimeout when a11y options swap mid-debounce", async () => {
    const harness = createMockPlatform();
    const timersA = createManualTimers();
    const timersB = createManualTimers();
    const mountTarget = createMountedHost();
    const payload = markRaw(createTestPayload(64, { xStart: 0, xEnd: 100 }));
    const useSecondTimers = ref(false);

    const app = createApp(
      defineComponent({
        setup() {
          return () => {
            const active = useSecondTimers.value ? timersB : timersA;
            return h(TraceSpectrumViewer, {
              data: payload,
              domain: { xMin: 0, xMax: 100, yMin: -80, yMax: -20 },
              a11y: {
                debounceMs: 300,
                setTimeout: active.setTimeout,
                clearTimeout: active.clearTimeout,
              },
              platform: harness.platform,
            });
          };
        },
      }),
    );

    app.mount(mountTarget);
    harness.raf.flush();
    await nextTick();
    timersA.advanceBy(300);
    await nextTick();

    const viewer = mountTarget.querySelector<HTMLElement>("[data-trace-kit-viewer]")!;
    // Schedule timer on timersA
    viewer.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    await nextTick();
    expect(timersA.pendingCount()).toBe(1);

    // Swap a11y options to timersB mid-debounce, then trigger another pan
    useSecondTimers.value = true;
    await nextTick();
    viewer.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    await nextTick();

    // Original timer MUST have been cleared via timersA.clearTimeout (not timersB.clearTimeout)
    expect(timersA.pendingCount()).toBe(0);
    expect(timersB.pendingCount()).toBe(1);

    app.unmount();
    expect(timersA.pendingCount()).toBe(0);
    expect(timersB.pendingCount()).toBe(0);
  });
});
