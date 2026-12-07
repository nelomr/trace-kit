/**
 * Framework-agnostic interactive, accessible `WaferMapController`.
 *
 * Manages dual-engine hysteresis (`"auto"` / `"canvas2d"` / `"webgl2"`), deterministic Canvas2D
 * fallback latching + `retryWebGL2()`, `webglcontextlost`/`webglcontextrestored` in-place
 * rehydration, `ResizeObserver`, `rAF` coalescing, cursor-anchored 1:1 mm zoom, pointer-captured
 * drag pan, $O(1)$ hover, single/multi-die selection, focus-scoped keyboard grid navigation,
 * ARIA live announcements, and idempotent `dispose()`.
 */

import {
  WAFER_DIE_STATUS_EDGE_EXCLUDED,
  WAFER_DIE_STATUS_MISSING,
  WAFER_HIT_NONE,
  createMutableWaferViewportState,
  createWaferViewportTransform,
  hitTestWaferGrid,
  hitTestWaferMm,
  panWaferViewportByCss,
  unprojectWaferCssToMm,
  zoomWaferViewportAtCss,
  type MutableWaferViewportState,
  type WaferDieStatus,
  type WaferMapPayload,
  type WaferPoint2D,
  type WaferViewportTransform,
} from "@nmdevs/trace-kit-core";
import { getRecoveryHandle } from "../webgl2/rehydrate.js";
import { Canvas2DWaferRenderer } from "./canvas2d-wafer-renderer.js";
import {
  DEFAULT_WAFER_HYSTERESIS,
  type WaferActiveEngineKind,
  type WaferColorScaleConfig,
  type WaferDieEvent,
  type WaferEngineChangeEvent,
  type WaferEngineMode,
  type WaferMapController,
  type WaferMapControllerOptions,
  type WaferRenderer,
  type WaferStyle,
  type WaferViewportState,
} from "./types.js";
import { WebGL2WaferRenderer } from "./webgl2-wafer-renderer.js";

const DRAG_THRESHOLD_SQ = 16; // 4 CSS px
const KEYBOARD_ZOOM_FACTOR = 1.25;
const WHEEL_LISTENER_OPTIONS: AddEventListenerOptions = /*#__PURE__*/ Object.freeze({
  passive: false,
});

function buildDieEvent(payload: WaferMapPayload, idx: number): WaferDieEvent {
  return {
    dieIndex: idx,
    row: payload.rows[idx]!,
    col: payload.cols[idx]!,
    xMm: payload.xMm[idx]!,
    yMm: payload.yMm[idx]!,
    value: payload.valueOrigin + payload.values[idx]!,
    bin: payload.bins[idx]!,
    status: payload.status[idx]! as WaferDieStatus,
  };
}

function formatLiveDieAnnouncement(
  payload: WaferMapPayload,
  idx: number,
  selectedCount: number,
): string {
  const row = payload.rows[idx]!;
  const col = payload.cols[idx]!;
  const bin = payload.bins[idx]!;
  const st = payload.status[idx]!;
  let metricText: string;
  if (st === WAFER_DIE_STATUS_EDGE_EXCLUDED) {
    metricText = "excluded";
  } else if (st === WAFER_DIE_STATUS_MISSING) {
    metricText = "missing";
  } else {
    const val = payload.valueOrigin + payload.values[idx]!;
    if (!Number.isFinite(val)) {
      metricText = "missing";
    } else {
      const unit = payload.metricUnit.length > 0 ? ` ${payload.metricUnit}` : "";
      metricText = `${val.toFixed(3)}${unit}`;
    }
  }
  return `Die row ${row}, col ${col}: ${metricText}, bin ${bin}, ${selectedCount} selected`;
}

