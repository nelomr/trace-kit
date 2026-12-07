import {
  commitPayloadRevision,
  createPeakDetectionResult,
  createPeakDetectionScratch,
  createSpectrumDataPayload,
  detectPeaks,
  type SpectrumDataPayload,
} from "@nmdevs/trace-kit-core";
import {
  createSpectrumEngineController,
  createViewportInteractionController,
  type EngineSelectionMode,
  type SpectrumEngineController,
  type ViewportInteractionController,
} from "@nmdevs/trace-kit-renderers/controller";
import { defineComponent, h, onBeforeUnmount, onMounted, ref } from "vue";
import { disposeDemoResources, type DemoCleanupHandle } from "../utils/webglCleanup.ts";

const X_ORIGIN_NM = 1525;
const X_SPAN_NM = 40;

function createSyntheticSpectrum(sampleCount: number): {
  payload: SpectrumDataPayload;
  valleyCount: number;
} {
  const payload = createSpectrumDataPayload({
    capacity: sampleCount,
    xOrigin: X_ORIGIN_NM,
    xUnit: "nm",
    yUnit: "dBm",
  });

  const step = X_SPAN_NM / (sampleCount - 1);
  for (let i = 0; i < sampleCount; i += 1) {
    const offset = i * step;
    const nm = X_ORIGIN_NM + offset;
    payload.x[i] = offset;

    const baseline = -2.8 + 0.4 * Math.sin(offset * 0.42);
    const dipA = -25 / (1 + ((nm - 1534.2) / 0.26) ** 2);
    const dipB = -31 / (1 + ((nm - 1544.6) / 0.19) ** 2);
    const dipC = -22 / (1 + ((nm - 1555.1) / 0.32) ** 2);
    const ripple = 0.2 * Math.cos(offset * 2.9);
    payload.y[i] = baseline + dipA + dipB + dipC + ripple;
  }

  commitPayloadRevision(payload, sampleCount);

  const scratch = createPeakDetectionScratch(sampleCount);
  const result = createPeakDetectionResult(16);
  detectPeaks(payload, scratch, result, { polarity: "valley", minProminence: 6, maxPeaks: 16 });

  return { payload, valleyCount: result.count };
}

export const SpectrumLiveDemo = defineComponent({
  name: "SpectrumLiveDemo",
  props: {
    height: {
      type: Number,
      default: 320,
    },
    sampleCount: {
      type: Number,
      default: 4096,
    },
  },
  setup(props) {
    const hostRef = ref<HTMLElement | null>(null);
    const activeEngine = ref<string>("auto");
    const activeMode = ref<EngineSelectionMode>("auto");
    const currentSampleCount = ref<number>(props.sampleCount);
    const detectedValleys = ref<number>(0);

    // Non-reactive closure references (TraceKit reactivity isolation contract)
    let controller: SpectrumEngineController | null = null;
    let interaction: ViewportInteractionController | null = null;
    let cleanupHandle: DemoCleanupHandle | null = null;

    function loadDataset(count: number): void {
      currentSampleCount.value = count;
      const { payload, valleyCount } = createSyntheticSpectrum(count);
      detectedValleys.value = valleyCount;
      if (controller !== null) {
        controller.setData(payload);
        controller.setDomain(0, X_SPAN_NM, -38, 2);
        controller.requestRender();
      }
    }

    function setEngineMode(mode: EngineSelectionMode): void {
      activeMode.value = mode;
      if (controller !== null) {
        controller.setMode(mode);
        controller.requestRender();
      }
    }

    function resetView(): void {
      if (controller !== null) {
        controller.setDomain(0, X_SPAN_NM, -38, 2);
        controller.requestRender();
      }
    }

    onMounted(() => {
      if (import.meta.env.SSR || typeof window === "undefined") {
        return;
      }
      const container = hostRef.value;
      if (container === null) {
        return;
      }

      const { payload, valleyCount } = createSyntheticSpectrum(currentSampleCount.value);
      detectedValleys.value = valleyCount;

      try {
        controller = createSpectrumEngineController({
          container,
          mode: activeMode.value,
          initialWidth: container.clientWidth > 0 ? container.clientWidth : 720,
          initialHeight: props.height,
          onEngineChange: (event) => {
            activeEngine.value = event.activeKind;
          },
        });
        controller.setData(payload);
        controller.setDomain(0, X_SPAN_NM, -38, 2);
        interaction = createViewportInteractionController({
          controller,
          enabled: true,
          homeDomain: { xMin: 0, xMax: X_SPAN_NM, yMin: -38, yMax: 2 },
        });
        controller.requestRender();
      } catch {
        // Degrade gracefully when running in non-canvas headless environments.
      }

      cleanupHandle = {
        container,
        controllers: [interaction, controller],
      };
    });

    onBeforeUnmount(() => {
      disposeDemoResources(cleanupHandle ?? { container: hostRef.value });
      interaction = null;
      controller = null;
      cleanupHandle = null;
    });

    return () =>
      h(
        "div",
        {
          class: "tk-demo-frame",
          "data-trace-kit-demo": "spectrum",
          role: "region",
          "aria-label": "Interactive TraceKit Dual-Engine Spectrum Demo",
        },
        [
          h("div", { class: "tk-demo-toolbar" }, [
            h("span", { class: "tk-demo-badge" }, `Engine: ${activeEngine.value.toUpperCase()}`),
            h(
              "span",
              { class: "tk-demo-meta" },
              `${currentSampleCount.value.toLocaleString("en-US")} pts · ${String(detectedValleys.value)} valleys`,
            ),
            h("div", { class: "tk-demo-actions" }, [
              h(
                "button",
                {
                  type: "button",
                  class: ["tk-demo-btn", currentSampleCount.value === 4096 ? "is-active" : ""],
                  onClick: () => {
                    loadDataset(4096);
                  },
                },
                "4k pts",
              ),
              h(
                "button",
                {
                  type: "button",
                  class: ["tk-demo-btn", currentSampleCount.value === 100_000 ? "is-active" : ""],
                  onClick: () => {
                    loadDataset(100_000);
                  },
                },
                "100k pts",
              ),
              h(
                "button",
                {
                  type: "button",
                  class: ["tk-demo-btn", activeMode.value === "auto" ? "is-active" : ""],
                  onClick: () => {
                    setEngineMode("auto");
                  },
                },
                "Auto",
              ),
              h(
                "button",
                {
                  type: "button",
                  class: "tk-demo-btn",
                  onClick: resetView,
                },
                "Reset View",
              ),
            ]),
          ]),
          h("div", {
            ref: hostRef,
            class: "tk-demo-canvas-host",
            style: { height: `${String(props.height)}px` },
          }),
        ],
      );
  },
});
