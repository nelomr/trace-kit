// @vitest-environment happy-dom
import { createApp, h, nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ReactDemoIsland,
  type ReactIslandModule,
  type ReactIslandRoot,
} from "../.vitepress/theme/components/ReactDemoIsland.ts";

describe("ReactDemoIsland (happy-dom lifecycle)", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
    vi.restoreAllMocks();
  });

  it("dynamically mounts on client and unmounts cleanly once on route leave", async () => {
    const unmountSpy = vi.fn();
    const renderSpy = vi.fn();
    const mountSpy = vi.fn((container: HTMLElement): ReactIslandRoot => {
      renderSpy(container);
      return { unmount: unmountSpy };
    });

    const loader = vi.fn(
      (): Promise<ReactIslandModule> =>
        Promise.resolve({
          mount: mountSpy,
        }),
    );

    const app = createApp({
      render() {
        return h(ReactDemoIsland, { loader });
      },
    });

    app.mount(host);
    await nextTick();
    await Promise.resolve();
    await Promise.resolve();

    expect(loader).toHaveBeenCalledTimes(1);
    expect(mountSpy).toHaveBeenCalledTimes(1);
    expect(renderSpy).toHaveBeenCalledTimes(1);
    expect(unmountSpy).not.toHaveBeenCalled();

    app.unmount();
    expect(unmountSpy).toHaveBeenCalledTimes(1);

    // Second unmount is a no-op
    app.unmount();
    expect(unmountSpy).toHaveBeenCalledTimes(1);
  });

  it("cancels an in-flight dynamic import if unmounted before resolution", async () => {
    let resolveLoader!: (mod: ReactIslandModule) => void;
    const deferred = new Promise<ReactIslandModule>((resolve) => {
      resolveLoader = resolve;
    });

    const mountSpy = vi.fn((): ReactIslandRoot => ({ unmount: vi.fn() }));
    const loader = vi.fn(() => deferred);

    const app = createApp({
      render() {
        return h(ReactDemoIsland, { loader });
      },
    });

    app.mount(host);
    await nextTick();
    expect(loader).toHaveBeenCalledTimes(1);
    expect(mountSpy).not.toHaveBeenCalled();

    // Unmount before the dynamic import resolves
    app.unmount();

    // Now resolve the deferred dynamic import
    resolveLoader({ mount: mountSpy });
    await deferred;
    await Promise.resolve();
    await Promise.resolve();

    expect(mountSpy).not.toHaveBeenCalled();
  });

  it("mounts and unmounts the real ReactSpectrumDemo island cleanly", async () => {
    const mod = await import("../.vitepress/islands/react/ReactSpectrumDemo.ts");
    const container = document.createElement("div");
    host.appendChild(container);

    const root = mod.mount(container);
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(container.querySelector('[data-trace-kit-react-demo="spectrum"]')).not.toBeNull();

    expect(() => {
      root.unmount();
      // Idempotent second unmount
      root.unmount();
    }).not.toThrow();
  });
});
