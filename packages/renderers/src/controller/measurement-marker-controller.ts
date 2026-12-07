import {
  Y_SCALE_KIND_LOG,
  computeMarkerDelta,
  createEvaluatedMarker,
  createMarkerAnchor,
  createMarkerDeltaResult,
  createOpticalFsrResult,
  createOpticalFwhmResult,
  createOpticalQFactorResult,
  createPeakDetectionResult,
  createPeakDetectionScratch,
  createSampleSpan,
  detectPeaks,
  evaluateMarkerAnchor,
  evaluateMarkerAnchorOnCollection,
  extractOpticalFsr,
  extractOpticalFwhm,
  extractOpticalQFactor,
  projectAbsoluteX,
  projectY,
  resolveSampleWindow,
  resolveTraceAxisIndices,
  unprojectX,
  type CreateMarkerAnchorOptions,
  type CrosshairSyncBus,
  type EvaluatedMarker,
  type MarkerAnchor,
  type MarkerDeltaOptions,
  type MarkerDeltaResult,
  type MarkerKind,
  type OpticalFsrOptions,
  type OpticalFsrResult,
  type OpticalFwhmOptions,
  type OpticalFwhmResult,
  type OpticalQFactorOptions,
  type OpticalQFactorResult,
  type PeakDetectionOptions,
  type PeakDetectionResult,
  type PeakDetectionScratch,
  type PeakPolarity,
  type SampleSpan,
  type SpectrumDataPayload,
  type TraceCollection,
  type ViewportTransform,
  type YAxisRegistration,
} from "@nmdevs/trace-kit-core";
import { TRACE_PALETTE } from "../style.js";
import {
  classifyPointerRegion,
  isInteractiveKeyboardTarget,
  mapCssToDeviceX,
  mapCssToDeviceY,
  mapDeviceToCssX,
  mapDeviceToCssY,
} from "./input-normalizer.js";
import { createMeasurementMarkerOverlay } from "./measurement-marker-overlay.js";
import type {
  MarkerDragEvent,
  MarkerPlacementTrigger,
  MeasurementMarkerChangeEvent,
  MeasurementMarkerController,
  MeasurementMarkerControllerOptions,
  MeasurementMarkerOverlay,
} from "./measurement-marker-types.js";
import type { SpectrumEngineController } from "./types.js";

const PASSIVE_CAPTURE_OPTS: AddEventListenerOptions = Object.freeze({
  passive: true,
  capture: true,
});

const DEFAULT_MAX_MARKERS = 16;
const CLICK_THRESHOLD_PX = 4;
const PART_ATTR = "data-trace-kit-marker";
const MARKER_ID_ATTR = "data-trace-kit-marker-id";

interface InternalMarkerSlot {
  id: string;
  x: number;
  traceId: string | null;
  kind: MarkerKind;
  label: string;
  referenceMarkerId: string | null;
  readonly evaluated: EvaluatedMarker;
}

interface MutableMarkerOverlayEntry {
  id: string;
  kind: MarkerKind;
  label: string;
  selected: boolean;
  visible: boolean;
  relXCss: number;
  relYCss: number;
  hasY: boolean;
  color: string;
}

interface MutableDeltaBar {
  visible: boolean;
  x1Css: number;
  x2Css: number;
  yCss: number;
  label: string;
}

interface MutableFwhmBar {
  visible: boolean;
  leftXCss: number;
  rightXCss: number;
  halfLevelYCss: number;
  label: string;
}

interface MutableMarkerDragEvent {
  phase: "start" | "move" | "end" | "cancel";
  markerId: string;
  x: number;
  y: number;
  found: boolean;
  isGap: boolean;
}

interface MutableChangeEvent {
  reason: MeasurementMarkerChangeEvent["reason"];
  markerId: string | null;
  markers: readonly EvaluatedMarker[];
  selectedMarkerId: string | null;
  readonly deltaPair: [string | null, string | null];
}

function assertPositiveInt(value: number, name: string): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(
      `MeasurementMarkerController: ${name} must be an integer >= 1 (received ${value}).`,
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

function trySetPointerCapture(el: HTMLElement, pointerId: number): void {
  if (typeof el.setPointerCapture !== "function") return;
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // Synthetic PointerEvents in DOM test harnesses may throw NotFoundError.
  }
}

