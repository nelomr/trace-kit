/**
 * Framework-agnostic interactive, accessible `HeatmapController`.
 *
 * Manages dual-engine cell-count hysteresis (`65_536 / 49_152`), Canvas2D fallback latching +
 * `retryWebGL2()`, `webglcontextlost`/`webglcontextrestored` in-place rehydration, independent
 * X/Y wheel zoom (Shift=X-only, Alt=Y-only), drag pan, Shift-drag box-zoom, double-click reset,
 * hover/slice selection, optional `CrosshairSyncBus` X-cursor sync, focus-scoped keyboard cell
 * navigation with `aria-live="polite"`, `ResizeObserver`, `rAF` coalescing, and idempotent
 * `dispose()`.
 */

import {
  AXIS_MASK_X,
  AXIS_MASK_XY,
  AXIS_MASK_Y,
  MATRIX_AXIS_UNIFORM,
  Y_SCALE_KIND_LINEAR,
  Y_SCALE_KIND_LOG,
  allocateSourceId,
  capturePanGestureSnapshot,
  computeBoxZoomDomain,
  computePanDomain,
  computeZoomDomain,
  createMatrixHitResult,
  createMutableViewportDomain,
  createPanGestureSnapshot,
  createViewportTransform,
  getMatrixXAt,
  getMatrixYAt,
  hitTestMatrixCss,
  type AxisMask,
  type CrosshairSyncState,
  type MatrixDataPayload,
  type ViewportTransform,
} from "@nmdevs/trace-kit-core";
import { getRecoveryHandle } from "../webgl2/rehydrate.js";
import { Canvas2DHeatmapRenderer, mergeHeatmapStyle } from "./canvas2d-heatmap-renderer.js";
import {
  DEFAULT_HEATMAP_HYSTERESIS,
  DEFAULT_HEATMAP_STYLE,
  type HeatmapActiveEngineKind,
  type HeatmapActiveTexturePrecision,
  type HeatmapCellEvent,
  type HeatmapColorScaleConfig,
  type HeatmapController,
  type HeatmapControllerOptions,
  type HeatmapDomain,
  type HeatmapEngineChangeEvent,
  type HeatmapEngineMode,
  type HeatmapInterpolationMode,
  type HeatmapRenderer,
  type HeatmapSliceAxis,
  type HeatmapSliceEvent,
  type HeatmapStyle,
  type HeatmapTexturePrecision,
} from "./types.js";
import { WebGL2HeatmapRenderer } from "./webgl2-heatmap-renderer.js";

const DRAG_THRESHOLD_SQ = 16; // 4 CSS px
const KEYBOARD_ZOOM_FACTOR = 0.8;
const WHEEL_LISTENER_OPTIONS: AddEventListenerOptions = /*#__PURE__*/ Object.freeze({
  passive: false,
});

