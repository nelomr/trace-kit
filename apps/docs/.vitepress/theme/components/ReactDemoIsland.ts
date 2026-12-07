import { defineComponent, h, onBeforeUnmount, onMounted, ref, type PropType } from "vue";
import {
  releaseCanvasWebGLContext,
  releaseContainerWebGLContexts,
} from "../utils/webglCleanup.ts";

export interface ReactIslandRoot {
  unmount(): void;
}

export interface ReactIslandModule {
  mount(container: HTMLElement): ReactIslandRoot;
}

export type ReactDemoKey = "spectrum";

const DEFAULT_LOADERS: Record<ReactDemoKey, () => Promise<ReactIslandModule>> = {
  spectrum: () => import("../../islands/react/ReactSpectrumDemo.ts"),
};

function formatHeight(height: number | string): string {
  return typeof height === "number" ? `${String(height)}px` : height;
}

export const ReactDemoIsland = defineComponent({
  name: "ReactDemoIsland",
  props: {
    demo: {
      type: String as PropType<ReactDemoKey>,
      default: "spectrum",
    },
    loader: {
      type: Function as PropType<(() => Promise<ReactIslandModule>) | undefined>,
      default: undefined,
    },
    height: {
      type: [Number, String] as PropType<number | string>,
      default: 340,
    },
    label: {
      type: String,
      default: "Interactive React 19 TraceKit Demo",
    },
  },
  setup(props) {
    const hostRef = ref<HTMLElement | null>(null);
    const isMountedIsland = ref(false);
    const loadError = ref<string | null>(null);
    let cancelled = false;
    let activeRoot: ReactIslandRoot | null = null;

    onMounted(() => {
      if (import.meta.env.SSR || typeof window === "undefined") {
        return;
      }
      const host = hostRef.value;
      if (host === null) {
        return;
      }
      const resolveLoader = props.loader ?? DEFAULT_LOADERS[props.demo];
      void resolveLoader()
        .then((mod) => {
          if (cancelled || hostRef.value !== host) {
            return;
          }
          activeRoot = mod.mount(host);
          isMountedIsland.value = true;
        })
        .catch((error: unknown) => {
          if (!cancelled) {
            loadError.value =
              error instanceof Error ? error.message : "Failed to mount React demo island.";
          }
        });
    });

    onBeforeUnmount(() => {
      cancelled = true;
      isMountedIsland.value = false;
      const host = hostRef.value;
      const canvases = host !== null ? Array.from(host.querySelectorAll("canvas")) : [];
      const root = activeRoot;
      activeRoot = null;
      if (root !== null) {
        root.unmount();
      }
      for (let i = 0; i < canvases.length; i += 1) {
        releaseCanvasWebGLContext(canvases[i]);
      }
      releaseContainerWebGLContexts(host);
    });

    return () =>
      h(
        "div",
        {
          class: "tk-demo-frame tk-react-island",
          "data-trace-kit-island": "react",
          "data-demo": props.demo,
          role: "region",
          "aria-label": props.label,
        },
        [
          loadError.value !== null
            ? h("p", { class: "tk-demo-error" }, loadError.value)
            : !isMountedIsland.value
              ? h("div", { class: "tk-island-placeholder" }, `Loading ${props.label}...`)
              : null,
          h("div", {
            ref: hostRef,
            class: "tk-react-island-host",
            style: isMountedIsland.value ? { minHeight: formatHeight(props.height) } : undefined,
          }),
        ],
      );
  },
});