function tryReleasePointerCapture(el: HTMLElement, pointerId: number): void {
  if (typeof el.releasePointerCapture !== "function") return;
  try {
    el.releasePointerCapture(pointerId);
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

function projectYForTransform(t: ViewportTransform, yVal: number): number {
  if (!Number.isFinite(yVal)) return Number.NaN;
  if (t.yScaleKind === Y_SCALE_KIND_LOG && yVal <= 0) {
    return Number.NaN;
  }
  return projectY(t, yVal);
}

function projectYForAxis(
  t: ViewportTransform,
  axis: YAxisRegistration | undefined,
  yVal: number,
): number {
  if (!Number.isFinite(yVal)) return Number.NaN;
  if (axis === undefined) {
    return projectYForTransform(t, yVal);
  }
  const plotBottom = t.plotTop + t.plotHeight;
  if (axis.scaleKind === Y_SCALE_KIND_LOG) {
    if (yVal <= 0 || axis.domainMin <= 0 || axis.domainMax <= 0) {
      return Number.NaN;
    }
    const logMin = Math.log10(axis.domainMin);
    const logSpan = Math.log10(axis.domainMax) - logMin;
    if (logSpan === 0) return plotBottom;
    return plotBottom - ((Math.log10(yVal) - logMin) * t.plotHeight) / logSpan;
  }
  const span = axis.domainMax - axis.domainMin;
  if (span === 0) return plotBottom;
  return plotBottom - ((yVal - axis.domainMin) * t.plotHeight) / span;
}

function createMutableOverlayEntry(): MutableMarkerOverlayEntry {
  return {
    id: "",
    kind: "point",
    label: "",
    selected: false,
    visible: false,
    relXCss: Number.NaN,
    relYCss: Number.NaN,
    hasY: false,
    color: "",
  };
}

function findMarkerHandleElement(
  target: EventTarget | null,
  boundary: HTMLElement,
): HTMLElement | null {
  let node: unknown = target;
  while (node !== null && typeof node === "object" && node !== boundary) {
    if ("getAttribute" in node && typeof node.getAttribute === "function") {
      const el = node as HTMLElement;
      const part = el.getAttribute(PART_ATTR);
      if (part === "pin" || part === "badge") {
        const markerId = el.getAttribute(MARKER_ID_ATTR);
        if (markerId !== null && markerId.length > 0) {
          return el;
        }
      }
    }
    node = "parentElement" in node ? (node as HTMLElement).parentElement : null;
  }
  return null;
}

function deriveValleyBaselineY(
  payload: SpectrumDataPayload,
  sampleIndex: number,
  startIndex?: number,
  endIndex?: number,
): number {
  const n = payload.sampleCount;
  const start =
    startIndex !== undefined && Number.isFinite(startIndex) && startIndex > 0
      ? Math.min(n, Math.floor(startIndex))
      : 0;
  const end =
    endIndex !== undefined && Number.isFinite(endIndex)
      ? Math.max(start, Math.min(n, Math.floor(endIndex)))
      : n;
  if (sampleIndex < start || sampleIndex >= end) return Number.NaN;
  const y = payload.y;
  const centerY = y[sampleIndex] as number;
  if (!Number.isFinite(centerY)) return Number.NaN;

  let leftMax = centerY;
  for (let i = sampleIndex - 1; i >= start; i -= 1) {
    const yi = y[i] as number;
    if (!Number.isFinite(yi)) break;
    if (yi > leftMax) leftMax = yi;
  }

  let rightMax = centerY;
  for (let i = sampleIndex + 1; i < end; i += 1) {
    const yi = y[i] as number;
    if (!Number.isFinite(yi)) break;
    if (yi > rightMax) rightMax = yi;
  }

  const col = leftMax < rightMax ? leftMax : rightMax;
  return col > centerY ? col : Number.NaN;
}

function resolveExtremumSampleIndex(
  payload: SpectrumDataPayload,
  evaluated: EvaluatedMarker,
  polarity: PeakPolarity,
): number {
  const left = evaluated.leftIndex;
  const right = evaluated.rightIndex;
  if (left < 0 || right < 0 || left >= payload.sampleCount) return -1;
  if (left === right || right >= payload.sampleCount) return left;

  const yLeft = payload.y[left] as number;
  const yRight = payload.y[right] as number;
  if (!Number.isFinite(yLeft)) return Number.isFinite(yRight) ? right : left;
  if (!Number.isFinite(yRight)) return left;

  if (polarity === "peak") {
    return yLeft >= yRight ? left : right;
  }
  return yLeft <= yRight ? left : right;
}

function writeUnresolvedEvaluated(slot: InternalMarkerSlot): EvaluatedMarker {
  const out = slot.evaluated;
  out.id = slot.id;
  out.traceId = slot.traceId;
  out.kind = slot.kind;
  out.label = slot.label;
  out.referenceMarkerId = slot.referenceMarkerId;
  out.anchorX = slot.x;
  out.x = slot.x;
  out.y = Number.NaN;
  out.found = false;
  out.inBounds = false;
  out.isGap = false;
  out.interpolated = false;
  out.leftIndex = -1;
  out.rightIndex = -1;
  out.sourceRevision = -1;
  return out;
}

class MeasurementMarkerControllerImpl implements MeasurementMarkerController {
  readonly #controller: SpectrumEngineController;
  readonly #container: HTMLElement;
  readonly #overlay: MeasurementMarkerOverlay;
  readonly #bus: CrosshairSyncBus | null;
  readonly #maxMarkers: number;
  readonly #escapeTarget: EventTarget;
  readonly #keyboardTarget: EventTarget | null;
  readonly #scrollTarget: EventTarget | null;
  readonly #windowTarget: EventTarget | null;

  #enabled: boolean;
  #placementTrigger: MarkerPlacementTrigger;
  #onChange: ((event: MeasurementMarkerChangeEvent) => void) | undefined;
  #onDrag: ((event: MarkerDragEvent) => void) | undefined;
  #disposed = false;
  #gestureLatched = false;
  #latchingGesture = false;
  #escapeAttached = false;
  #windowDragAttached = false;

  #unsubscribeLayout: (() => void) | null = null;
  #unsubscribeBusRange: (() => void) | null = null;

  // Cached container bounding rect scalars (0 getBoundingClientRect() calls during pointermove).
  #rectLeft = 0;
  #rectTop = 0;
  #rectWidth = 0;
  #rectHeight = 0;
  #rectDirty = true;

  // Drag state (single preallocated scalar fields).
  #dragActive = false;
  #dragPointerId = 0;
  #dragSlotIndex = -1;
  #dragOriginalX = Number.NaN;
  #dragHandleEl: HTMLElement | null = null;

  // Click-placement state (single preallocated scalar fields).
  #clickPending = false;
  #clickPointerId = 0;
  #clickStartCssX = 0;
  #clickStartCssY = 0;

  // Marker state & active readouts.
  readonly #slots: InternalMarkerSlot[] = [];
  readonly #activeMarkersView: EvaluatedMarker[] = [];
  readonly #overlayEntries: MutableMarkerOverlayEntry[] = [];
  #selectedMarkerId: string | null = null;
  #deltaFirstId: string | null = null;
  #deltaSecondId: string | null = null;

  // Active FWHM bar state (re-projected on layout change with 0 repaints).
  #hasActiveFwhm = false;
  #activeFwhmMarkerId: string | null = null;
  #activeFwhmTraceId: string | null = null;
  #activeFwhmLeftX = Number.NaN;
  #activeFwhmRightX = Number.NaN;
  #activeFwhmHalfLevelY = Number.NaN;

  // Preallocated core scratch records (zero allocations on steady-state queries/drag/sync).
  readonly #deltaResult: MarkerDeltaResult = createMarkerDeltaResult();
  readonly #fwhmResult: OpticalFwhmResult = createOpticalFwhmResult();
  readonly #qFactorResult: OpticalQFactorResult = createOpticalQFactorResult();
  readonly #fsrResult: OpticalFsrResult = createOpticalFsrResult();
  readonly #peakScratch: PeakDetectionScratch = createPeakDetectionScratch();
  readonly #peakResult: PeakDetectionResult = createPeakDetectionResult();
  readonly #windowSpan: SampleSpan = createSampleSpan();

  readonly #deltaBarScratch: MutableDeltaBar = {
    visible: false,
    x1Css: Number.NaN,
    x2Css: Number.NaN,
    yCss: Number.NaN,
    label: "",
  };
  readonly #fwhmBarScratch: MutableFwhmBar = {
    visible: false,
    leftXCss: Number.NaN,
    rightXCss: Number.NaN,
    halfLevelYCss: Number.NaN,
    label: "",
  };
  readonly #dragEvent: MutableMarkerDragEvent = {
    phase: "start",
    markerId: "",
    x: Number.NaN,
    y: Number.NaN,
    found: false,
    isGap: false,
  };
  readonly #changeEvent: MutableChangeEvent;

  // Cached trace -> YAxisRegistration index map (recomputed only when traces or yAxes change).
  #traceAxisIndices: Int32Array = new Int32Array(0);
  #cachedTraces: TraceCollection | null = null;
  #cachedTracesRevision = -1;
  #cachedYAxes: readonly YAxisRegistration[] | undefined = undefined;

  readonly #onLayoutChange = (): void => {
    if (this.#latchingGesture) return;
    if (!this.#dragActive) {
      this.#rectDirty = true;
    }
    if (this.#disposed) return;
    if (this.#gestureLatched && !this.#controller.gestureActive) {
      this.#latchingGesture = true;
      try {
        this.#controller.setGestureActive(true);
      } finally {
        this.#latchingGesture = false;
      }
      return;
    }
    this.#reconcileAndPaint(false);
  };

  readonly #onBusRangeChange = (): void => {
    // Read-only observation hook; range state is read directly from `#bus.getRangeState()`.
  };

  readonly #onScroll = (): void => {
    this.#rectDirty = true;
  };

  readonly #onOverlayPointerDown = (event: PointerEvent): void => {
    if (this.#disposed || !this.#enabled || this.#dragActive) return;
    if (!isPrimaryContact(event)) return;

    const handleEl = findMarkerHandleElement(event.target, this.#overlay.element);
    if (handleEl === null) return;

    const markerId = handleEl.getAttribute(MARKER_ID_ATTR);
    if (markerId === null || markerId.length === 0) return;

    const slotIdx = this.#findSlotIndex(markerId);
    if (slotIdx === -1) return;

    // Arbitrate pointer gesture cleanly: never let pin/badge drag bubble to
    // ViewportInteractionController or RangeSelectionController on `#container`.
    event.stopPropagation();
    event.preventDefault();

    this.#refreshRect();
    const slot = this.#slots[slotIdx]!;
    this.#dragActive = true;
    this.#dragPointerId = event.pointerId;
    this.#dragSlotIndex = slotIdx;
    this.#dragOriginalX = slot.x;
    this.#dragHandleEl = handleEl;
    this.#selectedMarkerId = slot.id;

    trySetPointerCapture(handleEl, event.pointerId);
    this.#latchGestureActive();
    this.#attachDragAuxiliaryListeners();

    this.#paintOverlay();
    this.#emitDrag("start", slot);
  };

  readonly #onOverlayPointerMove = (event: PointerEvent): void => {
    if (this.#disposed || !this.#dragActive || event.pointerId !== this.#dragPointerId) return;
    event.stopPropagation();
    this.#handleDragMove(event);
  };

  readonly #onWindowPointerMove = (event: Event): void => {
    if (this.#disposed || !this.#dragActive) return;
    const ptrEvent = event as PointerEvent;
    if (ptrEvent.pointerId !== this.#dragPointerId) return;
    this.#handleDragMove(ptrEvent);
  };

  readonly #onOverlayPointerUp = (event: PointerEvent): void => {
    if (this.#disposed || !this.#dragActive || event.pointerId !== this.#dragPointerId) return;
    event.stopPropagation();
    this.#finishDrag(false);
  };

  readonly #onWindowPointerUp = (event: Event): void => {
    if (this.#disposed || !this.#dragActive) return;
    const ptrEvent = event as PointerEvent;
    if (ptrEvent.pointerId !== this.#dragPointerId) return;
    this.#finishDrag(false);
  };

  readonly #onOverlayPointerCancel = (event: PointerEvent): void => {
    if (this.#disposed || !this.#dragActive || event.pointerId !== this.#dragPointerId) return;
    event.stopPropagation();
    this.#finishDrag(true);
  };

  readonly #onWindowPointerCancel = (event: Event): void => {
    if (this.#disposed || !this.#dragActive) return;
    const ptrEvent = event as PointerEvent;
    if (ptrEvent.pointerId !== this.#dragPointerId) return;
    this.#finishDrag(true);
  };

  readonly #onOverlayLostPointerCapture = (event: PointerEvent): void => {
    if (this.#disposed || !this.#dragActive || event.pointerId !== this.#dragPointerId) return;
    event.stopPropagation();
    this.#finishDrag(false);
  };

  readonly #onActiveDragKeyDown = (event: Event): void => {
    if (this.#disposed || !this.#dragActive) return;
    if ("key" in event && (event as KeyboardEvent).key === "Escape") {
      event.preventDefault();
      this.#finishDrag(true);
    }
  };

  readonly #onWindowBlur = (): void => {
    if (this.#disposed || !this.#dragActive) return;
    this.#finishDrag(true);
  };

  readonly #onContainerPointerDown = (event: PointerEvent): void => {
    if (
      this.#disposed ||
      !this.#enabled ||
      this.#dragActive ||
      this.#placementTrigger === "manual"
    ) {
      return;
    }
    if (!isPrimaryContact(event)) return;
    if (!this.#matchesPlacementModifiers(event)) return;

    this.#refreshRect();
    const cssX = event.clientX - this.#rectLeft;
    const cssY = event.clientY - this.#rectTop;
    const t = this.#controller.transform;
    const devX = mapCssToDeviceX(cssX, this.#rectWidth, t);
    const devY = mapCssToDeviceY(cssY, this.#rectHeight, t);
    if (classifyPointerRegion(t, devX, devY) !== "plot") return;

    this.#clickPending = true;
    this.#clickPointerId = event.pointerId;
    this.#clickStartCssX = cssX;
    this.#clickStartCssY = cssY;
  };

  readonly #onContainerPointerUp = (event: PointerEvent): void => {
    if (this.#disposed || !this.#clickPending || event.pointerId !== this.#clickPointerId) return;
    this.#clickPending = false;
    if (!this.#enabled || this.#dragActive || this.#placementTrigger === "manual") return;
    if (!this.#matchesPlacementModifiers(event)) return;

    const cssX = event.clientX - this.#rectLeft;
    const cssY = event.clientY - this.#rectTop;
    if (
      Math.abs(cssX - this.#clickStartCssX) > CLICK_THRESHOLD_PX ||
      Math.abs(cssY - this.#clickStartCssY) > CLICK_THRESHOLD_PX
    ) {
      return;
    }

    const t = this.#controller.transform;
    const devX = mapCssToDeviceX(cssX, this.#rectWidth, t);
    const devY = mapCssToDeviceY(cssY, this.#rectHeight, t);
    if (classifyPointerRegion(t, devX, devY) !== "plot") return;

    const xAbs = unprojectX(t, devX);
    if (!Number.isFinite(xAbs)) return;

    if (this.#slots.length < this.#maxMarkers) {
      const nextId = this.#allocateNextMarkerId();
      this.addMarker({ id: nextId, x: xAbs });
      this.selectMarker(nextId);
    } else if (this.#slots.length > 0) {
      const targetId = this.#selectedMarkerId ?? this.#slots[this.#slots.length - 1]!.id;
      this.updateMarker(targetId, { x: xAbs });
    }
  };

  readonly #onContainerPointerCancel = (event: PointerEvent): void => {
    if (this.#clickPending && event.pointerId === this.#clickPointerId) {
      this.#clickPending = false;
    }
  };

  readonly #onKeyboardTargetKeyDown = (event: Event): void => {
    if (this.#disposed || !this.#enabled || event.defaultPrevented) return;
    if (!("key" in event)) return;
    const kbEvent = event as KeyboardEvent;
    if (kbEvent.ctrlKey || kbEvent.metaKey || kbEvent.altKey) return;
    if (isInteractiveKeyboardTarget(kbEvent.target, this.#keyboardTarget)) return;

    const key = kbEvent.key;
    if (key !== "[" && key !== "]" && key !== "Delete" && key !== "Backspace") {
      return;
    }

    const selectedId = this.#selectedMarkerId;
    if (selectedId === null) return;

    if (key === "[") {
      kbEvent.preventDefault();
      this.stepMarker(selectedId, -1);
    } else if (key === "]") {
      kbEvent.preventDefault();
      this.stepMarker(selectedId, 1);
    } else {
      kbEvent.preventDefault();
      this.removeMarker(selectedId);
    }
  };

  constructor(options: MeasurementMarkerControllerOptions) {
    const maxMarkers = assertPositiveInt(
      options.maxMarkers ?? DEFAULT_MAX_MARKERS,
      "maxMarkers",
    );

    this.#controller = options.controller;
    this.#container = options.controller.container;
    this.#bus = options.bus ?? null;
    this.#maxMarkers = maxMarkers;
    this.#enabled = options.enabled ?? true;
    this.#placementTrigger = options.placementTrigger ?? "manual";
    this.#onChange = options.onChange;
    this.#onDrag = options.onDrag;

    this.#escapeTarget = this.#container.ownerDocument ?? this.#container;
    this.#keyboardTarget =
      options.keyboardTarget === undefined ? this.#container : options.keyboardTarget;

    const defaultView = this.#container.ownerDocument?.defaultView ?? null;
    const viewTarget = isEventTargetLike(defaultView) ? defaultView : null;
    this.#scrollTarget = options.scrollTarget !== undefined ? options.scrollTarget : viewTarget;
    this.#windowTarget = options.windowTarget !== undefined ? options.windowTarget : viewTarget;

    this.#changeEvent = {
      reason: "sync",
      markerId: null,
      markers: this.#activeMarkersView,
      selectedMarkerId: null,
      deltaPair: [null, null],
    };

    this.#overlay = createMeasurementMarkerOverlay({
      container: this.#container,
      ...(options.style !== undefined ? { style: options.style } : {}),
    });

    const overlayEl = this.#overlay.element;
    overlayEl.addEventListener("pointerdown", this.#onOverlayPointerDown);
    overlayEl.addEventListener("pointermove", this.#onOverlayPointerMove);
    overlayEl.addEventListener("pointerup", this.#onOverlayPointerUp);
    overlayEl.addEventListener("pointercancel", this.#onOverlayPointerCancel);
    overlayEl.addEventListener("lostpointercapture", this.#onOverlayLostPointerCapture);

    this.#container.addEventListener("pointerdown", this.#onContainerPointerDown);
    this.#container.addEventListener("pointerup", this.#onContainerPointerUp);
    this.#container.addEventListener("pointercancel", this.#onContainerPointerCancel);

    this.#keyboardTarget?.addEventListener("keydown", this.#onKeyboardTargetKeyDown);
    if (this.#scrollTarget !== null) {
      this.#scrollTarget.addEventListener("scroll", this.#onScroll, PASSIVE_CAPTURE_OPTS);
    }
    this.#windowTarget?.addEventListener("blur", this.#onWindowBlur);

    this.#unsubscribeLayout = this.#controller.subscribeLayoutChange(this.#onLayoutChange);
    if (this.#bus !== null) {
      this.#unsubscribeBusRange = this.#bus.subscribeRange(this.#onBusRangeChange);
    }
  }

  get overlay(): MeasurementMarkerOverlay {
    return this.#overlay;
  }

  get enabled(): boolean {
    return this.#enabled;
  }

  get placementTrigger(): MarkerPlacementTrigger {
    return this.#placementTrigger;
  }

  get dragging(): boolean {
    return this.#dragActive;
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  setEnabled(enabled: boolean): void {
    if (this.#disposed || this.#enabled === enabled) return;
    this.#enabled = enabled;
    if (!enabled) {
      this.#clickPending = false;
      if (this.#dragActive) {
        this.#finishDrag(true);
      }
      this.#overlay.hide();
      return;
    }
    this.#rectDirty = true;
    this.#reconcileAndPaint(false);
  }

  setPlacementTrigger(trigger: MarkerPlacementTrigger): void {
    if (this.#disposed) return;
    this.#placementTrigger = trigger;
    if (trigger === "manual") {
      this.#clickPending = false;
    }
  }

  addMarker(anchor: MarkerAnchor | CreateMarkerAnchorOptions): EvaluatedMarker {
    if (this.#disposed) {
      return createEvaluatedMarker();
    }
    const validated = createMarkerAnchor(anchor);
    const existingIdx = this.#findSlotIndex(validated.id);
    let slot: InternalMarkerSlot;

    if (existingIdx !== -1) {
      slot = this.#slots[existingIdx]!;
      slot.x = validated.x;
      slot.traceId = validated.traceId;
      slot.kind = validated.kind;
      slot.label = validated.label;
      slot.referenceMarkerId = validated.referenceMarkerId;
    } else {
      if (this.#slots.length >= this.#maxMarkers) {
        throw new RangeError(
          `MeasurementMarkerController: maximum marker count (${this.#maxMarkers}) reached.`,
        );
      }
      slot = {
        id: validated.id,
        x: validated.x,
        traceId: validated.traceId,
        kind: validated.kind,
        label: validated.label,
        referenceMarkerId: validated.referenceMarkerId,
        evaluated: createEvaluatedMarker(),
      };
      this.#slots.push(slot);
      this.#activeMarkersView.push(slot.evaluated);
      if (this.#selectedMarkerId === null) {
        this.#selectedMarkerId = slot.id;
      }
    }

    this.#evaluateSlot(slot);
    this.#paintOverlay();
    this.#emitChange("add", slot.id);
    return slot.evaluated;
  }

  updateMarker(
    id: string,
    patch: Partial<Pick<MarkerAnchor, "x" | "traceId" | "kind" | "label" | "referenceMarkerId">>,
  ): EvaluatedMarker | null {
    if (this.#disposed) return null;
    const idx = this.#findSlotIndex(id);
    if (idx === -1) return null;

    const slot = this.#slots[idx]!;
    if (patch.x !== undefined) {
      if (!Number.isFinite(patch.x)) {
        throw new RangeError(
          `MeasurementMarkerController: marker x must be finite (received ${String(patch.x)}).`,
        );
      }
      slot.x = patch.x;
    }
    if (patch.traceId !== undefined) slot.traceId = patch.traceId;
    if (patch.kind !== undefined) slot.kind = patch.kind;
    if (patch.label !== undefined) slot.label = patch.label;
    if (patch.referenceMarkerId !== undefined) slot.referenceMarkerId = patch.referenceMarkerId;

    if (this.#activeFwhmMarkerId === id) {
      this.#clearActiveFwhm();
    }

    this.#evaluateSlot(slot);
    this.#paintOverlay();
    this.#emitChange("update", slot.id);
    return slot.evaluated;
  }

  removeMarker(id: string): boolean {
    if (this.#disposed) return false;
    const idx = this.#findSlotIndex(id);
    if (idx === -1) return false;

    if (this.#dragActive && this.#dragSlotIndex === idx) {
      this.#finishDrag(true);
    }

    this.#slots.splice(idx, 1);
    this.#activeMarkersView.splice(idx, 1);

    if (this.#dragActive && this.#dragSlotIndex > idx) {
      this.#dragSlotIndex -= 1;
    }
    if (this.#selectedMarkerId === id) {
      this.#selectedMarkerId = this.#slots.length > 0 ? this.#slots[0]!.id : null;
    }
    if (this.#deltaFirstId === id) {
      this.#deltaFirstId = null;
    }
    if (this.#deltaSecondId === id) {
      this.#deltaSecondId = null;
    }
    if (this.#activeFwhmMarkerId === id) {
      this.#clearActiveFwhm();
    }

    this.#paintOverlay();
    this.#emitChange("remove", id);
    return true;
  }

  clearMarkers(): void {
    if (this.#disposed) return;
    if (this.#dragActive) {
      this.#finishDrag(true);
    }
    if (this.#slots.length === 0 && !this.#hasActiveFwhm) return;
    this.#slots.length = 0;
    this.#activeMarkersView.length = 0;
    this.#selectedMarkerId = null;
    this.#deltaFirstId = null;
    this.#deltaSecondId = null;
    this.#clearActiveFwhm();
    this.#overlay.syncMarkers(this.#overlayEntries, 0);
    this.#overlay.setDeltaBar(null);
    this.#overlay.setFwhmBar(null);
    this.#emitChange("clear", null);
  }

  selectMarker(id: string | null): void {
    if (this.#disposed) return;
    if (id !== null && this.#findSlotIndex(id) === -1) return;
    if (this.#selectedMarkerId === id) return;
    this.#selectedMarkerId = id;
    this.#paintOverlay();
    this.#emitChange("select", id);
  }

  getSelectedMarkerId(): string | null {
    return this.#selectedMarkerId;
  }

  setDeltaPair(firstId: string | null, secondId: string | null): void {
    if (this.#disposed) return;
    this.#deltaFirstId = firstId;
    this.#deltaSecondId = secondId;
    this.#paintOverlay();
    this.#emitChange("delta-pair", secondId ?? firstId);
  }

  getMarkers(): readonly EvaluatedMarker[] {
    return this.#activeMarkersView;
  }

  getMarker(id: string): EvaluatedMarker | null {
    const idx = this.#findSlotIndex(id);
    return idx !== -1 ? this.#slots[idx]!.evaluated : null;
  }

  getDelta(options?: MarkerDeltaOptions): Readonly<MarkerDeltaResult> | null {
    if (this.#disposed || this.#deltaFirstId === null || this.#deltaSecondId === null) {
      return null;
    }
    const idx1 = this.#findSlotIndex(this.#deltaFirstId);
    const idx2 = this.#findSlotIndex(this.#deltaSecondId);
    if (idx1 === -1 || idx2 === -1) return null;

    const slot1 = this.#slots[idx1]!;
    const slot2 = this.#slots[idx2]!;
    const payload = this.#resolvePayloadForTraceId(slot1.traceId);
    const axis = this.#resolveAxisForTraceId(slot1.traceId);

    const xUnit = options?.xUnit ?? payload?.xUnit ?? "";
    const yUnit = options?.yUnit ?? payload?.yUnit ?? "";
    const yScaleKind =
      options?.yScaleKind ?? (axis !== undefined ? axis.scaleKind : this.#controller.transform.yScaleKind);

    computeMarkerDelta(
      slot1.evaluated.x,
      slot1.evaluated.y,
      slot2.evaluated.x,
      slot2.evaluated.y,
      this.#deltaResult,
      {
        xUnit,
        yUnit,
        yScaleKind,
        ...(options?.yQuantity !== undefined ? { yQuantity: options.yQuantity } : {}),
        ...(options?.dbFactor !== undefined ? { dbFactor: options.dbFactor } : {}),
      },
    );
    return this.#deltaResult;
  }

  detectPeaks(
    options?: PeakDetectionOptions & {
      readonly traceId?: string | null;
      readonly useBrushedRange?: boolean;
    },
  ): PeakDetectionResult {
    const payload = this.#resolvePayloadForTraceId(options?.traceId ?? null);
    if (this.#disposed || payload === null) {
      this.#resetPeakResult(options?.polarity ?? "peak", -1);
      return this.#peakResult;
    }

    let startIndex = options?.startIndex;
    let endIndex = options?.endIndex;
    if (
      startIndex === undefined &&
      endIndex === undefined &&
      options?.useBrushedRange === true &&
      this.#bus !== null
    ) {
      const range = this.#bus.getRangeState();
      if (range.active && Number.isFinite(range.xMin) && Number.isFinite(range.xMax)) {
        const loX = range.xMin <= range.xMax ? range.xMin : range.xMax;
        const hiX = range.xMin <= range.xMax ? range.xMax : range.xMin;
        resolveSampleWindow(payload, loX, hiX, this.#windowSpan);
        startIndex = this.#windowSpan.start;
        endIndex = this.#windowSpan.end;
      }
    }

    return detectPeaks(payload, this.#peakScratch, this.#peakResult, {
      ...options,
      ...(startIndex !== undefined ? { startIndex } : {}),
      ...(endIndex !== undefined ? { endIndex } : {}),
    });
  }

  detectPeaksInRange(
    options?: PeakDetectionOptions & {
      readonly traceId?: string | null;
      readonly xMin?: number;
      readonly xMax?: number;
    },
  ): PeakDetectionResult {
    const payload = this.#resolvePayloadForTraceId(options?.traceId ?? null);
    if (this.#disposed || payload === null) {
      this.#resetPeakResult(options?.polarity ?? "peak", -1);
      return this.#peakResult;
    }

    let rangeMin = Number.NaN;
    let rangeMax = Number.NaN;
    if (
      options?.xMin !== undefined &&
      options?.xMax !== undefined &&
      Number.isFinite(options.xMin) &&
      Number.isFinite(options.xMax)
    ) {
      rangeMin = options.xMin <= options.xMax ? options.xMin : options.xMax;
      rangeMax = options.xMin <= options.xMax ? options.xMax : options.xMin;
    } else if (this.#bus !== null) {
      const busRange = this.#bus.getRangeState();
      if (busRange.active && Number.isFinite(busRange.xMin) && Number.isFinite(busRange.xMax)) {
        rangeMin = busRange.xMin <= busRange.xMax ? busRange.xMin : busRange.xMax;
        rangeMax = busRange.xMin <= busRange.xMax ? busRange.xMax : busRange.xMin;
      }
    }

    if (!Number.isFinite(rangeMin) || !Number.isFinite(rangeMax)) {
      this.#resetPeakResult(options?.polarity ?? "peak", payload.revision);
      return this.#peakResult;
    }

    resolveSampleWindow(payload, rangeMin, rangeMax, this.#windowSpan);
    return detectPeaks(payload, this.#peakScratch, this.#peakResult, {
      ...options,
      startIndex: this.#windowSpan.start,
      endIndex: this.#windowSpan.end,
    });
  }

  stepMarker(
    id: string,
    direction: 1 | -1,
    options?: PeakDetectionOptions & { readonly useBrushedRange?: boolean },
  ): EvaluatedMarker | null {
    if (this.#disposed) return null;
    const idx = this.#findSlotIndex(id);
    if (idx === -1) return null;

    const slot = this.#slots[idx]!;
    const polarity: PeakPolarity =
      options?.polarity ?? (slot.kind === "valley" ? "valley" : "peak");
    const detected = this.detectPeaks({
      ...options,
      polarity,
      traceId: slot.traceId,
    });

    const count = detected.count;
    if (count === 0) return null;

    const useRefined = options?.refineVertices !== false;
    const currentX = slot.x;
    const eps = 1e-9 * Math.max(1, Math.abs(currentX));

    let chosenX = Number.NaN;
    if (direction === 1) {
      for (let i = 0; i < count; i += 1) {
        const peak = detected.peaks[i]!;
        const px = useRefined ? peak.refinedX : peak.x;
        if (px > currentX + eps) {
          chosenX = px;
          break;
        }
      }
    } else {
      for (let i = count - 1; i >= 0; i -= 1) {
        const peak = detected.peaks[i]!;
        const px = useRefined ? peak.refinedX : peak.x;
        if (px < currentX - eps) {
          chosenX = px;
          break;
        }
      }
    }

    if (!Number.isFinite(chosenX)) return null;

    slot.x = chosenX;
    if (this.#activeFwhmMarkerId === id) {
      this.#clearActiveFwhm();
    }
    this.#evaluateSlot(slot);
    this.#paintOverlay();
    this.#emitChange("step", slot.id);
    return slot.evaluated;
  }

  extractFwhm(
    id: string,
    options?: OpticalFwhmOptions & {
      readonly polarity?: PeakPolarity;
      readonly showOverlayBar?: boolean;
    },
  ): OpticalFwhmResult | null {
    if (this.#disposed) return null;
    const idx = this.#findSlotIndex(id);
    if (idx === -1) return null;

    const slot = this.#slots[idx]!;
    this.#evaluateSlot(slot);
    if (!slot.evaluated.found || slot.evaluated.isGap) return null;

    const payload = this.#resolvePayloadForTraceId(slot.traceId);
    if (payload === null) return null;

    const polarity: PeakPolarity =
      options?.polarity ?? (slot.kind === "valley" ? "valley" : "peak");
    const sampleIndex = resolveExtremumSampleIndex(payload, slot.evaluated, polarity);
    if (sampleIndex < 0) return null;

    const axis = this.#resolveAxisForTraceId(slot.traceId);
    const yScaleKind =
      options?.yScaleKind ?? (axis !== undefined ? axis.scaleKind : this.#controller.transform.yScaleKind);

    let baselineY = options?.baselineY;
    if (polarity === "valley" && baselineY === undefined) {
      const derived = deriveValleyBaselineY(
        payload,
        sampleIndex,
        options?.startIndex,
        options?.endIndex,
      );
      if (Number.isFinite(derived)) {
        baselineY = derived;
      }
    }

    extractOpticalFwhm(payload, sampleIndex, polarity, this.#fwhmResult, {
      ...options,
      yScaleKind,
      ...(baselineY !== undefined ? { baselineY } : {}),
    });

    if (this.#fwhmResult.valid && options?.showOverlayBar !== false) {
      this.#hasActiveFwhm = true;
      this.#activeFwhmMarkerId = slot.id;
      this.#activeFwhmTraceId = slot.traceId;
      this.#activeFwhmLeftX = this.#fwhmResult.leftX;
      this.#activeFwhmRightX = this.#fwhmResult.rightX;
      this.#activeFwhmHalfLevelY = this.#fwhmResult.halfLevelY;
      this.#paintOverlay();
    } else if (options?.showOverlayBar === false || this.#activeFwhmMarkerId === slot.id) {
      this.#clearActiveFwhm();
      this.#paintOverlay();
    }

    return this.#fwhmResult;
  }

  extractQFactor(
    id: string,
    options?: OpticalQFactorOptions &
      OpticalFwhmOptions & {
        readonly polarity?: PeakPolarity;
        readonly showOverlayBar?: boolean;
      },
  ): OpticalQFactorResult | null {
    if (this.#disposed) return null;
    const fwhmRes = this.extractFwhm(id, options);
    if (fwhmRes === null) return null;

    const idx = this.#findSlotIndex(id);
    const slot = idx !== -1 ? this.#slots[idx]! : undefined;
    const payload = this.#resolvePayloadForTraceId(slot?.traceId ?? null);
    const xUnit = options?.xUnit ?? payload?.xUnit ?? "";

    if (!fwhmRes.valid) {
      extractOpticalQFactor(Number.NaN, Number.NaN, this.#qFactorResult, {
        xUnit,
        ...(options?.fsr !== undefined ? { fsr: options.fsr } : {}),
      });
      return this.#qFactorResult;
    }

    extractOpticalQFactor(fwhmRes.centerX, fwhmRes.fwhm, this.#qFactorResult, {
      xUnit,
      ...(options?.fsr !== undefined ? { fsr: options.fsr } : {}),
    });
    return this.#qFactorResult;
  }

  extractFsr(
    options?: OpticalFsrOptions &
      PeakDetectionOptions & {
        readonly traceId?: string | null;
        readonly useBrushedRange?: boolean;
      },
  ): OpticalFsrResult {
    const payload = this.#resolvePayloadForTraceId(options?.traceId ?? null);
    const peaks = this.detectPeaks(options);
    const xUnit = options?.xUnit ?? payload?.xUnit ?? "";
    return extractOpticalFsr(peaks, this.#fsrResult, {
      xUnit,
      ...(options?.spacingsOut !== undefined ? { spacingsOut: options.spacingsOut } : {}),
      ...(options?.useRefined !== undefined ? { useRefined: options.useRefined } : {}),
    });
  }

  reposition(): void {
    if (this.#disposed) return;
    this.#reconcileAndPaint(false);
  }

  sync(): void {
    if (this.#disposed) return;
    this.#reconcileAndPaint(false);
  }

  dispose(): void {
    if (this.#disposed) return;
    if (this.#unsubscribeLayout !== null) {
      this.#unsubscribeLayout();
      this.#unsubscribeLayout = null;
    }
    if (this.#unsubscribeBusRange !== null) {
      this.#unsubscribeBusRange();
      this.#unsubscribeBusRange = null;
    }
    if (this.#dragActive) {
      this.#finishDrag(true);
    }
    this.#disposed = true;
    this.#clickPending = false;

    const overlayEl = this.#overlay.element;
    overlayEl.removeEventListener("pointerdown", this.#onOverlayPointerDown);
    overlayEl.removeEventListener("pointermove", this.#onOverlayPointerMove);
    overlayEl.removeEventListener("pointerup", this.#onOverlayPointerUp);
    overlayEl.removeEventListener("pointercancel", this.#onOverlayPointerCancel);
    overlayEl.removeEventListener("lostpointercapture", this.#onOverlayLostPointerCapture);

    this.#container.removeEventListener("pointerdown", this.#onContainerPointerDown);
    this.#container.removeEventListener("pointerup", this.#onContainerPointerUp);
    this.#container.removeEventListener("pointercancel", this.#onContainerPointerCancel);

    this.#keyboardTarget?.removeEventListener("keydown", this.#onKeyboardTargetKeyDown);
    if (this.#scrollTarget !== null) {
      this.#scrollTarget.removeEventListener("scroll", this.#onScroll, PASSIVE_CAPTURE_OPTS);
    }
    this.#windowTarget?.removeEventListener("blur", this.#onWindowBlur);
    this.#detachDragAuxiliaryListeners();

    this.#slots.length = 0;
    this.#activeMarkersView.length = 0;
    this.#selectedMarkerId = null;
    this.#deltaFirstId = null;
    this.#deltaSecondId = null;
    this.#clearActiveFwhm();
    this.#onChange = undefined;
    this.#onDrag = undefined;
    this.#releaseGestureActive();
    this.#overlay.dispose();
  }

  #findSlotIndex(id: string): number {
    for (let i = 0; i < this.#slots.length; i += 1) {
      if (this.#slots[i]!.id === id) return i;
    }
    return -1;
  }

  #allocateNextMarkerId(): string {
    let k = 1;
    while (this.#findSlotIndex(`M${k}`) !== -1) {
      k += 1;
    }
    return `M${k}`;
  }

  #matchesPlacementModifiers(event: PointerEvent): boolean {
    if (this.#placementTrigger === "mod-click") {
      return (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey;
    }
    if (this.#placementTrigger === "click") {
      return !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
    }
    return false;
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

  #latchGestureActive(): void {
    if (this.#gestureLatched) return;
    this.#gestureLatched = true;
    this.#latchingGesture = true;
    try {
      this.#controller.setGestureActive(true);
    } finally {
      this.#latchingGesture = false;
    }
  }

  #releaseGestureActive(): void {
    if (!this.#gestureLatched) return;
    this.#gestureLatched = false;
    if (!this.#controller.disposed) {
      this.#controller.setGestureActive(false);
    }
  }

  #attachDragAuxiliaryListeners(): void {
    if (!this.#escapeAttached) {
      this.#escapeTarget.addEventListener("keydown", this.#onActiveDragKeyDown);
      this.#escapeAttached = true;
    }
    if (!this.#windowDragAttached && this.#windowTarget !== null) {
      this.#windowTarget.addEventListener("pointermove", this.#onWindowPointerMove);
      this.#windowTarget.addEventListener("pointerup", this.#onWindowPointerUp);
      this.#windowTarget.addEventListener("pointercancel", this.#onWindowPointerCancel);
      this.#windowDragAttached = true;
    }
  }

  #detachDragAuxiliaryListeners(): void {
    if (this.#escapeAttached) {
      this.#escapeTarget.removeEventListener("keydown", this.#onActiveDragKeyDown);
      this.#escapeAttached = false;
    }
    if (this.#windowDragAttached && this.#windowTarget !== null) {
      this.#windowTarget.removeEventListener("pointermove", this.#onWindowPointerMove);
      this.#windowTarget.removeEventListener("pointerup", this.#onWindowPointerUp);
      this.#windowTarget.removeEventListener("pointercancel", this.#onWindowPointerCancel);
      this.#windowDragAttached = false;
    }
  }

  #handleDragMove(event: PointerEvent): void {
    const slotIdx = this.#dragSlotIndex;
    if (slotIdx < 0 || slotIdx >= this.#slots.length) return;

    const cssX = event.clientX - this.#rectLeft;
    const t = this.#controller.transform;
    const devX = mapCssToDeviceX(cssX, this.#rectWidth, t);
    const plotRight = t.plotLeft + t.plotWidth;
    const clampedDevX = devX < t.plotLeft ? t.plotLeft : devX > plotRight ? plotRight : devX;
    const nextX = unprojectX(t, clampedDevX);
    if (!Number.isFinite(nextX)) return;

    const slot = this.#slots[slotIdx]!;
    slot.x = nextX;
    if (this.#activeFwhmMarkerId === slot.id) {
      this.#clearActiveFwhm();
    }
    this.#evaluateSlot(slot);
    this.#paintOverlay();
    this.#emitDrag("move", slot);
  }

  #finishDrag(cancelled: boolean): void {
    if (!this.#dragActive) return;
    const slotIdx = this.#dragSlotIndex;
    const slot = slotIdx >= 0 && slotIdx < this.#slots.length ? this.#slots[slotIdx]! : null;
    const handleEl = this.#dragHandleEl;
    const pointerId = this.#dragPointerId;
    const origX = this.#dragOriginalX;

    this.#dragActive = false;
    this.#dragSlotIndex = -1;
    this.#dragHandleEl = null;
    this.#dragOriginalX = Number.NaN;

    if (handleEl !== null) {
      tryReleasePointerCapture(handleEl, pointerId);
    }
    this.#detachDragAuxiliaryListeners();

    if (slot !== null && cancelled && Number.isFinite(origX)) {
      slot.x = origX;
      this.#evaluateSlot(slot);
      this.#paintOverlay();
    }

    this.#releaseGestureActive();

    if (slot !== null) {
      this.#emitDrag(cancelled ? "cancel" : "end", slot);
      if (!cancelled) {
        this.#emitChange("drag", slot.id);
      }
    }
  }

  #clearActiveFwhm(): void {
    this.#hasActiveFwhm = false;
    this.#activeFwhmMarkerId = null;
    this.#activeFwhmTraceId = null;
    this.#activeFwhmLeftX = Number.NaN;
    this.#activeFwhmRightX = Number.NaN;
    this.#activeFwhmHalfLevelY = Number.NaN;
  }

  #resetPeakResult(polarity: PeakPolarity, sourceRevision: number): void {
    this.#peakResult.count = 0;
    this.#peakResult.truncated = false;
    this.#peakResult.polarity = polarity;
    this.#peakResult.sourceRevision = sourceRevision;
  }

  #syncTraceAxisCache(
    traces: TraceCollection,
    yAxes: readonly YAxisRegistration[] | undefined,
  ): void {
    if (
      traces === this.#cachedTraces &&
      traces.revision === this.#cachedTracesRevision &&
      yAxes === this.#cachedYAxes
    ) {
      return;
    }
    this.#cachedTraces = traces;
    this.#cachedTracesRevision = traces.revision;
    this.#cachedYAxes = yAxes;

    const count = traces.entries.length;
    if (count > this.#traceAxisIndices.length) {
      this.#traceAxisIndices = new Int32Array(count);
    }
    if (yAxes !== undefined && yAxes.length > 0) {
      resolveTraceAxisIndices(traces, yAxes, this.#traceAxisIndices);
    } else {
      for (let i = 0; i < count; i += 1) {
        this.#traceAxisIndices[i] = -1;
      }
    }
  }

  #resolveTraceIndex(traces: TraceCollection, traceId: string | null): number {
    const entries = traces.entries;
    if (entries.length === 0) return -1;
    if (traceId === null) return 0;
    for (let i = 0; i < entries.length; i += 1) {
      if (entries[i]!.id === traceId) return i;
    }
    return -1;
  }

  #resolvePayloadForTraceId(traceId: string | null): SpectrumDataPayload | null {
    const traces = this.#controller.traces;
    if (traces !== null) {
      const idx = this.#resolveTraceIndex(traces, traceId);
      return idx >= 0 ? traces.entries[idx]!.payload : null;
    }
    return this.#controller.data;
  }

  #resolveAxisForTraceId(traceId: string | null): YAxisRegistration | undefined {
    const traces = this.#controller.traces;
    const yAxes = this.#controller.yAxes;
    if (traces !== null) {
      this.#syncTraceAxisCache(traces, yAxes);
      const traceIdx = this.#resolveTraceIndex(traces, traceId);
      if (traceIdx >= 0) {
        const axisIdx = this.#traceAxisIndices[traceIdx] ?? -1;
        if (axisIdx >= 0 && yAxes !== undefined) {
          return yAxes[axisIdx];
        }
      }
      return undefined;
    }
    return yAxes !== undefined && yAxes.length > 0 ? yAxes[0] : undefined;
  }

  #evaluateSlot(slot: InternalMarkerSlot): void {
    const traces = this.#controller.traces;
    if (traces !== null) {
      evaluateMarkerAnchorOnCollection(slot, traces, slot.evaluated);
      return;
    }
    const data = this.#controller.data;
    if (data !== null) {
      evaluateMarkerAnchor(slot, data, slot.evaluated);
      return;
    }
    writeUnresolvedEvaluated(slot);
  }

  #reconcileAndPaint(forceEmitChange: boolean): void {
    if (this.#disposed) return;
    const count = this.#slots.length;
    let dataChanged = false;
    for (let i = 0; i < count; i += 1) {
      const slot = this.#slots[i]!;
      const prevRev = slot.evaluated.sourceRevision;
      const prevY = slot.evaluated.y;
      const prevFound = slot.evaluated.found;
      this.#evaluateSlot(slot);
      if (
        slot.evaluated.sourceRevision !== prevRev ||
        slot.evaluated.found !== prevFound ||
        !Object.is(slot.evaluated.y, prevY)
      ) {
        dataChanged = true;
      }
    }
    this.#paintOverlay();
    if (forceEmitChange || dataChanged) {
      this.#emitChange("sync", null);
    }
  }

  #ensureOverlaySlot(index: number): MutableMarkerOverlayEntry {
    while (this.#overlayEntries.length <= index) {
      this.#overlayEntries.push(createMutableOverlayEntry());
    }
    return this.#overlayEntries[index]!;
  }

  #paintOverlay(): void {
    if (this.#disposed) return;
    if (!this.#enabled) {
      this.#overlay.hide();
      return;
    }

    const t = this.#controller.transform;
    const plotRight = t.plotLeft + t.plotWidth;
    const plotBottom = t.plotTop + t.plotHeight;
    const refW = !this.#rectDirty && this.#rectWidth > 0 ? this.#rectWidth : 0;
    const refH = !this.#rectDirty && this.#rectHeight > 0 ? this.#rectHeight : 0;

    const plotLeftCss = mapDeviceToCssX(t.plotLeft, refW, t);
    const plotTopCss = mapDeviceToCssY(t.plotTop, refH, t);
    const plotWidthCss = mapDeviceToCssX(plotRight, refW, t) - plotLeftCss;
    const plotHeightCss = mapDeviceToCssY(plotBottom, refH, t) - plotTopCss;
    this.#overlay.setPlotRect(plotLeftCss, plotTopCss, plotWidthCss, plotHeightCss);

    const traces = this.#controller.traces;
    const yAxes = this.#controller.yAxes;
    if (traces !== null) {
      this.#syncTraceAxisCache(traces, yAxes);
    }

    const count = this.#slots.length;
    for (let i = 0; i < count; i += 1) {
      const slot = this.#slots[i]!;
      const ev = slot.evaluated;
      const out = this.#ensureOverlaySlot(i);
      const projX = ev.found && Number.isFinite(ev.x) ? ev.x : slot.x;
      const devX = projectAbsoluteX(t, projX);
      const inPlotX = Number.isFinite(devX) && devX >= t.plotLeft && devX <= plotRight;

      out.id = slot.id;
      out.kind = slot.kind;
      out.label = slot.label;
      out.selected = slot.id === this.#selectedMarkerId;
      out.visible = inPlotX;
      out.relXCss = inPlotX ? mapDeviceToCssX(devX, refW, t) - plotLeftCss : Number.NaN;

      let color = "";
      let devY = Number.NaN;
      if (inPlotX && ev.found && !ev.isGap && Number.isFinite(ev.y)) {
        if (traces !== null) {
          const traceIdx = this.#resolveTraceIndex(traces, slot.traceId);
          if (traceIdx >= 0) {
            const traceEntry = traces.entries[traceIdx]!;
            color = traceEntry.style.color ?? TRACE_PALETTE[traceIdx % TRACE_PALETTE.length] ?? "";
            const axisIdx = this.#traceAxisIndices[traceIdx] ?? -1;
            const axis = axisIdx >= 0 && yAxes !== undefined ? yAxes[axisIdx] : undefined;
            devY = projectYForAxis(t, axis, ev.y);
          }
        } else {
          devY = projectYForTransform(t, ev.y);
        }
      }
      out.color = color;

      const inPlotY = Number.isFinite(devY) && devY >= t.plotTop && devY <= plotBottom;
      out.hasY = inPlotY;
      out.relYCss = inPlotY ? mapDeviceToCssY(devY, refH, t) - plotTopCss : Number.NaN;
    }

    this.#overlay.syncMarkers(this.#overlayEntries, count);

    // Project delta bar if both markers in delta pair are active and in plot
    if (this.#deltaFirstId !== null && this.#deltaSecondId !== null) {
      const i1 = this.#findSlotIndex(this.#deltaFirstId);
      const i2 = this.#findSlotIndex(this.#deltaSecondId);
      if (i1 !== -1 && i2 !== -1) {
        const e1 = this.#overlayEntries[i1]!;
        const e2 = this.#overlayEntries[i2]!;
        if (e1.visible && e2.visible) {
          this.#deltaBarScratch.visible = true;
          this.#deltaBarScratch.x1Css = e1.relXCss;
          this.#deltaBarScratch.x2Css = e2.relXCss;
          this.#deltaBarScratch.yCss =
            e1.hasY && e2.hasY ? (e1.relYCss + e2.relYCss) * 0.5 : Math.min(28, plotHeightCss * 0.5);
          this.#deltaBarScratch.label = "";
          this.#overlay.setDeltaBar(this.#deltaBarScratch);
        } else {
          this.#overlay.setDeltaBar(null);
        }
      } else {
        this.#overlay.setDeltaBar(null);
      }
    } else {
      this.#overlay.setDeltaBar(null);
    }

    // Project active FWHM span bar if present and in plot
    if (
      this.#hasActiveFwhm &&
      Number.isFinite(this.#activeFwhmLeftX) &&
      Number.isFinite(this.#activeFwhmRightX) &&
      Number.isFinite(this.#activeFwhmHalfLevelY)
    ) {
      const leftDevX = projectAbsoluteX(t, this.#activeFwhmLeftX);
      const rightDevX = projectAbsoluteX(t, this.#activeFwhmRightX);
      const axis = this.#resolveAxisForTraceId(this.#activeFwhmTraceId);
      const halfDevY =
        traces !== null
          ? projectYForAxis(t, axis, this.#activeFwhmHalfLevelY)
          : projectYForTransform(t, this.#activeFwhmHalfLevelY);
      if (
        Number.isFinite(leftDevX) &&
        Number.isFinite(rightDevX) &&
        Number.isFinite(halfDevY) &&
        halfDevY >= t.plotTop &&
        halfDevY <= plotBottom
      ) {
        this.#fwhmBarScratch.visible = true;
        this.#fwhmBarScratch.leftXCss = mapDeviceToCssX(leftDevX, refW, t) - plotLeftCss;
        this.#fwhmBarScratch.rightXCss = mapDeviceToCssX(rightDevX, refW, t) - plotLeftCss;
        this.#fwhmBarScratch.halfLevelYCss = mapDeviceToCssY(halfDevY, refH, t) - plotTopCss;
        this.#fwhmBarScratch.label = "";
        this.#overlay.setFwhmBar(this.#fwhmBarScratch);
      } else {
        this.#overlay.setFwhmBar(null);
      }
    } else {
      this.#overlay.setFwhmBar(null);
    }
  }

  #emitDrag(phase: MarkerDragEvent["phase"], slot: InternalMarkerSlot): void {
    const cb = this.#onDrag;
    if (cb === undefined) return;
    this.#dragEvent.phase = phase;
    this.#dragEvent.markerId = slot.id;
    this.#dragEvent.x = slot.evaluated.x;
    this.#dragEvent.y = slot.evaluated.y;
    this.#dragEvent.found = slot.evaluated.found;
    this.#dragEvent.isGap = slot.evaluated.isGap;
    cb(this.#dragEvent);
  }

  #emitChange(reason: MeasurementMarkerChangeEvent["reason"], markerId: string | null): void {
    const cb = this.#onChange;
    if (cb === undefined) return;
    this.#changeEvent.reason = reason;
    this.#changeEvent.markerId = markerId;
    this.#changeEvent.selectedMarkerId = this.#selectedMarkerId;
    this.#changeEvent.deltaPair[0] = this.#deltaFirstId;
    this.#changeEvent.deltaPair[1] = this.#deltaSecondId;
    cb(this.#changeEvent);
  }
}

/**
 * Creates a framework-agnostic `MeasurementMarkerController` managing domain-pinned analytical
 * markers, compositor pin/badge dragging (`stopPropagation()`), optional click placement,
 * `[`/`]` peak/notch stepping, brushed-range peak detection, and optical metrology queries.
 */
export function createMeasurementMarkerController(
  options: MeasurementMarkerControllerOptions,
): MeasurementMarkerController {
  return new MeasurementMarkerControllerImpl(options);
}
