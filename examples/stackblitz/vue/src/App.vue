<script setup lang="ts">
import { markRaw, shallowRef } from "vue";
import { createSpectrumDataPayload, commitPayloadRevision } from "@nmdevs/trace-kit-core";
import type { ViewportDomain } from "@nmdevs/trace-kit-renderers/controller";
import { TraceSpectrumViewer } from "@nmdevs/trace-kit-vue";

const SAMPLE_COUNT = 100_000;
const X_ORIGIN_NM = 1540;
const SPAN_NM = 20;

const payload = markRaw(
  createSpectrumDataPayload({
    capacity: SAMPLE_COUNT,
    xOrigin: X_ORIGIN_NM,
    xUnit: "nm",
    yUnit: "dBm",
  }),
);

for (let i = 0; i < SAMPLE_COUNT; i += 1) {
  const xRel = (i / (SAMPLE_COUNT - 1)) * SPAN_NM;
  const detuning = (xRel - 10.0) / 0.15;
  const resonance = -32.0 / (1.0 + detuning * detuning);
  const ripple = Math.sin(xRel * 3.14159265) * 1.5;
  payload.x[i] = xRel;
  payload.y[i] = -18.0 + resonance + ripple;
}
commitPayloadRevision(payload, SAMPLE_COUNT);

const spectrumData = shallowRef(payload);
const revision = shallowRef(payload.revision);
const domain = shallowRef<ViewportDomain>({
  xMin: X_ORIGIN_NM,
  xMax: X_ORIGIN_NM + SPAN_NM,
  yMin: -60,
  yMax: 0,
});
</script>

<template>
  <main style="display: flex; flex-direction: column; height: 100vh; padding: 16px; box-sizing: border-box; gap: 12px;">
    <header style="display: flex; align-items: baseline; justify-content: space-between; gap: 12px;">
      <h1 style="margin: 0; font-size: 16px; font-weight: 600;">TraceKit Vue 3 Starter</h1>
      <p style="margin: 0; font-size: 13px; color: #94a3b8;">
        100,000 samples · markRaw / shallowRef isolation · Scroll to zoom, drag to pan
      </p>
    </header>
    <div style="flex: 1; min-height: 360px; position: relative; border: 1px solid #1e293b; border-radius: 6px; overflow: hidden;">
      <TraceSpectrumViewer
        :data="spectrumData"
        :revision="revision"
        v-model:domain="domain"
        mode="auto"
        :interactive="true"
        :figure-style="{ backgroundColor: '#0b0f19', gridColor: '#1e293b' }"
      />
    </div>
  </main>
</template>
