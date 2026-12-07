import { createSpectrumDataPayload, commitPayloadRevision } from "@nmdevs/trace-kit-core";
import {
  createSpectrumEngineController,
  createViewportInteractionController,
  type ViewportDomain,
} from "@nmdevs/trace-kit-renderers/controller";

const SAMPLE_COUNT = 100_000;
const X_ORIGIN_NM = 1540;
const SPAN_NM = 20;

const container = document.getElementById("spectrum-host");
if (!(container instanceof HTMLDivElement)) {
  throw new Error("Missing #spectrum-host container element");
}

const payload = createSpectrumDataPayload({
  capacity: SAMPLE_COUNT,
  xOrigin: X_ORIGIN_NM,
  xUnit: "nm",
  yUnit: "dBm",
});

// Synthesize a Lorentzian optical resonance dip around 1550 nm with a periodic baseline ripple.
for (let i = 0; i < SAMPLE_COUNT; i += 1) {
  const xRel = (i / (SAMPLE_COUNT - 1)) * SPAN_NM;
  const detuning = (xRel - 10.0) / 0.15;
  const resonance = -32.0 / (1.0 + detuning * detuning);
  const ripple = Math.sin(xRel * 3.14159265) * 1.5;
  payload.x[i] = xRel;
  payload.y[i] = -18.0 + resonance + ripple;
}
commitPayloadRevision(payload, SAMPLE_COUNT);

const initialDomain: ViewportDomain = {
  xMin: X_ORIGIN_NM,
  xMax: X_ORIGIN_NM + SPAN_NM,
  yMin: -60,
  yMax: 0,
};

const controller = createSpectrumEngineController({
  container,
  mode: "auto",
  autoResize: true,
});
const interaction = createViewportInteractionController({
  controller,
  homeDomain: initialDomain,
});

controller.setData(payload);
controller.setDomain(
  initialDomain.xMin,
  initialDomain.xMax,
  initialDomain.yMin,
  initialDomain.yMax,
);
controller.render();

window.addEventListener("beforeunload", () => {
  interaction.dispose();
  controller.dispose();
});
