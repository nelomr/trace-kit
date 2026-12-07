// @vitest-environment happy-dom
import { createApp, h, nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  disposeDemoResources,
  releaseContainerWebGLContexts,
  type DemoCleanupHandle,
} from "../.vitepress/theme/utils/webglCleanup.ts";
import { HeatmapLiveDemo } from "../.vitepress/theme/components/HeatmapLiveDemo.ts";
import { SpectrumLiveDemo } from "../.vitepress/theme/components/SpectrumLiveDemo.ts";
import { WaferLiveDemo } from "../.vitepress/theme/components/WaferLiveDemo.ts";

interface MockWebGLContext {
  isContextLost: () => boolean;
  getExtension: (name: string) => { loseContext: () => void } | null;
}

function attachMockWebGLContext(
  canvas: HTMLCanvasElement,
  onLose?: () => void,
): { loseContextSpy: ReturnType<typeof vi.fn>; isLost: () => boolean } {
  let lost = false;
  const loseContextSpy = vi.fn(() => {
    lost = true;
    onLose?.();
  });

  const mockGl: MockWebGLContext = {
    isContextLost: () => lost,
    getExtension: (name: string) => {
      if (name === "WEBGL_lose_context") {
        return { loseContext: loseContextSpy };
      }
      return null;
    },
  };

  Object.defineProperty(canvas, "getContext", {
    configurable: true,
    value: (contextId: string) => {
      if (contextId === "webgl2" || contextId === "webgl") {
        return mockGl;
      }
      return null;
    },
  });

  return { loseContextSpy, isLost: () => lost };
}

describe("WebGL2 & Renderer SPA Cleanup (happy-dom)", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
    vi.restoreAllMocks();
  });

  it("disposes controllers, cancels rAF, and invokes WEBGL_lose_context.loseContext on active canvases", () => {
    const container = document.createElement("div");
    const canvas = document.createElement("canvas");
    container.appendChild(canvas);
    host.appendChild(container);

    const { loseContextSpy } = attachMockWebGLContext(canvas);
    const destroySpy = vi.fn();
    const disposeSpy = vi.fn();
    const cancelRafSpy = vi.fn();

    const resources: DemoCleanupHandle = {
      container,
      rafId: 42,
      cancelAnimationFrame: cancelRafSpy,
      controllers: [{ destroy: destroySpy }, { dispose: disposeSpy }],
    };

    disposeDemoResources(resources);

    expect(cancelRafSpy).toHaveBeenCalledTimes(1);
    expect(cancelRafSpy).toHaveBeenCalledWith(42);
    expect(destroySpy).toHaveBeenCalledTimes(1);
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(loseContextSpy).toHaveBeenCalledTimes(1);
  });

  it("is strictly idempotent and skips already-lost contexts on repeated teardown", () => {
    const container = document.createElement("div");
    const canvas = document.createElement("canvas");
    container.appendChild(canvas);
    host.appendChild(container);

    const { loseContextSpy, isLost } = attachMockWebGLContext(canvas);
    const destroySpy = vi.fn();

    const resources: DemoCleanupHandle = {
      container,
      controllers: [{ destroy: destroySpy }],
    };

    disposeDemoResources(resources);
    expect(isLost()).toBe(true);
    expect(loseContextSpy).toHaveBeenCalledTimes(1);
    expect(destroySpy).toHaveBeenCalledTimes(1);

    // Second call on same handle and direct container release MUST be strict no-ops
    expect(() => {
      disposeDemoResources(resources);
    }).not.toThrow();
    expect(releaseContainerWebGLContexts(container)).toBe(0);
    expect(loseContextSpy).toHaveBeenCalledTimes(1);
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  it("leaks zero active WebGL contexts across 24 consecutive mount/unmount SPA navigation cycles", async () => {
    let activeWebGLContexts = 0;
    let totalCreatedContexts = 0;
    let totalLostContexts = 0;

    const contextMap = new WeakMap<HTMLCanvasElement, MockWebGLContext>();
    const originalDescriptor = Object.getOwnPropertyDescriptor(
      HTMLCanvasElement.prototype,
      "getContext",
    );
    const originalFn: unknown = originalDescriptor?.value;

    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      writable: true,
      value(this: HTMLCanvasElement, contextId: string): unknown {
        if (contextId === "webgl2" || contextId === "webgl") {
          let existing = contextMap.get(this);
          if (existing === undefined) {
            let lost = false;
            activeWebGLContexts += 1;
            totalCreatedContexts += 1;
            existing = {
              isContextLost: () => lost,
              getExtension: (name: string) => {
                if (name === "WEBGL_lose_context") {
                  return {
                    loseContext: () => {
                      if (!lost) {
                        lost = true;
                        activeWebGLContexts -= 1;
                        totalLostContexts += 1;
                      }
                    },
                  };
                }
                return null;
              },
            };
            contextMap.set(this, existing);
          }
          return existing;
        }
        if (typeof originalFn === "function") {
          return Reflect.apply(originalFn, this, [contextId]);
        }
        return null;
      },
    });

    try {
      const demoComponents = [SpectrumLiveDemo, WaferLiveDemo, HeatmapLiveDemo] as const;

      for (let cycle = 0; cycle < 24; cycle += 1) {
        const DemoComp = demoComponents[cycle % demoComponents.length];
        if (DemoComp === undefined) {
          continue;
        }
        const cycleHost = document.createElement("div");
        host.appendChild(cycleHost);

        const app = createApp({
          render() {
            return h(DemoComp);
          },
        });

        app.mount(cycleHost);
        await nextTick();

        // Simulate active WebGL2 canvases inside the mounted demo canvas host
        const canvases = cycleHost.querySelectorAll("canvas");
        if (canvases.length === 0) {
          const canvasHost =
            cycleHost.querySelector(".tk-demo-canvas-host") ?? cycleHost.firstElementChild;
          const syntheticCanvas = document.createElement("canvas");
          canvasHost?.appendChild(syntheticCanvas);
          syntheticCanvas.getContext("webgl2");
        } else {
          for (const canvas of canvases) {
            canvas.getContext("webgl2");
          }
        }

        app.unmount();
        cycleHost.remove();
      }
    } finally {
      if (originalDescriptor !== undefined) {
        Object.defineProperty(HTMLCanvasElement.prototype, "getContext", originalDescriptor);
      }
    }

    expect(totalCreatedContexts).toBeGreaterThanOrEqual(24);
    expect(totalLostContexts).toBe(totalCreatedContexts);
    expect(activeWebGLContexts).toBe(0);
  });
});
