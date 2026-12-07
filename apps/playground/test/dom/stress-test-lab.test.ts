import { describe, expect, it, vi } from "vitest";
import { Pane } from "tweakpane";
import {
  createViewportTransform,
  type DecimationSelection,
  type SpectrumDataPayload,
  type ViewportTransform,
} from "@nmdevs/trace-kit-core";
import type { FigureRenderer, FigureRendererKind } from "@nmdevs/trace-kit-renderers";
import {
  FrameTelemetryRing,
  STRESS_TELEMETRY_SCHEMA_VERSION,
  TtfpTracker,
  createFramePercentileSnapshot,
  serializeStressTelemetry,
  type StressTelemetrySnapshot,
} from "../../src/views/stress-test-lab/telemetry.js";
import {
  mountStressTestLab,
  type StressTestLabViewOptions,
} from "../../src/views/stress-test-lab/mount.js";
import { asRoutePath } from "../../src/shell/view.js";
import { resolveView } from "../../src/shell/registry.js";
import { mount as mountHome } from "../../src/views/home/mount.js";

class FakeRenderer implements FigureRenderer {
  readonly kind: FigureRendererKind;
  #disposed = false;
  #width = 800;
  #height = 420;
  #dpr = 1;
  #xMin = 1550;
  #xMax = 1570;
  #yMin = -0.2;
  #yMax = 1.2;
  #transform: ViewportTransform;
  disposeCount = 0;
  renderCount = 0;
  lastPayload: SpectrumDataPayload | null = null;
  readonly decimationHistory: Array<DecimationSelection | undefined> = [];

  constructor(kind: FigureRendererKind) {
    this.kind = kind;
    this.#transform = this.#computeTransform();
  }

  #computeTransform(): ViewportTransform {
    return createViewportTransform({
      cssWidth: this.#width,
      cssHeight: this.#height,
      dpr: this.#dpr,
      insetLeft: 48,
      insetRight: 16,
      insetTop: 16,
      insetBottom: 32,
      xDomainMin: this.#xMin,
      xDomainMax: this.#xMax,
      yDomainMin: this.#yMin,
      yDomainMax: this.#yMax,
      xOrigin: 1550,
    });
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  get transform(): ViewportTransform {
    return this.#transform;
  }

  setData(payload: SpectrumDataPayload): void {
    this.lastPayload = payload;
  }

  setTraces(): void {}

  setDomain(xMin: number, xMax: number, yMin: number, yMax: number): void {
    this.#xMin = xMin;
    this.#xMax = xMax;
    this.#yMin = yMin;
    this.#yMax = yMax;
    this.#transform = this.#computeTransform();
  }

  resize(width: number, height: number, dpr: number): void {
    this.#width = width;
    this.#height = height;
    this.#dpr = dpr;
    this.#transform = this.#computeTransform();
  }

  render(): void {
    this.renderCount += 1;
  }

  clear(): void {}

  setDecimation(selection: DecimationSelection | undefined): void {
    this.decimationHistory.push(selection);
  }

  dispose(): void {
    this.disposeCount += 1;
    this.#disposed = true;
  }
}

interface MockRafQueue {
  readonly scheduledIds: number[];
  readonly cancelledIds: number[];
  readonly pendingCount: () => number;
  readonly raf: (cb: FrameRequestCallback) => number;
  readonly caf: (id: number) => void;
  readonly flushNext: (timestamp: number) => boolean;
}

function createMockRafQueue(): MockRafQueue {
  let nextId = 1;
  const callbacks = new Map<number, FrameRequestCallback>();
  const scheduledIds: number[] = [];
  const cancelledIds: number[] = [];

  return {
    scheduledIds,
    cancelledIds,
    pendingCount: () => callbacks.size,
    raf(cb: FrameRequestCallback): number {
      const id = nextId;
      nextId += 1;
      scheduledIds.push(id);
      callbacks.set(id, cb);
      return id;
    },
    caf(id: number): void {
      cancelledIds.push(id);
      callbacks.delete(id);
    },
    flushNext(timestamp: number): boolean {
      const entry = callbacks.entries().next();
      if (entry.done) return false;
      const [id, cb] = entry.value;
      callbacks.delete(id);
      cb(timestamp);
      return true;
    },
  };
}