function computeFullMatrixDomain(payload: MatrixDataPayload, yScaleKind: number): HeatmapDomain {
  if (payload.rows <= 0 || payload.cols <= 0) {
    return { xMin: 0, xMax: 1, yMin: yScaleKind === Y_SCALE_KIND_LOG ? 1 : 0, yMax: 10 };
  }
  let xMin: number;
  let xMax: number;
  if (payload.xAxisKind === MATRIX_AXIS_UNIFORM) {
    const x0 = getMatrixXAt(payload, 0) - 0.5 * payload.xStep;
    const x1 = getMatrixXAt(payload, payload.cols - 1) + 0.5 * payload.xStep;
    xMin = Math.min(x0, x1);
    xMax = Math.max(x0, x1);
  } else {
    const first = getMatrixXAt(payload, 0);
    const last = getMatrixXAt(payload, payload.cols - 1);
    const halfFirst = payload.cols > 1 ? 0.5 * Math.abs(getMatrixXAt(payload, 1) - first) : 0.5;
    const halfLast =
      payload.cols > 1
        ? 0.5 * Math.abs(last - getMatrixXAt(payload, payload.cols - 2))
        : 0.5;
    xMin = Math.min(first, last) - (first < last ? halfFirst : halfLast);
    xMax = Math.max(first, last) + (first < last ? halfLast : halfFirst);
  }

  let yMin: number;
  let yMax: number;
  if (payload.yAxisKind === MATRIX_AXIS_UNIFORM) {
    const y0 = getMatrixYAt(payload, 0) - 0.5 * payload.yStep;
    const y1 = getMatrixYAt(payload, payload.rows - 1) + 0.5 * payload.yStep;
    yMin = Math.min(y0, y1);
    yMax = Math.max(y0, y1);
  } else {
    const first = getMatrixYAt(payload, 0);
    const last = getMatrixYAt(payload, payload.rows - 1);
    const halfFirst = payload.rows > 1 ? 0.5 * Math.abs(getMatrixYAt(payload, 1) - first) : 0.5;
    const halfLast =
      payload.rows > 1
        ? 0.5 * Math.abs(last - getMatrixYAt(payload, payload.rows - 2))
        : 0.5;
    yMin = Math.min(first, last) - (first < last ? halfFirst : halfLast);
    yMax = Math.max(first, last) + (first < last ? halfLast : halfFirst);
  }

  if (yScaleKind === Y_SCALE_KIND_LOG) {
    const firstY = getMatrixYAt(payload, 0);
    const lastY = getMatrixYAt(payload, payload.rows - 1);
    const posMin = Math.min(firstY, lastY);
    yMin = yMin > 0 ? yMin : posMin > 0 ? posMin : 1e-6;
    if (yMax <= yMin) {
      yMax = yMin * 10;
    }
  }
  if (xMax <= xMin) {
    xMax = xMin + 1;
  }
  if (yMax <= yMin) {
    yMax = yMin + 1;
  }
  return { xMin, xMax, yMin, yMax };
}

function buildCellEvent(payload: MatrixDataPayload, row: number, col: number): HeatmapCellEvent {
  const flatIndex = payload.offset + row * payload.rowStride + col;
  return {
    row,
    col,
    flatIndex,
    xPhys: getMatrixXAt(payload, col),
    yPhys: getMatrixYAt(payload, row),
    value: payload.valueOrigin + payload.values[flatIndex]!,
  };
}

