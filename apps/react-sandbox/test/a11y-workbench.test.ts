// @vitest-environment happy-dom
import {
  createViewportTransform,
  type TraceCollection,
  type ViewportTransform,
} from "@nmdevs/trace-kit-core";
import type { FigureRenderer, FigureRendererKind } from "@nmdevs/trace-kit-renderers";
import type { ResizeObserverLike, ViewportDomain } from "@nmdevs/trace-kit-renderers/controller";
import type { SpectrumEnginePlatformOptions } from "@nmdevs/trace-kit-react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { App } from "../src/App.ts";

class StubRenderer implements FigureRenderer {
  readonly kind: FigureRendererKind;
  #disposed = false;
  #width = 800;
  #height = 400;
  #dpr = 1;
  #xMin = 1549.74;
  #xMax = 1550.26;
  #yMin = -68;
  #yMax = 6;
  #transform: ViewportTransform;
  readonly domainHistory: ViewportDomain[] = [];

  constructor(kind: FigureRendererKind) {
    this.kind = kind;
    this.#transform = this.#buildTransform();
  }

  #buildTransform(): ViewportTransform {
    return createViewportTransform({
      cssWidth: this.#width,
      cssHeight: this.#height,
      dpr: this.#dpr,
      insetLeft: 56,
      insetRight: 16,
      insetTop: 16,
      insetBottom: 32,
      xDomainMin: this.#xMin,
      xDomainMax: this.#xMax,
      yDomainMin: this.#yMin,
      yDomainMax: this.#yMax,
      xOrigin: 0,
    });
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  get transform(): ViewportTransform {
    return this.#transform;
  }

  setData(): void {
    // No-op stub
  }

  setTraces(collection: TraceCollection): void {
    this.#xMin = collection.xDomainMin;
    this.#xMax = collection.xDomainMax;
    this.#transform = this.#buildTransform();
  }

  setDomain(xMin: number, xMax: number, yMin: number, yMax: number): void {
    this.#xMin = xMin;
    this.#xMax = xMax;
    this.#yMin = yMin;
    this.#yMax = yMax;
    this.#transform = this.#buildTransform();
    this.domainHistory.push({ xMin, xMax, yMin, yMax });
  }

  setDecimation(): void {
    // No-op stub
  }

  resize(width: number, height: number, dpr = 1): void {
    this.#width = Math.max(1, width);
    this.#height = Math.max(1, height);
    this.#dpr = dpr;
    this.#transform = this.#buildTransform();
  }

  render(): void {
    // No-op stub
  }

  clear(): void {
    // No-op stub
  }

  dispose(): void {
    this.#disposed = true;
  }
}

interface MockPlatformHarness {
  readonly platform: SpectrumEnginePlatformOptions;
  readonly renderers: StubRenderer[];
}

function createMockPlatform(): MockPlatformHarness {
  const renderers: StubRenderer[] = [];

  const createStubCanvas = (): HTMLCanvasElement => {
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 400;
    return canvas;
  };

  const platform: SpectrumEnginePlatformOptions = {
    createCanvas2DRenderer: () => {
      const r = new StubRenderer("canvas2d");
      renderers.push(r);
      return r;
    },
    createWebGL2Renderer: () => {
      const r = new StubRenderer("webgl2");
      renderers.push(r);
      return r;
    },
    createCanvas: createStubCanvas,
    resizeObserverFactory: (): ResizeObserverLike => ({
      observe(): void {},
      disconnect(): void {},
    }),
    getDevicePixelRatio: () => 1,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  };

  return { platform, renderers };
}

interface ManualTimerHub {
  readonly setTimeout: (callback: () => void, ms: number) => number;
  readonly clearTimeout: (handle: number) => void;
  flushAll(): number;
}

function createManualTimers(): ManualTimerHub {
  let nextId = 1;
  const pending = new Map<number, () => void>();
  return {
    setTimeout(callback: () => void): number {
      const id = nextId++;
      pending.set(id, callback);
      return id;
    },
    clearTimeout(handle: number): void {
      pending.delete(handle);
    },
    flushAll(): number {
      let fired = 0;
      while (pending.size > 0) {
        const entries = Array.from(pending.entries());
        pending.clear();
        for (const [, cb] of entries) {
          cb();
          fired += 1;
        }
      }
      return fired;
    },
  };
}

