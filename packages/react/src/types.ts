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
  CrosshairController,
  CrosshairControllerOptions,
  CrosshairReadoutEvent,
  EngineChangeEvent,
  EngineKind,
  EngineSelectionMode,
  GestureStateChangeEvent,
  HysteresisConfig,
  InteractionDragMode,
  InteractionGestureState,
  RangeSelectionController,
  RangeSelectionControllerOptions,
  RangeSelectionEvent,
  SpectrumEngineController,
  SpectrumEngineControllerOptions,
  ViewportDomain,
  ViewportInteractionController,
  ViewportInteractionControllerOptions,
  ViewportInvalidationEvent,
  ViewportMutationReason,
  WebGL2ContextLostEvent,
  WebGL2ContextRestoredEvent,
  WebGL2FallbackEvent,
} from "@nmdevs/trace-kit-renderers/controller";
import type { AriaRole, CSSProperties, ReactNode, RefObject } from "react";

/**
 * Accessibility configuration for `<TraceSpectrumViewer />`.
 * Identical 1:1 parity contract with `@nmdevs/trace-kit-vue`.
 */
export interface SpectrumA11yOptions {
  /** Accessible label for `[data-trace-kit-viewer]`. Default: `"Spectrum chart"`. */
  readonly label?: string | undefined;
  /** Spoken role description for `[data-trace-kit-viewer]`. Default: `"interactive spectrum chart"`. */
  readonly roleDescription?: string | undefined;
  /**
   * Explicit ID for `[data-trace-kit-a11y-summary]` linked via `aria-describedby`.
   * When omitted and `<TraceSpectrumViewer id="...">` is provided, deterministically
   * derives `${id}-a11y-summary`. When neither is provided, `aria-describedby` is omitted.
   */
  readonly descriptionId?: string | undefined;
  readonly xLabel?: string | undefined;
  readonly yLabel?: string | undefined;
  /** Clamped to `[2, 256]`. Default: `32`. */
  readonly maxRows?: number | undefined;
  readonly xPrecision?: number | undefined;
  readonly yPrecision?: number | undefined;
  /** Trailing settle debounce in milliseconds for live & table updates. Default: `300`. */
  readonly debounceMs?: number | undefined;
  /** Emit polite `aria-live` updates on settled viewport/engine/context changes. Default: `true`. */
  readonly liveAnnouncements?: boolean | undefined;
  /** Render the visually hidden semantic `<table>`. Default: `true`. */
  readonly includeTable?: boolean | undefined;
  /** Enable focus-scoped keyboard controls when `interactive` is true. Default: `true`. */
  readonly keyboard?: boolean | undefined;
  /** Injectable timer seams for deterministic testing. */
  readonly setTimeout?: ((callback: () => void, ms: number) => number) | undefined;
  readonly clearTimeout?: ((handle: number) => void) | undefined;
}

/** Grouped injectable platform and test seams forwarded to `createSpectrumEngineController`. */
export type SpectrumEnginePlatformOptions = Pick<
  SpectrumEngineControllerOptions,
  | "createCanvas2DRenderer"
  | "createWebGL2Renderer"
  | "createCanvas"
  | "resizeObserverFactory"
  | "getDevicePixelRatio"
  | "requestAnimationFrame"
  | "cancelAnimationFrame"
>;

/** Mount-time interaction configuration forwarded to `createViewportInteractionController`. */
export type TraceViewportInteractionOptions = Omit<
  ViewportInteractionControllerOptions,
  | "controller"
  | "enabled"
  | "dragMode"
  | "homeDomain"
  | "onDomainChange"
  | "onInvalidate"
  | "onBoxSelect"
  | "onGestureStateChange"
>;

/** Opt-in crosshair configuration forwarded to `createCrosshairController`. */
export type TraceCrosshairOptions = Omit<
  CrosshairControllerOptions,
  "controller" | "bus" | "sourceId" | "enabled" | "onReadout"
>;