function findCenterDieIndex(payload: WaferMapPayload): number {
  const count = payload.dieCount;
  if (count <= 0) {
    return WAFER_HIT_NONE;
  }
  let bestIdx = 0;
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < count; i += 1) {
    const x = payload.xMm[i]!;
    const y = payload.yMm[i]!;
    const dSq = x * x + y * y;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function stepFocusedDie(
  payload: WaferMapPayload,
  currentIdx: number,
  dRow: number,
  dCol: number,
): number {
  if (payload.dieCount <= 0) {
    return WAFER_HIT_NONE;
  }
  if (currentIdx < 0 || currentIdx >= payload.dieCount) {
    return findCenterDieIndex(payload);
  }
  const startRow = payload.rows[currentIdx]!;
  const startCol = payload.cols[currentIdx]!;
  const minR = payload.minRow;
  const maxR = minR + payload.gridRows - 1;
  const minC = payload.minCol;
  const maxC = minC + payload.gridCols - 1;

  let r = startRow + dRow;
  let c = startCol + dCol;
  while (r >= minR && r <= maxR && c >= minC && c <= maxC) {
    const candidate = hitTestWaferGrid(payload, r, c);
    if (candidate !== WAFER_HIT_NONE && candidate < payload.dieCount) {
      return candidate;
    }
    r += dRow;
    c += dCol;
  }
  return currentIdx;
}

function styleStackedCanvas(canvas: HTMLCanvasElement, pointerEventsNone: boolean): void {
  canvas.style.position = "absolute";
  canvas.style.inset = "0";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.display = "block";
  if (pointerEventsNone) {
    canvas.style.pointerEvents = "none";
  }
}

export function createWaferMapController(options: WaferMapControllerOptions): WaferMapController {
  const { container } = options;
  const doc = container.ownerDocument;
  const win = doc.defaultView;

  const createCanvasFn = options.createCanvas ?? (() => doc.createElement("canvas"));
  const getDprFn =
    options.getDevicePixelRatio ??
    (() => (win !== null && Number.isFinite(win.devicePixelRatio) && win.devicePixelRatio > 0 ? win.devicePixelRatio : 1));
  const rafFn =
    options.requestAnimationFrame ??
    ((cb: FrameRequestCallback) =>
      win !== null && typeof win.requestAnimationFrame === "function"
        ? win.requestAnimationFrame(cb)
        : Number(setTimeout(() => cb(Date.now()), 16)));
  const cancelRafFn =
    options.cancelAnimationFrame ??
    ((handle: number) => {
      if (win !== null && typeof win.cancelAnimationFrame === "function") {
        win.cancelAnimationFrame(handle);
      } else {
        clearTimeout(handle);
      }
    });

  const createCanvas2D =
    options.createCanvas2DWaferRenderer ?? ((opts) => new Canvas2DWaferRenderer(opts));
  const createWebGL2 =
    options.createWebGL2WaferRenderer ?? ((opts) => new WebGL2WaferRenderer(opts));

  const upThreshold = options.hysteresis?.upThreshold ?? DEFAULT_WAFER_HYSTERESIS.upThreshold;
  const downThreshold = options.hysteresis?.downThreshold ?? DEFAULT_WAFER_HYSTERESIS.downThreshold;
  const minZoom = options.minZoom ?? 0.5;
  const maxZoom = options.maxZoom ?? 128;

  let mode: WaferEngineMode = options.mode ?? "auto";
  let payload: WaferMapPayload | null = options.payload ?? null;
  let colorScale: WaferColorScaleConfig = options.colorScale ?? { preset: "viridis" };
  let styleOverride: Partial<WaferStyle> | undefined = options.style;

  let activeKind: WaferActiveEngineKind = "canvas2d";
  let activeRenderer: WaferRenderer | null = null;
  let activeCanvases: HTMLCanvasElement[] = [];
  let plotCanvasForContextEvents: HTMLCanvasElement | null = null;
  let webgl2Fallback = false;
  let contextLost = false;
  let restoreCount = 0;
  let disposed = false;

  let cssWidth =
    options.initialWidth !== undefined && options.initialWidth > 0
      ? options.initialWidth
      : container.clientWidth > 0
        ? container.clientWidth
        : 400;
  let cssHeight =
    options.initialHeight !== undefined && options.initialHeight > 0
      ? options.initialHeight
      : container.clientHeight > 0
        ? container.clientHeight
        : 400;
  let dpr = options.initialDpr !== undefined && options.initialDpr > 0 ? options.initialDpr : getDprFn();

  const viewportState: MutableWaferViewportState = createMutableWaferViewportState();
  const selectedSet = new Set<number>();
  let hoveredDieIndex = WAFER_HIT_NONE;
  let focusedDieIndex = WAFER_HIT_NONE;
  let cachedTransform: WaferViewportTransform | null = null;
  let pendingRafId: number | null = null;

  // Pointer drag state
  let activePointerId: number | null = null;
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let lastDragX = 0;
  let lastDragY = 0;
  const scratchPoint: WaferPoint2D = { x: 0, y: 0 };

  // Configure accessible host attributes
  if (container.style.position === "") {
    container.style.position = "relative";
  }
  container.setAttribute("data-trace-kit-wafer-host", "true");
  container.setAttribute("role", "application");
  container.setAttribute("tabindex", "0");
  container.setAttribute("aria-label", options.ariaLabel ?? "Wafer die map");

  // Mount visually-hidden ARIA live region
  const liveRegion = doc.createElement("div");
  liveRegion.setAttribute("data-trace-kit-wafer-live", "true");
  liveRegion.setAttribute("role", "status");
  liveRegion.setAttribute("aria-live", "polite");
  liveRegion.setAttribute("aria-atomic", "true");
  liveRegion.style.position = "absolute";
  liveRegion.style.width = "1px";
  liveRegion.style.height = "1px";
  liveRegion.style.padding = "0";
  liveRegion.style.margin = "-1px";
  liveRegion.style.overflow = "hidden";
  liveRegion.style.clip = "rect(0, 0, 0, 0)";
  liveRegion.style.whiteSpace = "nowrap";
  liveRegion.style.border = "0";
  container.appendChild(liveRegion);

  function announce(message: string): void {
    liveRegion.textContent = message;
  }

  function rebuildTransform(): WaferViewportTransform | null {
    if (payload === null || cssWidth <= 0 || cssHeight <= 0) {
      cachedTransform = null;
      return null;
    }
    cachedTransform = createWaferViewportTransform({
      diameterMm: payload.geometry.diameterMm,
      cssWidth,
      cssHeight,
      dpr,
      zoom: viewportState.zoom,
      panXMm: viewportState.panXMm,
      panYMm: viewportState.panYMm,
    });
    return cachedTransform;
  }

  function cancelPendingRaf(): void {
    if (pendingRafId !== null) {
      cancelRafFn(pendingRafId);
      pendingRafId = null;
    }
  }

  const handleContextLost = (event: Event): void => {
    event.preventDefault();
    if (disposed || activeKind !== "webgl2") {
      return;
    }
    contextLost = true;
    cancelPendingRaf();
    const statusMessage = "WebGL2 context lost; awaiting GPU restoration.";
    announce(statusMessage);
    options.onContextLost?.({
      activeKind: "webgl2",
      statusMessage,
    });
  };

  const handleContextRestored = (): void => {
    if (disposed || activeKind !== "webgl2" || activeRenderer === null) {
      return;
    }
    const recovery = getRecoveryHandle(activeRenderer);
    let rehydrated = false;
    if (recovery !== null) {
      recovery.rehydrate();
      rehydrated = true;
    }
    contextLost = false;
    restoreCount += 1;
    // Synchronously repaint before firing callback so consumers observe restored pixels immediately.
    renderNow();
    options.onContextRestored?.({
      activeKind: "webgl2",
      rehydrated,
      restoreCount,
    });
  };

  function detachContextListeners(): void {
    if (plotCanvasForContextEvents !== null) {
      plotCanvasForContextEvents.removeEventListener("webglcontextlost", handleContextLost);
      plotCanvasForContextEvents.removeEventListener("webglcontextrestored", handleContextRestored);
      plotCanvasForContextEvents = null;
    }
  }

  function teardownActiveEngine(): void {
    detachContextListeners();
    if (activeRenderer !== null) {
      activeRenderer.dispose();
      activeRenderer = null;
    }
    for (let i = 0; i < activeCanvases.length; i += 1) {
      activeCanvases[i]!.remove();
    }
    activeCanvases = [];
  }

  function mountCanvas2DEngine(): void {
    const canvas = createCanvasFn();
    canvas.setAttribute("data-trace-kit-wafer-layer", "canvas2d");
    styleStackedCanvas(canvas, false);
    container.appendChild(canvas);

    const renderer = createCanvas2D({
      surface: canvas,
      style: styleOverride,
    });
    renderer.resize(cssWidth, cssHeight, dpr);

    activeRenderer = renderer;
    activeCanvases = [canvas];
    activeKind = "canvas2d";
    contextLost = false;
    container.setAttribute("data-trace-kit-wafer-engine", "canvas2d");
  }

  function tryMountWebGL2Engine(): { ok: true } | { ok: false; cause: string } {
    const underlay = createCanvasFn();
    const plot = createCanvasFn();
    const overlay = createCanvasFn();
    underlay.setAttribute("data-trace-kit-wafer-layer", "underlay");
    plot.setAttribute("data-trace-kit-wafer-layer", "plot");
    overlay.setAttribute("data-trace-kit-wafer-layer", "overlay");
    styleStackedCanvas(underlay, true);
    styleStackedCanvas(plot, false);
    styleStackedCanvas(overlay, true);

    container.appendChild(underlay);
    container.appendChild(plot);
    container.appendChild(overlay);

    try {
      const renderer = createWebGL2({
        surfaces: { underlay, plot, overlay },
        style: styleOverride,
      });
      renderer.resize(cssWidth, cssHeight, dpr);
      plot.addEventListener("webglcontextlost", handleContextLost);
      plot.addEventListener("webglcontextrestored", handleContextRestored);
      plotCanvasForContextEvents = plot;
      activeRenderer = renderer;
      activeCanvases = [underlay, plot, overlay];
      activeKind = "webgl2";
      contextLost = false;
      container.setAttribute("data-trace-kit-wafer-engine", "webgl2");
      return { ok: true };
    } catch (err) {
      underlay.remove();
      plot.remove();
      overlay.remove();
      const cause = err instanceof Error ? err.message : String(err);
      return { ok: false, cause };
    }
  }

  function mountEngine(
    target: WaferActiveEngineKind,
    reason: WaferEngineChangeEvent["reason"],
    isInitial: boolean,
  ): boolean {
    const previousKind: WaferActiveEngineKind | null = isInitial ? null : activeKind;
    const dieCount = payload?.dieCount ?? 0;

    if (!isInitial && target === activeKind && activeRenderer !== null) {
      return true;
    }

    teardownActiveEngine();

    if (target === "webgl2") {
      const result = tryMountWebGL2Engine();
      if (result.ok) {
        webgl2Fallback = false;
        options.onEngineChange?.({
          previousKind,
          activeKind: "webgl2",
          reason,
          dieCount,
        });
        return true;
      }

      const wasLatched = webgl2Fallback;
      webgl2Fallback = true;
      mountCanvas2DEngine();
      announce("WebGL2 unavailable; falling back to Canvas2D renderer.");
      if (!wasLatched) {
        options.onWebGL2Fallback?.({
          reason: "wafer-webgl2-fallback",
          cause: result.cause,
        });
      }
      options.onEngineChange?.({
        previousKind,
        activeKind: "canvas2d",
        reason: isInitial ? "fallback" : "fallback",
        dieCount,
      });
      return false;
    }

    mountCanvas2DEngine();
    options.onEngineChange?.({
      previousKind,
      activeKind: "canvas2d",
      reason,
      dieCount,
    });
    return true;
  }

  function resolveDesiredEngine(current: WaferActiveEngineKind | null): WaferActiveEngineKind {
    if (mode === "canvas2d") {
      return "canvas2d";
    }
    if (webgl2Fallback) {
      return "canvas2d";
    }
    if (mode === "webgl2") {
      return "webgl2";
    }
    const count = payload?.dieCount ?? 0;
    if (current === "webgl2") {
      return count <= downThreshold ? "canvas2d" : "webgl2";
    }
    return count >= upThreshold ? "webgl2" : "canvas2d";
  }

  function renderNow(): void {
    if (disposed || activeRenderer === null || contextLost) {
      return;
    }
    cancelPendingRaf();
    if (payload === null) {
      activeRenderer.clear();
      return;
    }
    const transform = rebuildTransform();
    if (transform === null) {
      return;
    }
    activeRenderer.render({
      payload,
      transform,
      colorScale,
      hoveredDieIndex,
      focusedDieIndex,
      selectedDieIndices: selectedSet,
    });
  }

  function requestRender(): void {
    if (disposed || contextLost) {
      return;
    }
    if (pendingRafId !== null) {
      return;
    }
    pendingRafId = rafFn(() => {
      pendingRafId = null;
      renderNow();
    });
  }

  function localCssCoords(event: MouseEvent): { readonly x: number; readonly y: number } {
    const rect = container.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  }

  function emitSelection(
    primaryIdx: number | null,
    trigger: "pointer" | "keyboard" | "programmatic",
  ): void {
    const selectedIndices = [...selectedSet];
    const primaryDie =
      payload !== null && primaryIdx !== null && primaryIdx >= 0 && primaryIdx < payload.dieCount
        ? buildDieEvent(payload, primaryIdx)
        : null;
    if (payload !== null && primaryIdx !== null && primaryIdx >= 0 && primaryIdx < payload.dieCount) {
      announce(formatLiveDieAnnouncement(payload, primaryIdx, selectedIndices.length));
    } else if (selectedIndices.length === 0) {
      announce("Selection cleared");
    }
    options.onDieSelect?.({
      selectedIndices,
      primaryDie,
      trigger,
    });
  }

  const onPointerDown = (event: PointerEvent): void => {
    if (disposed || event.button !== 0) {
      return;
    }
    const pt = localCssCoords(event);
    activePointerId = event.pointerId;
    isDragging = false;
    dragStartX = pt.x;
    dragStartY = pt.y;
    lastDragX = pt.x;
    lastDragY = pt.y;
    try {
      container.setPointerCapture?.(event.pointerId);
    } catch {
      // Synthetic pointer events in DOM test runners may not register active pointer IDs.
    }
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (disposed || payload === null) {
      return;
    }
    const transform = cachedTransform ?? rebuildTransform();
    if (transform === null) {
      return;
    }
    const pt = localCssCoords(event);

    if (activePointerId !== null && event.pointerId === activePointerId) {
      const totalDx = pt.x - dragStartX;
      const totalDy = pt.y - dragStartY;
      if (!isDragging && totalDx * totalDx + totalDy * totalDy >= DRAG_THRESHOLD_SQ) {
        isDragging = true;
      }
      if (isDragging) {
        const stepDx = pt.x - lastDragX;
        const stepDy = pt.y - lastDragY;
        lastDragX = pt.x;
        lastDragY = pt.y;
        panWaferViewportByCss(transform, viewportState, stepDx, stepDy);
        rebuildTransform();
        requestRender();
        return;
      }
    }

    unprojectWaferCssToMm(transform, pt.x, pt.y, scratchPoint);
    const hitIdx = hitTestWaferMm(payload, scratchPoint.x, scratchPoint.y);
    if (hitIdx !== hoveredDieIndex) {
      hoveredDieIndex = hitIdx;
      options.onDieHover?.(hitIdx === WAFER_HIT_NONE ? null : buildDieEvent(payload, hitIdx));
      requestRender();
    }
  };

  const finishPointer = (event: PointerEvent, allowClick: boolean): void => {
    if (disposed || activePointerId === null || event.pointerId !== activePointerId) {
      return;
    }
    try {
      container.releasePointerCapture?.(event.pointerId);
    } catch {
      // Ignore if pointer capture was not active.
    }
    const wasDragging = isDragging;
    activePointerId = null;
    isDragging = false;

    if (!allowClick || wasDragging || payload === null) {
      return;
    }
    const transform = cachedTransform ?? rebuildTransform();
    if (transform === null) {
      return;
    }
    const pt = localCssCoords(event);
    unprojectWaferCssToMm(transform, pt.x, pt.y, scratchPoint);
    const hitIdx = hitTestWaferMm(payload, scratchPoint.x, scratchPoint.y);
    const additive = event.shiftKey || event.ctrlKey || event.metaKey;

    if (hitIdx === WAFER_HIT_NONE) {
      if (!additive && selectedSet.size > 0) {
        selectedSet.clear();
        emitSelection(null, "pointer");
        requestRender();
      }
      return;
    }

    focusedDieIndex = hitIdx;
    if (additive) {
      if (selectedSet.has(hitIdx)) {
        selectedSet.delete(hitIdx);
      } else {
        selectedSet.add(hitIdx);
      }
    } else {
      selectedSet.clear();
      selectedSet.add(hitIdx);
    }
    emitSelection(selectedSet.has(hitIdx) ? hitIdx : null, "pointer");
    requestRender();
  };

  const onPointerUp = (event: PointerEvent): void => finishPointer(event, true);
  const onPointerCancel = (event: PointerEvent): void => finishPointer(event, false);

  const onPointerLeave = (): void => {
    if (disposed) {
      return;
    }
    if (hoveredDieIndex !== WAFER_HIT_NONE) {
      hoveredDieIndex = WAFER_HIT_NONE;
      options.onDieHover?.(null);
      requestRender();
    }
  };

  const onWheel = (event: WheelEvent): void => {
    if (disposed || payload === null) {
      return;
    }
    event.preventDefault();
    const transform = cachedTransform ?? rebuildTransform();
    if (transform === null) {
      return;
    }
    const pt = localCssCoords(event);
    const anchorX = Number.isFinite(pt.x) ? pt.x : transform.centerCssX;
    const anchorY = Number.isFinite(pt.y) ? pt.y : transform.centerCssY;
    const factor = Math.exp(-event.deltaY * 0.002);
    zoomWaferViewportAtCss(transform, viewportState, anchorX, anchorY, factor, minZoom, maxZoom);
    rebuildTransform();
    requestRender();
  };

  const onDblClick = (): void => {
    if (disposed) {
      return;
    }
    resetViewport();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (disposed || payload === null) {
      return;
    }
    if (doc.activeElement !== container && !container.contains(doc.activeElement)) {
      return;
    }

    const rowDir = payload.geometry.rowDirection;
    let nextFocus: number | null = null;

    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        nextFocus = stepFocusedDie(payload, focusedDieIndex, 0, 1);
        break;
      case "ArrowLeft":
        event.preventDefault();
        nextFocus = stepFocusedDie(payload, focusedDieIndex, 0, -1);
        break;
      case "ArrowUp":
        event.preventDefault();
        nextFocus = stepFocusedDie(payload, focusedDieIndex, rowDir, 0);
        break;
      case "ArrowDown":
        event.preventDefault();
        nextFocus = stepFocusedDie(payload, focusedDieIndex, -rowDir, 0);
        break;
      case "Home":
        event.preventDefault();
        nextFocus = findCenterDieIndex(payload);
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        if (focusedDieIndex >= 0 && focusedDieIndex < payload.dieCount) {
          if (selectedSet.has(focusedDieIndex)) {
            selectedSet.delete(focusedDieIndex);
          } else {
            selectedSet.add(focusedDieIndex);
          }
          emitSelection(
            selectedSet.has(focusedDieIndex) ? focusedDieIndex : null,
            "keyboard",
          );
          requestRender();
        }
        return;
      case "+":
      case "=": {
        event.preventDefault();
        const t = cachedTransform ?? rebuildTransform();
        if (t !== null) {
          zoomWaferViewportAtCss(
            t,
            viewportState,
            t.centerCssX,
            t.centerCssY,
            KEYBOARD_ZOOM_FACTOR,
            minZoom,
            maxZoom,
          );
          rebuildTransform();
          requestRender();
        }
        return;
      }
      case "-":
      case "_": {
        event.preventDefault();
        const t = cachedTransform ?? rebuildTransform();
        if (t !== null) {
          zoomWaferViewportAtCss(
            t,
            viewportState,
            t.centerCssX,
            t.centerCssY,
            1 / KEYBOARD_ZOOM_FACTOR,
            minZoom,
            maxZoom,
          );
          rebuildTransform();
          requestRender();
        }
        return;
      }
      case "0":
        event.preventDefault();
        resetViewport();
        return;
      case "Escape":
        event.preventDefault();
        clearSelection();
        return;
      default:
        return;
    }

    if (nextFocus !== null && nextFocus !== WAFER_HIT_NONE) {
      focusedDieIndex = nextFocus;
      if (hoveredDieIndex !== nextFocus) {
        hoveredDieIndex = nextFocus;
        options.onDieHover?.(buildDieEvent(payload, nextFocus));
      }
      announce(formatLiveDieAnnouncement(payload, nextFocus, selectedSet.size));
      requestRender();
    }
  };

  container.addEventListener("pointerdown", onPointerDown);
  container.addEventListener("pointermove", onPointerMove);
  container.addEventListener("pointerup", onPointerUp);
  container.addEventListener("pointercancel", onPointerCancel);
  container.addEventListener("pointerleave", onPointerLeave);
  container.addEventListener("wheel", onWheel, WHEEL_LISTENER_OPTIONS);
  container.addEventListener("dblclick", onDblClick);
  container.addEventListener("keydown", onKeyDown);

  let resizeObserver: { observe(target: Element): void; disconnect(): void } | null = null;
  if (options.autoResize !== false) {
    const handleResizeEntries = (
      entries: ReadonlyArray<{
        readonly contentRect: { readonly width: number; readonly height: number };
      }>,
    ): void => {
      if (disposed || entries.length === 0) {
        return;
      }
      const rect = entries[entries.length - 1]!.contentRect;
      if (rect.width > 0 && rect.height > 0) {
        resize(rect.width, rect.height, getDprFn());
      }
    };

    if (options.createResizeObserver !== undefined) {
      resizeObserver = options.createResizeObserver(handleResizeEntries);
      resizeObserver.observe(container);
    } else if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver((entries) => handleResizeEntries(entries));
      resizeObserver.observe(container);
    }
  }

  function resize(nextWidth: number, nextHeight: number, nextDpr?: number): void {
    if (disposed) {
      return;
    }
    if (!Number.isFinite(nextWidth) || nextWidth <= 0 || !Number.isFinite(nextHeight) || nextHeight <= 0) {
      return;
    }
    cssWidth = nextWidth;
    cssHeight = nextHeight;
    if (nextDpr !== undefined && Number.isFinite(nextDpr) && nextDpr > 0) {
      dpr = nextDpr;
    }
    activeRenderer?.resize(cssWidth, cssHeight, dpr);
    rebuildTransform();
    requestRender();
  }

  function resetViewport(): void {
    if (disposed) {
      return;
    }
    viewportState.zoom = 1;
    viewportState.panXMm = 0;
    viewportState.panYMm = 0;
    rebuildTransform();
    requestRender();
  }

  function clearSelection(): void {
    if (disposed) {
      return;
    }
    if (selectedSet.size > 0) {
      selectedSet.clear();
      emitSelection(null, "programmatic");
      requestRender();
    }
  }

  // Initial mount
  const initialTarget = resolveDesiredEngine(null);
  mountEngine(initialTarget, "init", true);
  rebuildTransform();
  if (payload !== null) {
    renderNow();
  }

  return {
    get activeKind(): WaferActiveEngineKind {
      return activeKind;
    },
    get mode(): WaferEngineMode {
      return mode;
    },
    get webgl2Fallback(): boolean {
      return webgl2Fallback;
    },
    get contextLost(): boolean {
      return contextLost;
    },
    get disposed(): boolean {
      return disposed;
    },
    get canvases(): readonly HTMLCanvasElement[] {
      return activeCanvases;
    },
    get viewport(): WaferViewportState {
      return {
        zoom: viewportState.zoom,
        panXMm: viewportState.panXMm,
        panYMm: viewportState.panYMm,
      };
    },
    get selectedDieIndices(): ReadonlySet<number> {
      return selectedSet;
    },
    get hoveredDieIndex(): number {
      return hoveredDieIndex;
    },
    get focusedDieIndex(): number {
      return focusedDieIndex;
    },
    setPayload(nextPayload: WaferMapPayload): void {
      if (disposed) {
        return;
      }
      payload = nextPayload;
      hoveredDieIndex = WAFER_HIT_NONE;
      if (focusedDieIndex >= nextPayload.dieCount) {
        focusedDieIndex = WAFER_HIT_NONE;
      }
      for (const idx of [...selectedSet]) {
        if (idx < 0 || idx >= nextPayload.dieCount) {
          selectedSet.delete(idx);
        }
      }
      const desired = resolveDesiredEngine(activeKind);
      if (desired !== activeKind) {
        mountEngine(desired, "hysteresis", false);
      }
      rebuildTransform();
      requestRender();
    },
    setColorScale(nextColorScale: WaferColorScaleConfig): void {
      if (disposed) {
        return;
      }
      colorScale = nextColorScale;
      requestRender();
    },
    setStyle(nextStyle: Partial<WaferStyle>): void {
      if (disposed) {
        return;
      }
      styleOverride = styleOverride !== undefined ? { ...styleOverride, ...nextStyle } : nextStyle;
      activeRenderer?.setStyle(nextStyle);
      requestRender();
    },
    setMode(nextMode: WaferEngineMode): void {
      if (disposed) {
        return;
      }
      mode = nextMode;
      const desired = resolveDesiredEngine(activeKind);
      if (desired !== activeKind) {
        mountEngine(desired, "mode", false);
      } else if (nextMode === "canvas2d" && contextLost) {
        contextLost = false;
      }
      rebuildTransform();
      renderNow();
    },
    setViewport(nextViewport: Partial<WaferViewportState>): void {
      if (disposed) {
        return;
      }
      if (nextViewport.zoom !== undefined && Number.isFinite(nextViewport.zoom)) {
        viewportState.zoom = Math.min(maxZoom, Math.max(minZoom, nextViewport.zoom));
      }
      if (nextViewport.panXMm !== undefined && Number.isFinite(nextViewport.panXMm)) {
        viewportState.panXMm = nextViewport.panXMm;
      }
      if (nextViewport.panYMm !== undefined && Number.isFinite(nextViewport.panYMm)) {
        viewportState.panYMm = nextViewport.panYMm;
      }
      rebuildTransform();
      requestRender();
    },
    resetViewport,
    getSelectedIndices(): readonly number[] {
      return [...selectedSet];
    },
    setSelectedIndices(indices: readonly number[]): void {
      if (disposed) {
        return;
      }
      selectedSet.clear();
      const maxCount = payload?.dieCount ?? 0;
      let lastAdded: number | null = null;
      for (let i = 0; i < indices.length; i += 1) {
        const idx = indices[i]!;
        if (Number.isInteger(idx) && idx >= 0 && (payload === null || idx < maxCount)) {
          selectedSet.add(idx);
          lastAdded = idx;
        }
      }
      emitSelection(lastAdded, "programmatic");
      requestRender();
    },
    clearSelection,
    resize,
    requestRender,
    renderNow,
    retryWebGL2(): boolean {
      if (disposed || mode === "canvas2d") {
        return false;
      }
      webgl2Fallback = false;
      const ok = mountEngine("webgl2", "retry", false);
      rebuildTransform();
      if (ok && payload !== null) {
        renderNow();
      }
      return ok;
    },
    getTransform(): WaferViewportTransform | null {
      return cachedTransform ?? rebuildTransform();
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      cancelPendingRaf();
      if (resizeObserver !== null) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerup", onPointerUp);
      container.removeEventListener("pointercancel", onPointerCancel);
      container.removeEventListener("pointerleave", onPointerLeave);
      container.removeEventListener("wheel", onWheel, WHEEL_LISTENER_OPTIONS);
      container.removeEventListener("dblclick", onDblClick);
      container.removeEventListener("keydown", onKeyDown);
      teardownActiveEngine();
      liveRegion.remove();
      selectedSet.clear();
      contextLost = false;
      cachedTransform = null;
    },
  };
}
