// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createViewportTransform,
  type TraceCollection,
  type ViewportTransform,
} from "@nmdevs/trace-kit-core";
import type { FigureRenderer, FigureRendererKind } from "@nmdevs/trace-kit-renderers";
import type { ResizeObserverLike, ViewportDomain } from "@nmdevs/trace-kit-renderers/controller";
import type { SpectrumEnginePlatformOptions } from "@nmdevs/trace-kit-vue";
import { createApp, h, nextTick } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";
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

function createMockPlatform(): SpectrumEnginePlatformOptions {
  const createStubCanvas = (): HTMLCanvasElement => {
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 400;
    return canvas;
  };

  return {
    createCanvas2DRenderer: () => new StubRenderer("canvas2d"),
    createWebGL2Renderer: () => new StubRenderer("webgl2"),
    createCanvas: createStubCanvas,
    resizeObserverFactory: (): ResizeObserverLike => ({
      observe(): void {},
      disconnect(): void {},
    }),
    getDevicePixelRatio: () => 1,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  };
}

interface MediaQueryController {
  setNarrow(matches: boolean): void;
  restore(): void;
}

function stubMatchMedia(initialNarrow: boolean): MediaQueryController {
  const originalDescriptor = Object.getOwnPropertyDescriptor(window, "matchMedia");
  let narrowMatches = initialNarrow;
  const narrowListeners = new Set<EventListener>();

  const mockMatchMedia = (query: string): MediaQueryList => {
    const isNarrowQuery = query.includes("max-width: 960px");
    const mql: MediaQueryList = {
      media: query,
      get matches(): boolean {
        if (isNarrowQuery) return narrowMatches;
        return false;
      },
      onchange: null,
      addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
        if (type === "change" && isNarrowQuery && typeof listener === "function") {
          narrowListeners.add(listener);
        }
      },
      removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
        if (type === "change" && isNarrowQuery && typeof listener === "function") {
          narrowListeners.delete(listener);
        }
      },
      addListener(): void {},
      removeListener(): void {},
      dispatchEvent(): boolean {
        return true;
      },
    };
    return mql;
  };

  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: mockMatchMedia,
  });

  return {
    setNarrow(matches: boolean): void {
      narrowMatches = matches;
      const ev = new Event("change");
      Object.defineProperty(ev, "matches", { value: matches });
      Object.defineProperty(ev, "media", { value: "(max-width: 960px)" });
      for (const listener of narrowListeners) {
        listener(ev);
      }
    },
    restore(): void {
      if (originalDescriptor !== undefined) {
        Object.defineProperty(window, "matchMedia", originalDescriptor);
      }
    },
  };
}

function findButtonByText(root: HTMLElement, text: string): HTMLButtonElement {
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>("button"));
  const found = buttons.find((btn) => (btn.textContent ?? "").trim() === text);
  if (found === undefined) {
    throw new Error(`Expected button with exact text "${text}"`);
  }
  return found;
}

function findButtonContaining(root: HTMLElement, substring: string): HTMLButtonElement {
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>("button"));
  const found = buttons.find((btn) => (btn.textContent ?? "").includes(substring));
  if (found === undefined) {
    throw new Error(`Expected button containing "${substring}"`);
  }
  return found;
}