describe("TtfpTracker deterministic second-rAF timing", () => {
  it("resolves only on the second rAF after initial render returns", () => {
    let clockMs = 100.0;
    const queue = createMockRafQueue();
    const tracker = new TtfpTracker({
      now: () => clockMs,
      raf: queue.raf,
      caf: queue.caf,
    });

    const resolvedValues: number[] = [];
    tracker.markStart();
    expect(tracker.ttfpMs).toBeNull();

    // Simulate synchronous initial render finishing at t = 104.0
    clockMs = 104.0;
    tracker.onFirstRenderComplete((ms) => {
      resolvedValues.push(ms);
    });
    expect(tracker.ttfpMs).toBeNull();
    expect(tracker.pending).toBe(true);
    expect(resolvedValues).toEqual([]);

    // First rAF fires at t = 116.0 -> still unresolved
    clockMs = 116.0;
    expect(queue.flushNext(clockMs)).toBe(true);
    expect(tracker.ttfpMs).toBeNull();
    expect(tracker.pending).toBe(true);
    expect(resolvedValues).toEqual([]);

    // Second rAF fires at t = 132.5 -> resolves to 32.5 ms
    clockMs = 132.5;
    expect(queue.flushNext(clockMs)).toBe(true);
    expect(tracker.ttfpMs).toBe(32.5);
    expect(tracker.resolved).toBe(true);
    expect(tracker.pending).toBe(false);
    expect(resolvedValues).toEqual([32.5]);
  });

  it("cancels pending rAF callbacks when cancelled before the second rAF", () => {
    let clockMs = 50.0;
    const queue = createMockRafQueue();
    const tracker = new TtfpTracker({
      now: () => clockMs,
      raf: queue.raf,
      caf: queue.caf,
    });

    const resolvedValues: number[] = [];
    tracker.markStart();
    clockMs = 53.0;
    tracker.onFirstRenderComplete((ms) => {
      resolvedValues.push(ms);
    });

    // Advance through rAF #1, then cancel before rAF #2
    clockMs = 66.0;
    queue.flushNext(clockMs);
    expect(queue.pendingCount()).toBe(1);

    tracker.cancel();
    expect(queue.pendingCount()).toBe(0);
    expect(tracker.pending).toBe(false);
    expect(tracker.ttfpMs).toBeNull();
    expect(resolvedValues).toEqual([]);
  });
});

describe("Stress telemetry JSON export schema", () => {
  it("serializes a valid trace-kit.stress-telemetry/v1 snapshot matching live state", () => {
    const ring = new FrameTelemetryRing(128);
    for (let i = 0; i < 64; i += 1) {
      ring.push(2.0 + (i % 10) * 0.5);
    }
    const percentiles = createFramePercentileSnapshot();
    ring.readSnapshot(percentiles);

    const rawJson = serializeStressTelemetry({
      capturedAt: "2026-12-07T10:00:00.000Z",
      preset: "fano",
      sampleCount: 250_000,
      requestedMode: "auto",
      activeKind: "webgl2",
      decimationAlgorithm: "lttb",
      ttfpMs: 24.8,
      windowSize: ring.capacity,
      percentiles,
      framesRendered: 65,
      engineSwaps: 1,
      activeSamples: 250_000,
      viewportWidth: 1280,
      viewportHeight: 720,
      dpr: 2,
      crossOriginIsolated: false,
    });

    const parsed = JSON.parse(rawJson) as StressTelemetrySnapshot;
    expect(parsed.schemaVersion).toBe(STRESS_TELEMETRY_SCHEMA_VERSION);
    expect(parsed.capturedAt).toBe("2026-12-07T10:00:00.000Z");
    expect(parsed.preset).toBe("fano");
    expect(parsed.sampleCount).toBe(250_000);
    expect(parsed.engine).toEqual({
      requestedMode: "auto",
      activeKind: "webgl2",
      decimationAlgorithm: "lttb",
    });
    expect(parsed.ttfp.ms).toBe(24.8);
    expect(parsed.ttfp.excludesCompositorPresentationLatency).toBe(true);
    expect(parsed.ttfp.methodology.toLowerCase()).toContain("compositor");
    expect(parsed.frameTiming.unit).toBe("ms");
    expect(parsed.frameTiming.windowSize).toBe(128);
    expect(parsed.frameTiming.sampleCount).toBe(64);
    expect(parsed.frameTiming.p50).toBeLessThanOrEqual(parsed.frameTiming.p95);
    expect(parsed.frameTiming.p95).toBeLessThanOrEqual(parsed.frameTiming.p99);
    expect(parsed.workCounts).toEqual({
      framesRendered: 65,
      engineSwaps: 1,
      activeSamples: 250_000,
    });
    expect(parsed.environment).toEqual({
      viewportWidth: 1280,
      viewportHeight: 720,
      dpr: 2,
      crossOriginIsolated: false,
    });
  });
});

