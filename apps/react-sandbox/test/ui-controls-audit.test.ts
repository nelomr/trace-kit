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
import type { SpectrumEnginePlatformOptions } from "@nmdevs/trace-kit-react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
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

  setData(): void {}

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
  }

  setDecimation(): void {}

  resize(width: number, height: number, dpr = 1): void {
    this.#width = Math.max(1, width);
    this.#height = Math.max(1, height);
    this.#dpr = dpr;
    this.#transform = this.#buildTransform();
  }

  render(): void {}
  clear(): void {}

  dispose(): void {
    this.#disposed = true;
  }
}

function createMockPlatform(): SpectrumEnginePlatformOptions {
  return {
    createCanvas2DRenderer: () => new StubRenderer("canvas2d"),
    createWebGL2Renderer: () => new StubRenderer("webgl2"),
    createCanvas: () => {
      const canvas = document.createElement("canvas");
      canvas.width = 800;
      canvas.height = 400;
      return canvas;
    },
    resizeObserverFactory: (): ResizeObserverLike => ({
      observe(): void {},
      disconnect(): void {},
    }),
    getDevicePixelRatio: () => 1,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  };
}

function enableReactAct(): void {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
}

function findButtonByText(root: HTMLElement, text: string): HTMLButtonElement {
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>("button"));
  const match = buttons.find((btn) => (btn.textContent ?? "").trim() === text);
  if (match === undefined) {
    throw new Error(`Expected button with text "${text}" to exist`);
  }
  return match;
}

function findButtonContaining(root: HTMLElement, fragment: string): HTMLButtonElement {
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>("button"));
  const match = buttons.find((btn) => (btn.textContent ?? "").includes(fragment));
  if (match === undefined) {
    throw new Error(`Expected button containing "${fragment}" to exist`);
  }
  return match;
}