describe("Vue Sandbox UI Controls, Live Mode & Layout Audit", () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
    vi.restoreAllMocks();
  });

  async function mountSandbox(initialNarrow = false): Promise<{
    host: HTMLDivElement;
    media: MediaQueryController;
  }> {
    const media = stubMatchMedia(initialNarrow);
    cleanups.push(() => media.restore());

    const meta = document.createElement("meta");
    meta.name = "color-scheme";
    meta.content = "light dark";
    document.head.appendChild(meta);
    cleanups.push(() => meta.remove());

    const host = document.createElement("div");
    document.body.appendChild(host);
    const platform = createMockPlatform();
    const app = createApp({
      render() {
        return h(App, { platform });
      },
    });
    app.mount(host);
    cleanups.push(() => {
      app.unmount();
      host.remove();
    });

    await nextTick();
    return { host, media };
  }

  it("toggles the Controls rack cleanly on desktop viewports, including in Live 60 Hz mode", async () => {
    const { host } = await mountSandbox(false);

    const toggleBtn = host.querySelector<HTMLButtonElement>(".osa-drawer-toggle");
    const rack = host.querySelector<HTMLElement>("#osa-inspector-rack");
    const status = host.querySelector<HTMLElement>('[role="status"]');

    expect(toggleBtn).not.toBeNull();
    expect(rack).not.toBeNull();

    // Desktop starts open with accurate aria-expanded & visible rack
    expect(toggleBtn!.getAttribute("aria-expanded")).toBe("true");
    expect(toggleBtn!.textContent?.trim()).toBe("Hide Controls");
    expect(rack!.getAttribute("data-open")).toBe("true");
    expect(rack!.getAttribute("aria-hidden")).toBeNull();

    // Switch to Live 60 Hz mode
    const liveBtn = findButtonContaining(host, "Live 60 Hz");
    liveBtn.click();
    await nextTick();
    expect(liveBtn.getAttribute("aria-pressed")).toBe("true");

    // Clicking Controls button in Live 60 Hz hides the rack
    toggleBtn!.click();
    await nextTick();
    expect(toggleBtn!.getAttribute("aria-expanded")).toBe("false");
    expect(toggleBtn!.textContent?.trim()).toBe("Controls");
    expect(rack!.getAttribute("data-open")).toBe("false");
    expect(rack!.getAttribute("aria-hidden")).toBe("true");
    expect(status!.textContent).toContain("Controls rack hidden");

    // Clicking Controls button again re-opens the rack
    toggleBtn!.click();
    await nextTick();
    expect(toggleBtn!.getAttribute("aria-expanded")).toBe("true");
    expect(toggleBtn!.textContent?.trim()).toBe("Hide Controls");
    expect(rack!.getAttribute("data-open")).toBe("true");
    expect(rack!.getAttribute("aria-hidden")).toBeNull();
    expect(status!.textContent).toContain("Controls rack opened");
  });

  it("opens and closes the Controls drawer on narrow viewports via toggle, backdrop click, and Escape", async () => {
    const { host } = await mountSandbox(true);

    const toggleBtn = host.querySelector<HTMLButtonElement>(".osa-drawer-toggle")!;
    const rack = host.querySelector<HTMLElement>("#osa-inspector-rack")!;
    const backdrop = host.querySelector<HTMLElement>(".osa-drawer-backdrop")!;

    // Narrow starts closed
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    expect(toggleBtn.textContent?.trim()).toBe("Controls");
    expect(rack.getAttribute("data-open")).toBe("false");
    expect(backdrop.getAttribute("data-open")).toBe("false");

    // Click Controls -> opens drawer + backdrop
    toggleBtn.click();
    await nextTick();
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
    expect(rack.getAttribute("data-open")).toBe("true");
    expect(backdrop.getAttribute("data-open")).toBe("true");

    // Click backdrop -> closes drawer
    backdrop.click();
    await nextTick();
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    expect(rack.getAttribute("data-open")).toBe("false");
    expect(backdrop.getAttribute("data-open")).toBe("false");

    // Open again and press Escape -> closes drawer and restores focus to toggle button
    toggleBtn.click();
    await nextTick();
    expect(rack.getAttribute("data-open")).toBe("true");

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await nextTick();
    expect(rack.getAttribute("data-open")).toBe("false");
    expect(document.activeElement).toBe(toggleBtn);
  });

  it("verifies every button, preset, slider, mode, and export action mutates real state/DOM", async () => {
    const { host } = await mountSandbox(false);
    const status = host.querySelector<HTMLElement>('[role="status"]')!;

    // 1. Theme buttons: Auto / Dark / Light
    const darkBtn = findButtonByText(host, "Dark");
    darkBtn.click();
    await nextTick();
    expect(darkBtn.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content).toBe("dark");

    const lightBtn = findButtonByText(host, "Light");
    lightBtn.click();
    await nextTick();
    expect(lightBtn.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content).toBe("light");

    const autoBtn = findButtonByText(host, "Auto");
    autoBtn.click();
    await nextTick();
    expect(autoBtn.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content).toBe("light dark");

    // 2. FBG precision notch zoom button
    const notchBtn = findButtonContaining(host, "Inspect 4.0 pm");
    notchBtn.click();
    await nextTick();
    expect(status.textContent).toContain("Zoomed to 4.0 pm");

    // 3. Reset View button
    const resetBtn = findButtonByText(host, "Reset View");
    resetBtn.click();
    await nextTick();
    expect(status.textContent).toContain("Viewport reset to home domain");

    // 4. Scenarios: DWDM -> Live 60 Hz (Pause/Resume) -> Log-Y (mW) -> FBG
    const dwdmBtn = findButtonContaining(host, "DWDM ITU 40-Ch");
    dwdmBtn.click();
    await nextTick();
    expect(dwdmBtn.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector(".osa-legend-strip")).not.toBeNull();

    const liveBtn = findButtonContaining(host, "Live 60 Hz");
    liveBtn.click();
    await nextTick();
    expect(liveBtn.getAttribute("aria-pressed")).toBe("true");
    const pauseBtn = findButtonByText(host, "Pause 60 Hz Acquisition");
    expect(pauseBtn.getAttribute("aria-pressed")).toBe("true");
    pauseBtn.click();
    await nextTick();
    const resumeBtn = findButtonByText(host, "Resume 60 Hz Acquisition");
    expect(resumeBtn.getAttribute("aria-pressed")).toBe("false");
    resumeBtn.click();
    await nextTick();
    expect(findButtonByText(host, "Pause 60 Hz Acquisition").getAttribute("aria-pressed")).toBe("true");

    const logBtn = findButtonContaining(host, "Log-Y (mW)");
    logBtn.click();
    await nextTick();
    expect(logBtn.getAttribute("aria-pressed")).toBe("true");
    expect(findButtonByText(host, "mW (Log10)").getAttribute("aria-pressed")).toBe("true");

    // 5. Y-Axis Power Unit toggle
    const dbmBtn = findButtonByText(host, "dBm (Linear)");
    dbmBtn.click();
    await nextTick();
    expect(dbmBtn.getAttribute("aria-pressed")).toBe("true");
    expect(status.textContent).toContain("linear logarithmic power (dBm)");

    const mwBtn = findButtonByText(host, "mW (Log10)");
    mwBtn.click();
    await nextTick();
    expect(mwBtn.getAttribute("aria-pressed")).toBe("true");
    expect(status.textContent).toContain("Log10 optical power (mW)");

    // 6. Sample density slider & all 6 presets
    const slider = host.querySelector<HTMLInputElement>("#osa-sample-slider")!;
    slider.value = "100000";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
    expect(slider.value).toBe("100000");

    for (const chip of ["10k", "64k", "72k", "80k", "150k", "250k"]) {
      const presetBtn = findButtonByText(host, chip);
      presetBtn.click();
      await nextTick();
      expect(presetBtn.getAttribute("aria-pressed")).toBe("true");
    }

    // 7. Engine Mode buttons
    for (const label of ["Canvas2D", "WebGL2", "Auto"]) {
      const btn = findButtonByText(host, label);
      btn.click();
      await nextTick();
      expect(btn.getAttribute("aria-pressed")).toBe("true");
    }

    // 8. Decimation Kernel buttons
    for (const label of ["LTTB", "Min-Max", "Native"]) {
      const btn = findButtonByText(host, label);
      btn.click();
      await nextTick();
      expect(btn.getAttribute("aria-pressed")).toBe("true");
    }

    // 9. Primary Drag Tool buttons
    for (const label of ["Box Zoom", "Pan"]) {
      const btn = findButtonByText(host, label);
      btn.click();
      await nextTick();
      expect(btn.getAttribute("aria-pressed")).toBe("true");
    }

    // 10. Comparison View (Single / Split Compare)
    const splitBtn = findButtonByText(host, "Split Compare");
    splitBtn.click();
    await nextTick();
    expect(splitBtn.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelectorAll("[data-trace-kit-viewer]").length).toBe(2);

    const singleBtn = findButtonByText(host, "Single");
    singleBtn.click();
    await nextTick();
    expect(singleBtn.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelectorAll("[data-trace-kit-viewer]").length).toBe(1);

    // 11. Off-Main-Thread Worker buttons (graceful fallback if Worker unavailable)
    const workerBtn = findButtonByText(host, "Web Worker");
    expect(() => workerBtn.click()).not.toThrow();
    await nextTick();
    const mainThreadBtn = findButtonByText(host, "Main Thread");
    mainThreadBtn.click();
    await nextTick();
    expect(mainThreadBtn.getAttribute("aria-pressed")).toBe("true");

    // 12. Lose GL Context button (safe click even when active engine is Canvas2D or stubbed)
    const glBtn = findButtonContaining(host, "GL Context");
    glBtn.click();
    await nextTick();
    expect(status.textContent.length).toBeGreaterThan(0);

    // 13. Export buttons (SVG, CSV, .npy X, .npy Y)
    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:tracekit-test");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    for (const label of ["SVG", "CSV", ".npy X", ".npy Y"]) {
      const exportBtn = findButtonByText(host, label);
      exportBtn.click();
      await nextTick();
    }
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(4);
  });

  it("enforces non-overlapping CSS layout and Controls toggle visibility contracts", () => {
    const cssPath = resolve(import.meta.dirname, "../src/styles.css");
    const css = readFileSync(cssPath, "utf8");

    // Controls toggle button must never be hidden via display: none
    expect(css).not.toMatch(/\.osa-drawer-toggle\s*\{[^}]*display\s*:\s*none/);
    expect(css).toMatch(/\.tk-btn\.osa-drawer-toggle\s*\{[^}]*display\s*:\s*inline-flex/);

    // Desktop rack collapse rule must exist
    expect(css).toMatch(/\.osa-rack\[data-open="false"\]\s*\{[^}]*display\s*:\s*none/);

    // Workbench must clip offscreen narrow drawer
    expect(css).toMatch(/\.osa-workbench\s*\{[^}]*overflow\s*:\s*hidden/);

    // Overlay HUD must be pointer-events: none and clear the 32px X-axis tick gutter
    expect(css).toMatch(/\.osa-overlay-hud\s*\{[^}]*pointer-events\s*:\s*none/);
    expect(css).toMatch(/\.osa-overlay-hud\s*\{[^}]*padding\s*:\s*10px\s+12px\s+38px\s+68px/);

    // Narrow drawer backdrop sits strictly under the drawer (z-index 30 < 40)
    expect(css).toMatch(/\.osa-drawer-backdrop\s*\{[^}]*z-index\s*:\s*30/);
    expect(css).toMatch(/\.osa-rack\s*\{[^}]*z-index\s*:\s*40/);
  });
});
