import type {
  ViewportDomain,
  ViewportInvalidationEvent,
  ViewportMutationReason,
  WebGL2ContextLostEvent,
  WebGL2ContextRestoredEvent,
  WebGL2FallbackEvent,
} from "@nmdevs/trace-kit-renderers/controller";
import {
  createElement,
  forwardRef,
  useImperativeHandle,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
  type ForwardRefExoticComponent,
  type ReactNode,
  type RefAttributes,
} from "react";
import {
  A11yHost,
  DEFAULT_A11Y_LABEL,
  DEFAULT_A11Y_ROLE_DESCRIPTION,
  createA11yStatusBus,
  type A11yStatusBus,
} from "./a11y-host.js";
import type {
  SpectrumA11yOptions,
  SpectrumEngineHandle,
  SpectrumEngineSnapshot,
  TraceSpectrumViewerProps,
  TraceViewportInteractionOptions,
} from "./types.js";
import { useSpectrumEngine } from "./use-spectrum-engine.js";

const VIEWER_STYLE: CSSProperties = /*#__PURE__*/ Object.freeze({ position: "relative" });
const SURFACE_STYLE: CSSProperties = /*#__PURE__*/ Object.freeze({
  position: "absolute",
  inset: "0",
  width: "100%",
  height: "100%",
});
const SLOT_OVERLAY_STYLE: CSSProperties = /*#__PURE__*/ Object.freeze({
  position: "absolute",
  inset: "0",
  pointerEvents: "none",
});

interface OverlayHostProps {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => SpectrumEngineSnapshot;
  readonly getServerSnapshot: () => SpectrumEngineSnapshot;
  readonly renderOverlay: (snapshot: SpectrumEngineSnapshot) => ReactNode;
}

/**
 * Isolated overlay host: subscribes to discrete engine metadata via `useSyncExternalStore`
 * so rapid pan/zoom domain changes update only the sibling overlay without re-rendering
 * `TraceSpectrumViewer` or reconciling the unmanaged `[data-trace-kit-surface]` canvas container.
 */
function OverlayHost(props: OverlayHostProps): ReactNode {
  const snapshot = useSyncExternalStore(
    props.subscribe,
    props.getSnapshot,
    props.getServerSnapshot,
  );
  return createElement(
    "div",
    {
      "data-trace-kit-slot-overlay": "",
      style: SLOT_OVERLAY_STYLE,
    },
    props.renderOverlay(snapshot),
  );
}

/**
 * Pure-TypeScript React 18/19 component wrapping `useSpectrumEngine` with strict two-layer
 * unmanaged DOM isolation (`[data-trace-kit-viewer]` -> childless `[data-trace-kit-surface]` ->
 * optional isolated sibling `[data-trace-kit-slot-overlay]` -> optional trailing `children`),
 * non-colliding `figureStyle` prop alongside standard `className`/`style`, and forwarded
 * `SpectrumEngineHandle` imperative ref.
 */
export const TraceSpectrumViewer: ForwardRefExoticComponent<
  TraceSpectrumViewerProps & RefAttributes<SpectrumEngineHandle>