/** Opt-in range selection configuration forwarded to `createRangeSelectionController`. */
export type TraceRangeSelectionOptions = Omit<
  RangeSelectionControllerOptions,
  "controller" | "bus" | "sourceId" | "enabled" | "keyboardTarget" | "onRangeChange"
>;

/** Payload delivered to `onReady` once the controller attaches to a host element. */
export interface SpectrumEngineReadyEvent {
  readonly controller: SpectrumEngineController;
  readonly interaction: ViewportInteractionController | null;
  readonly crosshair: CrosshairController | null;
  readonly rangeSelection: RangeSelectionController | null;
}

/** Frozen discrete metadata snapshot exposed via `useSyncExternalStore`. */
export interface SpectrumEngineSnapshot {
  readonly isReady: boolean;
  readonly activeKind: EngineKind;
  readonly mode: EngineSelectionMode;
  readonly domain: ViewportDomain;
  readonly sampleCount: number;
  readonly contextLost: boolean;
  readonly webgl2Fallback: boolean;
  readonly gestureState: InteractionGestureState;
}

export interface UseSpectrumEngineOptions {
  // Synchronized reactive props (shallow-diffed imperatively in single commit order)
  readonly data?: SpectrumDataPayload | null | undefined;
  readonly traces?: TraceCollection | null | undefined;
  readonly revision?: number | undefined;
  readonly domain?: ViewportDomain | undefined;
  readonly mode?: EngineSelectionMode | undefined;
  readonly decimation?: DecimationSelection | undefined;
  readonly interactive?: boolean | undefined;
  readonly dragMode?: InteractionDragMode | undefined;
  readonly homeDomain?: ViewportDomain | undefined;
  readonly syncBus?: CrosshairSyncBus | null | undefined;
  readonly crosshair?: boolean | TraceCrosshairOptions | undefined;
  readonly rangeSelection?: boolean | TraceRangeSelectionOptions | undefined;
  readonly syncId?: string | undefined;

  // Mount-time (immutable) engine options
  readonly figureStyle?: Partial<FigureStyle> | undefined;
  readonly axes?: Partial<AxisLayout> | undefined;
  readonly yAxes?: readonly YAxisRegistration[] | undefined;
  readonly hysteresis?: HysteresisConfig | undefined;
  readonly decimationPort?: DecimationPort | undefined;
  readonly settlementSink?: SettlementSink | undefined;
  readonly autoResize?: boolean | undefined;
  readonly initialWidth?: number | undefined;
  readonly initialHeight?: number | undefined;
  readonly initialDpr?: number | undefined;
  readonly interactionOptions?: TraceViewportInteractionOptions | undefined;
  /**
   * Optional ref to the focusable `EventTarget` receiving focus-scoped `keydown` events.
   * Dereferenced strictly post-commit when constructing `ViewportInteractionController`.
   * Defaults to `controller.container` when omitted.
   */
  readonly keyboardTargetRef?: RefObject<EventTarget | null> | undefined;
  readonly platform?: SpectrumEnginePlatformOptions | undefined;

  /**
   * When `false`, disables metadata re-render subscriptions in the calling component while
   * keeping `subscribe` / `getSnapshot` live for isolated child overlays. Default: `true`.
   */
  readonly subscribeState?: boolean | undefined;

  // Event callbacks (always invoked via latest-callback ref — never tear down the controller)
  readonly onReady?: ((event: SpectrumEngineReadyEvent) => void) | undefined;
  readonly onDomainChange?:
    | ((domain: ViewportDomain, reason: ViewportMutationReason) => void)
    | undefined;
  readonly onInvalidate?: ((event: ViewportInvalidationEvent) => void) | undefined;
  readonly onBoxSelect?: ((event: BoxSelectEvent) => void) | undefined;
  readonly onGestureStateChange?: ((event: GestureStateChangeEvent) => void) | undefined;
  readonly onEngineChange?: ((event: EngineChangeEvent) => void) | undefined;
  readonly onWebGL2Fallback?: ((event: WebGL2FallbackEvent) => void) | undefined;
  readonly onContextLost?: ((event: WebGL2ContextLostEvent) => void) | undefined;
  readonly onContextRestored?: ((event: WebGL2ContextRestoredEvent) => void) | undefined;
  readonly onCrosshairChange?: ((event: CrosshairReadoutEvent) => void) | undefined;
  readonly onRangeChange?: ((event: RangeSelectionEvent) => void) | undefined;
}