function formatLiveCellAnnouncement(payload: MatrixDataPayload, ev: HeatmapCellEvent): string {
  const xUnit = payload.xUnit.length > 0 ? ` ${payload.xUnit}` : "";
  const yUnit = payload.yUnit.length > 0 ? ` ${payload.yUnit}` : "";
  const zUnit = payload.zUnit.length > 0 ? ` ${payload.zUnit}` : "";
  const valStr = Number.isFinite(ev.value) ? `${ev.value.toFixed(3)}${zUnit}` : "NaN";
  return `Cell row ${ev.row}, col ${ev.col}: X=${ev.xPhys.toFixed(3)}${xUnit}, Y=${ev.yPhys.toFixed(3)}${yUnit}, Z=${valStr}`;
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

export function createHeatmapController(options: HeatmapControllerOptions): HeatmapController {
  const { container } = options;
  const doc = container.ownerDocument;
  const win = doc.defaultView;

  const createCanvasFn = options.createCanvas ?? (() => doc.createElement("canvas"));
  const getDprFn =
    options.getDevicePixelRatio ??
    (() =>
      win !== null && Number.isFinite(win.devicePixelRatio) && win.devicePixelRatio > 0
        ? win.devicePixelRatio
        : 1);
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
    options.createCanvas2DHeatmapRenderer ?? ((opts) => new Canvas2DHeatmapRenderer(opts));
  const createWebGL2 =
    options.createWebGL2HeatmapRenderer ?? ((opts) => new WebGL2HeatmapRenderer(opts));

  const upThreshold = options.hysteresis?.upThreshold ?? DEFAULT_HEATMAP_HYSTERESIS.upThreshold;
  const downThreshold =
    options.hysteresis?.downThreshold ?? DEFAULT_HEATMAP_HYSTERESIS.downThreshold;
  const yScaleKind = options.yScaleKind ?? Y_SCALE_KIND_LINEAR;

  let mode: HeatmapEngineMode = options.mode ?? "auto";
  let payload: MatrixDataPayload | null = options.payload ?? null;
  let colorScale: HeatmapColorScaleConfig = options.colorScale ?? { preset: "viridis" };
  let texturePrecision: HeatmapTexturePrecision = options.texturePrecision ?? "auto";
  let interpolation: HeatmapInterpolationMode = options.interpolation ?? "nearest";
  let sliceAxis: HeatmapSliceAxis = options.sliceAxis ?? "row";
  let styleOverride: Partial<HeatmapStyle> | undefined = options.style;
  let mergedStyle: HeatmapStyle = mergeHeatmapStyle(DEFAULT_HEATMAP_STYLE, styleOverride);

  let activeKind: HeatmapActiveEngineKind = "canvas2d";
  let activeRenderer: HeatmapRenderer | null = null;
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
        : 480;
  let cssHeight =
    options.initialHeight !== undefined && options.initialHeight > 0
      ? options.initialHeight
      : container.clientHeight > 0
        ? container.clientHeight
        : 320;
  let dpr =
    options.initialDpr !== undefined && options.initialDpr > 0 ? options.initialDpr : getDprFn();

  let domain: HeatmapDomain =
    payload !== null
      ? computeFullMatrixDomain(payload, yScaleKind)
      : { xMin: 0, xMax: 1, yMin: yScaleKind === Y_SCALE_KIND_LOG ? 1 : 0, yMax: 10 };
  let cachedTransform: ViewportTransform | null = null;
  let pendingRafId: number | null = null;

  let hoveredCell: { readonly row: number; readonly col: number } | null = null;
  let focusedCell: { readonly row: number; readonly col: number } | null = null;
  let selectedSlice: {
    readonly row: number;
    readonly col: number;
    readonly sliceAxis: HeatmapSliceAxis;
  } | null = null;
  let remoteSyncCursorX: number | null = null;
  let boxZoomRect: {
    readonly x0: number;
    readonly y0: number;
    readonly x1: number;
    readonly y1: number;
  } | null = null;

  // Pointer gesture state
  let activePointerId: number | null = null;
  let isDragging = false;
  let isBoxZooming = false;
  let dragStartCssX = 0;
  let dragStartCssY = 0;
  const panSnapshot = createPanGestureSnapshot();
  const domainScratch = createMutableViewportDomain(
    domain.xMin,
    domain.xMax,
    domain.yMin,
    domain.yMax,
  );
  const hitScratch = createMatrixHitResult();

  // CrosshairSyncBus wiring
  const syncBus = options.syncBus ?? null;
  const syncSourceId = options.syncSourceId ?? allocateSourceId();
  let unsubscribeSync: (() => void) | null = null;
  if (syncBus !== null) {
    unsubscribeSync = syncBus.subscribeCrosshair((state: Readonly<CrosshairSyncState>) => {
      if (disposed || state.sourceId === syncSourceId) {
        return;
      }
      const nextX = state.active && Number.isFinite(state.x) ? state.x : null;
      if (nextX !== remoteSyncCursorX) {
        remoteSyncCursorX = nextX;
        requestRender();
      }
    });
  }

  // Host ARIA & deterministic DOM attributes
  if (container.style.position === "") {
    container.style.position = "relative";
  }
  container.setAttribute("data-trace-kit-heatmap-host", "true");
  container.setAttribute("role", "img");
  container.setAttribute("tabindex", "0");
  container.setAttribute("aria-label", options.ariaLabel ?? "Spectral heatmap");

  const liveRegion = doc.createElement("div");
  liveRegion.setAttribute("data-trace-kit-heatmap-live", "true");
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

  function announce(msg: string): void {
    liveRegion.textContent = msg;
  }

  function rebuildTransform(): ViewportTransform | null {
    if (cssWidth <= 0 || cssHeight <= 0) {
      cachedTransform = null;
      return null;
    }
    const insetLeft = Math.min(mergedStyle.insetLeft, Math.max(0, cssWidth * 0.35));
    const insetRight = Math.min(mergedStyle.insetRight, Math.max(0, cssWidth * 0.35));
    const insetTop = Math.min(mergedStyle.insetTop, Math.max(0, cssHeight * 0.35));
    const insetBottom = Math.min(mergedStyle.insetBottom, Math.max(0, cssHeight * 0.35));
    if (insetLeft + insetRight >= cssWidth || insetTop + insetBottom >= cssHeight) {
      cachedTransform = null;
      return null;
    }
    cachedTransform = createViewportTransform({
      cssWidth,
      cssHeight,
      dpr,
      insetLeft,
      insetRight,
      insetTop,
      insetBottom,
      xDomainMin: domain.xMin,
      xDomainMax: domain.xMax,
      yDomainMin: domain.yMin,
      yDomainMax: domain.yMax,
      xOrigin: payload?.xOrigin ?? 0,
      yScaleKind,
    });
    return cachedTransform;
  }

  function cancelPendingRaf(): void {
    if (pendingRafId !== null) {
      cancelRafFn(pendingRafId);
      pendingRafId = null;
    }
  }

  function applyDomain(next: HeatmapDomain, notify: boolean): void {
    if (
      next.xMin === domain.xMin &&
      next.xMax === domain.xMax &&
      next.yMin === domain.yMin &&
      next.yMax === domain.yMax
    ) {
      return;
    }
    domain = next;
    rebuildTransform();
    if (notify) {
      options.onDomainChange?.(domain);
    }
    requestRender();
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
    canvas.setAttribute("data-trace-kit-heatmap-layer", "canvas2d");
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
    container.setAttribute("data-trace-kit-heatmap-engine", "canvas2d");
  }

  function tryMountWebGL2Engine(): { ok: true } | { ok: false; cause: string } {
    const underlay = createCanvasFn();
    const plot = createCanvasFn();
    const overlay = createCanvasFn();
    underlay.setAttribute("data-trace-kit-heatmap-layer", "underlay");
    plot.setAttribute("data-trace-kit-heatmap-layer", "plot");
    overlay.setAttribute("data-trace-kit-heatmap-layer", "overlay");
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
        texturePrecision,
      });
      renderer.resize(cssWidth, cssHeight, dpr);
      plot.addEventListener("webglcontextlost", handleContextLost);
      plot.addEventListener("webglcontextrestored", handleContextRestored);
      plotCanvasForContextEvents = plot;
      activeRenderer = renderer;
      activeCanvases = [underlay, plot, overlay];
      activeKind = "webgl2";
      contextLost = false;
      container.setAttribute("data-trace-kit-heatmap-engine", "webgl2");
      return { ok: true };
    } catch (err) {
      underlay.remove();
      plot.remove();
      overlay.remove();
      const cause = err instanceof Error ? err.message : String(err);
      return { ok: false, cause };
    }
  }

  function currentCellCount(): number {
    return payload !== null ? payload.rows * payload.cols : 0;
  }

  function mountEngine(
    target: HeatmapActiveEngineKind,
    reason: HeatmapEngineChangeEvent["reason"],
    isInitial: boolean,
  ): boolean {
    const previousKind: HeatmapActiveEngineKind | null = isInitial ? null : activeKind;
    const cellCount = currentCellCount();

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
          cellCount,
        });
        return true;
      }

      const wasLatched = webgl2Fallback;
      webgl2Fallback = true;
      mountCanvas2DEngine();
      announce("WebGL2 unavailable; falling back to Canvas2D renderer.");
      if (!wasLatched) {
        options.onWebGL2Fallback?.({
          reason: "heatmap-webgl2-fallback",
          cause: result.cause,
        });
      }
      options.onEngineChange?.({
        previousKind,
        activeKind: "canvas2d",
        reason: "fallback",
        cellCount,
      });
      return false;
    }

    mountCanvas2DEngine();
    options.onEngineChange?.({
      previousKind,
      activeKind: "canvas2d",
      reason,
      cellCount,
    });
    return true;
  }

  function resolveDesiredEngine(current: HeatmapActiveEngineKind | null): HeatmapActiveEngineKind {
    if (mode === "canvas2d") {
      return "canvas2d";
    }
    if (webgl2Fallback) {
      return "canvas2d";
    }
    if (mode === "webgl2") {
      return "webgl2";
    }
    const cells = currentCellCount();
    if (current === "webgl2") {
      return cells < downThreshold ? "canvas2d" : "webgl2";
    }
    return cells >= upThreshold ? "webgl2" : "canvas2d";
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
      interpolation,
      hoveredCell,
      focusedCell,
      selectedSlice,
      syncCursorX: remoteSyncCursorX,
      boxZoomRect,
      xTitle: options.xTitle,
      yTitle: options.yTitle,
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

  function selectSliceAt(row: number, col: number): void {
    if (payload === null || row < 0 || row >= payload.rows || col < 0 || col >= payload.cols) {
      return;
    }
    const cellEv = buildCellEvent(payload, row, col);
    selectedSlice = { row, col, sliceAxis };
    focusedCell = { row, col };
    const sliceEv: HeatmapSliceEvent = {
      row: cellEv.row,
      col: cellEv.col,
      xPhys: cellEv.xPhys,
      yPhys: cellEv.yPhys,
      value: cellEv.value,
      sliceAxis,
    };
    announce(formatLiveCellAnnouncement(payload, cellEv));
    options.onSliceSelect?.(sliceEv);
    requestRender();
  }

  const onPointerDown = (event: PointerEvent): void => {
    if (disposed || event.button !== 0 || payload === null) {
      return;
    }
    const transform = cachedTransform ?? rebuildTransform();
    if (transform === null) {
      return;
    }
    const pt = localCssCoords(event);
    activePointerId = event.pointerId;
    isDragging = false;
    isBoxZooming = event.shiftKey;
    dragStartCssX = pt.x;
    dragStartCssY = pt.y;
    capturePanGestureSnapshot(transform, pt.x * dpr, pt.y * dpr, panSnapshot);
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
      const dx = pt.x - dragStartCssX;
      const dy = pt.y - dragStartCssY;
      if (!isDragging && dx * dx + dy * dy >= DRAG_THRESHOLD_SQ) {
        isDragging = true;
      }
      if (isDragging) {
        if (isBoxZooming) {
          boxZoomRect = { x0: dragStartCssX, y0: dragStartCssY, x1: pt.x, y1: pt.y };
          requestRender();
          return;
        }
        if (
          computePanDomain(
            panSnapshot,
            pt.x * dpr,
            pt.y * dpr,
            AXIS_MASK_XY,
            undefined,
            domainScratch,
          )
        ) {
          applyDomain(
            {
              xMin: domainScratch.xMin,
              xMax: domainScratch.xMax,
              yMin: domainScratch.yMin,
              yMax: domainScratch.yMax,
            },
            true,
          );
        }
        return;
      }
    }

    const hit = hitTestMatrixCss(payload, transform, pt.x * dpr, pt.y * dpr, hitScratch);
    if (hit) {
      const changed =
        hoveredCell === null ||
        hoveredCell.row !== hitScratch.row ||
        hoveredCell.col !== hitScratch.col;
      if (changed) {
        hoveredCell = { row: hitScratch.row, col: hitScratch.col };
        options.onCellHover?.({
          row: hitScratch.row,
          col: hitScratch.col,
          flatIndex: hitScratch.flatIndex,
          xPhys: hitScratch.xPhys,
          yPhys: hitScratch.yPhys,
          value: hitScratch.value,
        });
        requestRender();
      }
      if (syncBus !== null) {
        syncBus.publishCrosshair(syncSourceId, hitScratch.xPhys, hitScratch.yPhys, true);
      }
    } else if (hoveredCell !== null) {
      hoveredCell = null;
      options.onCellHover?.(null);
      if (syncBus !== null) {
        syncBus.clearCrosshair(syncSourceId);
      }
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
    const wasBoxZooming = isBoxZooming;
    activePointerId = null;
    isDragging = false;
    isBoxZooming = false;
    boxZoomRect = null;

    if (payload === null) {
      return;
    }
    const transform = cachedTransform ?? rebuildTransform();
    if (transform === null) {
      return;
    }
    const pt = localCssCoords(event);

    if (wasDragging && wasBoxZooming) {
      if (
        computeBoxZoomDomain(
          transform,
          dragStartCssX * dpr,
          dragStartCssY * dpr,
          pt.x * dpr,
          pt.y * dpr,
          AXIS_MASK_XY,
          undefined,
          domainScratch,
        )
      ) {
        applyDomain(
          {
            xMin: domainScratch.xMin,
            xMax: domainScratch.xMax,
            yMin: domainScratch.yMin,
            yMax: domainScratch.yMax,
          },
          true,
        );
      } else {
        requestRender();
      }
      return;
    }

    if (!allowClick || wasDragging) {
      return;
    }

    if (hitTestMatrixCss(payload, transform, pt.x * dpr, pt.y * dpr, hitScratch)) {
      selectSliceAt(hitScratch.row, hitScratch.col);
    }
  };

  const onPointerUp = (event: PointerEvent): void => finishPointer(event, true);
  const onPointerCancel = (event: PointerEvent): void => finishPointer(event, false);

  const onPointerLeave = (): void => {
    if (disposed) {
      return;
    }
    if (hoveredCell !== null) {
      hoveredCell = null;
      options.onCellHover?.(null);
      requestRender();
    }
    if (syncBus !== null) {
      syncBus.clearCrosshair(syncSourceId);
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
    const anchorDevX = (Number.isFinite(pt.x) ? pt.x : cssWidth * 0.5) * dpr;
    const anchorDevY = (Number.isFinite(pt.y) ? pt.y : cssHeight * 0.5) * dpr;
    const factor = Math.exp(event.deltaY * 0.002);
    const axisMask: AxisMask = event.shiftKey
      ? AXIS_MASK_X
      : event.altKey
        ? AXIS_MASK_Y
        : AXIS_MASK_XY;

    if (
      computeZoomDomain(
        transform,
        factor,
        factor,
        anchorDevX,
        anchorDevY,
        axisMask,
        undefined,
        domainScratch,
      )
    ) {
      applyDomain(
        {
          xMin: domainScratch.xMin,
          xMax: domainScratch.xMax,
          yMin: domainScratch.yMin,
          yMax: domainScratch.yMax,
        },
        true,
      );
    }
  };

  const onDblClick = (): void => {
    if (disposed) {
      return;
    }
    resetDomain();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (disposed || payload === null || payload.rows <= 0 || payload.cols <= 0) {
      return;
    }
    if (doc.activeElement !== container && !container.contains(doc.activeElement)) {
      return;
    }

    let nextRow = focusedCell !== null ? focusedCell.row : 0;
    let nextCol = focusedCell !== null ? focusedCell.col : 0;
    let moved = false;

    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        nextCol = Math.min(payload.cols - 1, nextCol + 1);
        moved = true;
        break;
      case "ArrowLeft":
        event.preventDefault();
        nextCol = Math.max(0, nextCol - 1);
        moved = true;
        break;
      case "ArrowDown":
        event.preventDefault();
        nextRow = Math.min(payload.rows - 1, nextRow + 1);
        moved = true;
        break;
      case "ArrowUp":
        event.preventDefault();
        nextRow = Math.max(0, nextRow - 1);
        moved = true;
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        selectSliceAt(nextRow, nextCol);
        return;
      case "+":
      case "=": {
        event.preventDefault();
        const t = cachedTransform ?? rebuildTransform();
        if (
          t !== null &&
          computeZoomDomain(
            t,
            KEYBOARD_ZOOM_FACTOR,
            KEYBOARD_ZOOM_FACTOR,
            t.plotLeft + t.plotWidth * 0.5,
            t.plotTop + t.plotHeight * 0.5,
            AXIS_MASK_XY,
            undefined,
            domainScratch,
          )
        ) {
          applyDomain(
            {
              xMin: domainScratch.xMin,
              xMax: domainScratch.xMax,
              yMin: domainScratch.yMin,
              yMax: domainScratch.yMax,
            },
            true,
          );
        }
        return;
      }
      case "-":
      case "_": {
        event.preventDefault();
        const t = cachedTransform ?? rebuildTransform();
        if (
          t !== null &&
          computeZoomDomain(
            t,
            1 / KEYBOARD_ZOOM_FACTOR,
            1 / KEYBOARD_ZOOM_FACTOR,
            t.plotLeft + t.plotWidth * 0.5,
            t.plotTop + t.plotHeight * 0.5,
            AXIS_MASK_XY,
            undefined,
            domainScratch,
          )
        ) {
          applyDomain(
            {
              xMin: domainScratch.xMin,
              xMax: domainScratch.xMax,
              yMin: domainScratch.yMin,
              yMax: domainScratch.yMax,
            },
            true,
          );
        }
        return;
      }
      case "0":
        event.preventDefault();
        resetDomain();
        return;
      default:
        return;
    }

    if (moved) {
      focusedCell = { row: nextRow, col: nextCol };
      hoveredCell = focusedCell;
      const cellEv = buildCellEvent(payload, nextRow, nextCol);
      options.onCellHover?.(cellEv);
      announce(formatLiveCellAnnouncement(payload, cellEv));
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
      if (disposed || entries.length === 0) return;
      const rect = entries[entries.length - 1]!.contentRect;
      if (rect.width > 0 && rect.height > 0) {
        resize(rect.width, rect.height, getDprFn());
      }
    };
    if (options.createResizeObserver !== undefined) {
      resizeObserver = options.createResizeObserver(handleResizeEntries);
      resizeObserver.observe(container);
    } else if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver((entries) => handleResizeEntries(entries));
      ro.observe(container);
      resizeObserver = ro;
    }
  }

  function resetDomain(): void {
    if (disposed || payload === null) {
      return;
    }
    applyDomain(computeFullMatrixDomain(payload, yScaleKind), true);
  }

  function resize(nextCssWidth: number, nextCssHeight: number, nextDpr?: number): void {
    if (disposed) {
      return;
    }
    cssWidth = Math.max(0, nextCssWidth);
    cssHeight = Math.max(0, nextCssHeight);
    if (nextDpr !== undefined && nextDpr > 0 && Number.isFinite(nextDpr)) {
      dpr = nextDpr;
    }
    activeRenderer?.resize(cssWidth, cssHeight, dpr);
    rebuildTransform();
    requestRender();
  }

  // Initial mount
  mountEngine(resolveDesiredEngine(null), "init", true);
  if (payload !== null) {
    rebuildTransform();
    requestRender();
  }

  const controller: HeatmapController = {
    get activeKind(): HeatmapActiveEngineKind {
      return activeKind;
    },
    get mode(): HeatmapEngineMode {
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
    get activeTexturePrecision(): HeatmapActiveTexturePrecision | null {
      if (activeRenderer instanceof WebGL2HeatmapRenderer) {
        return activeRenderer.activeTexturePrecision;
      }
      return null;
    },
    get canvases(): readonly HTMLCanvasElement[] {
      return activeCanvases;
    },
    get interpolation(): HeatmapInterpolationMode {
      return interpolation;
    },
    get sliceAxis(): HeatmapSliceAxis {
      return sliceAxis;
    },
    setPayload(nextPayload: MatrixDataPayload): void {
      if (disposed) return;
      const isNewPayload = nextPayload !== payload;
      payload = nextPayload;
      if (isNewPayload) {
        domain = computeFullMatrixDomain(nextPayload, yScaleKind);
        hoveredCell = null;
        focusedCell = null;
        selectedSlice = null;
      }
      const desired = resolveDesiredEngine(activeKind);
      if (desired !== activeKind) {
        mountEngine(desired, "hysteresis", false);
      }
      rebuildTransform();
      requestRender();
    },
    setColorScale(nextColorScale: HeatmapColorScaleConfig): void {
      if (disposed) return;
      colorScale = nextColorScale;
      requestRender();
    },
    setInterpolation(nextMode: HeatmapInterpolationMode): void {
      if (disposed || interpolation === nextMode) return;
      interpolation = nextMode;
      requestRender();
    },
    setTexturePrecision(nextPrecision: HeatmapTexturePrecision): void {
      if (disposed) return;
      texturePrecision = nextPrecision;
      if (activeRenderer instanceof WebGL2HeatmapRenderer) {
        activeRenderer.setTexturePrecision(nextPrecision);
      }
      requestRender();
    },
    setSliceAxis(nextAxis: HeatmapSliceAxis): void {
      if (disposed || sliceAxis === nextAxis) return;
      sliceAxis = nextAxis;
      if (selectedSlice !== null) {
        selectedSlice = { ...selectedSlice, sliceAxis: nextAxis };
      }
      requestRender();
    },
    setStyle(nextStyle: Partial<HeatmapStyle>): void {
      if (disposed) return;
      styleOverride = styleOverride !== undefined ? { ...styleOverride, ...nextStyle } : nextStyle;
      mergedStyle = mergeHeatmapStyle(DEFAULT_HEATMAP_STYLE, styleOverride);
      activeRenderer?.setStyle(mergedStyle);
      rebuildTransform();
      requestRender();
    },
    setMode(nextMode: HeatmapEngineMode): void {
      if (disposed || mode === nextMode) return;
      mode = nextMode;
      const desired = resolveDesiredEngine(activeKind);
      if (desired !== activeKind) {
        mountEngine(desired, "mode", false);
      }
      requestRender();
    },
    setDomain(nextDomain: HeatmapDomain): void {
      if (disposed) return;
      applyDomain(nextDomain, true);
    },
    resetDomain,
    getDomain(): HeatmapDomain {
      return domain;
    },
    getTransform(): ViewportTransform | null {
      return cachedTransform ?? rebuildTransform();
    },
    resize,
    requestRender,
    renderNow,
    retryWebGL2(): boolean {
      if (disposed) return false;
      webgl2Fallback = false;
      const desired = mode === "canvas2d" ? "canvas2d" : "webgl2";
      const ok = mountEngine(desired, "retry", false);
      if (ok && activeKind === "webgl2") {
        requestRender();
        return true;
      }
      return false;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      cancelPendingRaf();
      if (resizeObserver !== null) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      if (unsubscribeSync !== null) {
        unsubscribeSync();
        unsubscribeSync = null;
      }
      if (syncBus !== null) {
        syncBus.clearCrosshair(syncSourceId);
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
      container.removeAttribute("data-trace-kit-heatmap-host");
      container.removeAttribute("data-trace-kit-heatmap-engine");
    },
  };

  return controller;
}
