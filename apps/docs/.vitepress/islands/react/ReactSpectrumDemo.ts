import {
  commitPayloadRevision,
  createPeakDetectionResult,
  createPeakDetectionScratch,
  createSpectrumDataPayload,
  detectPeaks,
  type SpectrumDataPayload,
} from "@nmdevs/trace-kit-core";
import { TraceSpectrumViewer, type SpectrumEngineHandle } from "@nmdevs/trace-kit-react";
import { createElement, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { ReactIslandRoot } from "../../theme/components/ReactDemoIsland.ts";
import {
  disposeDemoResources,
  releaseContainerWebGLContexts,
} from "../../theme/utils/webglCleanup.ts";

interface SyntheticSpectrumState {
  readonly payload: SpectrumDataPayload;
  readonly peakCount: number;
}

function buildSyntheticOpticalSpectrum(sampleCount: number): SyntheticSpectrumState {
  const xOrigin = 1525;
  const spanNm = 40;
  const step = spanNm / (sampleCount - 1);

  const payload = createSpectrumDataPayload({
    capacity: sampleCount,
    xOrigin,
    xUnit: "nm",
    yUnit: "dBm",
  });

  for (let i = 0; i < sampleCount; i += 1) {
    const offset = i * step;
    const nm = xOrigin + offset;
    payload.x[i] = offset;

    // Deterministic C-band Fabry-Perot comb with three Lorentzian absorption notches
    const base = -3.2 + 0.35 * Math.sin(offset * 0.45);
    const n1 = -24 / (1 + ((nm - 1536.4) / 0.28) ** 2);
    const n2 = -29 / (1 + ((nm - 1545.0) / 0.22) ** 2);
    const n3 = -21 / (1 + ((nm - 1554.8) / 0.34) ** 2);
    const ripple = 0.25 * Math.cos(offset * 3.1);
    payload.y[i] = base + n1 + n2 + n3 + ripple;
  }

  commitPayloadRevision(payload, sampleCount);

  const scratch = createPeakDetectionScratch(sampleCount);
  const peakResult = createPeakDetectionResult(16);
  detectPeaks(payload, scratch, peakResult, { polarity: "valley", minProminence: 6, maxPeaks: 16 });

  return {
    payload,
    peakCount: peakResult.count,
  };
}

function supportsCanvas2D(): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  try {
    const probe = document.createElement("canvas");
    return probe.getContext("2d") !== null;
  } catch {
    return false;
  }
}

function ReactSpectrumIslandApp() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<SpectrumEngineHandle | null>(null);
  const spectrumRef = useRef<SyntheticSpectrumState | null>(null);
  const [engineLabel, setEngineLabel] = useState<string>("auto");
  const hasCanvas2D = supportsCanvas2D();

  if (spectrumRef.current === null) {
    spectrumRef.current = buildSyntheticOpticalSpectrum(2048);
  }
  const { payload, peakCount } = spectrumRef.current;

  useEffect(() => {
    const el = containerRef.current;
    return () => {
      disposeDemoResources({ container: el });
    };
  }, []);

  return createElement(
    "div",
    {
      ref: containerRef,
      className: "tk-demo-inner",
      "data-trace-kit-react-demo": "spectrum",
    },
    createElement(
      "div",
      { className: "tk-demo-toolbar" },
      createElement(
        "span",
        { className: "tk-demo-badge" },
        `React 19 Island · ${engineLabel.toUpperCase()}`,
      ),
      createElement(
        "span",
        { className: "tk-demo-meta" },
        `2,048 pts · ${String(peakCount)} valleys detected`,
      ),
      createElement(
        "button",
        {
          type: "button",
          className: "tk-demo-btn",
          onClick: () => {
            viewerRef.current?.setDomain(0, 40, -36, 2);
          },
        },
        "Reset View",
      ),
    ),
    hasCanvas2D
      ? createElement(TraceSpectrumViewer, {
          ref: viewerRef,
          data: payload,
          domain: { xMin: 0, xMax: 40, yMin: -36, yMax: 2 },
          mode: "auto",
          interactive: true,
          crosshair: true,
          onEngineChange: (event) => {
            setEngineLabel(event.activeKind);
          },
          a11y: {
            label: "React 19 C-Band Optical Transmission Spectrum",
            xLabel: "Wavelength",
            yLabel: "Transmission",
          },
          style: {
            width: "100%",
            height: "280px",
            display: "block",
          },
        })
      : createElement(
          "div",
          { className: "tk-demo-canvas-fallback" },
          "Interactive canvas requires a browser 2D/WebGL2 context.",
        ),
  );
}

export function mount(container: HTMLElement): ReactIslandRoot {
  const root = createRoot(container);
  let unmounted = false;
  root.render(createElement(ReactSpectrumIslandApp));

  return {
    unmount(): void {
      if (unmounted) {
        return;
      }
      unmounted = true;
      releaseContainerWebGLContexts(container);
      root.unmount();
    },
  };
}
