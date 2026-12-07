import {
  Y_SCALE_KIND_LOG,
  allocateSourceId,
  createSampleReadout,
  projectAbsoluteX,
  projectY,
  resolveNearestSample,
  resolveTraceAxisIndices,
  resolveTraceCollectionReadout,
  unprojectX,
  unprojectY,
  type CrosshairSyncBus,
  type CrosshairSyncState,
  type SampleReadout,
  type TraceCollection,
  type TraceSampleReadout,
  type ViewportTransform,
  type YAxisRegistration,
} from "@nmdevs/trace-kit-core";
import { TRACE_PALETTE } from "../style.js";
import { DEFAULT_CROSSHAIR_STYLE, createCrosshairOverlay } from "./crosshair-overlay.js";
import type {
  CrosshairController,
  CrosshairControllerOptions,
  CrosshairOverlay,
  CrosshairReadoutEntry,
  CrosshairReadoutEvent,
  CrosshairSyncMode,
} from "./crosshair-types.js";
import {
  classifyPointerRegion,
  mapCssToDeviceX,
  mapCssToDeviceY,
  mapDeviceToCssX,
  mapDeviceToCssY,
} from "./input-normalizer.js";
import type { SpectrumEngineController } from "./types.js";

const PASSIVE_LISTENER_OPTS: AddEventListenerOptions = Object.freeze({ passive: true });
const PASSIVE_CAPTURE_OPTS: AddEventListenerOptions = Object.freeze({
  passive: true,
  capture: true,
});

interface MutableCrosshairSyncState {
  active: boolean;
  sourceId: string | null;
  x: number;
  y: number;
  hasY: boolean;
  seq: number;
}

interface MutableReadoutEntry {
  traceId: string;
  yAxisId: string;
  found: boolean;
  sampleIndex: number;
  x: number;
  y: number;
  dx: number;
  isGap: boolean;
  inBounds: boolean;
  color: string;
}

interface MutableReadoutEvent {
  active: boolean;
  sourceId: string | null;
  isLocal: boolean;
  x: number;
  y: number;
  hasY: boolean;
  readonly entries: readonly CrosshairReadoutEntry[];
  entryCount: number;
}

