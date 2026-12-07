import {
  WAFER_DIE_STATUS_FAIL,
  WAFER_DIE_STATUS_VALID,
  commitWaferMapRevision,
  computeWaferYieldSummary,
  createWaferGeometry,
  createWaferYieldSummary,
  generateWaferGridPayload,
  type ColorScalePresetId,
  type WaferMapPayload,
} from "@nmdevs/trace-kit-core";
import { createWaferMapController, type WaferMapController } from "@nmdevs/trace-kit-renderers/wafer";
import { defineComponent, h, onBeforeUnmount, onMounted, ref } from "vue";
import { disposeDemoResources, type DemoCleanupHandle } from "../utils/webglCleanup.ts";

const WAFER_PRESETS: readonly ColorScalePresetId[] = ["viridis", "plasma", "inferno", "coolwarm"];

function createSyntheticWaferPayload(): {
  payload: WaferMapPayload;
  yieldPct: number;
  dieCount: number;
} {
  const geometry = createWaferGeometry({
    diameterMm: 300,
    dieWidthMm: 10,
    dieHeightMm: 10,
    edgeExclusionMm: 6,
    fiducialKind: "notch",
    orientation: "bottom",
  });

  const payload = generateWaferGridPayload(geometry, {
    metricName: "Vth",
    metricUnit: "mV",
    includeEdgeExcluded: true,
  });

  for (let i = 0; i < payload.dieCount; i += 1) {
    const x = payload.xMm[i] ?? 0;
    const y = payload.yMm[i] ?? 0;
    const radiusNorm = Math.hypot(x, y) / geometry.radiusMm;
    const angle = Math.atan2(y, x);
    const vth = 420 + 28 * radiusNorm * radiusNorm + 6 * Math.sin(angle * 3);
    payload.values[i] = vth;

    if (payload.status[i] === WAFER_DIE_STATUS_VALID) {
      const clusterDist = Math.hypot(x - 45, y + 32);
      if (clusterDist < 22) {
        payload.status[i] = WAFER_DIE_STATUS_FAIL;
        payload.bins[i] = 2;
      } else {
        payload.bins[i] = 1;
      }
    }
  }

  commitWaferMapRevision(payload, payload.dieCount);

  const summary = createWaferYieldSummary();
  computeWaferYieldSummary(payload, summary);
  const yieldPct = summary.yieldPercent;

  return { payload, yieldPct, dieCount: payload.dieCount };
}

export const WaferLiveDemo = defineComponent({
  name: "WaferLiveDemo",
  props: {
    height: {
      type: Number,
      default: 340,
    },
  },
  setup(props) {
    const hostRef = ref<HTMLElement | null>(null);
    const activeEngine = ref<string>("auto");
    const activePreset = ref<ColorScalePresetId>("viridis");
    const yieldText = ref<string>("—");
    const hoverText = ref<string>("Hover a die to inspect");

    let controller: WaferMapController | null = null;
    let cleanupHandle: DemoCleanupHandle | null = null;

    function selectPreset(preset: ColorScalePresetId): void {
      activePreset.value = preset;
      if (controller !== null) {
        controller.setColorScale({ preset });
        controller.requestRender();
      }
    }

    function resetView(): void {
      if (controller !== null) {
        controller.resetViewport();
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

      const { payload, yieldPct, dieCount } = createSyntheticWaferPayload();
      yieldText.value = `${String(dieCount)} dies · ${yieldPct.toFixed(1)}% yield`;

      try {
        controller = createWaferMapController({
          container,
          payload,
          mode: "auto",
          colorScale: { preset: activePreset.value },
          initialWidth: container.clientWidth > 0 ? container.clientWidth : 640,
          initialHeight: props.height,
          onEngineChange: (event) => {
            activeEngine.value = event.activeKind;
          },
          onDieHover: (event) => {
            if (event === null) {
              hoverText.value = "Hover a die to inspect";
            } else {
              hoverText.value = `Die (${String(event.row)}, ${String(event.col)}): ${event.value.toFixed(1)} mV`;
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
          "data-trace-kit-demo": "wafer",
          role: "region",
          "aria-label": "Interactive SEMI 300mm Wafer Die Map Demo",
        },
        [
          h("div", { class: "tk-demo-toolbar" }, [
            h("span", { class: "tk-demo-badge" }, `Wafer · ${activeEngine.value.toUpperCase()}`),
            h("span", { class: "tk-demo-meta" }, `${yieldText.value} · ${hoverText.value}`),
            h("div", { class: "tk-demo-actions" }, [
              ...WAFER_PRESETS.map((preset) =>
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