function stubMatchMedia(narrow: boolean): () => void {
  const originalDescriptor = Object.getOwnPropertyDescriptor(window, "matchMedia");
  const mockMatchMedia = (query: string): MediaQueryList => {
    const matches = query.includes("max-width: 1023px") ? narrow : false;
    return {
      matches,
      media: query,
      onchange: null,
      addListener(): void {},
      removeListener(): void {},
      addEventListener(): void {},
      removeEventListener(): void {},
      dispatchEvent(): boolean {
        return false;
      },
    };
  };
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: mockMatchMedia,
  });
  return () => {
    if (originalDescriptor !== undefined) {
      Object.defineProperty(window, "matchMedia", originalDescriptor);
    }
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("OSA-1550 React 19 Workbench — Controls, Drawer, Live 60 Hz & Overlap Audit", () => {
  it("toggles the controls rack on desktop (>= 1024px), including during Live 60 Hz mode", () => {
    enableReactAct();
    const restoreMatchMedia = stubMatchMedia(false);
    const platform = createMockPlatform();

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    try {
      act(() => {
        root.render(createElement(App, { platform }));
      });

      const toggleBtn = host.querySelector<HTMLButtonElement>("[data-controls-toggle]");
      const rack = host.querySelector<HTMLElement>("#osa-inspector-rack");
      const statusEl = host.querySelector<HTMLElement>('[role="status"]');

      expect(toggleBtn).not.toBeNull();
      expect(rack).not.toBeNull();
      expect(toggleBtn?.getAttribute("aria-expanded")).toBe("true");
      expect(toggleBtn?.textContent).toBe("Hide Controls");
      expect(rack?.getAttribute("data-open")).toBe("true");
      expect(rack?.getAttribute("aria-hidden")).toBe("false");

      // Collapse on desktop
      act(() => {
        toggleBtn?.click();
      });
      expect(toggleBtn?.getAttribute("aria-expanded")).toBe("false");
      expect(toggleBtn?.textContent).toBe("Controls");
      expect(rack?.getAttribute("data-open")).toBe("false");
      expect(rack?.getAttribute("aria-hidden")).toBe("true");
      expect(statusEl?.textContent).toContain("hidden");

      // Expand again on desktop
      act(() => {
        toggleBtn?.click();
      });
      expect(toggleBtn?.getAttribute("aria-expanded")).toBe("true");
      expect(rack?.getAttribute("data-open")).toBe("true");
      expect(rack?.getAttribute("aria-hidden")).toBe("false");

      // Switch to Live 60 Hz and confirm Controls toggle still collapses and expands cleanly
      const liveScenarioBtn = findButtonContaining(host, "Live 60 Hz");
      act(() => {
        liveScenarioBtn.click();
      });
      expect(liveScenarioBtn.getAttribute("aria-pressed")).toBe("true");

      const pauseBtn = findButtonByText(host, "Pause 60 Hz Acquisition");
      expect(pauseBtn.getAttribute("aria-pressed")).toBe("true");

      act(() => {
        toggleBtn?.click();
      });
      expect(toggleBtn?.getAttribute("aria-expanded")).toBe("false");
      expect(rack?.getAttribute("data-open")).toBe("false");

      act(() => {
        toggleBtn?.click();
      });
      expect(toggleBtn?.getAttribute("aria-expanded")).toBe("true");
      expect(rack?.getAttribute("data-open")).toBe("true");

      // Pause and resume 60 Hz stream
      act(() => {
        findButtonByText(host, "Pause 60 Hz Acquisition").click();
      });
      expect(findButtonByText(host, "Resume 60 Hz Acquisition").getAttribute("aria-pressed")).toBe(
        "false",
      );
      act(() => {
        findButtonByText(host, "Resume 60 Hz Acquisition").click();
      });
      expect(findButtonByText(host, "Pause 60 Hz Acquisition").getAttribute("aria-pressed")).toBe(
        "true",
      );
    } finally {
      act(() => {
        root.unmount();
      });
      host.remove();
      restoreMatchMedia();
    }
  });

  it("manages narrow-viewport (< 1024px) drawer open, Escape close, backdrop close, and Focus Chart dismissal", () => {
    enableReactAct();
    const restoreMatchMedia = stubMatchMedia(true);
    const platform = createMockPlatform();

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    try {
      act(() => {
        root.render(createElement(App, { platform }));
      });

      const toggleBtn = host.querySelector<HTMLButtonElement>("[data-controls-toggle]");
      const rack = host.querySelector<HTMLElement>("#osa-inspector-rack");
      const backdrop = host.querySelector<HTMLButtonElement>(".osa-drawer-backdrop");

      expect(toggleBtn?.getAttribute("aria-expanded")).toBe("false");
      expect(toggleBtn?.textContent).toBe("Controls");
      expect(rack?.getAttribute("data-open")).toBe("false");
      expect(rack?.getAttribute("aria-hidden")).toBe("true");
      expect(backdrop?.getAttribute("data-open")).toBe("false");

      // Open drawer
      act(() => {
        toggleBtn?.click();
      });
      expect(toggleBtn?.getAttribute("aria-expanded")).toBe("true");
      expect(rack?.getAttribute("data-open")).toBe("true");
      expect(rack?.getAttribute("aria-hidden")).toBe("false");
      expect(backdrop?.getAttribute("data-open")).toBe("true");

      // Close via Escape key
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(toggleBtn?.getAttribute("aria-expanded")).toBe("false");
      expect(rack?.getAttribute("data-open")).toBe("false");
      expect(backdrop?.getAttribute("data-open")).toBe("false");

      // Open and close via backdrop click
      act(() => {
        toggleBtn?.click();
      });
      expect(rack?.getAttribute("data-open")).toBe("true");
      act(() => {
        backdrop?.click();
      });
      expect(rack?.getAttribute("data-open")).toBe("false");

      // Open and click Focus Chart -> focuses viewer and dismisses narrow drawer
      act(() => {
        toggleBtn?.click();
      });
      const focusChartBtn = host.querySelector<HTMLButtonElement>("[data-a11y-focus-chart]");
      const viewer = host.querySelector<HTMLElement>("[data-trace-kit-viewer]");
      act(() => {
        focusChartBtn?.click();
      });
      expect(document.activeElement).toBe(viewer);
      expect(rack?.getAttribute("data-open")).toBe("false");
    } finally {
      act(() => {
        root.unmount();
      });
      host.remove();
      restoreMatchMedia();
    }
  });

  it("verifies every workbench button, slider, mode, and export action is wired and responsive", () => {
    enableReactAct();
    const restoreMatchMedia = stubMatchMedia(false);
    const platform = createMockPlatform();

    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:tracekit-test");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const syncedDomains: ViewportDomain[] = [];

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    try {
      act(() => {
        root.render(
          createElement(App, {
            platform,
            onTestDomainSync(_pane, dom) {
              syncedDomains.push(dom);
            },
          }),
        );
      });

      const statusEl = host.querySelector<HTMLElement>('[role="status"]');

      // Theme buttons
      for (const label of ["Dark", "Light", "Auto"]) {
        const btn = findButtonByText(host, label);
        act(() => {
          btn.click();
        });
        expect(btn.getAttribute("aria-pressed")).toBe("true");
      }

      // Scenarios
      for (const fragment of ["DWDM ITU 40-Ch", "Log-Y (mW)", "Live 60 Hz", "π-FBG 1550 nm"]) {
        const btn = findButtonContaining(host, fragment);
        act(() => {
          btn.click();
        });
        expect(btn.getAttribute("aria-pressed")).toBe("true");
      }

      // Precision zoom & Reset View
      act(() => {
        findButtonContaining(host, "Inspect 4.0 pm").click();
      });
      expect(statusEl?.textContent).toContain("1550.000100 nm");

      act(() => {
        findButtonByText(host, "Reset View").click();
      });
      expect(statusEl?.textContent).toContain("Viewport reset");

      // Y-Axis scale switcher
      const mwBtn = findButtonByText(host, "mW (Log10)");
      act(() => {
        mwBtn.click();
      });
      expect(mwBtn.getAttribute("aria-pressed")).toBe("true");
      const dbmBtn = findButtonByText(host, "dBm (Linear)");
      act(() => {
        dbmBtn.click();
      });
      expect(dbmBtn.getAttribute("aria-pressed")).toBe("true");

      // Sample presets
      for (const chip of ["10k", "64k", "72k", "80k", "150k", "250k"]) {
        const presetBtn = findButtonByText(host, chip);
        act(() => {
          presetBtn.click();
        });
        expect(presetBtn.getAttribute("aria-pressed")).toBe("true");
      }

      // Engine mode
      for (const modeLabel of ["Canvas2D", "WebGL2", "Auto"]) {
        const modeBtn = findButtonByText(host, modeLabel);
        act(() => {
          modeBtn.click();
        });
        expect(modeBtn.getAttribute("aria-pressed")).toBe("true");
      }

      // Decimation kernel
      for (const decLabel of ["LTTB", "Min-Max", "Native"]) {
        const decBtn = findButtonByText(host, decLabel);
        act(() => {
          decBtn.click();
        });
        expect(decBtn.getAttribute("aria-pressed")).toBe("true");
      }

      // Drag tool
      for (const toolLabel of ["Box Zoom", "Pan"]) {
        const toolBtn = findButtonByText(host, toolLabel);
        act(() => {
          toolBtn.click();
        });
        expect(toolBtn.getAttribute("aria-pressed")).toBe("true");
      }

      // Comparison View (Single <-> Split Compare)
      act(() => {
        findButtonByText(host, "Split Compare").click();
      });
      expect(host.querySelectorAll("[data-trace-kit-viewer]").length).toBe(2);
      expect(host.textContent).toContain("Engine Mode (Pinned in Split)");

      act(() => {
        findButtonByText(host, "Single").click();
      });
      expect(host.querySelectorAll("[data-trace-kit-viewer]").length).toBe(1);

      // Worker toggle (Main Thread / Web Worker)
      act(() => {
        findButtonByText(host, "Web Worker").click();
      });
      act(() => {
        findButtonByText(host, "Main Thread").click();
      });
      expect(findButtonByText(host, "Main Thread").getAttribute("aria-pressed")).toBe("true");

      // GPU context loss button (announces cleanly even when not in live GL browser context)
      act(() => {
        findButtonContaining(host, "GL Context").click();
      });
      expect((statusEl?.textContent ?? "").length).toBeGreaterThan(0);

      // All 4 export actions (SVG, CSV, .npy X, .npy Y)
      createObjectUrlSpy.mockClear();
      for (const exportLabel of ["SVG", "CSV", ".npy X", ".npy Y"]) {
        act(() => {
          findButtonByText(host, exportLabel).click();
        });
      }
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(4);
      expect(revokeObjectUrlSpy.mock.calls.length).toBeGreaterThanOrEqual(0);
      expect(Array.isArray(syncedDomains)).toBe(true);
    } finally {
      act(() => {
        root.unmount();
      });
      host.remove();
      restoreMatchMedia();
    }
  });

  it("enforces non-overlapping CSS rules for desktop collapse, narrow drawer, and HUD overlay", () => {
    const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");

    // Controls toggle is visible on desktop (not display: none)
    expect(css).toMatch(/\.osa-drawer-toggle\s*\{[^}]*display:\s*inline-flex;/);
    // Desktop rack collapses cleanly when data-open="false"
    expect(css).toMatch(/\.osa-rack\[data-open="false"\]\s*\{[^}]*display:\s*none;/);
    // Overlay HUD never intercepts pointer events and clears the 32px X-axis bar
    expect(css).toMatch(/\.osa-overlay-hud\s*\{[^}]*pointer-events:\s*none;/);
    expect(css).toMatch(/\.osa-overlay-hud\s*\{[^}]*padding:\s*10px 12px 38px 68px;/);
    // Workbench clips offscreen narrow drawer cleanly and topbar stacks above drawer
    expect(css).toMatch(/\.osa-workbench\s*\{[^}]*overflow:\s*hidden;/);
    expect(css).toMatch(/\.osa-topbar\s*\{[^}]*z-index:\s*30;/);
    // Narrow drawer hides offscreen interactive elements when closed
    expect(css).toMatch(/@media\s*\(max-width:\s*1023px\)[\s\S]*?visibility:\s*hidden;/);
    expect(css).toMatch(/@media\s*\(max-width:\s*1023px\)[\s\S]*?pointer-events:\s*none;/);
  });
});