/** Imperative ref handle exposed by `TraceSpectrumViewer` via `forwardRef` / `useImperativeHandle`. */
export interface SpectrumEngineHandle {
  /** Live active `SpectrumEngineController` instance, or `null` prior to mount / after dispose. */
  readonly controller: SpectrumEngineController | null;
  /** Live active `ViewportInteractionController` instance, or `null` when detached/disabled. */
  readonly interaction: ViewportInteractionController | null;
  /** Live active `CrosshairController` instance, or `null` when detached/not opted in. */
  readonly crosshair: CrosshairController | null;
  /** Live active `RangeSelectionController` instance, or `null` when detached/not opted in. */
  readonly rangeSelection: RangeSelectionController | null;

  // 11 no-op-guarded imperative methods matching `@nmdevs/trace-kit-vue` 1:1 (arrow-typed for safe destructuring)
  readonly render: () => void;
  readonly requestRender: () => void;
  readonly clear: () => void;
  readonly setDomain: (xMin: number, xMax: number, yMin: number, yMax: number) => void;
  readonly resize: (width: number, height: number, dpr?: number) => void;
  readonly retryWebGL2: () => boolean;
  readonly resetDomain: () => void;
  readonly zoomByFactor: (
    factorX: number,
    factorY: number,
    normX?: number,
    normY?: number,
  ) => boolean;
  readonly panByFraction: (fractionX: number, fractionY: number) => boolean;
  readonly cancelGesture: () => void;
  readonly dispose: () => void;
}

/** Full return shape of `useSpectrumEngine`. */
export interface UseSpectrumEngineReturn extends SpectrumEngineSnapshot, SpectrumEngineHandle {
  readonly controllerRef: RefObject<SpectrumEngineController | null>;
  readonly interactionRef: RefObject<ViewportInteractionController | null>;
  readonly crosshairRef: RefObject<CrosshairController | null>;
  readonly rangeSelectionRef: RefObject<RangeSelectionController | null>;
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => SpectrumEngineSnapshot;
  readonly getServerSnapshot: () => SpectrumEngineSnapshot;
}

/** Props accepted by `<TraceSpectrumViewer />`. */
export interface TraceSpectrumViewerProps extends Omit<UseSpectrumEngineOptions, "subscribeState"> {
  readonly className?: string | undefined;
  readonly style?: CSSProperties | undefined;
  readonly id?: string | undefined;
  /**
   * Accessibility configuration (`true` by default; pass `false` to opt out completely
   * or an options object to customize labels, row budget, debounce, and timer seams).
   */
  readonly a11y?: boolean | SpectrumA11yOptions | undefined;
  /** Optional explicit ARIA role override for `[data-trace-kit-viewer]`. */
  readonly role?: AriaRole | undefined;
  /** Optional explicit `aria-label` override for `[data-trace-kit-viewer]`. */
  readonly "aria-label"?: string | undefined;
  /** Optional explicit `aria-roledescription` override for `[data-trace-kit-viewer]`. */
  readonly "aria-roledescription"?: string | undefined;
  /** Optional explicit `aria-describedby` override for `[data-trace-kit-viewer]`. */
  readonly "aria-describedby"?: string | undefined;
  /** Optional explicit `tabIndex` override for `[data-trace-kit-viewer]`. */
  readonly tabIndex?: number | undefined;
  /**
   * Optional overlay render prop mounted inside an isolated sibling `[data-trace-kit-slot-overlay]`.
   * Subscribes independently via `useSyncExternalStore` so rapid pan/zoom updates never re-render
   * `TraceSpectrumViewer` or reconcile `[data-trace-kit-surface]`.
   */
  readonly renderOverlay?: ((snapshot: SpectrumEngineSnapshot) => ReactNode) | undefined;
  readonly children?: ReactNode;
}
