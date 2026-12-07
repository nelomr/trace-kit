import {
  commitPayloadRevision,
  createSpectrumDataPayload,
  projectA11yTable,
  type SpectrumDataPayload,
} from "@nmdevs/trace-kit-core";
import type { ViewportDomain, ViewportMutationReason } from "@nmdevs/trace-kit-renderers/controller";
import { StrictMode, act, createElement, useRef } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TraceSpectrumViewer } from "../../src/trace-spectrum-viewer.js";
import type { SpectrumEngineHandle } from "../../src/types.js";
import { useSpectrumEngine } from "../../src/use-spectrum-engine.js";
import {
  createMockPlatform,
  createMountedHost,
  createTestPayload,
  enableReactActEnvironment,
  mockElementBoundingRect,
  mountReact,
} from "./test-helpers.js";

interface ManualTimerHub {
  readonly setTimeout: (callback: () => void, ms: number) => number;
  readonly clearTimeout: (handle: number) => void;
  advanceBy(ms: number): number;
  flushAll(): number;
  pendingCount(): number;
  scheduleCount(): number;
}

function createManualTimers(): ManualTimerHub {
  let now = 0;
  let nextId = 1;
  let scheduled = 0;
  const pending = new Map<number, { readonly fireAt: number; readonly cb: () => void }>();

  return {
    setTimeout(callback: () => void, ms: number): number {
      scheduled += 1;
      const id = nextId++;
      const delay = Number.isFinite(ms) && ms > 0 ? ms : 0;
      pending.set(id, { fireAt: now + delay, cb: callback });
      return id;
    },
    clearTimeout(handle: number): void {
      pending.delete(handle);
    },
    advanceBy(ms: number): number {
      now += ms;
      let fired = 0;
      while (true) {
        let nextDueId: number | null = null;
        let nextDueAt = Number.POSITIVE_INFINITY;
        for (const [id, entry] of pending) {
          if (entry.fireAt <= now && entry.fireAt < nextDueAt) {
            nextDueAt = entry.fireAt;
            nextDueId = id;
          }
        }
        if (nextDueId === null) break;
        const entry = pending.get(nextDueId)!;
        pending.delete(nextDueId);
        entry.cb();
        fired += 1;
      }
      return fired;
    },
    flushAll(): number {
      let fired = 0;
      while (pending.size > 0) {
        let nextIdToFire: number | null = null;
        let earliest = Number.POSITIVE_INFINITY;
        for (const [id, entry] of pending) {
          if (entry.fireAt < earliest) {
            earliest = entry.fireAt;
            nextIdToFire = id;
          }
        }
        if (nextIdToFire === null) break;
        const entry = pending.get(nextIdToFire)!;
        now = Math.max(now, entry.fireAt);
        pending.delete(nextIdToFire);
        entry.cb();
        fired += 1;
      }
      return fired;
    },
    pendingCount(): number {
      return pending.size;
    },
    scheduleCount(): number {
      return scheduled;
    },
  };
}

function dispatchKey(
  target: EventTarget,
  key: string,
  init?: {
    readonly shiftKey?: boolean;
    readonly ctrlKey?: boolean;
    readonly metaKey?: boolean;
    readonly altKey?: boolean;
  },
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    shiftKey: init?.shiftKey ?? false,
    ctrlKey: init?.ctrlKey ?? false,
    metaKey: init?.metaKey ?? false,
    altKey: init?.altKey ?? false,
  });
  target.dispatchEvent(event);
  return event;
}

function dispatchPointer(
  target: EventTarget,
  type: "pointerdown" | "pointermove" | "pointerup",
  init: { readonly clientX: number; readonly clientY: number; readonly pointerId?: number },
): PointerEvent {
  const pointerId = init.pointerId ?? 1;
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX,
    clientY: init.clientY,
    pointerId,
    button: 0,
    buttons: type === "pointerup" ? 0 : 1,
    isPrimary: true,
  });
  if (typeof event.clientX !== "number" || event.clientX !== init.clientX) {
    Object.defineProperties(event, {
      clientX: { value: init.clientX, configurable: true },
      clientY: { value: init.clientY, configurable: true },
      pointerId: { value: pointerId, configurable: true },
    });
  }
  target.dispatchEvent(event);
  return event;
}

function createOpticalNotchPayload(count: number): SpectrumDataPayload {
  const payload = createSpectrumDataPayload({
    capacity: count,
    xOrigin: 1550,
    xUnit: "nm",
    yUnit: "dBm",
  });
  for (let i = 0; i < count; i += 1) {
    const offset = -0.05 + (0.1 * i) / Math.max(1, count - 1);
    payload.x[i] = offset;
    let y = -18 - 4 * Math.sin(i * 0.05);
    if (i === Math.floor(count / 2)) {
      y = -52.4;
    }
    if (i >= 10 && i < 15) {
      y = Number.NaN;
    }
    payload.y[i] = y;
  }
  commitPayloadRevision(payload, count);
  return payload;
}

