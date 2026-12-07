import {
  MATRIX_AXIS_UNIFORM,
  allocateMatrixBuffer,
  commitMatrixRevision,
  createMatrixDataPayload,
  type ColorScalePresetId,
  type MatrixDataPayload,
} from "@nmdevs/trace-kit-core";
import {
  createHeatmapController,
  type HeatmapController,
  type HeatmapInterpolationMode,
} from "@nmdevs/trace-kit-renderers/heatmap";
import { defineComponent, h, onBeforeUnmount, onMounted, ref } from "vue";
import { disposeDemoResources, type DemoCleanupHandle } from "../utils/webglCleanup.ts";

const HEATMAP_PRESETS: readonly ColorScalePresetId[] = ["viridis", "inferno", "magma", "cividis"];

function createSyntheticHeatmapPayload(rows: number, cols: number): MatrixDataPayload {
  const values = allocateMatrixBuffer(rows * cols);
  for (let r = 0; r < rows; r += 1) {
    const t = r / (rows - 1);
    const centerA = 0.28 + 0.08 * Math.sin(t * Math.PI * 2);
    const centerB = 0.68 - 0.05 * Math.cos(t * Math.PI * 1.5);

    for (let c = 0; c < cols; c += 1) {
      const u = c / (cols - 1);
      const peakA = 28 * Math.exp(-(((u - centerA) / 0.055) ** 2));
      const peakB = 22 * Math.exp(-(((u - centerB) / 0.04) ** 2));
      const floor = -65 + 2.5 * Math.sin(u * 12 + t * 4);
      values[r * cols + c] = floor + peakA + peakB;
    }
  }

  const payload = createMatrixDataPayload({
    rows,
    cols,
    values,
    xAxisKind: MATRIX_AXIS_UNIFORM,
    xStart: 1525,
    xStep: 40 / (cols - 1),
    yAxisKind: MATRIX_AXIS_UNIFORM,
    yStart: 0,
    yStep: 0.5,
    xUnit: "nm",
    yUnit: "s",
    zUnit: "dBm",
  });

  commitMatrixRevision(payload);
  return payload;
}

export const HeatmapLiveDemo = defineComponent({
  name: "HeatmapLiveDemo",
  props: {
    height: {
      type: Number,
      default: 320,
    },
  },
  setup(props) {
    const hostRef = ref<HTMLElement | null>(null);
    const activeEngine = ref<string>("auto");
    const activePreset = ref<ColorScalePresetId>("inferno");
    const interpolation = ref<HeatmapInterpolationMode>("nearest");
    const hoverText = ref<string>("Hover matrix to inspect");

    let controller: HeatmapController | null = null;
    let cleanupHandle: DemoCleanupHandle | null = null;

    function selectPreset(preset: ColorScalePresetId): void {
      activePreset.value = preset;
      if (controller !== null) {
        controller.setColorScale({ preset });
        controller.requestRender();
      }
    }

    function toggleInterpolation(): void {
      const next: HeatmapInterpolationMode =
        interpolation.value === "nearest" ? "bilinear" : "nearest";
      interpolation.value = next;
      if (controller !== null) {
        controller.setInterpolation(next);
        controller.requestRender();
      }
    }

    function resetView(): void {
      if (controller !== null) {
        controller.resetDomain();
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

      const payload = createSyntheticHeatmapPayload(64, 128);

      try {
        controller = createHeatmapController({
          container,
          payload,
          mode: "auto",
          colorScale: { preset: activePreset.value },
          interpolation: interpolation.value,
          xTitle: "Wavelength (nm)",
          yTitle: "Sweep Time (s)",
          initialWidth: container.clientWidth > 0 ? container.clientWidth : 680,
          initialHeight: props.height,
          onEngineChange: (event) => {
            activeEngine.value = event.activeKind;
          },
          onCellHover: (event) => {
            if (event === null) {
              hoverText.value = "Hover matrix to inspect";
            } else {
              hoverText.value = `λ=${event.xPhys.toFixed(1)} nm, t=${event.yPhys.toFixed(1)} s -> ${event.value.toFixed(1)} dBm`;
            }
          },
        });
        controller.requestRender();
      } catch {
        // Degrade gracefully in non-canvas headless environments.
      }

      cleanupHandle = {
        container,
        controllers: [controller],
      };
    });

    onBeforeUnmount(() => {
      disposeDemoResources(cleanupHandle ?? { container: hostRef.value });
      controller = null;
      cleanupHandle = null;
    });

    return () =>
      h(
        "div",
        {
          class: "tk-demo-frame",
          "data-trace-kit-demo": "heatmap",
          role: "region",
          "aria-label": "Interactive 2D Spectral Waterfall Heatmap Demo",
        },
        [
          h("div", { class: "tk-demo-toolbar" }, [
            h("span", { class: "tk-demo-badge" }, `Heatmap · ${activeEngine.value.toUpperCase()}`),
            h("span", { class: "tk-demo-meta" }, `64×128 · ${hoverText.value}`),
            h("div", { class: "tk-demo-actions" }, [
              ...HEATMAP_PRESETS.map((preset) =>
                h(
                  "button",
                  {
                    key: preset,
                    type: "button",
                    class: ["tk-demo-btn", activePreset.value === preset ? "is-active" : ""],
                    onClick: () => {
                      selectPreset(preset);
                    },
                  },
                  preset,
                ),
              ),
              h(
                "button",
                {
                  type: "button",
                  class: "tk-demo-btn",
                  onClick: toggleInterpolation,
                },
                `Filter: ${interpolation.value}`,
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
