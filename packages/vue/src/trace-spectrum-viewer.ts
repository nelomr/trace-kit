import type {
  CrosshairSyncBus,
  DecimationPort,
  DecimationSelection,
  SettlementSink,
  SpectrumDataPayload,
  TraceCollection,
  YAxisRegistration,
} from "@nmdevs/trace-kit-core";
import type { AxisLayout, FigureStyle } from "@nmdevs/trace-kit-renderers";
import type {
  BoxSelectEvent,
  CrosshairReadoutEvent,
  EngineChangeEvent,
  EngineSelectionMode,
  GestureStateChangeEvent,
  HysteresisConfig,
  InteractionDragMode,
  RangeSelectionEvent,
  ViewportDomain,
  ViewportInvalidationEvent,
  ViewportMutationReason,
  WebGL2ContextLostEvent,
  WebGL2ContextRestoredEvent,
  WebGL2FallbackEvent,
} from "@nmdevs/trace-kit-renderers/controller";
import {
  defineComponent,
  h,
  shallowRef,
  type PropType,
  type RenderFunction,
  type SlotsType,
  type VNodeChild,
} from "vue";
import { A11yRegion, type A11yStatusRef } from "./a11y-region.js";
import type {
  SpectrumA11yOptions,
  SpectrumEngineHandle,
  SpectrumEnginePlatformOptions,
  SpectrumEngineReadyEvent,
  TraceCrosshairOptions,
  TraceRangeSelectionOptions,
  TraceSpectrumViewerSlotProps,
  TraceSpectrumViewerSlots,
  TraceViewportInteractionOptions,
} from "./types.js";
import { useSpectrumEngine } from "./use-spectrum-engine.js";

const DEFAULT_ARIA_LABEL = "Spectrum chart";
const DEFAULT_ROLE_DESCRIPTION = "interactive spectrum chart";

const VIEWER_STYLE = /*#__PURE__*/ Object.freeze({ position: "relative" });
const SURFACE_STYLE = /*#__PURE__*/ Object.freeze({
  position: "absolute",
  inset: "0",
  width: "100%",
  height: "100%",
});
const SLOT_OVERLAY_STYLE = /*#__PURE__*/ Object.freeze({
  position: "absolute",
  inset: "0",
  pointerEvents: "none",
});

/**
 * Pure-TypeScript Vue 3 component wrapping `useSpectrumEngine` with strict two-layer
 * VDOM/hydration-safe DOM isolation (`[data-trace-kit-viewer]` -> childless
 * `[data-trace-kit-surface]` -> optional sibling `[data-trace-kit-slot-overlay]` -> optional
 * trailing `#default`), non-colliding `figureStyle` prop, 12 typed `emits`, lazy getter-backed
 * scoped slots, and `expose(SpectrumEngineHandle)`.
 */
