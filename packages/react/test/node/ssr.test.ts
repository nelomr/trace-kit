import {
  AXIS_SIDE_LEFT,
  Y_SCALE_KIND_LINEAR,
  commitPayloadRevision,
  createCrosshairSyncBus,
  createSpectrumDataPayload,
  createTraceCollection,
} from "@nmdevs/trace-kit-core";
import { createElement, useRef } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TraceSpectrumViewer, snapshotDomain, useSpectrumEngine } from "../../src/index.js";

describe("react-ssr-and-lifecycle: Node SSR isomorphism (node)", () => {
  it("imports @nmdevs/trace-kit-react cleanly in plain Node with zero DOM globals", () => {
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");
    expect(typeof TraceSpectrumViewer).toBe("object");
    expect(typeof useSpectrumEngine).toBe("function");
    expect(typeof snapshotDomain).toBe("function");
  });

  it("renders TraceSpectrumViewer via renderToString with zero DOM globals and emits two-layer markup", () => {
    const payload = createSpectrumDataPayload({
      capacity: 64,
      xOrigin: 1550,
      xUnit: "nm",
      yUnit: "dBm",
    });
    for (let i = 0; i < 64; i += 1) {
      payload.x[i] = i * 0.1;
      payload.y[i] = -40;
    }
    commitPayloadRevision(payload, 64);

    const html = renderToString(
      createElement(
        TraceSpectrumViewer,
        {
          id: "ssr-viewer",
          className: "ssr-chart",
          data: payload,
          domain: { xMin: 1550, xMax: 1556, yMin: -70, yMax: 0 },
          figureStyle: { backgroundColor: "#090c10" },
          renderOverlay: (snap) =>
            createElement("span", null, `${snap.activeKind}:${snap.domain.xMin}`),
        },
        createElement("div", { className: "legend" }, "SSR Legend"),
      ),
    );

    expect(html).toContain('data-trace-kit-viewer=""');
    expect(html).toContain('role="region"');
    expect(html).toContain('aria-roledescription="interactive spectrum chart"');
    expect(html).toContain('aria-label="Spectrum chart"');
    expect(html).toContain('aria-describedby="ssr-viewer-a11y-summary"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('data-trace-kit-surface=""');
    expect(html).toMatch(/<div[^>]*data-trace-kit-surface=""[^>]*aria-hidden="true"[^>]*>/);
    const surfaceTagMatch = html.match(/<div[^>]*data-trace-kit-surface=""[^>]*>/);
    expect(surfaceTagMatch).not.toBeNull();
    expect(surfaceTagMatch![0]).not.toContain("tabindex");
    expect(html).toContain('data-trace-kit-slot-overlay=""');
    expect(html).toContain('data-trace-kit-a11y=""');
    expect(html).toContain('data-trace-kit-a11y-summary=""');
    expect(html).toContain('id="ssr-viewer-a11y-summary"');
    expect(html).toMatch(
      /<div[^>]*data-trace-kit-a11y-live=""[^>]*aria-live="polite"[^>]*aria-atomic="true"[^>]*><\/div>/,
    );
    expect(html).toContain('data-trace-kit-a11y-table=""');
    expect(html).toContain("<table>");
    expect(html).toContain("<caption>");
    expect(html).toContain('<th scope="col">');
    expect(html).toContain("<tbody>");
    expect(html).toContain('id="ssr-viewer"');
    expect(html).toContain('class="ssr-chart"');
    expect(html).toContain("canvas2d:1550");
    expect(html).toContain("SSR Legend");

    // Deterministic sibling ordering: surface -> slot-overlay -> a11y -> children
    const surfaceIdx = html.indexOf('data-trace-kit-surface=""');
    const overlayIdx = html.indexOf('data-trace-kit-slot-overlay=""');
    const a11yIdx = html.indexOf('data-trace-kit-a11y=""');
    const legendIdx = html.indexOf("SSR Legend");
    expect(surfaceIdx).toBeGreaterThan(-1);
    expect(overlayIdx).toBeGreaterThan(surfaceIdx);
    expect(a11yIdx).toBeGreaterThan(overlayIdx);
    expect(legendIdx).toBeGreaterThan(a11yIdx);
  });

  it("emits byte-identical SSR HTML across repeated renders and derives aria-describedby strictly from id or a11y.descriptionId", () => {
    const payload = createSpectrumDataPayload({
      capacity: 16,
      xOrigin: 1550,
      xUnit: "nm",
      yUnit: "dBm",
    });
    for (let i = 0; i < 16; i += 1) {
      payload.x[i] = i * 0.05;
      payload.y[i] = -50 + i;
    }
    commitPayloadRevision(payload, 16);

    const domain = { xMin: 1550, xMax: 1551, yMin: -60, yMax: -20 };

    // Without id or descriptionId: no random or counter-based aria-describedby fabricated
    const noIdHtml1 = renderToString(createElement(TraceSpectrumViewer, { data: payload, domain }));
    const noIdHtml2 = renderToString(createElement(TraceSpectrumViewer, { data: payload, domain }));
    expect(noIdHtml1).toBe(noIdHtml2);
    expect(noIdHtml1).not.toContain("aria-describedby=");
    expect(noIdHtml1).toContain('role="region"');
    expect(noIdHtml1).toContain('aria-label="Spectrum chart"');

    // With explicit id: deterministic `${id}-a11y-summary`
    const withIdHtml = renderToString(
      createElement(TraceSpectrumViewer, { id: "osa-main", data: payload, domain }),
    );
    expect(withIdHtml).toContain('aria-describedby="osa-main-a11y-summary"');
    expect(withIdHtml).toContain('id="osa-main-a11y-summary"');

    // With explicit a11y.descriptionId: exact descriptionId preserved
    const withDescIdHtml = renderToString(
      createElement(TraceSpectrumViewer, {
        data: payload,
        domain,
        a11y: { descriptionId: "external-help", label: "C-band OSA" },
      }),
    );
    expect(withDescIdHtml).toContain('aria-describedby="external-help"');
    expect(withDescIdHtml).toContain('aria-label="C-band OSA"');
  });

  it("omits a11y live/table/summary and outer ARIA/tabindex when a11y={false} while keeping surface aria-hidden", () => {
    const payload = createSpectrumDataPayload({
      capacity: 16,
      xOrigin: 1550,
      xUnit: "nm",
      yUnit: "dBm",
    });
    for (let i = 0; i < 16; i += 1) {
      payload.x[i] = i * 0.1;
      payload.y[i] = -45;
    }
    commitPayloadRevision(payload, 16);

    const html = renderToString(
      createElement(TraceSpectrumViewer, {
        id: "no-a11y",
        data: payload,
        a11y: false,
      }),
    );

    expect(html).toContain('data-trace-kit-viewer=""');
    expect(html).toMatch(/<div[^>]*data-trace-kit-surface=""[^>]*aria-hidden="true"[^>]*>/);
    expect(html).not.toContain("data-trace-kit-a11y");
    expect(html).not.toContain("data-trace-kit-a11y-live");
    expect(html).not.toContain("data-trace-kit-a11y-table");
    expect(html).not.toContain("aria-describedby=");
    expect(html).not.toContain('role="region"');
    expect(html).not.toContain("tabindex=");
  });

  it("omits slot overlay wrapper during SSR when renderOverlay is absent", () => {
    const html = renderToString(createElement(TraceSpectrumViewer, {}));
    expect(html).toContain('data-trace-kit-viewer=""');
    expect(html).toContain('data-trace-kit-surface=""');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("data-trace-kit-slot-overlay");
  });

  it("renders TraceCollection and standalone useSpectrumEngine cleanly in Node SSR", () => {
    const payload = createSpectrumDataPayload({
      capacity: 32,
      xOrigin: 1530,
      xUnit: "nm",
      yUnit: "dBm",
    });
    for (let i = 0; i < 32; i += 1) {
      payload.x[i] = i;
      payload.y[i] = -30;
    }
    commitPayloadRevision(payload, 32);

    const traces = createTraceCollection(
      [{ id: "t1", payload, yAxisId: "y0", style: { color: "#38bdf8", lineWidthCss: 1.5 } }],
      [{ id: "y0", scaleKind: Y_SCALE_KIND_LINEAR, side: AXIS_SIDE_LEFT, domainMin: -80, domainMax: 0 }],
      1530,
      1562,
    );

    function CustomHookComponent() {
      const ref = useRef<HTMLDivElement | null>(null);
      const engine = useSpectrumEngine(ref, { traces, mode: "webgl2" });
      return createElement("section", { ref }, `${engine.isReady}:${engine.mode}:${engine.activeKind}`);
    }

    const html = renderToString(createElement(CustomHookComponent));
    expect(html).toContain("false:webgl2:canvas2d");
  });

  it("emits zero crosshair overlay markup during Node SSR even when syncBus and crosshair={true} are provided", () => {
    const payload = createSpectrumDataPayload({
      capacity: 32,
      xOrigin: 1550,
      xUnit: "nm",
      yUnit: "dBm",
    });
    for (let i = 0; i < 32; i += 1) {
      payload.x[i] = i * 0.1;
      payload.y[i] = -40;
    }
    commitPayloadRevision(payload, 32);

    const bus = createCrosshairSyncBus({ groupId: "node-ssr" });
    const htmlWithCrosshair = renderToString(
      createElement(TraceSpectrumViewer, {
        id: "ssr-xh",
        data: payload,
        domain: { xMin: 1550, xMax: 1554, yMin: -70, yMax: 0 },
        syncBus: bus,
        crosshair: true,
        syncId: "r1",
      }),
    );
    const htmlWithoutCrosshair = renderToString(
      createElement(TraceSpectrumViewer, {
        id: "ssr-xh",
        data: payload,
        domain: { xMin: 1550, xMax: 1554, yMin: -70, yMax: 0 },
      }),
    );

    expect(htmlWithCrosshair).not.toContain("data-trace-kit-overlay");
    expect(htmlWithCrosshair).not.toContain("data-trace-kit-crosshair");
    expect(htmlWithCrosshair).toBe(htmlWithoutCrosshair);
    expect(bus.listenerCount).toBe(0);
    bus.dispose();
  });

  it("emits zero range-selection overlay markup during Node SSR even when syncBus, rangeSelection={true}, and dragMode='brush' are provided", () => {
    const payload = createSpectrumDataPayload({
      capacity: 32,
      xOrigin: 1550,
      xUnit: "nm",
      yUnit: "dBm",
    });
    for (let i = 0; i < 32; i += 1) {
      payload.x[i] = i * 0.1;
      payload.y[i] = -40;
    }
    commitPayloadRevision(payload, 32);

    const bus = createCrosshairSyncBus({ groupId: "node-ssr-range" });
    const htmlWithRange = renderToString(
      createElement(TraceSpectrumViewer, {
        id: "ssr-range",
        data: payload,
        domain: { xMin: 1550, xMax: 1554, yMin: -70, yMax: 0 },
        syncBus: bus,
        rangeSelection: true,
        dragMode: "brush",
        syncId: "r1",
      }),
    );
    const htmlWithoutRange = renderToString(
      createElement(TraceSpectrumViewer, {
        id: "ssr-range",
        data: payload,
        domain: { xMin: 1550, xMax: 1554, yMin: -70, yMax: 0 },
      }),
    );

    expect(htmlWithRange).not.toContain("data-trace-kit-overlay");
    expect(htmlWithRange).not.toContain("data-trace-kit-selection");
    expect(htmlWithRange).toBe(htmlWithoutRange);
    expect(bus.rangeListenerCount).toBe(0);
    bus.dispose();
  });
});
