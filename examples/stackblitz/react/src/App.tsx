import { useRef, useState } from "react";
import {
  createSpectrumDataPayload,
  commitPayloadRevision,
  type SpectrumDataPayload,
} from "@nmdevs/trace-kit-core";
import type { ViewportDomain } from "@nmdevs/trace-kit-renderers/controller";
import { TraceSpectrumViewer, type SpectrumEngineHandle } from "@nmdevs/trace-kit-react";

const SAMPLE_COUNT = 100_000;
const X_ORIGIN_NM = 1540;
const SPAN_NM = 20;

function createInitialPayload(): SpectrumDataPayload {
  const payload = createSpectrumDataPayload({
    capacity: SAMPLE_COUNT,
    xOrigin: X_ORIGIN_NM,
    xUnit: "nm",
    yUnit: "dBm",
  });

  for (let i = 0; i < SAMPLE_COUNT; i += 1) {
    const xRel = (i / (SAMPLE_COUNT - 1)) * SPAN_NM;
    const detuning = (xRel - 10.0) / 0.15;
    const resonance = -32.0 / (1.0 + detuning * detuning);
    const ripple = Math.sin(xRel * 3.14159265) * 1.5;
    payload.x[i] = xRel;
    payload.y[i] = -18.0 + resonance + ripple;
  }
  commitPayloadRevision(payload, SAMPLE_COUNT);
  return payload;
}

export function App() {
  const viewerRef = useRef<SpectrumEngineHandle | null>(null);
  const payloadRef = useRef<SpectrumDataPayload | null>(null);
  if (payloadRef.current === null) {
    payloadRef.current = createInitialPayload();
  }

  const [domain, setDomain] = useState<ViewportDomain>({
    xMin: X_ORIGIN_NM,
    xMax: X_ORIGIN_NM + SPAN_NM,
    yMin: -60,
    yMax: 0,
  });

  return (
    <main
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100vh",
        padding: "16px",
        boxSizing: "border-box",
        gap: "12px",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: "12px",
        }}
      >
        <h1 style={{ margin: 0, fontSize: "16px", fontWeight: 600 }}>TraceKit React 19 Starter</h1>
        <p style={{ margin: 0, fontSize: "13px", color: "#94a3b8" }}>
          100,000 samples · useRef isolation · Scroll to zoom, drag to pan
        </p>
      </header>
      <div
        style={{
          flex: 1,
          minHeight: "360px",
          position: "relative",
          border: "1px solid #1e293b",
          borderRadius: "6px",
          overflow: "hidden",
        }}
      >
        <TraceSpectrumViewer
          ref={viewerRef}
          data={payloadRef.current}
          domain={domain}
          onDomainChange={setDomain}
          mode="auto"
          interactive={true}
          style={{ width: "100%", height: "100%" }}
          figureStyle={{ backgroundColor: "#0b0f19", gridColor: "#1e293b" }}
        />
      </div>
    </main>
  );
}