describe("dom-a11y-layer: ARIA semantics, keyboard control, sr-only table & parity (react-dom)", () => {
  it("exposes outer region ARIA semantics, respects consumer attribute overrides, shields surface with aria-hidden, and keeps overlay & table exposed", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(512);

    const mounted = mountReact(
      createElement(TraceSpectrumViewer, {
        id: "osa-1",
        data: payload,
        domain: { xMin: 0, xMax: 100, yMin: -80, yMax: 0 },
        platform: harness.platform,
        renderOverlay: () =>
          createElement("button", { type: "button", "data-testid": "overlay-btn" }, "Peak Hold"),
      }),
    );

    const viewerEl = mounted.host.querySelector("[data-trace-kit-viewer]") as HTMLDivElement;
    const surfaceEl = viewerEl.querySelector("[data-trace-kit-surface]") as HTMLDivElement;
    const overlayBtn = viewerEl.querySelector('[data-testid="overlay-btn"]') as HTMLButtonElement;
    const tableContainer = viewerEl.querySelector("[data-trace-kit-a11y-table]") as HTMLDivElement;

    expect(viewerEl.getAttribute("role")).toBe("region");
    expect(viewerEl.getAttribute("role")).not.toBe("img");
    expect(viewerEl.getAttribute("aria-roledescription")).toBe("interactive spectrum chart");
    expect(viewerEl.getAttribute("aria-label")).toBe("Spectrum chart");
    expect(viewerEl.getAttribute("aria-describedby")).toBe("osa-1-a11y-summary");
    expect(viewerEl.getAttribute("tabindex")).toBe("0");

    expect(surfaceEl.getAttribute("aria-hidden")).toBe("true");
    expect(surfaceEl.getAttribute("tabindex")).toBeNull();
    expect(surfaceEl.querySelectorAll("canvas").length).toBe(1);

    // Overlay controls and table must NOT be inside any aria-hidden="true" subtree
    expect(overlayBtn.closest('[aria-hidden="true"]')).toBeNull();
    expect(tableContainer.closest('[aria-hidden="true"]')).toBeNull();

    // Consumer overrides take precedence
    mounted.rerender(
      createElement(TraceSpectrumViewer, {
        id: "osa-1",
        role: "application",
        "aria-label": "Custom OSA Label",
        "aria-describedby": "custom-help",
        "aria-roledescription": "custom spectrum",
        tabIndex: -1,
        data: payload,
        domain: { xMin: 0, xMax: 100, yMin: -80, yMax: 0 },
        mode: "webgl2",
        platform: harness.platform,
      }),
    );

    expect(viewerEl.getAttribute("role")).toBe("application");
    expect(viewerEl.getAttribute("aria-label")).toBe("Custom OSA Label");
    expect(viewerEl.getAttribute("aria-describedby")).toBe("custom-help");
    expect(viewerEl.getAttribute("aria-roledescription")).toBe("custom spectrum");
    expect(viewerEl.getAttribute("tabindex")).toBe("-1");
    expect(surfaceEl.getAttribute("aria-hidden")).toBe("true");
    expect(surfaceEl.getAttribute("tabindex")).toBeNull();
    expect(surfaceEl.querySelectorAll("canvas").length).toBe(3);

    mounted.unmount();
  });

  it("gates tabIndex per WCAG 2.4.3 across all 4 interactive/keyboard/a11y configurations", () => {
    const payload = createTestPayload(128);

    // (1) Default (interactive: true) -> tabindex="0"
    const m1 = mountReact(
      createElement(TraceSpectrumViewer, {
        data: payload,
        platform: createMockPlatform().platform,
      }),
    );
    expect(m1.host.querySelector("[data-trace-kit-viewer]")?.getAttribute("tabindex")).toBe("0");
    m1.unmount();

    // (2) interactive: false -> null
    const m2 = mountReact(
      createElement(TraceSpectrumViewer, {
        data: payload,
        interactive: false,
        platform: createMockPlatform().platform,
      }),
    );
    expect(m2.host.querySelector("[data-trace-kit-viewer]")?.getAttribute("tabindex")).toBeNull();
    m2.unmount();

    // (3) interactionOptions: { keyboard: false } -> null
    const m3 = mountReact(
      createElement(TraceSpectrumViewer, {
        data: payload,
        interactionOptions: { keyboard: false },
        platform: createMockPlatform().platform,
      }),
    );
    expect(m3.host.querySelector("[data-trace-kit-viewer]")?.getAttribute("tabindex")).toBeNull();
    m3.unmount();

    // (4) a11y: false -> null
    const m4 = mountReact(
      createElement(TraceSpectrumViewer, {
        data: payload,
        a11y: false,
        platform: createMockPlatform().platform,
      }),
    );
    expect(m4.host.querySelector("[data-trace-kit-viewer]")?.getAttribute("tabindex")).toBeNull();
    m4.unmount();
  });

  it("enforces deterministic sibling ordering (surface -> slot-overlay -> a11y -> children) and preserves <canvas> DOM identity across updates", () => {
    const harness = createMockPlatform();
    const timers = createManualTimers();
    const payload = createTestPayload(512);

    const mounted = mountReact(
      createElement(
        TraceSpectrumViewer,
        {
          data: payload,
          domain: { xMin: 0, xMax: 100, yMin: -80, yMax: 0 },
          platform: harness.platform,
          a11y: {
            debounceMs: 300,
            setTimeout: timers.setTimeout,
            clearTimeout: timers.clearTimeout,
          },
          renderOverlay: (snap) =>
            createElement("span", { "data-testid": "hud-x" }, snap.domain.xMin.toFixed(1)),
        },
        createElement("footer", { "data-testid": "trailing-child" }, "Footer"),
      ),
    );

    const viewerEl = mounted.host.querySelector("[data-trace-kit-viewer]") as HTMLDivElement;
    const children = Array.from(viewerEl.children);
    expect(children.length).toBe(4);
    expect(children[0]!.hasAttribute("data-trace-kit-surface")).toBe(true);
    expect(children[1]!.hasAttribute("data-trace-kit-slot-overlay")).toBe(true);
    expect(children[2]!.hasAttribute("data-trace-kit-a11y")).toBe(true);
    expect(children[3]!.getAttribute("data-testid")).toBe("trailing-child");

    const surfaceEl = children[0] as HTMLDivElement;
    const canvasBefore = surfaceEl.querySelector("canvas");
    expect(canvasBefore).not.toBeNull();

    // Keyboard pan triggers overlay update + debounced a11y refresh without touching <canvas>
    act(() => {
      dispatchKey(viewerEl, "ArrowRight");
      timers.advanceBy(300);
    });

    expect(surfaceEl.querySelector("canvas")).toBe(canvasBefore);
    expect(viewerEl.querySelector('[data-testid="hud-x"]')?.textContent).toBe("10.0");

    mounted.unmount();
  });

  it("routes focus-scoped keyboard navigation from outer [data-trace-kit-viewer] with keyboard/reset reasons and guards interactive descendants", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(512);
    const viewerRef: { current: SpectrumEngineHandle | null } = { current: null };
    const domainEvents: Array<{ readonly domain: ViewportDomain; readonly reason: ViewportMutationReason }> = [];
    const home: ViewportDomain = { xMin: 0, xMax: 100, yMin: -80, yMax: 0 };

    const mounted = mountReact(
      createElement(TraceSpectrumViewer, {
        ref: viewerRef,
        data: payload,
        domain: home,
        homeDomain: home,
        platform: harness.platform,
        onDomainChange: (domain, reason) => {
          domainEvents.push({ domain, reason });
        },
        renderOverlay: () =>
          createElement("button", { type: "button", "data-testid": "overlay-btn" }, "Action"),
      }),
    );

    const viewerEl = mounted.host.querySelector("[data-trace-kit-viewer]") as HTMLDivElement;
    const overlayBtn = viewerEl.querySelector('[data-testid="overlay-btn"]') as HTMLButtonElement;

    // ArrowRight -> +10% X pan
    act(() => {
      const ev = dispatchKey(viewerEl, "ArrowRight");
      expect(ev.defaultPrevented).toBe(true);
    });
    expect(viewerRef.current!.controller!.domain.xMin).toBeCloseTo(10, 6);
    expect(viewerRef.current!.controller!.domain.xMax).toBeCloseTo(110, 6);
    expect(domainEvents.at(-1)?.reason).toBe("keyboard");

    // Shift+ArrowLeft -> -2% fine X pan
    act(() => {
      const ev = dispatchKey(viewerEl, "ArrowLeft", { shiftKey: true });
      expect(ev.defaultPrevented).toBe(true);
    });
    expect(viewerRef.current!.controller!.domain.xMin).toBeCloseTo(8, 6);
    expect(viewerRef.current!.controller!.domain.xMax).toBeCloseTo(108, 6);
    expect(domainEvents.at(-1)?.reason).toBe("keyboard");

    // "+" -> zoom in 0.8x around center
    const spanBeforeZoom =
      viewerRef.current!.controller!.domain.xMax - viewerRef.current!.controller!.domain.xMin;
    act(() => {
      const ev = dispatchKey(viewerEl, "+");
      expect(ev.defaultPrevented).toBe(true);
    });
    const spanAfterZoomIn =
      viewerRef.current!.controller!.domain.xMax - viewerRef.current!.controller!.domain.xMin;
    expect(spanAfterZoomIn).toBeCloseTo(spanBeforeZoom * 0.8, 6);
    expect(domainEvents.at(-1)?.reason).toBe("keyboard");

    // "-" -> zoom out 1.25x around center (round-trip)
    act(() => {
      const ev = dispatchKey(viewerEl, "-");
      expect(ev.defaultPrevented).toBe(true);
    });
    const spanAfterZoomOut =
      viewerRef.current!.controller!.domain.xMax - viewerRef.current!.controller!.domain.xMin;
    expect(spanAfterZoomOut).toBeCloseTo(spanBeforeZoom, 6);
    expect(domainEvents.at(-1)?.reason).toBe("keyboard");

    // "Home" -> resetDomain with reason "reset"
    act(() => {
      const ev = dispatchKey(viewerEl, "Home");
      expect(ev.defaultPrevented).toBe(true);
    });
    expect(viewerRef.current!.controller!.domain).toEqual(home);
    expect(domainEvents.at(-1)?.reason).toBe("reset");

    // Pan then "0" -> resetDomain with reason "reset"
    act(() => {
      dispatchKey(viewerEl, "ArrowRight");
      dispatchKey(viewerEl, "0");
    });
    expect(viewerRef.current!.controller!.domain).toEqual(home);
    expect(domainEvents.at(-1)?.reason).toBe("reset");

    // Interactive descendant guard: button inside overlay must not be hijacked
    const countBeforeBtnKey = domainEvents.length;
    act(() => {
      const ev = dispatchKey(overlayBtn, "ArrowRight");
      expect(ev.defaultPrevented).toBe(false);
    });
    expect(domainEvents.length).toBe(countBeforeBtnKey);

    mounted.unmount();
  });

  it("supports keyboardTargetRef on standalone useSpectrumEngine and falls back to containerRef when omitted", () => {
    const harnessA = createMockPlatform();
    const payload = createTestPayload(128);
    const initialDomain: ViewportDomain = { xMin: 0, xMax: 100, yMin: -80, yMax: 0 };
    let engineA: ReturnType<typeof useSpectrumEngine> | null = null;

    function CustomTargetHost() {
      const surfaceRef = useRef<HTMLDivElement | null>(null);
      const outerRef = useRef<HTMLDivElement | null>(null);
      engineA = useSpectrumEngine(surfaceRef, {
        data: payload,
        domain: initialDomain,
        keyboardTargetRef: outerRef,
        platform: harnessA.platform,
      });
      return createElement(
        "div",
        { ref: outerRef, "data-testid": "outer", tabIndex: 0 },
        createElement("div", { ref: surfaceRef, "data-testid": "inner" }),
      );
    }

    const mA = mountReact(createElement(CustomTargetHost));
    const outerEl = mA.host.querySelector('[data-testid="outer"]') as HTMLDivElement;
    const innerEl = mA.host.querySelector('[data-testid="inner"]') as HTMLDivElement;

    // Non-bubbling keydown directly on inner surface must NOT pan when keyboardTargetRef is outerRef
    act(() => {
      innerEl.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: false, cancelable: true }),
      );
    });
    expect(engineA!.controller!.domain.xMin).toBeCloseTo(0, 6);

    // Keydown on outer keyboardTargetRef pans cleanly
    act(() => {
      dispatchKey(outerEl, "ArrowRight");
    });
    expect(engineA!.controller!.domain.xMin).toBeCloseTo(10, 6);
    mA.unmount();

    // Omitted keyboardTargetRef defaults to containerRef
    const harnessB = createMockPlatform();
    let engineB: ReturnType<typeof useSpectrumEngine> | null = null;
    function DefaultTargetHost() {
      const surfaceRef = useRef<HTMLDivElement | null>(null);
      engineB = useSpectrumEngine(surfaceRef, {
        data: payload,
        domain: initialDomain,
        platform: harnessB.platform,
      });
      return createElement("div", { ref: surfaceRef, "data-testid": "surface" });
    }
    const mB = mountReact(createElement(DefaultTargetHost));
    const surfaceEl = mB.host.querySelector('[data-testid="surface"]') as HTMLDivElement;
    act(() => {
      dispatchKey(surfaceEl, "ArrowRight");
    });
    expect(engineB!.controller!.domain.xMin).toBeCloseTo(10, 6);
    mB.unmount();
  });

  it("coalesces rapid keyboard bursts into one debounced aria-live='polite' announcement and announces WebGL2 context loss/restore and fallback", () => {
    const harness = createMockPlatform();
    const timers = createManualTimers();
    const payload = createTestPayload(512);

    const mounted = mountReact(
      createElement(TraceSpectrumViewer, {
        data: payload,
        domain: { xMin: 0, xMax: 100, yMin: -80, yMax: 0 },
        mode: "webgl2",
        platform: harness.platform,
        a11y: {
          debounceMs: 300,
          setTimeout: timers.setTimeout,
          clearTimeout: timers.clearTimeout,
        },
      }),
    );

    const viewerEl = mounted.host.querySelector("[data-trace-kit-viewer]") as HTMLDivElement;
    const liveEl = viewerEl.querySelector("[data-trace-kit-a11y-live]") as HTMLDivElement;

    expect(liveEl.getAttribute("aria-live")).toBe("polite");
    expect(liveEl.getAttribute("aria-atomic")).toBe("true");
    expect(liveEl.textContent).toBe("");

    // 5 consecutive pans within 100 ms -> coalesced into a single announcement at +300 ms
    for (let i = 0; i < 5; i += 1) {
      act(() => {
        dispatchKey(viewerEl, "ArrowRight");
        timers.advanceBy(20);
      });
    }
    expect(liveEl.textContent).toBe("");

    act(() => {
      timers.advanceBy(279);
    });
    expect(liveEl.textContent).toBe("");

    act(() => {
      timers.advanceBy(1);
    });
    expect(liveEl.textContent).toContain("50");
    expect(liveEl.textContent).toContain("100");
    expect(liveEl.textContent).toContain("WebGL2");

    // WebGL2 contextLost -> urgent 0 ms announcement
    const plotCanvas = harness.webgl2Options[0]!.surfaces.plot;
    act(() => {
      plotCanvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
      timers.advanceBy(0);
    });
    expect(liveEl.textContent).toContain("GPU WebGL2 context lost");

    // WebGL2 contextRestored -> urgent 0 ms announcement with domain summary
    act(() => {
      plotCanvas.dispatchEvent(new Event("webglcontextrestored"));
      timers.advanceBy(0);
    });
    expect(liveEl.textContent).toContain("WebGL2 context restored");

    mounted.unmount();

    // webgl2Fallback announcement
    const fallbackHarness = createMockPlatform({ webgl2ShouldFail: true });
    const fallbackTimers = createManualTimers();
    const mountedFallback = mountReact(
      createElement(TraceSpectrumViewer, {
        data: payload,
        domain: { xMin: 0, xMax: 100, yMin: -80, yMax: 0 },
        mode: "webgl2",
        platform: fallbackHarness.platform,
        a11y: {
          debounceMs: 300,
          setTimeout: fallbackTimers.setTimeout,
          clearTimeout: fallbackTimers.clearTimeout,
        },
      }),
    );
    act(() => {
      fallbackTimers.advanceBy(300);
    });
    const fallbackLive = mountedFallback.host.querySelector(
      "[data-trace-kit-a11y-live]",
    ) as HTMLDivElement;
    expect(fallbackLive.textContent).toContain("WebGL2 fallback");
    mountedFallback.unmount();
  });

  it("renders frozen inline sr-only styles, bounded rows (maxRows), and defers table updates during active drag gestures", () => {
    const harness = createMockPlatform();
    const timers = createManualTimers();
    const payload = createTestPayload(10_000, { xStart: 0, xEnd: 100 });

    const mounted = mountReact(
      createElement(TraceSpectrumViewer, {
        data: payload,
        domain: { xMin: 0, xMax: 100, yMin: -80, yMax: 0 },
        platform: harness.platform,
        a11y: {
          maxRows: 24,
          debounceMs: 300,
          setTimeout: timers.setTimeout,
          clearTimeout: timers.clearTimeout,
        },
      }),
    );

    const viewerEl = mounted.host.querySelector("[data-trace-kit-viewer]") as HTMLDivElement;
    const surfaceEl = viewerEl.querySelector("[data-trace-kit-surface]") as HTMLDivElement;
    const tableContainer = viewerEl.querySelector("[data-trace-kit-a11y-table]") as HTMLDivElement;

    expect(tableContainer.style.position).toBe("absolute");
    expect(tableContainer.style.width).toBe("1px");
    expect(tableContainer.style.height).toBe("1px");
    expect(tableContainer.style.overflow).toBe("hidden");
    expect(tableContainer.style.whiteSpace).toBe("nowrap");

    const tableEl = tableContainer.querySelector("table") as HTMLTableElement;
    expect(tableEl).not.toBeNull();
    expect(tableEl.querySelector("caption")?.textContent?.length).toBeGreaterThan(0);

    const headers = Array.from(tableEl.querySelectorAll('thead th[scope="col"]')).map(
      (th) => th.textContent,
    );
    expect(headers.some((h) => h?.includes("nm"))).toBe(true);
    expect(headers.some((h) => h?.includes("dBm"))).toBe(true);
    expect(tableEl.querySelectorAll("tbody tr").length).toBeGreaterThan(0);
    expect(tableEl.querySelectorAll("tbody tr").length).toBeLessThanOrEqual(24);

    // Active drag gesture: 20 pointermove frames -> 0 table updates during drag, 0 at +100ms, 1 at +300ms
    mockElementBoundingRect(surfaceEl, { left: 0, top: 0, width: 800, height: 400 });
    const captionBeforeDrag = tableEl.querySelector("caption")!.textContent;

    act(() => {
      dispatchPointer(surfaceEl, "pointerdown", { clientX: 400, clientY: 200 });
      for (let step = 1; step <= 20; step += 1) {
        dispatchPointer(surfaceEl, "pointermove", { clientX: 400 - step * 8, clientY: 200 });
        timers.advanceBy(16);
      }
    });
    expect(tableEl.querySelector("caption")!.textContent).toBe(captionBeforeDrag);

    act(() => {
      dispatchPointer(surfaceEl, "pointerup", { clientX: 240, clientY: 200 });
      timers.advanceBy(100);
    });
    expect(tableEl.querySelector("caption")!.textContent).toBe(captionBeforeDrag);

    act(() => {
      timers.advanceBy(200);
    });
    expect(tableEl.querySelector("caption")!.textContent).not.toBe(captionBeforeDrag);
    expect(tableEl.querySelectorAll("tbody tr").length).toBeLessThanOrEqual(24);

    mounted.unmount();
  });

  it("maintains 1-render mount, 0 outer re-renders and 0 table DOM mutations across 60 Hz Path A streaming, and refreshes only <A11yHost> on revision/pan", () => {
    const harness = createMockPlatform();
    const timers = createManualTimers();
    const payload = createTestPayload(2048);
    const viewerRef: { current: SpectrumEngineHandle | null } = { current: null };
    let parentRenders = 0;

    function StreamingParent(props: { readonly revision: number }) {
      parentRenders += 1;
      return createElement(TraceSpectrumViewer, {
        ref: viewerRef,
        data: payload,
        revision: props.revision,
        domain: { xMin: 0, xMax: 100, yMin: -100, yMax: 0 },
        platform: harness.platform,
        a11y: {
          debounceMs: 300,
          setTimeout: timers.setTimeout,
          clearTimeout: timers.clearTimeout,
        },
      });
    }

    const mounted = mountReact(createElement(StreamingParent, { revision: 0 }));
    act(() => {
      harness.raf.flushAll();
    });
    expect(parentRenders).toBe(1);

    const viewerEl = mounted.host.querySelector("[data-trace-kit-viewer]") as HTMLDivElement;
    const surfaceEl = viewerEl.querySelector("[data-trace-kit-surface]") as HTMLDivElement;
    const tableContainer = viewerEl.querySelector("[data-trace-kit-a11y-table]") as HTMLDivElement;
    const canvasBefore = surfaceEl.querySelector("canvas");

    let tableMutations = 0;
    const observer = new MutationObserver((records) => {
      tableMutations += records.length;
    });
    observer.observe(tableContainer, { childList: true, subtree: true, characterData: true });

    const tableHtmlBefore = tableContainer.innerHTML;
    const scheduledBeforeStream = timers.scheduleCount();

    // 60 consecutive Path A frames in place
    for (let frame = 0; frame < 60; frame += 1) {
      payload.y[0] = -10 - frame * 0.25;
      payload.y[1024] = -5 - frame * 0.1;
      commitPayloadRevision(payload, 2048);
      act(() => {
        viewerRef.current!.requestRender();
        harness.raf.flushAll();
      });
    }

    expect(parentRenders).toBe(1);
    expect(tableContainer.innerHTML).toBe(tableHtmlBefore);
    expect(timers.scheduleCount()).toBe(scheduledBeforeStream);
    expect(tableMutations).toBe(0);

    // Pause streaming & bump revision -> refreshes table after debounceMs
    payload.y[0] = -1.25;
    commitPayloadRevision(payload, 2048);
    mounted.rerender(createElement(StreamingParent, { revision: 1 }));
    act(() => {
      timers.advanceBy(300);
    });
    expect(tableContainer.innerHTML).toContain("-1.25");

    // Settled keyboard pan -> refreshes ONLY <A11yHost>, 0 parent re-renders, identical <canvas>
    const parentRendersBeforePan = parentRenders;
    act(() => {
      dispatchKey(viewerEl, "ArrowRight");
      timers.advanceBy(300);
    });
    expect(parentRenders).toBe(parentRendersBeforePan);
    expect(surfaceEl.querySelector("canvas")).toBe(canvasBefore);

    observer.disconnect();
    mounted.unmount();
  });

  it("omits all a11y DOM nodes and schedules zero timers when a11y={false} while keeping rendering intact", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256);

    const mounted = mountReact(
      createElement(TraceSpectrumViewer, {
        data: payload,
        a11y: false,
        platform: harness.platform,
      }),
    );
    act(() => {
      harness.raf.flushAll();
    });

    const viewerEl = mounted.host.querySelector("[data-trace-kit-viewer]") as HTMLDivElement;
    const surfaceEl = viewerEl.querySelector("[data-trace-kit-surface]") as HTMLDivElement;
    expect(viewerEl.querySelector("[data-trace-kit-a11y]")).toBeNull();
    expect(viewerEl.querySelector("[data-trace-kit-a11y-live]")).toBeNull();
    expect(viewerEl.querySelector("[data-trace-kit-a11y-table]")).toBeNull();
    expect(viewerEl.querySelector("[data-trace-kit-a11y-summary]")).toBeNull();
    expect(surfaceEl.getAttribute("aria-hidden")).toBe("true");
    expect(surfaceEl.querySelectorAll("canvas").length).toBe(1);
    expect(harness.canvas2dRenderers[0]!.renderCount).toBeGreaterThanOrEqual(1);

    mounted.unmount();
  });

  it("hydrates SSR markup with populated table and overlay with zero React 19 warnings and tears down cleanly under StrictMode", () => {
    enableReactActEnvironment();
    const harness = createMockPlatform();
    const payload = createOpticalNotchPayload(256);
    const domain: ViewportDomain = { xMin: 1549.95, xMax: 1550.05, yMin: -60, yMax: 0 };

    const ssrHtml = renderToString(
      createElement(TraceSpectrumViewer, {
        id: "hydrate-osa",
        data: payload,
        domain,
        a11y: { label: "Hydrated OSA", maxRows: 16 },
        renderOverlay: (snap) => createElement("span", null, snap.activeKind),
      }),
    );

    expect(ssrHtml).toContain('data-trace-kit-a11y-table=""');
    expect(ssrHtml).toContain("<table>");
    expect(ssrHtml).toContain("<caption>");
    expect(ssrHtml).toContain("<tbody>");

    const host = createMountedHost();
    host.innerHTML = ssrHtml;
    const serverTableHtml = host.querySelector("[data-trace-kit-a11y-table]")!.innerHTML;

    const consoleErrorSpy = vi.spyOn(console, "error");
    const consoleWarnSpy = vi.spyOn(console, "warn");
    let root: ReturnType<typeof hydrateRoot> | null = null;

    act(() => {
      root = hydrateRoot(
        host,
        createElement(TraceSpectrumViewer, {
          id: "hydrate-osa",
          data: payload,
          domain,
          platform: harness.platform,
          a11y: { label: "Hydrated OSA", maxRows: 16 },
          renderOverlay: (snap) => createElement("span", null, snap.activeKind),
        }),
      );
    });
    act(() => {
      harness.raf.flushAll();
    });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(consoleWarnSpy).not.toHaveBeenCalled();
    expect(host.querySelector("[data-trace-kit-a11y-table]")!.innerHTML).toBe(serverTableHtml);

    act(() => {
      root?.unmount();
    });
    host.remove();
    consoleErrorSpy.mockRestore();
    consoleWarnSpy.mockRestore();

    // StrictMode double-mount teardown stability (zero leaked timers or keyboard listeners)
    const strictHarness = createMockPlatform();
    const strictTimers = createManualTimers();
    const onDomainChange = vi.fn();

    const strictMounted = mountReact(
      createElement(
        StrictMode,
        null,
        createElement(TraceSpectrumViewer, {
          data: payload,
          domain,
          platform: strictHarness.platform,
          onDomainChange,
          a11y: {
            debounceMs: 300,
            setTimeout: strictTimers.setTimeout,
            clearTimeout: strictTimers.clearTimeout,
          },
        }),
      ),
    );

    const strictViewerEl = strictMounted.host.querySelector(
      "[data-trace-kit-viewer]",
    ) as HTMLDivElement;

    act(() => {
      dispatchKey(strictViewerEl, "ArrowRight");
    });
    expect(strictTimers.pendingCount()).toBe(1);
    const domainCallsBeforeUnmount = onDomainChange.mock.calls.length;

    strictMounted.unmount();

    // Pending debounce timer cleared deterministically on unmount
    expect(strictTimers.pendingCount()).toBe(0);
    // Detached keyboardTarget listener no longer reacts after unmount
    dispatchKey(strictViewerEl, "ArrowRight");
    expect(onDomainChange.mock.calls.length).toBe(domainCallsBeforeUnmount);
  });

  it("enforces 1:1 parity with canonical core projectA11yTable & Vue adapter contract (attributes, caption, headers, and cell text)", () => {
    const harness = createMockPlatform();
    const payload = createOpticalNotchPayload(256);
    const domain: ViewportDomain = { xMin: 1549.95, xMax: 1550.05, yMin: -60, yMax: 0 };

    const expected = projectA11yTable(payload, domain, { maxRows: 16 });

    const mounted = mountReact(
      createElement(TraceSpectrumViewer, {
        id: "osa-1",
        data: payload,
        domain,
        a11y: { label: "C-band OSA", maxRows: 16 },
        platform: harness.platform,
      }),
    );

    const viewerEl = mounted.host.querySelector("[data-trace-kit-viewer]") as HTMLDivElement;
    const surfaceEl = viewerEl.querySelector("[data-trace-kit-surface]") as HTMLDivElement;
    const summaryEl = viewerEl.querySelector("[data-trace-kit-a11y-summary]") as HTMLParagraphElement;
    const liveEl = viewerEl.querySelector("[data-trace-kit-a11y-live]") as HTMLDivElement;
    const tableEl = viewerEl.querySelector("[data-trace-kit-a11y-table] table") as HTMLTableElement;

    expect(viewerEl.getAttribute("role")).toBe("region");
    expect(viewerEl.getAttribute("aria-roledescription")).toBe("interactive spectrum chart");
    expect(viewerEl.getAttribute("aria-label")).toBe("C-band OSA");
    expect(viewerEl.getAttribute("aria-describedby")).toBe("osa-1-a11y-summary");
    expect(viewerEl.getAttribute("tabindex")).toBe("0");

    expect(surfaceEl.getAttribute("aria-hidden")).toBe("true");
    expect(surfaceEl.getAttribute("tabindex")).toBeNull();

    expect(summaryEl.id).toBe("osa-1-a11y-summary");
    expect(summaryEl.textContent).toBe(
      `${expected.caption} Use arrow keys to pan, Shift+arrow for fine pan, plus and minus to zoom, Home or 0 to reset.`,
    );

    expect(liveEl.getAttribute("aria-live")).toBe("polite");
    expect(liveEl.getAttribute("aria-atomic")).toBe("true");
    expect(liveEl.textContent).toBe("");

    expect(tableEl.querySelector("caption")?.textContent).toBe(expected.caption);
    const actualHeaders = Array.from(tableEl.querySelectorAll('thead th[scope="col"]')).map(
      (th) => th.textContent,
    );
    expect(actualHeaders).toEqual([...expected.columns]);

    const actualRows = Array.from(tableEl.querySelectorAll("tbody tr")).map((tr) =>
      Array.from(tr.querySelectorAll("td")).map((td) => td.textContent),
    );
    const expectedRows = expected.rows.map((row) => {
      const yUnitSuffix =
        !row.isGap && expected.summary.heterogeneousYUnits && row.yUnit.trim().length > 0
          ? ` ${row.yUnit.trim()}`
          : "";
      const noteSuffix = row.note.length > 0 ? ` (${row.note})` : "";
      const yCell = `${row.yText}${yUnitSuffix}${noteSuffix}`;
      return expected.hasTraceColumn ? [row.traceId, row.xText, yCell] : [row.xText, yCell];
    });
    expect(actualRows).toEqual(expectedRows);

    mounted.unmount();
  });

  it("suppresses keyboard listener on [data-trace-kit-viewer] when a11y={false}", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256);
    const viewerRef: { current: SpectrumEngineHandle | null } = { current: null };
    const home: ViewportDomain = { xMin: 0, xMax: 100, yMin: -80, yMax: 0 };
    const onDomainChange = vi.fn();

    const mounted = mountReact(
      createElement(TraceSpectrumViewer, {
        ref: viewerRef,
        data: payload,
        domain: home,
        a11y: false,
        onDomainChange,
        platform: harness.platform,
      }),
    );

    const viewerEl = mounted.host.querySelector("[data-trace-kit-viewer]") as HTMLDivElement;
    expect(viewerEl.getAttribute("tabindex")).toBeNull();

    let keyEvent: KeyboardEvent | null = null;
    act(() => {
      keyEvent = dispatchKey(viewerEl, "ArrowRight");
    });

    expect(keyEvent!.defaultPrevented).toBe(false);
    expect(viewerRef.current!.controller!.domain).toEqual(home);
    expect(onDomainChange).not.toHaveBeenCalled();

    mounted.unmount();
  });

  it("lets a11y={{ keyboard: false }} override interactionOptions={{ keyboard: true }}", () => {
    const harness = createMockPlatform();
    const payload = createTestPayload(256);
    const viewerRef: { current: SpectrumEngineHandle | null } = { current: null };
    const home: ViewportDomain = { xMin: 0, xMax: 100, yMin: -80, yMax: 0 };
    const onDomainChange = vi.fn();

    const mounted = mountReact(
      createElement(TraceSpectrumViewer, {
        ref: viewerRef,
        data: payload,
        domain: home,
        a11y: { keyboard: false },
        interactionOptions: { keyboard: true },
        onDomainChange,
        platform: harness.platform,
      }),
    );

    const viewerEl = mounted.host.querySelector("[data-trace-kit-viewer]") as HTMLDivElement;
    const summaryEl = viewerEl.querySelector("[data-trace-kit-a11y-summary]") as HTMLParagraphElement;
    expect(viewerEl.getAttribute("tabindex")).toBeNull();
    expect(summaryEl.textContent).not.toContain("Use arrow keys to pan");

    let keyEvent: KeyboardEvent | null = null;
    act(() => {
      keyEvent = dispatchKey(viewerEl, "ArrowRight");
    });

    expect(keyEvent!.defaultPrevented).toBe(false);
    expect(viewerRef.current!.controller!.domain).toEqual(home);
    expect(onDomainChange).not.toHaveBeenCalled();

    mounted.unmount();
  });

  it("clears stale reset reason so controlled domain prop change after Home announces Viewport updated", () => {
    const harness = createMockPlatform();
    const timers = createManualTimers();
    const payload = createTestPayload(512);
    const home: ViewportDomain = { xMin: 0, xMax: 100, yMin: -80, yMax: 0 };

    const mounted = mountReact(
      createElement(TraceSpectrumViewer, {
        data: payload,
        domain: home,
        homeDomain: home,
        platform: harness.platform,
        a11y: {
          debounceMs: 300,
          setTimeout: timers.setTimeout,
          clearTimeout: timers.clearTimeout,
        },
      }),
    );

    const viewerEl = mounted.host.querySelector("[data-trace-kit-viewer]") as HTMLDivElement;
    const liveEl = viewerEl.querySelector("[data-trace-kit-a11y-live]") as HTMLDivElement;

    act(() => {
      dispatchKey(viewerEl, "ArrowRight");
      dispatchKey(viewerEl, "Home");
      timers.advanceBy(300);
    });
    expect(liveEl.textContent).toContain("Viewport reset:");

    // External controlled domain prop update (no onDomainChange echo) must announce "Viewport updated:"
    mounted.rerender(
      createElement(TraceSpectrumViewer, {
        data: payload,
        domain: { xMin: 20, xMax: 80, yMin: -60, yMax: -10 },
        homeDomain: home,
        platform: harness.platform,
        a11y: {
          debounceMs: 300,
          setTimeout: timers.setTimeout,
          clearTimeout: timers.clearTimeout,
        },
      }),
    );

    act(() => {
      timers.advanceBy(300);
    });

    expect(liveEl.textContent).toContain("Viewport updated:");
    expect(liveEl.textContent).not.toContain("Viewport reset:");

    mounted.unmount();
  });

  it("never emits empty aria-describedby or id when a11y.descriptionId is empty string", () => {
    const harnessA = createMockPlatform();
    const payload = createTestPayload(128);

    // Without id prop -> both aria-describedby and summary id are omitted
    const mA = mountReact(
      createElement(TraceSpectrumViewer, {
        data: payload,
        a11y: { descriptionId: "" },
        platform: harnessA.platform,
      }),
    );
    const viewerA = mA.host.querySelector("[data-trace-kit-viewer]") as HTMLDivElement;
    const summaryA = viewerA.querySelector("[data-trace-kit-a11y-summary]") as HTMLParagraphElement;
    expect(viewerA.getAttribute("aria-describedby")).toBeNull();
    expect(summaryA.hasAttribute("id")).toBe(false);
    mA.unmount();

    // With id prop -> falls back to `${id}-a11y-summary` matching Vue 1:1
    const harnessB = createMockPlatform();
    const mB = mountReact(
      createElement(TraceSpectrumViewer, {
        id: "osa-fallback",
        data: payload,
        a11y: { descriptionId: "" },
        platform: harnessB.platform,
      }),
    );
    const viewerB = mB.host.querySelector("[data-trace-kit-viewer]") as HTMLDivElement;
    const summaryB = viewerB.querySelector("[data-trace-kit-a11y-summary]") as HTMLParagraphElement;
    expect(viewerB.getAttribute("aria-describedby")).toBe("osa-fallback-a11y-summary");
    expect(summaryB.getAttribute("id")).toBe("osa-fallback-a11y-summary");
    mB.unmount();
  });

  it("flushes deferred prop refresh (maxRows/revision) after a zero-delta or Escape-cancelled gesture settles", () => {
    const harness = createMockPlatform();
    const timers = createManualTimers();
    const payload = createTestPayload(512, { xStart: 0, xEnd: 100 });
    const viewerRef: { current: SpectrumEngineHandle | null } = { current: null };
    const domain: ViewportDomain = { xMin: 0, xMax: 100, yMin: -80, yMax: 0 };

    const mounted = mountReact(
      createElement(TraceSpectrumViewer, {
        ref: viewerRef,
        data: payload,
        revision: 0,
        domain,
        dragMode: "box-zoom",
        platform: harness.platform,
        a11y: {
          maxRows: 16,
          debounceMs: 300,
          setTimeout: timers.setTimeout,
          clearTimeout: timers.clearTimeout,
        },
      }),
    );

    const viewerEl = mounted.host.querySelector("[data-trace-kit-viewer]") as HTMLDivElement;
    const surfaceEl = viewerEl.querySelector("[data-trace-kit-surface]") as HTMLDivElement;
    const tableEl = viewerEl.querySelector("[data-trace-kit-a11y-table] table") as HTMLTableElement;
    mockElementBoundingRect(surfaceEl, { left: 0, top: 0, width: 800, height: 400 });

    expect(tableEl.querySelectorAll("tbody tr").length).toBe(16);

    // Begin box-zoom drag gesture (domain unchanged while dragging box)
    act(() => {
      dispatchPointer(surfaceEl, "pointerdown", { clientX: 200, clientY: 100 });
      dispatchPointer(surfaceEl, "pointermove", { clientX: 350, clientY: 220 });
    });
    expect(viewerRef.current!.interaction!.state).not.toBe("idle");

    // Mutate payload + bump revision and shrink maxRows while gesture is active
    payload.y[0] = -2.75;
    commitPayloadRevision(payload, 512);
    mounted.rerender(
      createElement(TraceSpectrumViewer, {
        ref: viewerRef,
        data: payload,
        revision: 1,
        domain,
        dragMode: "box-zoom",
        platform: harness.platform,
        a11y: {
          maxRows: 8,
          debounceMs: 300,
          setTimeout: timers.setTimeout,
          clearTimeout: timers.clearTimeout,
        },
      }),
    );

    // Must remain deferred during active gesture
    act(() => {
      timers.advanceBy(500);
    });
    expect(tableEl.querySelectorAll("tbody tr").length).toBe(16);

    // Cancel box-zoom gesture with Escape (zero-delta domain, gestureState -> idle)
    act(() => {
      dispatchKey(document, "Escape");
    });
    expect(viewerRef.current!.interaction!.state).toBe("idle");

    // After debounce settles, deferred table refresh MUST flush
    act(() => {
      timers.advanceBy(300);
    });
    expect(tableEl.querySelectorAll("tbody tr").length).toBe(8);
    expect(tableEl.innerHTML).toContain("-2.75");

    mounted.unmount();
  });
});