> = /*#__PURE__*/ forwardRef<SpectrumEngineHandle, TraceSpectrumViewerProps>(
  function TraceSpectrumViewer(props, ref) {
    const viewerRef = useRef<HTMLDivElement | null>(null);
    const surfaceRef = useRef<HTMLDivElement | null>(null);
    const statusBusRef = useRef<A11yStatusBus | null>(null);
    if (statusBusRef.current === null) {
      statusBusRef.current = createA11yStatusBus();
    }
    const statusBus = statusBusRef.current;

    const a11yEnabled = props.a11y !== false;
    const a11yOptions: SpectrumA11yOptions | undefined =
      typeof props.a11y === "object" && props.a11y !== null ? props.a11y : undefined;

    const interactiveEnabled = props.interactive !== false;
    const effectiveKeyboard =
      a11yEnabled &&
      interactiveEnabled &&
      a11yOptions?.keyboard !== false &&
      props.interactionOptions?.keyboard !== false;

    const disableKeyboardViaA11y = !a11yEnabled || a11yOptions?.keyboard === false;
    const forwardedInteractionOptions: TraceViewportInteractionOptions | undefined =
      disableKeyboardViaA11y
        ? { ...props.interactionOptions, keyboard: false }
        : props.interactionOptions;

    const handle = useSpectrumEngine(surfaceRef, {
      data: props.data,
      traces: props.traces,
      revision: props.revision,
      domain: props.domain,
      mode: props.mode,
      decimation: props.decimation,
      interactive: props.interactive,
      dragMode: props.dragMode,
      homeDomain: props.homeDomain,
      syncBus: props.syncBus,
      crosshair: props.crosshair,
      rangeSelection: props.rangeSelection,
      syncId: props.syncId,
      figureStyle: props.figureStyle,
      axes: props.axes,
      yAxes: props.yAxes,
      hysteresis: props.hysteresis,
      decimationPort: props.decimationPort,
      settlementSink: props.settlementSink,
      autoResize: props.autoResize,
      initialWidth: props.initialWidth,
      initialHeight: props.initialHeight,
      initialDpr: props.initialDpr,
      interactionOptions: forwardedInteractionOptions,
      keyboardTargetRef: viewerRef,
      platform: props.platform,
      subscribeState: false,
      onReady: props.onReady,
      onDomainChange(domain: ViewportDomain, reason: ViewportMutationReason): void {
        statusBus.latest.reason = reason;
        statusBus.latest.contextRestored = false;
        statusBus.notify(false);
        props.onDomainChange?.(domain, reason);
      },
      onInvalidate(event: ViewportInvalidationEvent): void {
        if (event.phase === "settled") {
          statusBus.latest.reason = event.reason;
          statusBus.latest.contextRestored = false;
        }
        props.onInvalidate?.(event);
      },
      onBoxSelect: props.onBoxSelect,
      onGestureStateChange: props.onGestureStateChange,
      onEngineChange: props.onEngineChange,
      onWebGL2Fallback(event: WebGL2FallbackEvent): void {
        statusBus.latest.reason = undefined;
        statusBus.latest.contextRestored = false;
        props.onWebGL2Fallback?.(event);
      },
      onContextLost(event: WebGL2ContextLostEvent): void {
        statusBus.latest.reason = undefined;
        statusBus.latest.contextRestored = false;
        statusBus.notify(true);
        props.onContextLost?.(event);
      },
      onContextRestored(event: WebGL2ContextRestoredEvent): void {
        statusBus.latest.reason = undefined;
        statusBus.latest.contextRestored = true;
        statusBus.notify(true);
        props.onContextRestored?.(event);
      },
      onCrosshairChange: props.onCrosshairChange,
      onRangeChange: props.onRangeChange,
    });

    useImperativeHandle(
      ref,
      (): SpectrumEngineHandle => ({
        get controller() {
          return handle.controllerRef.current;
        },
        get interaction() {
          return handle.interactionRef.current;
        },
        get crosshair() {
          return handle.crosshairRef.current;
        },
        get rangeSelection() {
          return handle.rangeSelectionRef.current;
        },
        render: handle.render,
        requestRender: handle.requestRender,
        clear: handle.clear,
        setDomain: handle.setDomain,
        resize: handle.resize,
        retryWebGL2: handle.retryWebGL2,
        resetDomain: handle.resetDomain,
        zoomByFactor: handle.zoomByFactor,
        panByFraction: handle.panByFraction,
        cancelGesture: handle.cancelGesture,
        dispose: handle.dispose,
      }),
      [
        handle.cancelGesture,
        handle.clear,
        handle.controllerRef,
        handle.crosshairRef,
        handle.dispose,
        handle.interactionRef,
        handle.panByFraction,
        handle.rangeSelectionRef,
        handle.render,
        handle.requestRender,
        handle.resetDomain,
        handle.resize,
        handle.retryWebGL2,
        handle.setDomain,
        handle.zoomByFactor,
      ],
    );

    const viewerStyle: CSSProperties =
      props.style === undefined ? VIEWER_STYLE : { ...VIEWER_STYLE, ...props.style };

    const explicitDescriptionId = a11yOptions?.descriptionId;
    const derivedSummaryId: string | undefined = a11yEnabled
      ? explicitDescriptionId !== undefined && explicitDescriptionId.length > 0
        ? explicitDescriptionId
        : props.id !== undefined && props.id.length > 0
          ? `${props.id}-a11y-summary`
          : undefined
      : undefined;

    const resolvedRole = props.role ?? (a11yEnabled ? "region" : undefined);
    const resolvedRoleDescription =
      props["aria-roledescription"] ??
      (a11yEnabled ? (a11yOptions?.roleDescription ?? DEFAULT_A11Y_ROLE_DESCRIPTION) : undefined);
    const resolvedAriaLabel =
      props["aria-label"] ??
      (a11yEnabled ? (a11yOptions?.label ?? DEFAULT_A11Y_LABEL) : undefined);
    const resolvedAriaDescribedBy = props["aria-describedby"] ?? derivedSummaryId;
    const resolvedTabIndex = props.tabIndex ?? (effectiveKeyboard ? 0 : undefined);

    const surfaceElement = createElement("div", {
      key: "surface",
      ref: surfaceRef,
      "data-trace-kit-surface": "",
      "aria-hidden": "true",
      style: SURFACE_STYLE,
    });

    const overlayElement =
      props.renderOverlay !== undefined
        ? createElement(OverlayHost, {
            key: "overlay",
            subscribe: handle.subscribe,
            getSnapshot: handle.getSnapshot,
            getServerSnapshot: handle.getServerSnapshot,
            renderOverlay: props.renderOverlay,
          })
        : null;

    const a11yElement = a11yEnabled
      ? createElement(A11yHost, {
          key: "a11y",
          subscribe: handle.subscribe,
          getSnapshot: handle.getSnapshot,
          getServerSnapshot: handle.getServerSnapshot,
          statusBus,
          data: props.data,
          traces: props.traces,
          revision: props.revision,
          domain: props.domain,
          options: a11yOptions,
          summaryId: derivedSummaryId,
          keyboardEnabled: effectiveKeyboard,
        })
      : null;

    return createElement(
      "div",
      {
        ref: viewerRef,
        "data-trace-kit-viewer": "",
        ...(props.id !== undefined ? { id: props.id } : {}),
        ...(props.className !== undefined ? { className: props.className } : {}),
        ...(resolvedRole !== undefined ? { role: resolvedRole } : {}),
        ...(resolvedRoleDescription !== undefined
          ? { "aria-roledescription": resolvedRoleDescription }
          : {}),
        ...(resolvedAriaLabel !== undefined ? { "aria-label": resolvedAriaLabel } : {}),
        ...(resolvedAriaDescribedBy !== undefined
          ? { "aria-describedby": resolvedAriaDescribedBy }
          : {}),
        ...(resolvedTabIndex !== undefined ? { tabIndex: resolvedTabIndex } : {}),
        style: viewerStyle,
      },
      surfaceElement,
      overlayElement,
      a11yElement,
      props.children,
    );
  },
);