export const TraceSpectrumViewer = /*#__PURE__*/ defineComponent({
  name: "TraceSpectrumViewer",
  props: {
    id: {
      type: String as PropType<string | undefined>,
      default: undefined,
    },
    a11y: {
      type: [Boolean, Object] as PropType<boolean | SpectrumA11yOptions | undefined>,
      default: true,
    },
    data: {
      type: Object as PropType<SpectrumDataPayload | null | undefined>,
      default: undefined,
    },
    traces: {
      type: Object as PropType<TraceCollection | null | undefined>,
      default: undefined,
    },
    revision: {
      type: Number as PropType<number | undefined>,
      default: undefined,
    },
    domain: {
      type: Object as PropType<ViewportDomain | undefined>,
      default: undefined,
    },
    mode: {
      type: String as PropType<EngineSelectionMode | undefined>,
      default: undefined,
    },
    decimation: {
      type: Object as PropType<DecimationSelection | undefined>,
      default: undefined,
    },
    interactive: {
      type: Boolean,
      default: true,
    },
    dragMode: {
      type: String as PropType<InteractionDragMode | undefined>,
      default: undefined,
    },
    homeDomain: {
      type: Object as PropType<ViewportDomain | undefined>,
      default: undefined,
    },
    syncBus: {
      type: Object as PropType<CrosshairSyncBus | null | undefined>,
      default: undefined,
    },
    crosshair: {
      type: [Boolean, Object] as PropType<boolean | TraceCrosshairOptions | undefined>,
      default: undefined,
    },
    rangeSelection: {
      type: [Boolean, Object] as PropType<boolean | TraceRangeSelectionOptions | undefined>,
      default: undefined,
    },
    syncId: {
      type: String as PropType<string | undefined>,
      default: undefined,
    },
    figureStyle: {
      type: Object as PropType<Partial<FigureStyle> | undefined>,
      default: undefined,
    },
    axes: {
      type: Object as PropType<Partial<AxisLayout> | undefined>,
      default: undefined,
    },
    yAxes: {
      type: Array as PropType<readonly YAxisRegistration[] | undefined>,
      default: undefined,
    },
    hysteresis: {
      type: Object as PropType<HysteresisConfig | undefined>,
      default: undefined,
    },
    decimationPort: {
      type: Object as PropType<DecimationPort | undefined>,
      default: undefined,
    },
    settlementSink: {
      type: Object as PropType<SettlementSink | undefined>,
      default: undefined,
    },
    autoResize: {
      type: Boolean,
      default: true,
    },
    initialWidth: {
      type: Number as PropType<number | undefined>,
      default: undefined,
    },
    initialHeight: {
      type: Number as PropType<number | undefined>,
      default: undefined,
    },
    initialDpr: {
      type: Number as PropType<number | undefined>,
      default: undefined,
    },
    interactionOptions: {
      type: Object as PropType<TraceViewportInteractionOptions | undefined>,
      default: undefined,
    },
    platform: {
      type: Object as PropType<SpectrumEnginePlatformOptions | undefined>,
      default: undefined,
    },
  },
  emits: {
    ready: (event: SpectrumEngineReadyEvent): boolean => event.controller !== undefined,
    "update:domain": (domain: ViewportDomain): boolean => typeof domain.xMin === "number",
    domainChange: (domain: ViewportDomain, reason: ViewportMutationReason): boolean =>
      typeof domain.xMin === "number" && typeof reason === "string",
    invalidate: (event: ViewportInvalidationEvent): boolean => typeof event.seq === "number",
    boxSelect: (event: BoxSelectEvent): boolean => typeof event.startDeviceX === "number",
    gestureStateChange: (event: GestureStateChangeEvent): boolean => typeof event.state === "string",
    engineChange: (event: EngineChangeEvent): boolean => typeof event.activeKind === "string",
    webgl2Fallback: (event: WebGL2FallbackEvent): boolean => typeof event.sampleCount === "number",
    contextLost: (event: WebGL2ContextLostEvent): boolean =>
      typeof event.statusMessage === "string",
    contextRestored: (event: WebGL2ContextRestoredEvent): boolean =>
      typeof event.restoreCount === "number",
    crosshairChange: (event: CrosshairReadoutEvent): boolean => typeof event.active === "boolean",
    rangeChange: (event: RangeSelectionEvent): boolean => typeof event.active === "boolean",
  },
  slots: Object as SlotsType<TraceSpectrumViewerSlots>,
  setup(props, { attrs, slots, emit, expose }): SpectrumEngineHandle | RenderFunction {
    const viewerRef = shallowRef<HTMLDivElement | null>(null);
    const surfaceRef = shallowRef<HTMLDivElement | null>(null);
    const lastStatusRef: A11yStatusRef = {
      reason: undefined,
      contextRestored: false,
    };

    const initialA11yEnabled = props.a11y !== false;
    const initialA11yOpts =
      typeof props.a11y === "object" && props.a11y !== null ? props.a11y : undefined;
    const disableKeyboardViaA11y = !initialA11yEnabled || initialA11yOpts?.keyboard === false;
    const resolvedInteractionOptions: TraceViewportInteractionOptions | undefined =
      disableKeyboardViaA11y
        ? {
            ...props.interactionOptions,
            keyboard: false,
          }
        : props.interactionOptions;

    const handle = useSpectrumEngine(surfaceRef, {
      data: () => props.data,
      traces: () => props.traces,
      revision: () => props.revision,
      domain: () => props.domain,
      mode: () => props.mode,
      decimation: () => props.decimation,
      interactive: () => props.interactive,
      dragMode: () => props.dragMode,
      homeDomain: () => props.homeDomain,
      syncBus: () => props.syncBus,
      crosshair: () => props.crosshair,
      rangeSelection: () => props.rangeSelection,
      syncId: () => props.syncId,
      ...(props.figureStyle !== undefined ? { figureStyle: props.figureStyle } : {}),
      ...(props.axes !== undefined ? { axes: props.axes } : {}),
      ...(props.yAxes !== undefined ? { yAxes: props.yAxes } : {}),
      ...(props.hysteresis !== undefined ? { hysteresis: props.hysteresis } : {}),
      ...(props.decimationPort !== undefined ? { decimationPort: props.decimationPort } : {}),
      ...(props.settlementSink !== undefined ? { settlementSink: props.settlementSink } : {}),
      autoResize: props.autoResize,
      ...(props.initialWidth !== undefined ? { initialWidth: props.initialWidth } : {}),
      ...(props.initialHeight !== undefined ? { initialHeight: props.initialHeight } : {}),
      ...(props.initialDpr !== undefined ? { initialDpr: props.initialDpr } : {}),
      keyboardTarget: viewerRef,
      ...(resolvedInteractionOptions !== undefined
        ? { interactionOptions: resolvedInteractionOptions }
        : {}),
      ...(props.platform !== undefined ? { platform: props.platform } : {}),
      onReady(event) {
        emit("ready", event);
      },
      onDomainChange(snapshot, reason) {
        lastStatusRef.reason = reason;
        emit("update:domain", snapshot);
        emit("domainChange", snapshot, reason);
      },
      onInvalidate(event) {
        emit("invalidate", event);
      },
      onBoxSelect(event) {
        emit("boxSelect", event);
      },
      onGestureStateChange(event) {
        emit("gestureStateChange", event);
      },
      onEngineChange(event) {
        emit("engineChange", event);
      },
      onWebGL2Fallback(event) {
        emit("webgl2Fallback", event);
      },
      onContextLost(event) {
        lastStatusRef.contextRestored = false;
        emit("contextLost", event);
      },
      onContextRestored(event) {
        lastStatusRef.contextRestored = true;
        emit("contextRestored", event);
      },
      onCrosshairChange(event) {
        emit("crosshairChange", event);
      },
      onRangeChange(event) {
        emit("rangeChange", event);
      },
    });

    expose(handle);

    // Lazy getter-backed slot props: when no slot reads a property, zero reactive refs are
    // tracked by the render effect, keeping 60 Hz Path A streaming at 0 Vue re-renders.
    const slotProps: TraceSpectrumViewerSlotProps = {
      get isReady() {
        return handle.isReady.value;
      },
      get activeKind() {
        return handle.activeKind.value;
      },
      get mode() {
        return handle.mode.value;
      },
      get domain() {
        return handle.domain.value;
      },
      get sampleCount() {
        return handle.sampleCount.value;
      },
      get contextLost() {
        return handle.contextLost.value;
      },
      get webgl2Fallback() {
        return handle.webgl2Fallback.value;
      },
      get gestureState() {
        return handle.gestureState.value;
      },
    };

    return () => {
      const a11yEnabled = props.a11y !== false;
      const a11yOpts =
        typeof props.a11y === "object" && props.a11y !== null ? props.a11y : undefined;
      const explicitDescId = a11yOpts?.descriptionId;
      const resolvedDescriptionId =
        explicitDescId !== undefined && explicitDescId.length > 0
          ? explicitDescId
          : props.id !== undefined && props.id.length > 0
            ? `${props.id}-a11y-summary`
            : undefined;
      const effectiveKeyboard =
        a11yEnabled &&
        props.interactive !== false &&
        a11yOpts?.keyboard !== false &&
        props.interactionOptions?.keyboard !== false;

      const children: VNodeChild[] = [
        h("div", {
          ref: surfaceRef,
          "data-trace-kit-surface": "",
          "aria-hidden": "true",
          style: SURFACE_STYLE,
        }),
      ];

      if (slots.overlay !== undefined) {
        const overlayContent = slots.overlay(slotProps);
        const overlayChildren =
          overlayContent === null || overlayContent === undefined
            ? undefined
            : Array.isArray(overlayContent)
              ? overlayContent
              : [overlayContent];
        children.push(
          h(
            "div",
            {
              "data-trace-kit-slot-overlay": "",
              style: SLOT_OVERLAY_STYLE,
            },
            overlayChildren,
          ),
        );
      }

      if (a11yEnabled) {
        children.push(
          h(A11yRegion, {
            handle,
            data: props.data,
            traces: props.traces,
            revision: props.revision,
            domain: props.domain,
            options: a11yOpts,
            summaryId: resolvedDescriptionId,
            keyboardActive: effectiveKeyboard,
            lastStatusRef,
          }),
        );
      }

      if (slots.default !== undefined) {
        children.push(slots.default(slotProps));
      }

      const viewerProps: Record<string, unknown> = {
        ref: viewerRef,
        "data-trace-kit-viewer": "",
        style: VIEWER_STYLE,
        ...(props.id !== undefined ? { id: props.id } : {}),
      };

      if (a11yEnabled) {
        if (attrs["role"] === undefined) {
          viewerProps["role"] = "region";
        }
        if (attrs["aria-roledescription"] === undefined) {
          viewerProps["aria-roledescription"] =
            a11yOpts?.roleDescription ?? DEFAULT_ROLE_DESCRIPTION;
        }
        if (attrs["aria-label"] === undefined) {
          viewerProps["aria-label"] = a11yOpts?.label ?? DEFAULT_ARIA_LABEL;
        }
        if (attrs["aria-describedby"] === undefined && resolvedDescriptionId !== undefined) {
          viewerProps["aria-describedby"] = resolvedDescriptionId;
        }
        if (
          attrs["tabindex"] === undefined &&
          attrs["tabIndex"] === undefined &&
          effectiveKeyboard
        ) {
          viewerProps["tabindex"] = 0;
        }
      }

      return h("div", viewerProps, children);
    };
  },
});