describe("/stress-test-lab DOM view lifecycle & controls", () => {
  function createHarness(overrides: Partial<StressTestLabViewOptions> = {}) {
    const renderers: FakeRenderer[] = [];
    const exportedPayloads: string[] = [];
    let clockMs = 100.0;
    const queue = createMockRafQueue();

    const options: StressTestLabViewOptions = {
      autoResize: false,
      maxSamples: 120_000,
      initialSamples: 10_000,
      ensureFont: () => Promise.resolve(),
      now: () => clockMs,
      raf: queue.raf,
      caf: queue.caf,
      createCanvas2DRenderer: (): FigureRenderer => {
        const r = new FakeRenderer("canvas2d");
        renderers.push(r);
        return r;
      },
      createWebGL2Renderer: (): FigureRenderer => {
        const r = new FakeRenderer("webgl2");
        renderers.push(r);
        return r;
      },
      onExportJson: (json) => {
        exportedPayloads.push(json);
      },
      ...overrides,
    };

    return {
      options,
      renderers,
      exportedPayloads,
      queue,
      setClock(ms: number) {
        clockMs = ms;
      },
    };
  }

  it("mounts with sharedPanel controls, resolves TTFP on second rAF, exercises controls & JSON export, and tears down cleanly", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const panel = new Pane();
    const baselinePanelChildren = panel.children.length;
    const abortController = new AbortController();

    const harness = createHarness();
    const teardown = await mountStressTestLab(
      { container, panel, signal: abortController.signal },
      harness.options,
    );

    // Panel controls were registered cleanly into host.panel
    expect(panel.children.length).toBeGreaterThan(baselinePanelChildren);

    const ttfpField = container.querySelector<HTMLElement>('[data-field="ttfp"]');
    const methodologyField = container.querySelector<HTMLElement>(
      '[data-field="ttfp-methodology"]',
    );
    const engineField = container.querySelector<HTMLElement>('[data-field="active-engine"]');
    const samplesField = container.querySelector<HTMLElement>('[data-field="active-samples"]');
    const swapsField = container.querySelector<HTMLElement>('[data-field="engine-swaps"]');

    expect(ttfpField?.textContent).toContain("pending");
    expect(methodologyField?.textContent?.toLowerCase()).toContain("compositor");
    expect(engineField?.textContent).toBe("canvas2d");
    expect(samplesField?.textContent).toBe("10,000");

    // Advance rAF #1 and rAF #2 to resolve TTFP
    harness.setClock(112.0);
    harness.queue.flushNext(112.0);
    expect(ttfpField?.textContent).toContain("pending");

    harness.setClock(127.5);
    harness.queue.flushNext(127.5);
    expect(ttfpField?.textContent).toBe("27.50 ms");

    // Change preset to Fano and sample count to 100,000 (crosses 80k hysteresis -> webgl2)
    const presetSelect = container.querySelector<HTMLSelectElement>('[data-action="preset-select"]');
    expect(presetSelect).not.toBeNull();
    if (presetSelect !== null) {
      presetSelect.value = "fano";
      presetSelect.dispatchEvent(new Event("change"));
    }

    const sampleSelect = container.querySelector<HTMLSelectElement>(
      '[data-action="sample-count-select"]',
    );
    expect(sampleSelect).not.toBeNull();
    if (sampleSelect !== null) {
      sampleSelect.value = "100000";
      sampleSelect.dispatchEvent(new Event("change"));
    }

    expect(engineField?.textContent).toBe("webgl2");
    expect(samplesField?.textContent).toBe("100,000");
    expect(swapsField?.textContent).toBe("1");

    // Change decimation to min-max
    const decimationSelect = container.querySelector<HTMLSelectElement>(
      '[data-action="decimation-select"]',
    );
    expect(decimationSelect).not.toBeNull();
    if (decimationSelect !== null) {
      decimationSelect.value = "min-max";
      decimationSelect.dispatchEvent(new Event("change"));
    }

    // Export JSON button emits valid trace-kit.stress-telemetry/v1
    const exportBtn = container.querySelector<HTMLButtonElement>('[data-action="export-json"]');
    expect(exportBtn).not.toBeNull();
    exportBtn?.click();
    expect(harness.exportedPayloads.length).toBe(1);
    const exported = JSON.parse(harness.exportedPayloads[0]!) as StressTelemetrySnapshot;
    expect(exported.schemaVersion).toBe(STRESS_TELEMETRY_SCHEMA_VERSION);
    expect(exported.preset).toBe("fano");
    expect(exported.sampleCount).toBe(100_000);
    expect(exported.engine.activeKind).toBe("webgl2");
    expect(exported.engine.decimationAlgorithm).toBe("min-max");
    expect(exported.ttfp.ms).toBe(27.5);
    expect(exported.ttfp.excludesCompositorPresentationLatency).toBe(true);

    // Teardown restores panel bindings, disposes renderers, and empties container
    abortController.abort();
    await teardown();
    expect(panel.children.length).toBe(baselinePanelChildren);
    expect(container.childElementCount).toBe(0);
    expect(harness.queue.pendingCount()).toBe(0);
    for (const r of harness.renderers) {
      expect(r.disposed).toBe(true);
    }

    panel.dispose();
    container.remove();
  });

  it("cancels pending rAF callbacks when unmounted before the second rAF", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const panel = new Pane();
    const abortController = new AbortController();

    const harness = createHarness();
    const teardown = await mountStressTestLab(
      { container, panel, signal: abortController.signal },
      harness.options,
    );

    // One rAF is pending (rAF #1 for TTFP)
    expect(harness.queue.scheduledIds.length).toBe(1);
    expect(harness.queue.pendingCount()).toBe(1);

    // Unmount immediately before rAF #1 fires
    abortController.abort();
    await teardown();

    expect(harness.queue.cancelledIds.length).toBe(harness.queue.scheduledIds.length);
    expect(harness.queue.pendingCount()).toBe(0);
    expect(container.childElementCount).toBe(0);

    panel.dispose();
    container.remove();
  });

  it("maintains balanced addEventListener/removeEventListener and rAF/cancelAnimationFrame across stress loop and teardown", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const panel = new Pane();
    const abortController = new AbortController();

    let listenerProto: object | null = Object.getPrototypeOf(container) as object | null;
    while (
      listenerProto !== null &&
      !Object.prototype.hasOwnProperty.call(listenerProto, "addEventListener")
    ) {
      listenerProto = Object.getPrototypeOf(listenerProto) as object | null;
    }
    expect(listenerProto).not.toBeNull();
    const protoTarget = listenerProto as EventTarget;
    const addSpy = vi.spyOn(protoTarget, "addEventListener");
    const removeSpy = vi.spyOn(protoTarget, "removeEventListener");

    try {
      const harness = createHarness();
      const teardown = await mountStressTestLab(
        { container, panel, signal: abortController.signal },
        harness.options,
      );

      // Flush both TTFP rAF frames
      harness.setClock(110);
      harness.queue.flushNext(110);
      harness.setClock(126);
      harness.queue.flushNext(126);

      // Start stress loop and step 2 frames, then unmount while running
      const loopBtn = container.querySelector<HTMLButtonElement>(
        '[data-action="stress-loop-toggle"]',
      );
      expect(loopBtn).not.toBeNull();
      loopBtn?.click();
      expect(harness.queue.pendingCount()).toBe(1);

      harness.setClock(142);
      harness.queue.flushNext(142);
      harness.setClock(158);
      harness.queue.flushNext(158);
      expect(harness.queue.pendingCount()).toBe(1);

      abortController.abort();
      await teardown();
      // Idempotent second teardown
      await teardown();

      // Every scheduled stress-loop frame that was still pending was cancelled
      expect(harness.queue.pendingCount()).toBe(0);
      expect(addSpy.mock.calls.length).toBeGreaterThanOrEqual(7);
      expect(removeSpy.mock.calls.length).toBeGreaterThanOrEqual(7);
      for (const r of harness.renderers) {
        expect(r.disposed).toBe(true);
      }
    } finally {
      addSpy.mockRestore();
      removeSpy.mockRestore();
      panel.dispose();
      container.remove();
    }
  });

  it("registers /stress-test-lab additively and appears automatically on /home", async () => {
    await import("../../src/views/index.js");

    const view = resolveView(asRoutePath("/stress-test-lab"));
    expect(view).toBeDefined();
    expect(view?.label).toBe("Stress-Test Lab");
    expect(typeof view?.mount).toBe("function");

    const container = document.createElement("div");
    const panel = new Pane();
    const abortController = new AbortController();
    const teardown = mountHome({ container, panel, signal: abortController.signal });

    const stressLink = container.querySelector<HTMLAnchorElement>('a[href="#/stress-test-lab"]');
    expect(stressLink).not.toBeNull();
    expect(stressLink?.textContent).toContain("Stress-Test Lab");

    await teardown();
    panel.dispose();
  });
});
