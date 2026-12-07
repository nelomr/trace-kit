import {
  AXIS_MASK_X,
  AXIS_MASK_XY,
  Y_SCALE_KIND_LOG,
  allocateSourceId,
  computeBoxZoomDomain,
  createMutableViewportDomain,
  projectAbsoluteX,
  projectY,
  type CrosshairSyncBus,
  type MutableViewportDomain,
  type RangeSyncPhase,
  type RangeSyncState,
} from "@nmdevs/trace-kit-core";
import {
  DEFAULT_MIN_BOX_SIZE_CSS,
  classifyPointerRegion,
  isInteractiveKeyboardTarget,
  mapCssToDeviceX,
  mapCssToDeviceY,
  mapDeviceToCssX,
  mapDeviceToCssY,
} from "./input-normalizer.js";
import { createRangeSelectionOverlay } from "./range-selection-overlay.js";
import type {
  BrushCancelReason,
  BrushMode,
  BrushState,
  BrushStateChangeEvent,
  BrushTrigger,
  RangeSelectionController,
  RangeSelectionControllerOptions,
  RangeSelectionEvent,
  RangeSelectionOverlay,
} from "./range-selection-types.js";
import type { SpectrumEngineController } from "./types.js";

const PASSIVE_CAPTURE_OPTS: AddEventListenerOptions = Object.freeze({
  passive: true,
  capture: true,
});

interface MutableRangeState {
  active: boolean;
  phase: RangeSyncPhase;
  sourceId: string | null;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  hasY: boolean;
  seq: number;
}

interface MutableRangeEvent {
  active: boolean;
  phase: RangeSyncPhase;
  sourceId: string | null;
  isLocal: boolean;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  hasY: boolean;
  seq: number;
}

function assertNonNegativeFinite(value: number, name: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(
      `RangeSelectionController: ${name} must be a finite number >= 0 (received ${value}).`,
    );
  }
  return value;
}

function isPrimaryContact(event: PointerEvent): boolean {
  if (event.pointerType === "touch" || event.pointerType === "pen") {
    return true;
  }
  return event.button === 0;
}

function trySetPointerCapture(container: HTMLElement, pointerId: number): void {
  if (typeof container.setPointerCapture !== "function") return;
  try {
    container.setPointerCapture(pointerId);
  } catch {
    // Synthetic PointerEvents in headless/DOM harnesses may throw NotFoundError.
  }
}

function tryReleasePointerCapture(container: HTMLElement, pointerId: number): void {
  if (typeof container.releasePointerCapture !== "function") return;
  try {
    container.releasePointerCapture(pointerId);
  } catch {
    // Ignore when pointer was never captured or already released.
  }
}

function isEventTargetLike(value: unknown): value is EventTarget {
  return (
    value !== null &&
    typeof value === "object" &&
    "addEventListener" in value &&
    typeof value.addEventListener === "function" &&
    "removeEventListener" in value &&
    typeof value.removeEventListener === "function"
  );
}

class RangeSelectionControllerImpl implements RangeSelectionController {
  readonly #controller: SpectrumEngineController;
  readonly #container: HTMLElement;
  readonly #sourceId: string;
  readonly #overlay: RangeSelectionOverlay;
  readonly #escapeTarget: EventTarget;
  readonly #keyboardTarget: EventTarget | null;
  readonly #scrollTarget: EventTarget | null;
  readonly #windowTarget: EventTarget | null;

  #bus: CrosshairSyncBus | null;
  #unsubscribeBus: (() => void) | null = null;
  #unsubscribeLayout: (() => void) | null = null;

  #mode: BrushMode;
  #syncMode: BrushMode;
  #trigger: BrushTrigger;
  #liveSync: boolean;
  #minBrushSizeCss: number;
  #clearOnEscape: boolean;
  #clearOnClick: boolean;
  #enabled: boolean;
  #onRangeChange: ((event: RangeSelectionEvent) => void) | undefined;
  #onStateChange: ((event: BrushStateChangeEvent) => void) | undefined;

  #state: BrushState = "idle";
  #active = false;
  #disposed = false;
  #disposing = false;
  #gestureLatched = false;
  #escapeAttached = false;
  #epoch = 0;

  // Cached container bounding rect scalars (0 getBoundingClientRect() calls during pointermove).
  #rectLeft = 0;
  #rectTop = 0;
  #rectWidth = 0;
  #rectHeight = 0;
  #rectDirty = true;

  // Single preallocated scalar pointer slot (zero Map/Set/object allocations).
  #pointerActive = false;
  #pointerId = 0;
  #startCssX = 0;
  #startCssY = 0;
  #startDevX = 0;
  #startDevY = 0;