function createMutableReadoutEntry(): MutableReadoutEntry {
  return {
    traceId: "",
    yAxisId: "",
    found: false,
    sampleIndex: -1,
    x: Number.NaN,
    y: Number.NaN,
    dx: Number.NaN,
    isGap: false,
    inBounds: false,
    color: DEFAULT_CROSSHAIR_STYLE.lineColor,
  };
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

class CrosshairControllerImpl implements CrosshairController {
  readonly #controller: SpectrumEngineController;
  readonly #container: HTMLElement;
  readonly #sourceId: string;
  readonly #overlay: CrosshairOverlay;
  readonly #scrollTarget: EventTarget | null;

  #bus: CrosshairSyncBus | null;
  #unsubscribeBus: (() => void) | null = null;
  #unsubscribeLayout: (() => void) | null = null;

  #syncMode: CrosshairSyncMode;
  #snapToSample: boolean;
  #showHorizontal: boolean | undefined;
  #hideDuringGesture: boolean;
  #enabled: boolean;
  #onReadout: ((event: CrosshairReadoutEvent) => void) | undefined;

  #active = false;
  #disposed = false;

  // Cached container bounding rect scalars (0 getBoundingClientRect() calls during steady pointermove).
  #rectLeft = 0;
  #rectTop = 0;
  #rectWidth = 0;
  #rectHeight = 0;
  #rectDirty = true;

  // Reusable standalone state when `bus === null`.
  readonly #standaloneState: MutableCrosshairSyncState = {
    active: false,
    sourceId: null,
    x: Number.NaN,
    y: Number.NaN,
    hasY: false,
    seq: 0,
  };

  // Preallocated scratch structures for zero-GC nearest-sample resolution and readout delivery.
  readonly #singleScratch: SampleReadout = createSampleReadout();
  readonly #traceScratch: TraceSampleReadout[] = [];
  readonly #readoutEntries: MutableReadoutEntry[] = [];
  readonly #readoutEvent: MutableReadoutEvent;

  // Cached trace -> YAxisRegistration index map (recomputed only when traces or yAxes change).
  #traceAxisIndices: Int32Array = new Int32Array(0);
  #cachedTraces: TraceCollection | null = null;
  #cachedTracesRevision = -1;
  #cachedYAxes: readonly YAxisRegistration[] | undefined = undefined;

  readonly #onBusUpdate = (state: Readonly<CrosshairSyncState>): void => {
    if (this.#disposed) return;
    this.#applyState(state);
  };

  readonly #onLayoutChange = (): void => {
    this.#rectDirty = true;
    if (this.#disposed || !this.#enabled) return;
    if (this.#hideDuringGesture && this.#controller.gestureActive) {
      this.#suppressForGesture();
      return;
    }
    const state = this.#currentState();
    if (state.active) {
      this.#applyState(state);
    }
  };

  readonly #onScroll = (): void => {
    this.#rectDirty = true;
  };

  readonly #onPointerEnter = (): void => {
    if (this.#disposed || !this.#enabled) return;
    this.#refreshRect();
  };

  readonly #onPointerMove = (event: PointerEvent): void => {
    if (this.#disposed || !this.#enabled) return;
    if (this.#hideDuringGesture && this.#controller.gestureActive) {
      this.#suppressForGesture();
      return;
    }

    if (this.#rectDirty) {
      this.#refreshRect();
    }

    const cssX = event.clientX - this.#rectLeft;
    const cssY = event.clientY - this.#rectTop;
    const t = this.#controller.transform;
    const devX = mapCssToDeviceX(cssX, this.#rectWidth, t);
    const devY = mapCssToDeviceY(cssY, this.#rectHeight, t);

    if (classifyPointerRegion(t, devX, devY) !== "plot") {
      this.#clearLocalOwnership();
      return;
    }

    const xAbs = unprojectX(t, devX);
    if (!Number.isFinite(xAbs)) return;
    const yVal = unprojectY(t, devY);
    const hasY = Number.isFinite(yVal);

    if (this.#bus !== null) {
      this.#bus.publishCrosshair(this.#sourceId, xAbs, yVal, hasY);
      return;
    }

    this.#standaloneState.active = true;
    this.#standaloneState.sourceId = this.#sourceId;
    this.#standaloneState.x = xAbs;
    this.#standaloneState.y = hasY ? yVal : Number.NaN;
    this.#standaloneState.hasY = hasY;
    this.#standaloneState.seq += 1;
    this.#applyState(this.#standaloneState);
  };

  readonly #onPointerLeave = (): void => {
    if (this.#disposed) return;
    this.#clearLocalOwnership();
  };

  constructor(options: CrosshairControllerOptions) {
    this.#controller = options.controller;
    this.#container = options.controller.container;
    this.#sourceId =
      options.sourceId !== undefined && options.sourceId.length > 0
        ? options.sourceId
        : allocateSourceId();
    this.#bus = options.bus ?? null;
    this.#syncMode = options.syncMode ?? "x";
    this.#snapToSample = options.snapToSample ?? true;
    this.#showHorizontal = options.showHorizontal;
    this.#hideDuringGesture = options.hideDuringGesture ?? true;
    this.#enabled = options.enabled ?? true;
    this.#onReadout = options.onReadout;

    this.#scrollTarget =
      options.scrollTarget !== undefined
        ? options.scrollTarget
        : (this.#container.ownerDocument.defaultView ?? null);

    this.#readoutEvent = {
      active: false,
      sourceId: null,
      isLocal: false,
      x: Number.NaN,
      y: Number.NaN,
      hasY: false,
      entries: this.#readoutEntries,
      entryCount: 0,
    };

    this.#overlay = createCrosshairOverlay({
      container: this.#container,
      ...(options.style !== undefined ? { style: options.style } : {}),
    });

    this.#container.addEventListener("pointerenter", this.#onPointerEnter, PASSIVE_LISTENER_OPTS);
    this.#container.addEventListener("pointermove", this.#onPointerMove, PASSIVE_LISTENER_OPTS);
    this.#container.addEventListener("pointerleave", this.#onPointerLeave, PASSIVE_LISTENER_OPTS);
    this.#container.addEventListener("pointercancel", this.#onPointerLeave, PASSIVE_LISTENER_OPTS);
    if (this.#scrollTarget !== null) {
      this.#scrollTarget.addEventListener("scroll", this.#onScroll, PASSIVE_CAPTURE_OPTS);
    }

    this.#unsubscribeLayout = this.#controller.subscribeLayoutChange(this.#onLayoutChange);

    if (this.#bus !== null) {
      this.#unsubscribeBus = this.#bus.subscribeCrosshair(this.#onBusUpdate);
      const initial = this.#bus.getCrosshairState();
      if (initial.active) {
        this.#applyState(initial);
      }
    }
  }

  get sourceId(): string {
    return this.#sourceId;
  }

  get bus(): CrosshairSyncBus | null {
    return this.#bus;
  }

  get enabled(): boolean {
    return this.#enabled;
  }

  get syncMode(): CrosshairSyncMode {
    return this.#syncMode;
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
      this.#clearLocalOwnership();
      this.#hideAndNotifyInactive();
      return;
    }
    this.#rectDirty = true;
    this.reposition();
  }

  setBus(bus: CrosshairSyncBus | null): void {
    if (this.#disposed || this.#bus === bus) return;
    const prevBus = this.#bus;
    if (this.#unsubscribeBus !== null) {
      this.#unsubscribeBus();
      this.#unsubscribeBus = null;
    }
    if (prevBus !== null) {
      prevBus.clearCrosshair(this.#sourceId);
    }
    this.#resetStandaloneState();
    this.#bus = bus;

    if (bus !== null) {
      this.#unsubscribeBus = bus.subscribeCrosshair(this.#onBusUpdate);
      this.#applyState(bus.getCrosshairState());
    } else {
      this.#hideAndNotifyInactive();
    }
  }

  setSyncMode(mode: CrosshairSyncMode): void {
    if (this.#disposed || this.#syncMode === mode) return;
    this.#syncMode = mode;
    this.reposition();
  }

  setOptions(
    patch: Partial<
      Pick<
        CrosshairControllerOptions,
        "syncMode" | "snapToSample" | "showHorizontal" | "hideDuringGesture" | "style" | "onReadout"
      >
    >,
  ): void {
    if (this.#disposed) return;
    if (patch.syncMode !== undefined) this.#syncMode = patch.syncMode;
    if (patch.snapToSample !== undefined) this.#snapToSample = patch.snapToSample;
    if ("showHorizontal" in patch) this.#showHorizontal = patch.showHorizontal;
    if (patch.hideDuringGesture !== undefined) this.#hideDuringGesture = patch.hideDuringGesture;
    if ("onReadout" in patch) this.#onReadout = patch.onReadout;
    if (patch.style !== undefined) {
      this.#overlay.setStyle(patch.style);
    }
    this.reposition();
  }

  reposition(): void {
    if (this.#disposed) return;
    this.#applyState(this.#currentState());
  }

  clear(): void {
    if (this.#disposed) return;
    this.#clearLocalOwnership();
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;

    this.#container.removeEventListener(
      "pointerenter",
      this.#onPointerEnter,
      PASSIVE_LISTENER_OPTS,
    );
    this.#container.removeEventListener(
      "pointermove",
      this.#onPointerMove,
      PASSIVE_LISTENER_OPTS,
    );
    this.#container.removeEventListener(
      "pointerleave",
      this.#onPointerLeave,
      PASSIVE_LISTENER_OPTS,
    );
    this.#container.removeEventListener(
      "pointercancel",
      this.#onPointerLeave,
      PASSIVE_LISTENER_OPTS,
    );
    if (this.#scrollTarget !== null) {
      this.#scrollTarget.removeEventListener("scroll", this.#onScroll, PASSIVE_CAPTURE_OPTS);
    }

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
      oldBus.clearCrosshair(this.#sourceId);
    }

    this.#resetStandaloneState();
    this.#active = false;
    this.#onReadout = undefined;
    this.#overlay.dispose();
  }

  #currentState(): Readonly<CrosshairSyncState> {
    return this.#bus !== null ? this.#bus.getCrosshairState() : this.#standaloneState;
  }

  #refreshRect(): void {
    const rect = this.#container.getBoundingClientRect();
    this.#rectLeft = rect.left;
    this.#rectTop = rect.top;
    this.#rectWidth = rect.width;
    this.#rectHeight = rect.height;
    this.#rectDirty = false;
  }

  #resetStandaloneState(): void {
    this.#standaloneState.active = false;
    this.#standaloneState.sourceId = null;
    this.#standaloneState.x = Number.NaN;
    this.#standaloneState.y = Number.NaN;
    this.#standaloneState.hasY = false;
  }

  #clearLocalOwnership(): void {
    if (this.#bus !== null) {
      this.#bus.clearCrosshair(this.#sourceId);
      return;
    }
    if (this.#standaloneState.active) {
      this.#resetStandaloneState();
      this.#standaloneState.seq += 1;
      this.#applyState(this.#standaloneState);
    }
  }

  #suppressForGesture(): void {
    if (this.#bus !== null) {
      this.#bus.clearCrosshair(this.#sourceId);
    } else if (this.#standaloneState.active) {
      this.#resetStandaloneState();
      this.#standaloneState.seq += 1;
    }
    this.#hideAndNotifyInactive();
  }

  #hideAndNotifyInactive(): void {
    const wasActive = this.#active;
    this.#active = false;
    this.#overlay.hide();
    if (wasActive && this.#onReadout !== undefined) {
      this.#readoutEvent.active = false;
      this.#readoutEvent.sourceId = null;
      this.#readoutEvent.isLocal = false;
      this.#readoutEvent.x = Number.NaN;
      this.#readoutEvent.y = Number.NaN;
      this.#readoutEvent.hasY = false;
      this.#readoutEvent.entryCount = 0;
      this.#onReadout(this.#readoutEvent);
    }
  }

  #ensureReadoutSlot(index: number): MutableReadoutEntry {
    while (this.#readoutEntries.length <= index) {
      this.#readoutEntries.push(createMutableReadoutEntry());
    }
    return this.#readoutEntries[index]!;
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

  #applyState(state: Readonly<CrosshairSyncState>): void {
    if (this.#disposed) return;

    if (!this.#enabled || !state.active || (this.#hideDuringGesture && this.#controller.gestureActive)) {
      this.#hideAndNotifyInactive();
      return;
    }

    const t = this.#controller.transform;
    const xDomLo = t.xDomainMin <= t.xDomainMax ? t.xDomainMin : t.xDomainMax;
    const xDomHi = t.xDomainMin <= t.xDomainMax ? t.xDomainMax : t.xDomainMin;
    const xInWindow = Number.isFinite(state.x) && state.x >= xDomLo && state.x <= xDomHi;

    const isLocal = state.sourceId === this.#sourceId;
    const traces = this.#controller.traces;
    const data = this.#controller.data;
    const yAxes = this.#controller.yAxes;

    let entryCount = 0;
    if (traces !== null) {
      this.#syncTraceAxisCache(traces, yAxes);
      entryCount = resolveTraceCollectionReadout(traces, state.x, this.#traceScratch);
      const traceEntries = traces.entries;
      for (let i = 0; i < entryCount; i += 1) {
        const sample = this.#traceScratch[i]!;
        const traceEntry = traceEntries[i]!;
        const slot = this.#ensureReadoutSlot(i);
        slot.traceId = sample.traceId;
        slot.yAxisId = sample.yAxisId;
        slot.found = sample.found;
        slot.sampleIndex = sample.sampleIndex;
        slot.x = sample.x;
        slot.y = sample.y;
        slot.dx = sample.dx;
        slot.isGap = sample.isGap;
        slot.inBounds = xInWindow && sample.inBounds;
        slot.color =
          traceEntry.style.color ??
          TRACE_PALETTE[i % TRACE_PALETTE.length] ??
          DEFAULT_CROSSHAIR_STYLE.lineColor;
      }
    } else if (data !== null) {
      resolveNearestSample(data, state.x, this.#singleScratch);
      const slot = this.#ensureReadoutSlot(0);
      slot.traceId = "primary";
      slot.yAxisId = yAxes !== undefined && yAxes.length > 0 ? yAxes[0]!.id : "";
      slot.found = this.#singleScratch.found;
      slot.sampleIndex = this.#singleScratch.sampleIndex;
      slot.x = this.#singleScratch.x;
      slot.y = this.#singleScratch.y;
      slot.dx = this.#singleScratch.dx;
      slot.isGap = this.#singleScratch.isGap;
      slot.inBounds = xInWindow && this.#singleScratch.inBounds;
      slot.color = TRACE_PALETTE[0] ?? DEFAULT_CROSSHAIR_STYLE.lineColor;
      entryCount = 1;
    }

    this.#active = true;

    const plotRight = t.plotLeft + t.plotWidth;
    const plotBottom = t.plotTop + t.plotHeight;
    const rawDevX = projectAbsoluteX(t, state.x);
    const inPlotX =
      xInWindow && Number.isFinite(rawDevX) && rawDevX >= t.plotLeft && rawDevX <= plotRight;

    if (!inPlotX) {
      this.#overlay.hide();
      this.#emitReadout(state, isLocal, entryCount);
      return;
    }

    // Use cached CSS rect dimensions when fresh; fall back to `dev / t.dpr` when dirty or unmeasured
    // so peer charts and resized containers align accurately with 0 getBoundingClientRect() calls.
    const refW = !this.#rectDirty && this.#rectWidth > 0 ? this.#rectWidth : 0;
    const refH = !this.#rectDirty && this.#rectHeight > 0 ? this.#rectHeight : 0;

    const plotLeftCss = mapDeviceToCssX(t.plotLeft, refW, t);
    const plotTopCss = mapDeviceToCssY(t.plotTop, refH, t);
    const plotWidthCss = mapDeviceToCssX(plotRight, refW, t) - plotLeftCss;
    const plotHeightCss = mapDeviceToCssY(plotBottom, refH, t) - plotTopCss;
    this.#overlay.setPlotRect(plotLeftCss, plotTopCss, plotWidthCss, plotHeightCss);

    let lineDevX = rawDevX;
    if (this.#snapToSample && entryCount > 0) {
      for (let i = 0; i < entryCount; i += 1) {
        const entry = this.#readoutEntries[i]!;
        if (entry.found && entry.inBounds) {
          const snappedDevX = projectAbsoluteX(t, entry.x);
          if (
            Number.isFinite(snappedDevX) &&
            snappedDevX >= t.plotLeft &&
            snappedDevX <= plotRight
          ) {
            lineDevX = snappedDevX;
          }
          break;
        }
      }
    }

    let activeDotCount = 0;
    let hasPrimarySnapY = false;
    let primarySnapDevY = Number.NaN;

    if (this.#snapToSample && entryCount > 0) {
      for (let i = 0; i < entryCount; i += 1) {
        const entry = this.#readoutEntries[i]!;
        if (!entry.found || entry.isGap || !entry.inBounds) {
          continue;
        }
        const dotDevX = projectAbsoluteX(t, entry.x);
        if (!Number.isFinite(dotDevX) || dotDevX < t.plotLeft || dotDevX > plotRight) {
          continue;
        }
        let dotDevY: number;
        if (traces !== null) {
          const axisIdx = this.#traceAxisIndices[i] ?? -1;
          const axis = axisIdx >= 0 && yAxes !== undefined ? yAxes[axisIdx] : undefined;
          dotDevY = projectYForAxis(t, axis, entry.y);
        } else {
          dotDevY = projectYForTransform(t, entry.y);
        }
        if (!Number.isFinite(dotDevY) || dotDevY < t.plotTop || dotDevY > plotBottom) {
          continue;
        }
        if (!hasPrimarySnapY) {
          hasPrimarySnapY = true;
          primarySnapDevY = dotDevY;
        }
        const dotRelXCss = mapDeviceToCssX(dotDevX, refW, t) - plotLeftCss;
        const dotRelYCss = mapDeviceToCssY(dotDevY, refH, t) - plotTopCss;
        this.#overlay.setDot(activeDotCount, dotRelXCss, dotRelYCss, entry.color, entry.traceId);
        activeDotCount += 1;
      }
    }
    this.#overlay.commitDots(activeDotCount);

    let showH = false;
    let hDevY = Number.NaN;
    if (this.#showHorizontal !== false) {
      if (isLocal) {
        if (state.hasY) {
          const candY = projectYForTransform(t, state.y);
          if (Number.isFinite(candY) && candY >= t.plotTop && candY <= plotBottom) {
            showH = true;
            hDevY = candY;
          }
        }
      } else if (this.#syncMode === "xy") {
        if (state.hasY) {
          const candY = projectYForTransform(t, state.y);
          if (Number.isFinite(candY) && candY >= t.plotTop && candY <= plotBottom) {
            showH = true;
            hDevY = candY;
          }
        }
      } else if (this.#showHorizontal === true && hasPrimarySnapY) {
        showH = true;
        hDevY = primarySnapDevY;
      }
    }

    const lineRelXCss = mapDeviceToCssX(lineDevX, refW, t) - plotLeftCss;
    const lineRelYCss = showH ? mapDeviceToCssY(hDevY, refH, t) - plotTopCss : 0;
    this.#overlay.setLines(true, lineRelXCss, showH, lineRelYCss);

    this.#emitReadout(state, isLocal, entryCount);
  }

  #emitReadout(state: Readonly<CrosshairSyncState>, isLocal: boolean, entryCount: number): void {
    const cb = this.#onReadout;
    if (cb === undefined) return;
    this.#readoutEvent.active = true;
    this.#readoutEvent.sourceId = state.sourceId;
    this.#readoutEvent.isLocal = isLocal;
    this.#readoutEvent.x = state.x;
    this.#readoutEvent.y = state.y;
    this.#readoutEvent.hasY = state.hasY;
    this.#readoutEvent.entryCount = entryCount;
    cb(this.#readoutEvent);
  }
}

/**
 * Creates a framework-agnostic `CrosshairController` coordinating pointer hover, optional
 * `CrosshairSyncBus` synchronization, pre-decimation nearest-sample lookup, and `CrosshairOverlay`.
 *
 * Hover updates currently apply synchronously without `requestAnimationFrame` deferral;
 * `options.requestAnimationFrame` and `options.cancelAnimationFrame` remain on
 * `CrosshairControllerOptions` as a forward-compatible seam.
 */
export function createCrosshairController(
  options: CrosshairControllerOptions,
): CrosshairController {
  return new CrosshairControllerImpl(options);
}