function dispatchKey(target: EventTarget, key: string, shiftKey = false): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    shiftKey,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

function enableReactAct(): void {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
}

describe("OSA-1550 React 19 Workbench — Split Compare & Accessibility Inspector", () => {
  it("synchronizes controlled domain across two Split Compare TraceSpectrumViewer instances without echo loops", () => {
    enableReactAct();
    const { platform, renderers } = createMockPlatform();
    const timers = createManualTimers();
    const domainEvents: Array<{ readonly pane: string; readonly xMin: number; readonly xMax: number }> = [];

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    act(() => {
      root.render(
        createElement(App, {
          platform,
          initialSplitCompare: true,
          a11yDebounceMs: 50,
          a11ySetTimeout: timers.setTimeout,
          a11yClearTimeout: timers.clearTimeout,
          onTestDomainSync(pane: "primary" | "secondary", domain: ViewportDomain) {
            domainEvents.push({ pane, xMin: domain.xMin, xMax: domain.xMax });
          },
        }),
      );
    });

    const viewers = host.querySelectorAll<HTMLElement>("[data-trace-kit-viewer]");
    expect(viewers.length).toBe(2);

    const leftViewer = viewers[0]!;
    const rightViewer = viewers[1]!;
    expect(leftViewer.getAttribute("tabindex")).toBe("0");
    expect(rightViewer.getAttribute("tabindex")).toBe("0");

    // Clear initial mount records
    domainEvents.length = 0;

    // Trigger a keyboard zoom-in on the left viewer
    act(() => {
      leftViewer.focus();
      const ev = dispatchKey(leftViewer, "+");
      expect(ev.defaultPrevented).toBe(true);
    });

    // Exactly one domain change event emitted from pane A (zero echo loop from pane B)
    expect(domainEvents.length).toBe(1);
    expect(domainEvents[0]?.pane).toBe("primary");

    const expectedDomain = domainEvents[0]!;
    // Both underlying renderers received the exact synchronized domain bounds
    expect(renderers.length).toBeGreaterThanOrEqual(2);
    const leftRenderer = renderers[renderers.length - 2]!;
    const rightRenderer = renderers[renderers.length - 1]!;
    const leftLast = leftRenderer.domainHistory[leftRenderer.domainHistory.length - 1]!;
    const rightLast = rightRenderer.domainHistory[rightRenderer.domainHistory.length - 1]!;

    expect(leftLast.xMin).toBeCloseTo(expectedDomain.xMin, 6);
    expect(leftLast.xMax).toBeCloseTo(expectedDomain.xMax, 6);
    expect(rightLast.xMin).toBeCloseTo(expectedDomain.xMin, 6);
    expect(rightLast.xMax).toBeCloseTo(expectedDomain.xMax, 6);

    // Also test keyboard pan from the right viewer back to the left viewer
    act(() => {
      rightViewer.focus();
      const ev = dispatchKey(rightViewer, "ArrowRight");
      expect(ev.defaultPrevented).toBe(true);
    });

    expect(domainEvents.length).toBe(2);
    expect(domainEvents[1]?.pane).toBe("secondary");

    const leftAfterRightPan = leftRenderer.domainHistory[leftRenderer.domainHistory.length - 1]!;
    const rightAfterRightPan = rightRenderer.domainHistory[rightRenderer.domainHistory.length - 1]!;
    expect(leftAfterRightPan.xMin).toBeCloseTo(rightAfterRightPan.xMin, 6);
    expect(leftAfterRightPan.xMax).toBeCloseTo(rightAfterRightPan.xMax, 6);

    act(() => {
      root.unmount();
    });
    host.remove();
  });

  it("updates Accessibility & Keyboard Inspector live readout and table preview to match sr-only DOM after settled keyboard navigation", async () => {
    enableReactAct();
    const { platform } = createMockPlatform();
    const timers = createManualTimers();

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(
        createElement(App, {
          platform,
          a11yDebounceMs: 50,
          a11ySetTimeout: timers.setTimeout,
          a11yClearTimeout: timers.clearTimeout,
        }),
      );
      await Promise.resolve();
    });

    // Verify shortcut legend includes Shift+Arrow* 2% fine step
    const inspector = host.querySelector<HTMLElement>("[data-a11y-inspector]");
    expect(inspector).not.toBeNull();
    expect(inspector?.textContent).toContain("Shift+Arrow");
    expect(inspector?.textContent).toContain("2%");

    // Click "Focus Chart" button and verify focus moves to [data-trace-kit-viewer]
    const focusButton = host.querySelector<HTMLButtonElement>("[data-a11y-focus-chart]");
    expect(focusButton).not.toBeNull();
    await act(async () => {
      focusButton?.click();
      await Promise.resolve();
    });

    const viewer = host.querySelector<HTMLElement>("[data-trace-kit-viewer]");
    expect(viewer).not.toBeNull();
    expect(document.activeElement).toBe(viewer);

    // Dispatch keyboard pan and flush debounce timers so sr-only live region & table settle
    await act(async () => {
      const ev = dispatchKey(viewer!, "ArrowRight");
      expect(ev.defaultPrevented).toBe(true);
      await Promise.resolve();
    });

    await act(async () => {
      timers.flushAll();
      await Promise.resolve();
    });

    const srLiveEl = host.querySelector<HTMLElement>("[data-trace-kit-a11y-live]");
    const srTableEl = host.querySelector<HTMLElement>("[data-trace-kit-a11y-table]");
    const inspectorLiveEl = host.querySelector<HTMLElement>("[data-a11y-inspector-live]");
    const inspectorReasonEl = host.querySelector<HTMLElement>("[data-a11y-inspector-reason]");
    const inspectorCaptionEl = host.querySelector<HTMLElement>("[data-a11y-inspector-caption]");
    const inspectorTableEl = host.querySelector<HTMLTableElement>("[data-a11y-inspector-table]");

    expect(srLiveEl).not.toBeNull();
    expect(srTableEl).not.toBeNull();
    expect(inspectorLiveEl).not.toBeNull();
    expect(inspectorReasonEl).not.toBeNull();
    expect(inspectorCaptionEl).not.toBeNull();
    expect(inspectorTableEl).not.toBeNull();

    const srLiveText = (srLiveEl?.textContent ?? "").trim();
    expect(srLiveText.length).toBeGreaterThan(0);
    expect((inspectorLiveEl?.textContent ?? "").trim()).toBe(srLiveText);
    expect((inspectorReasonEl?.textContent ?? "").trim().toLowerCase()).toBe("keyboard");

    const srCaptionText = (srTableEl?.querySelector("caption")?.textContent ?? "").trim();
    expect(srCaptionText.length).toBeGreaterThan(0);
    expect((inspectorCaptionEl?.textContent ?? "").trim()).toBe(srCaptionText);

    const srRows = Array.from(srTableEl?.querySelectorAll("tbody tr") ?? []).map((tr) =>
      Array.from(tr.querySelectorAll("td")).map((td) => (td.textContent ?? "").trim()),
    );
    const previewRows = Array.from(inspectorTableEl?.querySelectorAll("tbody tr") ?? []).map(
      (tr) => Array.from(tr.querySelectorAll("td")).map((td) => (td.textContent ?? "").trim()),
    );

    expect(srRows.length).toBeGreaterThan(0);
    expect(previewRows).toEqual(srRows);

    // Also verify fine Shift+ArrowLeft and Home reset update reason & announcement cleanly
    await act(async () => {
      const ev = dispatchKey(viewer!, "Home");
      expect(ev.defaultPrevented).toBe(true);
      await Promise.resolve();
    });
    await act(async () => {
      timers.flushAll();
      await Promise.resolve();
    });

    const resetSrLive = (srLiveEl?.textContent ?? "").trim();
    expect((inspectorLiveEl?.textContent ?? "").trim()).toBe(resetSrLive);
    expect((inspectorReasonEl?.textContent ?? "").trim().toLowerCase()).toBe("reset");

    await act(async () => {
      root.unmount();
      await Promise.resolve();
    });
    host.remove();
  });
});
