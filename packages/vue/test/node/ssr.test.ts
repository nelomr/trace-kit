/** @vitest-environment node */
import {
  commitPayloadRevision,
  createCrosshairSyncBus,
  createSpectrumDataPayload,
} from "@nmdevs/trace-kit-core";
import { describe, expect, it } from "vitest";
import { createSSRApp, effectScope, h, shallowRef } from "vue";
import { renderToString } from "vue/server-renderer";
import type { TraceSpectrumViewerSlotProps, UseSpectrumEngineReturn } from "../../src/types.js";

describe("vue-ssr-and-lifecycle: Node SSR isomorphism (node)", () => {
  it("imports @nmdevs/trace-kit-vue cleanly in plain Node with zero DOM globals", async () => {
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");
    expect(typeof ResizeObserver).toBe("undefined");
    expect(typeof HTMLCanvasElement).toBe("undefined");
    expect(typeof requestAnimationFrame).toBe("undefined");

    const mod = await import("../../src/index.js");
    expect(typeof mod.useSpectrumEngine).toBe("function");
    expect(typeof mod.snapshotDomain).toBe("function");
    expect(mod.TraceSpectrumViewer).toBeDefined();
  });

  it("renders deterministic bare static HTML via renderToString without touching DOM globals", async () => {
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");

    const { TraceSpectrumViewer } = await import("../../src/index.js");
    const payload = createSpectrumDataPayload({
      capacity: 16,
      xOrigin: 0,
      xUnit: "nm",
      yUnit: "dBm",
    });
    commitPayloadRevision(payload, 16);

    const app = createSSRApp({
      render() {
        return h(TraceSpectrumViewer, {
          class: "ssr-chart",
          style: "height: 300px",
          data: payload,
        });
      },
    });

    const html = await renderToString(app);
    expect(html).toMatch(/<div data-trace-kit-viewer(?:="")?\b/);
    expect(html).toContain('class="ssr-chart"');
    expect(html).toContain("position:relative");
    expect(html).toContain("height:300px");
    expect(html).toContain('role="region"');
    expect(html).toContain('aria-roledescription="interactive spectrum chart"');
    expect(html).toContain('aria-label="Spectrum chart"');
    expect(html).toContain('tabindex="0"');
    // Without id or a11y.descriptionId, no aria-describedby is fabricated.
    expect(html).not.toContain("aria-describedby=");
    expect(html).toMatch(
      /<div data-trace-kit-surface(?:="")? aria-hidden="true" style="position:absolute;inset:0;width:100%;height:100%;"><\/div>/,
    );
    expect(html).not.toMatch(/<div data-trace-kit-surface[^>]*\btabindex=/);
    expect(html).not.toContain("<canvas");
    expect(html).not.toContain("data-trace-kit-slot-overlay");
    // Deterministic a11y live region (empty initial text) and semantic table.
    expect(html).toMatch(
      /<div data-trace-kit-a11y-live(?:="")? aria-live="polite" aria-atomic="true"[^>]*><\/div>/,
    );
    expect(html).toContain("data-trace-kit-a11y-table");
    expect(html).toContain("<table");
    expect(html).toContain("<caption>");
    expect(html).toContain('<th scope="col">');
    expect(html).toContain("<tbody>");
  });

  it("derives deterministic aria-describedby only from id or a11y.descriptionId and stays byte-identical across SSR passes", async () => {
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");

    const { TraceSpectrumViewer } = await import("../../src/index.js");
    const payload = createSpectrumDataPayload({
      capacity: 8,
      xOrigin: 1550,
      xUnit: "nm",
      yUnit: "dBm",
    });
    for (let i = 0; i < 8; i += 1) {
      payload.x[i] = i * 0.1;
      payload.y[i] = -50 + i;
    }
    commitPayloadRevision(payload, 8);

    const renderWithId = async (): Promise<string> =>
      renderToString(
        createSSRApp({
          render() {
            return h(TraceSpectrumViewer, {
              id: "osa-main",
              data: payload,
            });
          },
        }),
      );

    const pass1 = await renderWithId();
    const pass2 = await renderWithId();
    expect(pass1).toBe(pass2);
    expect(pass1).toContain('id="osa-main"');
    expect(pass1).toContain('aria-describedby="osa-main-a11y-summary"');
    expect(pass1).toContain('id="osa-main-a11y-summary"');

    const withExternalDesc = await renderToString(
      createSSRApp({
        render() {
          return h(TraceSpectrumViewer, {
            id: "osa-main",
            data: payload,
            a11y: { descriptionId: "external-help", label: "C-band OSA" },
          });
        },
      }),
    );
    expect(withExternalDesc).toContain('aria-describedby="external-help"');
    expect(withExternalDesc).toContain('aria-label="C-band OSA"');
    expect(withExternalDesc).toContain('id="external-help"');
  });

  it("omits a11y live region, table, and tabindex when :a11y is false while preserving aria-hidden surface", async () => {
    const { TraceSpectrumViewer } = await import("../../src/index.js");
    const payload = createSpectrumDataPayload({
      capacity: 8,
      xOrigin: 0,
      xUnit: "nm",
      yUnit: "dBm",
    });
    commitPayloadRevision(payload, 8);

    const html = await renderToString(
      createSSRApp({
        render() {
          return h(TraceSpectrumViewer, {
            data: payload,
            a11y: false,
          });
        },
      }),
    );

    expect(html).toMatch(
      /<div data-trace-kit-surface(?:="")? aria-hidden="true" style="position:absolute;inset:0;width:100%;height:100%;"><\/div>/,
    );
    expect(html).not.toContain("data-trace-kit-a11y");
    expect(html).not.toContain("data-trace-kit-a11y-live");
    expect(html).not.toContain("data-trace-kit-a11y-table");
    expect(html).not.toContain("tabindex=");
    expect(html).not.toContain('role="region"');
    expect(html).not.toContain("<canvas");
  });

  it("renders sibling surface, slot-overlay, a11y region, and trailing default slot deterministically in Node SSR", async () => {
    const { TraceSpectrumViewer } = await import("../../src/index.js");

    const app = createSSRApp({
      render() {
        return h(
          TraceSpectrumViewer,
          {},
          {
            overlay: (slotProps: TraceSpectrumViewerSlotProps) =>
              h("span", { class: "hud" }, `ready:${String(slotProps.isReady)}`),
            default: (slotProps: TraceSpectrumViewerSlotProps) =>
              h("p", { class: "a11y-summary" }, `mode:${slotProps.mode}`),
          },
        );
      },
    });

    const html = await renderToString(app);
    const surfaceIndex = html.indexOf("<div data-trace-kit-surface");
    const overlayIndex = html.indexOf("<div data-trace-kit-slot-overlay");
    const a11yIndex = html.indexOf("<div data-trace-kit-a11y");
    const liveIndex = html.indexOf("data-trace-kit-a11y-live");
    const tableIndex = html.indexOf("data-trace-kit-a11y-table");
    const defaultIndex = html.indexOf('<p class="a11y-summary"');

    expect(surfaceIndex).toBeGreaterThan(-1);
    expect(overlayIndex).toBeGreaterThan(surfaceIndex);
    expect(a11yIndex).toBeGreaterThan(overlayIndex);
    expect(liveIndex).toBeGreaterThan(a11yIndex);
    expect(tableIndex).toBeGreaterThan(liveIndex);
    expect(defaultIndex).toBeGreaterThan(tableIndex);
    expect(html).toMatch(
      /<div data-trace-kit-surface(?:="")? aria-hidden="true" style="position:absolute;inset:0;width:100%;height:100%;"><\/div>/,
    );
    expect(html).toContain("ready:false");
    expect(html).toContain("mode:auto");
    expect(html).not.toContain("<canvas");
  });

  it("keeps standalone effectScope() cleanly inert in Node SSR without throwing", async () => {
    expect(typeof document).toBe("undefined");
    const { useSpectrumEngine } = await import("../../src/index.js");

    const scope = effectScope();
    let captured: UseSpectrumEngineReturn | null = null;
    expect(() => {
      scope.run(() => {
        captured = useSpectrumEngine(shallowRef(null));
      });
    }).not.toThrow();

    expect(captured).not.toBeNull();
    expect(captured!.controller.value).toBeNull();
    expect(captured!.interaction.value).toBeNull();
    expect(captured!.crosshair.value).toBeNull();
    expect(captured!.isReady.value).toBe(false);

    expect(() => {
      scope.stop();
    }).not.toThrow();
  });

  it("renders zero crosshair overlay markup during Node SSR when syncBus and crosshair are passed", async () => {
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");

    const { TraceSpectrumViewer, useSpectrumEngine } = await import("../../src/index.js");
    const payload = createSpectrumDataPayload({
      capacity: 16,
      xOrigin: 1550,
      xUnit: "nm",
      yUnit: "dBm",
    });
    commitPayloadRevision(payload, 16);
    const bus = createCrosshairSyncBus({ groupId: "ssr-bus" });

    const baselineHtml = await renderToString(
      createSSRApp({
        render() {
          return h(TraceSpectrumViewer, {
            data: payload,
          });
        },
      }),
    );

    const withCrosshairHtml = await renderToString(
      createSSRApp({
        render() {
          return h(TraceSpectrumViewer, {
            data: payload,
            syncBus: bus,
            crosshair: true,
            syncId: "ssr-chart",
          });
        },
      }),
    );

    expect(withCrosshairHtml).toBe(baselineHtml);
    expect(withCrosshairHtml).not.toContain('data-trace-kit-overlay="crosshair"');
    expect(withCrosshairHtml).not.toContain("data-trace-kit-crosshair");
    expect(bus.listenerCount).toBe(0);

    const scope = effectScope();
    let captured: UseSpectrumEngineReturn | null = null;
    scope.run(() => {
      captured = useSpectrumEngine(shallowRef(null), {
        data: payload,
        syncBus: bus,
        crosshair: true,
        syncId: "ssr-scope",
      });
    });
    expect(captured!.crosshair.value).toBeNull();
    expect(bus.listenerCount).toBe(0);
    scope.stop();
    bus.dispose();
  });

  it("renders zero selection overlay markup during Node SSR when syncBus, rangeSelection, and dragMode brush are passed", async () => {
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");

    const { TraceSpectrumViewer, useSpectrumEngine } = await import("../../src/index.js");
    const payload = createSpectrumDataPayload({
      capacity: 16,
      xOrigin: 1550,
      xUnit: "nm",
      yUnit: "dBm",
    });
    commitPayloadRevision(payload, 16);
    const bus = createCrosshairSyncBus({ groupId: "ssr-range-bus" });

    const baselineHtml = await renderToString(
      createSSRApp({
        render() {
          return h(TraceSpectrumViewer, {
            data: payload,
          });
        },
      }),
    );

    const withRangeHtml = await renderToString(
      createSSRApp({
        render() {
          return h(TraceSpectrumViewer, {
            data: payload,
            syncBus: bus,
            rangeSelection: true,
            dragMode: "brush",
            syncId: "ssr-range-chart",
          });
        },
      }),
    );

    expect(withRangeHtml).toBe(baselineHtml);
    expect(withRangeHtml).not.toContain('data-trace-kit-overlay="selection"');
    expect(withRangeHtml).not.toContain("data-trace-kit-selection");
    expect(bus.rangeListenerCount).toBe(0);

    const scope = effectScope();
    let captured: UseSpectrumEngineReturn | null = null;
    scope.run(() => {
      captured = useSpectrumEngine(shallowRef(null), {
        data: payload,
        syncBus: bus,
        rangeSelection: true,
        dragMode: "brush",
        syncId: "ssr-range-scope",
      });
    });
    expect(captured!.rangeSelection.value).toBeNull();
    expect(bus.rangeListenerCount).toBe(0);
    scope.stop();
    bus.dispose();
  });
});