  readonly #scratchDomain: MutableViewportDomain = createMutableViewportDomain();
  readonly #localState: MutableRangeState = {
    active: false,
    phase: "idle",
    sourceId: null,
    xMin: Number.NaN,
    xMax: Number.NaN,
    yMin: Number.NaN,
    yMax: Number.NaN,
    hasY: false,
    seq: 0,
  };
  readonly #rangeEvent: MutableRangeEvent = {
    active: false,
    phase: "idle",
    sourceId: null,
    isLocal: false,
    xMin: Number.NaN,
    xMax: Number.NaN,
    yMin: Number.NaN,
    yMax: Number.NaN,
    hasY: false,
    seq: 0,
  };

  readonly #onBusUpdate = (busState: Readonly<RangeSyncState>): void => {
    if (this.#disposed) return;
    // Local drag owns the overlay and brush state while armed/brushing unless publishing own live preview.
    const isDragging = this.#state === "armed" || this.#state === "brushing";
    if (isDragging) {
      if (busState.active && busState.sourceId === this.#sourceId) {
        this.#applyState(busState, true);
      }
      return;
    }

    if (!this.#enabled) {
      if (this.#state === "selected") {
        if (!this.#transitionState("idle", null)) return;
      }
      this.#hideAndNotifyInactive();
      return;
    }

    if (busState.active) {
      const targetState: BrushState = busState.phase === "committed" ? "selected" : "idle";
      if (this.#state !== targetState) {
        if (!this.#transitionState(targetState, null)) return;
      }
      this.#applyState(busState, true);
      return;
    }

    if (this.#state === "selected") {
      if (!this.#transitionState("idle", null)) return;
    }
    this.#hideAndNotifyInactive();
  };

  readonly #onLayoutChange = (): void => {
    this.#rectDirty = true;
    if (this.#disposed) return;
    // If an external controller (e.g., ViewportInteractionController cancelling trailing wheel settle
    // when registered after us) cleared gestureActive while we hold the active brush latch, restore it.
    if (this.#gestureLatched && !this.#controller.gestureActive) {
      this.#controller.setGestureActive(true);
      return;
    }
    if (!this.#enabled) return;
    const state = this.#currentState();
    if (state.active) {
      this.#paintOverlay(state);
    }
  };

  readonly #onScroll = (): void => {
    this.#rectDirty = true;
  };

  readonly #onPointerDown = (event: PointerEvent): void => {
    if (this.#disposed || !this.#enabled || this.#pointerActive) return;
    if (!isPrimaryContact(event)) return;
    // Disjoint trigger predicate: Shift is reserved for ViewportInteractionController box-zoom.
    if (event.shiftKey || event.ctrlKey || event.metaKey) return;
    if (this.#trigger === "alt" && !event.altKey) return;

    this.#refreshRect();
    const cssX = event.clientX - this.#rectLeft;
    const cssY = event.clientY - this.#rectTop;
    const t = this.#controller.transform;
    const devX = mapCssToDeviceX(cssX, this.#rectWidth, t);
    const devY = mapCssToDeviceY(cssY, this.#rectHeight, t);
    if (classifyPointerRegion(t, devX, devY) !== "plot") return;

    this.#pointerActive = true;
    this.#pointerId = event.pointerId;
    this.#startCssX = cssX;
    this.#startCssY = cssY;
    this.#startDevX = devX;
    this.#startDevY = devY;

    trySetPointerCapture(this.#container, event.pointerId);
    this.#latchGestureActive();
    this.#attachEscapeListener();
    try {
      if (!this.#transitionState("armed", null)) {
        this.#releaseActivePointer();
        this.#detachEscapeListener();
        this.#releaseGestureActive();
      }
    } catch (error) {
      this.#releaseActivePointer();
      this.#detachEscapeListener();
      this.#state = "idle";
      this.#releaseGestureActive();
      throw error;
    }
  };

  readonly #onPointerMove = (event: PointerEvent): void => {
    if (this.#disposed || !this.#pointerActive || event.pointerId !== this.#pointerId) return;

    const cssX = event.clientX - this.#rectLeft;
    const cssY = event.clientY - this.#rectTop;

    if (this.#state === "armed") {
      const dx = Math.abs(cssX - this.#startCssX);
      const dy = Math.abs(cssY - this.#startCssY);
      const exceeded =
        this.#mode === "x"
          ? dx >= this.#minBrushSizeCss
          : dx >= this.#minBrushSizeCss || dy >= this.#minBrushSizeCss;
      if (!exceeded) return;
      if (!this.#transitionState("brushing", null)) return;
    }

    if (this.#state !== "brushing") return;

    const t = this.#controller.transform;
    const curDevX = mapCssToDeviceX(cssX, this.#rectWidth, t);
    const curDevY = mapCssToDeviceY(cssY, this.#rectHeight, t);
    const axisMask = this.#mode === "xy" ? AXIS_MASK_XY : AXIS_MASK_X;
    const valid = computeBoxZoomDomain(
      t,
      this.#startDevX,
      this.#startDevY,
      curDevX,
      curDevY,
      axisMask,
      undefined,
      this.#scratchDomain,
    );
    if (!valid) {
      this.#overlay.hide();
      return;
    }

    const hasY = this.#mode === "xy";
    const xMin = this.#scratchDomain.xMin;
    const xMax = this.#scratchDomain.xMax;
    const yMin = hasY ? this.#scratchDomain.yMin : Number.NaN;
    const yMax = hasY ? this.#scratchDomain.yMax : Number.NaN;

    if (this.#bus !== null && this.#liveSync) {
      this.#bus.publishRange(this.#sourceId, xMin, xMax, yMin, yMax, hasY, "brushing");
      return;
    }

    this.#setLocalState(xMin, xMax, yMin, yMax, hasY, "brushing");
    this.#applyState(this.#localState, true);
  };

  readonly #onPointerUp = (event: PointerEvent): void => {
    if (this.#disposed || !this.#pointerActive || event.pointerId !== this.#pointerId) return;

    const endCssX = event.clientX - this.#rectLeft;
    const endCssY = event.clientY - this.#rectTop;
    const prevState = this.#state;

    this.#releaseActivePointer();
    this.#detachEscapeListener();

    if (prevState === "armed") {
      this.#releaseGestureActive();
      if (this.#clearOnClick) {
        if (!this.#transitionState("cancelled", "sub-threshold")) return;
        if (!this.#transitionState("idle", null)) return;
        this.#clearSelectionState(true);
      } else {
        if (!this.#transitionState("cancelled", "sub-threshold")) return;
        const cur = this.#currentState();
        const settleState: BrushState = cur.active && cur.phase === "committed" ? "selected" : "idle";
        this.#transitionState(settleState, null);
      }
      return;
    }

    if (prevState !== "brushing") {
      this.#releaseGestureActive();
      return;
    }

    const t = this.#controller.transform;
    const endDevX = mapCssToDeviceX(endCssX, this.#rectWidth, t);
    const endDevY = mapCssToDeviceY(endCssY, this.#rectHeight, t);
    const axisMask = this.#mode === "xy" ? AXIS_MASK_XY : AXIS_MASK_X;
    const valid = computeBoxZoomDomain(
      t,
      this.#startDevX,
      this.#startDevY,
      endDevX,
      endDevY,
      axisMask,
      undefined,
      this.#scratchDomain,
    );

    if (!valid) {
      this.#abortActiveDrag("zero-extent");
      return;
    }

    const hasY = this.#mode === "xy";
    const xMin = this.#scratchDomain.xMin;
    const xMax = this.#scratchDomain.xMax;
    const yMin = hasY ? this.#scratchDomain.yMin : Number.NaN;
    const yMax = hasY ? this.#scratchDomain.yMax : Number.NaN;

    try {
      if (!this.#transitionState("selected", null)) return;
      if (this.#bus !== null) {
        this.#resetLocalState();
        this.#bus.publishRange(this.#sourceId, xMin, xMax, yMin, yMax, hasY, "committed");
      } else {
        this.#setLocalState(xMin, xMax, yMin, yMax, hasY, "committed");
        this.#applyState(this.#localState, true);
      }
    } finally {
      this.#releaseGestureActive();
    }
  };

  readonly #onPointerCancel = (event: PointerEvent): void => {
    if (this.#disposed || !this.#pointerActive || event.pointerId !== this.#pointerId) return;
    this.#abortActiveDrag("pointer-cancel");
  };

  readonly #onLostPointerCapture = (event: PointerEvent): void => {
    if (this.#disposed || !this.#pointerActive || event.pointerId !== this.#pointerId) return;
    this.#abortActiveDrag("lost-pointer-capture");
  };

  readonly #onActiveDragKeyDown = (event: Event): void => {
    if (this.#disposed) return;
    if (this.#state !== "armed" && this.#state !== "brushing") return;
    if ("key" in event && (event as KeyboardEvent).key === "Escape") {
      event.preventDefault();
      this.#abortActiveDrag("escape");
    }
  };

  readonly #onKeyboardTargetKeyDown = (event: Event): void => {
    if (this.#disposed || !this.#enabled || !this.#clearOnEscape) return;
    if (this.#state !== "selected" || event.defaultPrevented) return;
    if (!("key" in event)) return;
    const kbEvent = event as KeyboardEvent;
    if (kbEvent.key !== "Escape" || kbEvent.ctrlKey || kbEvent.metaKey || kbEvent.altKey) return;
    if (isInteractiveKeyboardTarget(kbEvent.target, this.#keyboardTarget)) return;
    kbEvent.preventDefault();
    this.clear(true);
  };

  readonly #onWindowBlur = (): void => {
    if (this.#disposed) return;
    if (this.#state === "armed" || this.#state === "brushing") {
      this.#abortActiveDrag("blur");
    }
  };

  constructor(options: RangeSelectionControllerOptions) {
    const minBrushSizeCss = assertNonNegativeFinite(
      options.minBrushSizeCss ?? DEFAULT_MIN_BOX_SIZE_CSS,
      "minBrushSizeCss",
    );

    this.#controller = options.controller;
    this.#container = options.controller.container;
    this.#sourceId =
      options.sourceId !== undefined && options.sourceId.length > 0
        ? options.sourceId
        : allocateSourceId();
    this.#bus = options.bus ?? null;
    this.#mode = options.mode ?? "x";
    this.#syncMode = options.syncMode ?? "x";
    this.#trigger = options.trigger ?? "alt";
    this.#liveSync = options.liveSync ?? true;
    this.#minBrushSizeCss = minBrushSizeCss;
    this.#clearOnEscape = options.clearOnEscape ?? true;
    this.#clearOnClick = options.clearOnClick ?? true;
    this.#enabled = options.enabled ?? true;
    this.#onRangeChange = options.onRangeChange;
    this.#onStateChange = options.onStateChange;

    this.#escapeTarget = this.#container.ownerDocument ?? this.#container;
    this.#keyboardTarget =
      options.keyboardTarget === undefined ? this.#container : options.keyboardTarget;

    const defaultView = this.#container.ownerDocument?.defaultView ?? null;
    const viewTarget = isEventTargetLike(defaultView) ? defaultView : null;
    this.#scrollTarget = options.scrollTarget !== undefined ? options.scrollTarget : viewTarget;
    this.#windowTarget = options.windowTarget !== undefined ? options.windowTarget : viewTarget;

    this.#overlay = createRangeSelectionOverlay({
      container: this.#container,
      ...(options.style !== undefined ? { style: options.style } : {}),
    });

    this.#container.addEventListener("pointerdown", this.#onPointerDown);
    this.#container.addEventListener("pointermove", this.#onPointerMove);
    this.#container.addEventListener("pointerup", this.#onPointerUp);
    this.#container.addEventListener("pointercancel", this.#onPointerCancel);
    this.#container.addEventListener("lostpointercapture", this.#onLostPointerCapture);
    this.#keyboardTarget?.addEventListener("keydown", this.#onKeyboardTargetKeyDown);
    if (this.#scrollTarget !== null) {
      this.#scrollTarget.addEventListener("scroll", this.#onScroll, PASSIVE_CAPTURE_OPTS);
    }
    this.#windowTarget?.addEventListener("blur", this.#onWindowBlur);

    this.#unsubscribeLayout = this.#controller.subscribeLayoutChange(this.#onLayoutChange);

    if (this.#bus !== null) {
      this.#unsubscribeBus = this.#bus.subscribeRange(this.#onBusUpdate);
      if (this.#enabled) {
        const initial = this.#bus.getRangeState();
        if (initial.active) {
          if (initial.phase === "committed") {
            this.#state = "selected";
          }
          this.#applyState(initial, true);
        }
      }
    }
  }

  get sourceId(): string {
    return this.#sourceId;
  }

  get bus(): CrosshairSyncBus | null {
    return this.#bus;
  }

  get state(): BrushState {
    return this.#state;
  }

  get mode(): BrushMode {
    return this.#mode;
  }

  get syncMode(): BrushMode {
    return this.#syncMode;
  }

  get trigger(): BrushTrigger {
    return this.#trigger;
  }

  get enabled(): boolean {
    return this.#enabled;
  }

  get active(): boolean {
    return this.#active;
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  setEnabled(enabled: boolean): void {
    if (this.#disposed || this.#enabled === enabled) return;
    this.#enabled = enabled;
    if (!enabled) {
      if (this.#state === "armed" || this.#state === "brushing") {
        this.#abortActiveDrag("disabled");
      } else {
        if (this.#state === "selected") {
          if (!this.#transitionState("idle", null)) return;
        }
        this.#hideAndNotifyInactive();
      }
      return;
    }
    this.#rectDirty = true;
    this.#onBusUpdate(this.#currentState());
  }

  setBus(bus: CrosshairSyncBus | null): void {
    if (this.#disposed || this.#bus === bus) return;
    if (this.#state === "armed" || this.#state === "brushing") {
      this.#abortActiveDrag("programmatic");
      if (this.#disposed) return;
    }
    const prevBus = this.#bus;
    if (this.#unsubscribeBus !== null) {
      this.#unsubscribeBus();
      this.#unsubscribeBus = null;
    }
    if (prevBus !== null) {
      prevBus.clearRange(this.#sourceId);
    }
    this.#resetLocalState();
    this.#bus = bus;

    if (bus !== null) {
      this.#unsubscribeBus = bus.subscribeRange(this.#onBusUpdate);
      this.#onBusUpdate(bus.getRangeState());
    } else {
      if (this.#state === "selected") {
        if (!this.#transitionState("idle", null)) return;
      }
      this.#hideAndNotifyInactive();
    }
  }

  setMode(mode: BrushMode): void {
    if (this.#disposed) return;
    this.#mode = mode;
  }

  setSyncMode(mode: BrushMode): void {
    if (this.#disposed || this.#syncMode === mode) return;
    this.#syncMode = mode;
    this.reposition();
  }

  setTrigger(trigger: BrushTrigger): void {
    if (this.#disposed) return;
    this.#trigger = trigger;
  }

  setOptions(
    patch: Partial<
      Pick<
        RangeSelectionControllerOptions,
        | "mode"
        | "syncMode"
        | "trigger"
        | "liveSync"
        | "minBrushSizeCss"
        | "clearOnEscape"
        | "clearOnClick"
        | "style"
        | "onRangeChange"
        | "onStateChange"
      >
    >,
  ): void {
    if (this.#disposed) return;
    if (patch.minBrushSizeCss !== undefined) {
      this.#minBrushSizeCss = assertNonNegativeFinite(patch.minBrushSizeCss, "minBrushSizeCss");
    }
    if (patch.mode !== undefined) this.#mode = patch.mode;
    if (patch.syncMode !== undefined) this.#syncMode = patch.syncMode;
    if (patch.trigger !== undefined) this.#trigger = patch.trigger;
    if (patch.liveSync !== undefined) this.#liveSync = patch.liveSync;
    if (patch.clearOnEscape !== undefined) this.#clearOnEscape = patch.clearOnEscape;
    if (patch.clearOnClick !== undefined) this.#clearOnClick = patch.clearOnClick;
    if ("onRangeChange" in patch) this.#onRangeChange = patch.onRangeChange;
    if ("onStateChange" in patch) this.#onStateChange = patch.onStateChange;
    if (patch.style !== undefined) {
      this.#overlay.setStyle(patch.style);
    }
    this.reposition();
  }

  setRange(
    xMin: number,
    xMax: number,
    yMin?: number,
    yMax?: number,
    hasY?: boolean,
  ): boolean {
    if (this.#disposed) return false;
    if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMin === xMax) {
      return false;
    }

    const loX = xMin < xMax ? xMin : xMax;
    const hiX = xMin < xMax ? xMax : xMin;
    const yValid =
      yMin !== undefined &&
      yMax !== undefined &&
      Number.isFinite(yMin) &&
      Number.isFinite(yMax) &&
      yMin !== yMax;
    const effectiveHasY = hasY === undefined ? yValid : hasY && yValid;
    const loY = effectiveHasY && yMin !== undefined && yMax !== undefined ? (yMin < yMax ? yMin : yMax) : Number.NaN;
    const hiY = effectiveHasY && yMin !== undefined && yMax !== undefined ? (yMin < yMax ? yMax : yMin) : Number.NaN;

    if (this.#state === "armed" || this.#state === "brushing") {
      this.#abortActiveDrag("programmatic");
      if (this.#disposed) return false;
    }

    if (this.#state !== "selected") {
      if (!this.#transitionState("selected", null)) return false;
    }

    if (this.#bus !== null) {
      this.#resetLocalState();
      this.#bus.publishRange(this.#sourceId, loX, hiX, loY, hiY, effectiveHasY, "committed");
    } else {
      this.#setLocalState(loX, hiX, loY, hiY, effectiveHasY, "committed");
      this.#applyState(this.#localState, true);
    }
    return true;
  }

  clear(all = true): void {
    if (this.#disposed) return;
    if (this.#state === "armed" || this.#state === "brushing") {
      this.#abortActiveDrag("programmatic");
      if (this.#disposed) return;
    }
    if (this.#state === "selected") {
      if (!this.#transitionState("idle", null)) return;
    }
    this.#clearSelectionState(all);
  }

  cancel(reason: BrushCancelReason = "programmatic"): void {
    if (this.#disposed) return;
    if (this.#state !== "armed" && this.#state !== "brushing") return;
    this.#abortActiveDrag(reason);
  }

  reposition(): void {
    if (this.#disposed) return;
    const state = this.#currentState();
    if (!this.#enabled || !state.active) {
      this.#overlay.hide();
      return;
    }
    this.#paintOverlay(state);
  }

  dispose(): void {
    if (this.#disposed || this.#disposing) return;
    this.#disposing = true;

    if (this.#state === "armed" || this.#state === "brushing") {
      this.#abortActiveDrag("dispose");
    }

    this.#disposed = true;
    this.#epoch += 1;

    this.#container.removeEventListener("pointerdown", this.#onPointerDown);
    this.#container.removeEventListener("pointermove", this.#onPointerMove);
    this.#container.removeEventListener("pointerup", this.#onPointerUp);
    this.#container.removeEventListener("pointercancel", this.#onPointerCancel);
    this.#container.removeEventListener("lostpointercapture", this.#onLostPointerCapture);
    this.#keyboardTarget?.removeEventListener("keydown", this.#onKeyboardTargetKeyDown);
    if (this.#scrollTarget !== null) {
      this.#scrollTarget.removeEventListener("scroll", this.#onScroll, PASSIVE_CAPTURE_OPTS);
    }
    this.#windowTarget?.removeEventListener("blur", this.#onWindowBlur);
    this.#detachEscapeListener();
    this.#releaseActivePointer();

    if (this.#unsubscribeLayout !== null) {
      this.#unsubscribeLayout();
      this.#unsubscribeLayout = null;
    }
    if (this.#unsubscribeBus !== null) {
      this.#unsubscribeBus();
      this.#unsubscribeBus = null;
    }

    const oldBus = this.#bus;
    this.#bus = null;
    if (oldBus !== null) {
      oldBus.clearRange(this.#sourceId);
    }

    this.#resetLocalState();
    this.#state = "idle";
    this.#active = false;
    this.#onRangeChange = undefined;
    this.#onStateChange = undefined;
    this.#releaseGestureActive();
    this.#overlay.dispose();
  }

  #currentState(): Readonly<RangeSyncState> {
    if (this.#localState.active) {
      return this.#localState;
    }
    return this.#bus !== null ? this.#bus.getRangeState() : this.#localState;
  }

  #refreshRect(): void {
    if (typeof this.#container.getBoundingClientRect === "function") {
      const rect = this.#container.getBoundingClientRect();
      this.#rectLeft = rect.left;
      this.#rectTop = rect.top;
      this.#rectWidth = rect.width;
      this.#rectHeight = rect.height;
    } else {
      this.#rectLeft = 0;
      this.#rectTop = 0;
      this.#rectWidth = 0;
      this.#rectHeight = 0;
    }
    this.#rectDirty = false;
  }

  #setLocalState(
    xMin: number,
    xMax: number,
    yMin: number,
    yMax: number,
    hasY: boolean,
    phase: Exclude<RangeSyncPhase, "idle">,
  ): void {
    this.#localState.active = true;
    this.#localState.phase = phase;
    this.#localState.sourceId = this.#sourceId;
    this.#localState.xMin = xMin;
    this.#localState.xMax = xMax;
    this.#localState.yMin = hasY ? yMin : Number.NaN;
    this.#localState.yMax = hasY ? yMax : Number.NaN;
    this.#localState.hasY = hasY;
    this.#localState.seq += 1;
  }

  #resetLocalState(): void {
    this.#localState.active = false;
    this.#localState.phase = "idle";
    this.#localState.sourceId = null;
    this.#localState.xMin = Number.NaN;
    this.#localState.xMax = Number.NaN;
    this.#localState.yMin = Number.NaN;
    this.#localState.yMax = Number.NaN;
    this.#localState.hasY = false;
  }

  #clearSelectionState(all: boolean): void {
    this.#resetLocalState();
    if (this.#bus !== null) {
      if (all) {
        this.#bus.clearRange();
      } else {
        this.#bus.clearRange(this.#sourceId);
      }
    }
    this.#hideAndNotifyInactive();
  }

  #abortActiveDrag(reason: BrushCancelReason): void {
    this.#releaseActivePointer();
    this.#detachEscapeListener();
    this.#overlay.hide();
    this.#resetLocalState();

    let completed = false;
    let busCleared = false;
    try {
      if (this.#transitionState("cancelled", reason)) {
        if (!this.#transitionState("idle", null)) {
          completed = true;
          return;
        }
      } else {
        completed = true;
        return;
      }
      if (this.#bus !== null) {
        busCleared = true;
        this.#bus.clearRange(this.#sourceId);
      }
      this.#hideAndNotifyInactive();
      completed = true;
    } finally {
      try {
        if (!completed) {
          if (this.#state === "cancelled") {
            this.#state = "idle";
          }
          this.#overlay.hide();
          this.#active = false;
          if (!busCleared && this.#bus !== null) {
            this.#bus.clearRange(this.#sourceId);
          }
        }
      } finally {
        this.#releaseGestureActive();
      }
    }
  }

  #transitionState(nextState: BrushState, cancelReason: BrushCancelReason | null): boolean {
    const prevState = this.#state;
    this.#state = nextState;
    if (prevState !== nextState || cancelReason !== null) {
      const epoch = ++this.#epoch;
      this.#onStateChange?.({
        previousState: prevState,
        state: nextState,
        cancelReason,
      });
      return !this.#disposed && this.#epoch === epoch;
    }
    return !this.#disposed;
  }

  #attachEscapeListener(): void {
    if (this.#escapeAttached || this.#disposed) return;
    this.#escapeAttached = true;
    this.#escapeTarget.addEventListener("keydown", this.#onActiveDragKeyDown);
  }

  #detachEscapeListener(): void {
    if (!this.#escapeAttached) return;
    this.#escapeAttached = false;
    this.#escapeTarget.removeEventListener("keydown", this.#onActiveDragKeyDown);
  }

  #releaseActivePointer(): void {
    if (!this.#pointerActive) return;
    const id = this.#pointerId;
    this.#pointerActive = false;
    tryReleasePointerCapture(this.#container, id);
  }

  #latchGestureActive(): void {
    if (this.#gestureLatched || this.#disposed) return;
    this.#gestureLatched = true;
    this.#controller.setGestureActive(true);
  }

  #releaseGestureActive(): void {
    if (!this.#gestureLatched) return;
    this.#gestureLatched = false;
    this.#controller.setGestureActive(false);
  }

  #hideAndNotifyInactive(): void {
    const wasActive = this.#active;
    this.#active = false;
    this.#overlay.hide();
    if (wasActive && this.#onRangeChange !== undefined) {
      this.#rangeEvent.active = false;
      this.#rangeEvent.phase = "idle";
      this.#rangeEvent.sourceId = null;
      this.#rangeEvent.isLocal = false;
      this.#rangeEvent.xMin = Number.NaN;
      this.#rangeEvent.xMax = Number.NaN;
      this.#rangeEvent.yMin = Number.NaN;
      this.#rangeEvent.yMax = Number.NaN;
      this.#rangeEvent.hasY = false;
      this.#rangeEvent.seq = this.#bus !== null ? this.#bus.getRangeState().seq : this.#localState.seq;
      this.#onRangeChange(this.#rangeEvent);
    }
  }

  #applyState(state: Readonly<RangeSyncState>, emitEvent: boolean): void {
    if (this.#disposed) return;
    if (!this.#enabled || !state.active || state.phase === "idle") {
      this.#hideAndNotifyInactive();
      return;
    }

    this.#active = true;
    this.#paintOverlay(state);

    if (emitEvent && this.#onRangeChange !== undefined) {
      this.#rangeEvent.active = true;
      this.#rangeEvent.phase = state.phase;
      this.#rangeEvent.sourceId = state.sourceId;
      this.#rangeEvent.isLocal = state.sourceId === this.#sourceId;
      this.#rangeEvent.xMin = state.xMin;
      this.#rangeEvent.xMax = state.xMax;
      this.#rangeEvent.yMin = state.yMin;
      this.#rangeEvent.yMax = state.yMax;
      this.#rangeEvent.hasY = state.hasY;
      this.#rangeEvent.seq = state.seq;
      this.#onRangeChange(this.#rangeEvent);
    }
  }

  #paintOverlay(state: Readonly<RangeSyncState>): void {
    if (state.phase === "idle" || !Number.isFinite(state.xMin) || !Number.isFinite(state.xMax)) {
      this.#overlay.hide();
      return;
    }

    const t = this.#controller.transform;
    const xDomLo = t.xDomainMin <= t.xDomainMax ? t.xDomainMin : t.xDomainMax;
    const xDomHi = t.xDomainMin <= t.xDomainMax ? t.xDomainMax : t.xDomainMin;
    if (state.xMax <= xDomLo || state.xMin >= xDomHi) {
      this.#overlay.hide();
      return;
    }

    // Domain pre-clamping prevents offscreen DOM width explosion on deeply zoomed peer charts.
    const visXMin = state.xMin > xDomLo ? state.xMin : xDomLo;
    const visXMax = state.xMax < xDomHi ? state.xMax : xDomHi;
    if (visXMin >= visXMax) {
      this.#overlay.hide();
      return;
    }

    const rawDevX0 = projectAbsoluteX(t, visXMin);
    const rawDevX1 = projectAbsoluteX(t, visXMax);
    if (!Number.isFinite(rawDevX0) || !Number.isFinite(rawDevX1)) {
      this.#overlay.hide();
      return;
    }

    const plotLeft = t.plotLeft;
    const plotRight = plotLeft + t.plotWidth;
    const plotTop = t.plotTop;
    const plotBottom = plotTop + t.plotHeight;

    const loDevX = rawDevX0 <= rawDevX1 ? rawDevX0 : rawDevX1;
    const hiDevX = rawDevX0 <= rawDevX1 ? rawDevX1 : rawDevX0;
    const clampedDevX0 = loDevX < plotLeft ? plotLeft : loDevX > plotRight ? plotRight : loDevX;
    const clampedDevX1 = hiDevX < plotLeft ? plotLeft : hiDevX > plotRight ? plotRight : hiDevX;

    const refW = !this.#rectDirty && this.#rectWidth > 0 ? this.#rectWidth : 0;
    const refH = !this.#rectDirty && this.#rectHeight > 0 ? this.#rectHeight : 0;

    const plotLeftCss = mapDeviceToCssX(plotLeft, refW, t);
    const plotTopCss = mapDeviceToCssY(plotTop, refH, t);
    const plotWidthCss = mapDeviceToCssX(plotRight, refW, t) - plotLeftCss;
    const plotHeightCss = mapDeviceToCssY(plotBottom, refH, t) - plotTopCss;

    const relXCss = mapDeviceToCssX(clampedDevX0, refW, t) - plotLeftCss;
    const widthCss = mapDeviceToCssX(clampedDevX1, refW, t) - plotLeftCss - relXCss;
    if (!Number.isFinite(relXCss) || !Number.isFinite(widthCss) || widthCss <= 0) {
      this.#overlay.hide();
      return;
    }

    let relYCss = 0;
    let heightCss = plotHeightCss;
    const isLocal = state.sourceId === this.#sourceId;
    if (state.hasY && (isLocal || this.#syncMode === "xy")) {
      if (!Number.isFinite(state.yMin) || !Number.isFinite(state.yMax)) {
        this.#overlay.hide();
        return;
      }
      const yDomLo = t.yDomainMin <= t.yDomainMax ? t.yDomainMin : t.yDomainMax;
      const yDomHi = t.yDomainMin <= t.yDomainMax ? t.yDomainMax : t.yDomainMin;
      let visYMin: number;
      let visYMax: number;

      if (t.yScaleKind === Y_SCALE_KIND_LOG) {
        if (state.yMax <= 0 || yDomHi <= 0) {
          this.#overlay.hide();
          return;
        }
        const effectiveLo = yDomLo > 0 ? yDomLo : Number.MIN_VALUE;
        visYMin = state.yMin > effectiveLo ? state.yMin : effectiveLo;
        visYMax = state.yMax < yDomHi ? state.yMax : yDomHi;
      } else {
        if (state.yMax <= yDomLo || state.yMin >= yDomHi) {
          this.#overlay.hide();
          return;
        }
        visYMin = state.yMin > yDomLo ? state.yMin : yDomLo;
        visYMax = state.yMax < yDomHi ? state.yMax : yDomHi;
      }

      if (visYMin >= visYMax) {
        this.#overlay.hide();
        return;
      }

      const rawDevY0 = projectY(t, visYMax);
      const rawDevY1 = projectY(t, visYMin);
      if (!Number.isFinite(rawDevY0) || !Number.isFinite(rawDevY1)) {
        this.#overlay.hide();
        return;
      }
      const loDevY = rawDevY0 <= rawDevY1 ? rawDevY0 : rawDevY1;
      const hiDevY = rawDevY0 <= rawDevY1 ? rawDevY1 : rawDevY0;
      const clampedDevY0 = loDevY < plotTop ? plotTop : loDevY > plotBottom ? plotBottom : loDevY;
      const clampedDevY1 = hiDevY < plotTop ? plotTop : hiDevY > plotBottom ? plotBottom : hiDevY;

      relYCss = mapDeviceToCssY(clampedDevY0, refH, t) - plotTopCss;
      heightCss = mapDeviceToCssY(clampedDevY1, refH, t) - plotTopCss - relYCss;
    }

    if (!Number.isFinite(relYCss) || !Number.isFinite(heightCss) || heightCss <= 0) {
      this.#overlay.hide();
      return;
    }

    this.#overlay.setPlotRect(plotLeftCss, plotTopCss, plotWidthCss, plotHeightCss);
    this.#overlay.setBand(relXCss, relYCss, widthCss, heightCss, state.phase);
  }
}

/**
 * Creates a framework-agnostic `RangeSelectionController` coordinating non-destructive X/XY
 * range brushing, explicit 5-state transitions, `CrosshairSyncBus` synchronization, and
 * compositor-layer `RangeSelectionOverlay` rendering.
 */
export function createRangeSelectionController(
  options: RangeSelectionControllerOptions,
): RangeSelectionController {
  return new RangeSelectionControllerImpl(options);
}
