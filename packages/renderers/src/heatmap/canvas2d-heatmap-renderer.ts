/**
 * `Canvas2DHeatmapRenderer` plus shared 2D underlay/overlay and color-scale resolution helpers
 * reused by `WebGL2HeatmapRenderer` so both engines achieve exact visual and numerical parity.
 */

import {
  COLOR_SCALE_LUT_BYTES,
  COLOR_SCALE_LUT_ENTRIES,
  COLOR_SCALE_NORM_LINEAR,
  COLOR_SCALE_NORM_LOG,
  COLOR_SCALE_NORM_SYMMETRIC,
  COLOR_SCALE_OVERFLOW_CLAMP,
  COLOR_SCALE_STATUS_OVERFLOW,
  COLOR_SCALE_STATUS_UNDERFLOW,
  COLOR_SCALE_STATUS_VALID,
  DEFAULT_EXCLUDED_RGBA,
  DEFAULT_NAN_RGBA,
  DEFAULT_OVERFLOW_RGBA,
  DEFAULT_UNDERFLOW_RGBA,
  MATRIX_AXIS_UNIFORM,
  Y_SCALE_KIND_LOG,
  createColorScaleLut,
  createColorScaleSampleResult,
  fillColorScaleLut,
  getMatrixXAt,
  getMatrixYAt,
  normalizeColorScaleValue,
  prepareColorScaleDomain,
  projectAbsoluteX,
  projectY,
  selectLogTicks,
  selectTicks,
  type ColorScalePreparedDomain,
  type MatrixDataPayload,
  type RgbaTuple,
  type ViewportTransform,
} from "@nmdevs/trace-kit-core";
import type { ColorScaleGlSentinels } from "../color-scale-gl/index.js";
import type { Canvas2DSurface } from "../surface.js";
import {
  DEFAULT_HEATMAP_STYLE,
  type Canvas2DHeatmapRendererOptions,
  type HeatmapActiveEngineKind,
  type HeatmapColorBarOptions,
  type HeatmapColorScaleConfig,
  type HeatmapRenderState,
  type HeatmapRenderer,
  type HeatmapStyle,
} from "./types.js";

export interface Heatmap2DContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  imageSmoothingEnabled: boolean;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  clip(): void;
  stroke(): void;
  setLineDash(segments: number[]): void;
  fillText(text: string, x: number, y: number): void;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  drawImage(
    image: CanvasImageSource,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
  createImageData?(sw: number, sh: number): ImageData;
  putImageData?(imagedata: ImageData, dx: number, dy: number): void;
}

const SOLID_DASH: number[] = [];
const GUIDE_DASH: number[] = [4, 3];
const SYNC_DASH: number[] = [5, 4];

function isOffscreenSurface(surface: Canvas2DSurface): surface is OffscreenCanvas {
  return typeof OffscreenCanvas !== "undefined" && surface instanceof OffscreenCanvas;
}

export function acquireHeatmap2DContext(
  surface: Canvas2DSurface,
  alpha: boolean,
): Heatmap2DContext {
  const ctx = isOffscreenSurface(surface)
    ? surface.getContext("2d", { alpha })
    : surface.getContext("2d", { alpha });
  if (ctx === null) {
    throw new TypeError("acquireHeatmap2DContext: getContext('2d') returned null.");
  }
  return ctx;
}

export function mergeHeatmapStyle(
  base: HeatmapStyle,
  override?: Partial<HeatmapStyle>,
): HeatmapStyle {
  if (override === undefined) {
    return base;
  }
  const mergedColorBar: Required<HeatmapColorBarOptions> =
    override.colorBar !== undefined
      ? {
          visible: override.colorBar.visible ?? base.colorBar.visible,
          widthCss: override.colorBar.widthCss ?? base.colorBar.widthCss,
          tickCount: override.colorBar.tickCount ?? base.colorBar.tickCount,
          title: override.colorBar.title ?? base.colorBar.title,
        }
      : base.colorBar;

  return {
    background: override.background ?? base.background,
    plotBackground: override.plotBackground ?? base.plotBackground,
    axisStroke: override.axisStroke ?? base.axisStroke,
    tickLabelColor: override.tickLabelColor ?? base.tickLabelColor,
    axisTitleColor: override.axisTitleColor ?? base.axisTitleColor,
    fontFamily: override.fontFamily ?? base.fontFamily,
    crosshairStroke: override.crosshairStroke ?? base.crosshairStroke,
    sliceGuideStroke: override.sliceGuideStroke ?? base.sliceGuideStroke,
    focusStroke: override.focusStroke ?? base.focusStroke,
    syncCursorStroke: override.syncCursorStroke ?? base.syncCursorStroke,
    boxZoomFill: override.boxZoomFill ?? base.boxZoomFill,
    boxZoomStroke: override.boxZoomStroke ?? base.boxZoomStroke,
    insetLeft: override.insetLeft ?? base.insetLeft,
    insetRight: override.insetRight ?? base.insetRight,
    insetTop: override.insetTop ?? base.insetTop,
    insetBottom: override.insetBottom ?? base.insetBottom,
    colorBar: mergedColorBar,
  };
}

function formatAxisTick(value: number): string {
  if (!Number.isFinite(value)) return "";
  const abs = Math.abs(value);
  if (abs === 0) return "0";
  if (abs >= 1e5 || abs < 1e-3) return value.toExponential(2);
  if (abs >= 100) return value.toFixed(1).replace(/\.0$/, "");
  if (abs >= 1) return value.toFixed(2).replace(/\.?0+$/, "");
  return value.toFixed(3).replace(/\.?0+$/, "");
}

export interface ResolvedHeatmapColorScale {
  readonly domain: ColorScalePreparedDomain;
  readonly sentinels: ColorScaleGlSentinels;
  readonly lutChanged: boolean;
  readonly bakeSignature: string;
}

function resolveHeatmapPreparedDomain(
  config: HeatmapColorScaleConfig,
  payload: MatrixDataPayload,
  normMode: ColorScalePreparedDomain["normMode"],
  overflowMode: ColorScalePreparedDomain["overflowMode"],
): ColorScalePreparedDomain {
  if (config.domain !== undefined) {
    return config.domain;
  }
  if (normMode === COLOR_SCALE_NORM_SYMMETRIC) {
    const center = config.center ?? 0;
    if (config.halfSpan !== undefined) {
      return prepareColorScaleDomain({
        mode: COLOR_SCALE_NORM_SYMMETRIC,
        center,
        halfSpan: config.halfSpan,
        overflow: overflowMode,
      });
    }
    const rawMin = config.domainMin ?? (Number.isFinite(payload.zMin) ? payload.zMin : -1);
    const rawMax = config.domainMax ?? (Number.isFinite(payload.zMax) ? payload.zMax : 1);
    const min = rawMin <= rawMax ? rawMin : rawMax;
    const max = rawMax >= rawMin ? rawMax : rawMin;
    return prepareColorScaleDomain({
      mode: COLOR_SCALE_NORM_SYMMETRIC,
      center,
      min,
      max,
      overflow: overflowMode,
    });
  }
  if (normMode === COLOR_SCALE_NORM_LOG) {
    const rawMin =
      config.domainMin ?? (Number.isFinite(payload.zMin) && payload.zMin > 0 ? payload.zMin : 1e-6);
    const min = rawMin > 0 && Number.isFinite(rawMin) ? rawMin : 1e-6;
    const rawMax =
      config.domainMax ??
      (Number.isFinite(payload.zMax) && payload.zMax >= min ? payload.zMax : Math.max(min * 10, 1));
    const max = rawMax >= min && Number.isFinite(rawMax) ? rawMax : min;
    return prepareColorScaleDomain({
      mode: COLOR_SCALE_NORM_LOG,
      min,
      max,
      overflow: overflowMode,
    });
  }
  const rawMin = config.domainMin ?? (Number.isFinite(payload.zMin) ? payload.zMin : 0);
  const rawMax = config.domainMax ?? (Number.isFinite(payload.zMax) ? payload.zMax : 1);
  const min = Number.isFinite(rawMin) ? rawMin : 0;
  const max = Number.isFinite(rawMax) && rawMax >= min ? rawMax : min;
  return prepareColorScaleDomain({
    mode: COLOR_SCALE_NORM_LINEAR,
    min,
    max,
    overflow: overflowMode,
  });
}

export class HeatmapColorScaleResolver {
  readonly lut: Uint8Array = createColorScaleLut();
  private readonly staging: Uint8Array = createColorScaleLut();
  private hasInitializedLut = false;
  private lastConfigRef: HeatmapColorScaleConfig | null = null;
  private lutVersion = 0;

  resolve(
    config: HeatmapColorScaleConfig,
    payload: MatrixDataPayload,
  ): ResolvedHeatmapColorScale {
    const normMode = config.normMode ?? COLOR_SCALE_NORM_LINEAR;
    const overflowMode = config.overflowMode ?? COLOR_SCALE_OVERFLOW_CLAMP;
    const domain = resolveHeatmapPreparedDomain(config, payload, normMode, overflowMode);

    const sentinels: ColorScaleGlSentinels = {
      nanRgba: config.nanRgba ?? DEFAULT_NAN_RGBA,
      excludedRgba: DEFAULT_EXCLUDED_RGBA,
      underflowRgba: config.underflowRgba ?? DEFAULT_UNDERFLOW_RGBA,
      overflowRgba: config.overflowRgba ?? DEFAULT_OVERFLOW_RGBA,
    };

    let lutChanged = false;
    const needsLutEval =
      !this.hasInitializedLut || config !== this.lastConfigRef || config.lut !== undefined;

    if (needsLutEval) {
      if (config.lut !== undefined) {
        if (config.lut.byteLength !== COLOR_SCALE_LUT_BYTES) {
          throw new RangeError(
            `HeatmapColorScaleConfig.lut must have byteLength ${COLOR_SCALE_LUT_BYTES}, received ${config.lut.byteLength}`,
          );
        }
        this.staging.set(config.lut);
      } else {
        fillColorScaleLut(
          {
            preset: config.preset ?? "viridis",
            stops: config.stops,
            reverse: config.reverse,
          },
          this.staging,
        );
      }

      if (!this.hasInitializedLut) {
        this.lut.set(this.staging);
        this.hasInitializedLut = true;
        lutChanged = true;
        this.lutVersion += 1;
      } else {
        for (let i = 0; i < COLOR_SCALE_LUT_BYTES; i += 1) {
          if (this.lut[i] !== this.staging[i]) {
            lutChanged = true;
            break;
          }
        }
        if (lutChanged) {
          this.lut.set(this.staging);
          this.lutVersion += 1;
        }
      }
      this.lastConfigRef = config;
    }

    const nan = sentinels.nanRgba;
    const uf = sentinels.underflowRgba;
    const of = sentinels.overflowRgba;
    const bakeSignature =
      `${this.lutVersion}|${domain.normMode}|${domain.overflowMode}|` +
      `${domain.domainMin}|${domain.domainMax}|${domain.center}|${domain.halfSpan}|` +
      `${nan[0]},${nan[1]},${nan[2]},${nan[3]}|${uf[0]},${uf[1]},${uf[2]},${uf[3]}|${of[0]},${of[1]},${of[2]},${of[3]}`;

    return {
      domain,
      sentinels,
      lutChanged,
      bakeSignature,
    };
  }
}

function drawColorBar(
  ctx: Heatmap2DContext,
  transform: ViewportTransform,
  style: HeatmapStyle,
  lut: Uint8Array,
  domain: ColorScalePreparedDomain,
  barOptions: Required<HeatmapColorBarOptions>,
): void {
  if (!barOptions.visible) {
    return;
  }
  const dpr = transform.dpr;
  const plotRightCss = (transform.plotLeft + transform.plotWidth) / dpr;
  const plotTopCss = transform.plotTop / dpr;
  const plotHeightCss = transform.plotHeight / dpr;
  const cssWidth = transform.deviceWidth / dpr;
  const barX = plotRightCss + 10;
  const barW = barOptions.widthCss;
  if (barX + barW + 4 > cssWidth || plotHeightCss < 24) {
    return;
  }

  const steps = Math.max(16, Math.min(COLOR_SCALE_LUT_ENTRIES, Math.round(plotHeightCss)));
  const segH = plotHeightCss / steps;
  for (let i = 0; i < steps; i += 1) {
    const t = 1 - i / Math.max(1, steps - 1);
    const idx = Math.min(255, Math.max(0, Math.round(t * 255))) * 4;
    ctx.fillStyle = `rgb(${lut[idx]!},${lut[idx + 1]!},${lut[idx + 2]!})`;
    ctx.fillRect(barX, plotTopCss + i * segH, barW, Math.ceil(segH) + 0.5);
  }

  ctx.strokeStyle = style.axisStroke;
  ctx.lineWidth = 1;
  ctx.strokeRect(barX, plotTopCss, barW, plotHeightCss);

  const tickCount = Math.max(2, barOptions.tickCount);
  ctx.fillStyle = style.tickLabelColor;
  ctx.font = `10px ${style.fontFamily}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (let i = 0; i < tickCount; i += 1) {
    const frac = i / (tickCount - 1);
    const py = plotTopCss + (1 - frac) * plotHeightCss;
    let val: number;
    if (domain.normMode === COLOR_SCALE_NORM_LOG && domain.domainMin > 0 && domain.domainMax > 0) {
      const logMin = Math.log10(domain.domainMin);
      const logMax = Math.log10(domain.domainMax);
      val = 10 ** (logMin + frac * (logMax - logMin));
    } else if (domain.normMode === COLOR_SCALE_NORM_SYMMETRIC) {
      val = domain.center - domain.halfSpan + frac * (2 * domain.halfSpan);
    } else {
      val = domain.domainMin + frac * (domain.domainMax - domain.domainMin);
    }
    ctx.fillText(formatAxisTick(val), barX + barW + 4, py);
  }

  if (barOptions.title.length > 0) {
    ctx.fillStyle = style.axisTitleColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(barOptions.title, barX + barW * 0.5, plotTopCss - 4);
  }
}

export function drawHeatmapUnderlay(
  ctx: Heatmap2DContext,
  state: HeatmapRenderState,
  style: HeatmapStyle,
  lut: Uint8Array,
  domain: ColorScalePreparedDomain,
  tickScratch: Float64Array,
): void {
  const { transform, payload } = state;
  const dpr = transform.dpr;
  const cssW = transform.deviceWidth / dpr;
  const cssH = transform.deviceHeight / dpr;
  const plotLeftCss = transform.plotLeft / dpr;
  const plotTopCss = transform.plotTop / dpr;
  const plotWCss = transform.plotWidth / dpr;
  const plotHCss = transform.plotHeight / dpr;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = style.background;
  ctx.fillRect(0, 0, cssW, cssH);

  ctx.fillStyle = style.plotBackground;
  ctx.fillRect(plotLeftCss, plotTopCss, plotWCss, plotHCss);

  // Plot border & axes
  ctx.strokeStyle = style.axisStroke;
  ctx.lineWidth = 1;
  ctx.setLineDash(SOLID_DASH);
  ctx.strokeRect(plotLeftCss, plotTopCss, plotWCss, plotHCss);

  // X ticks
  const xTickCount = selectTicks(transform.xDomainMin, transform.xDomainMax, 6, tickScratch, 0);
  ctx.fillStyle = style.tickLabelColor;
  ctx.font = `11px ${style.fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const axisBottomY = plotTopCss + plotHCss;
  for (let i = 0; i < xTickCount; i += 1) {
    const tv = tickScratch[i]!;
    const px = projectAbsoluteX(transform, tv) / dpr;
    if (px < plotLeftCss - 1 || px > plotLeftCss + plotWCss + 1) continue;
    ctx.beginPath();
    ctx.moveTo(px, axisBottomY);
    ctx.lineTo(px, axisBottomY + 4);
    ctx.stroke();
    ctx.fillText(formatAxisTick(tv), px, axisBottomY + 6);
  }

  // Y ticks
  const yTickCount =
    transform.yScaleKind === Y_SCALE_KIND_LOG
      ? selectLogTicks(transform.yDomainMin, transform.yDomainMax, 6, tickScratch, 0)
      : selectTicks(transform.yDomainMin, transform.yDomainMax, 6, tickScratch, 0);
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let i = 0; i < yTickCount; i += 1) {
    const tv = tickScratch[i]!;
    const py = projectY(transform, tv) / dpr;
    if (py < plotTopCss - 1 || py > plotTopCss + plotHCss + 1) continue;
    ctx.beginPath();
    ctx.moveTo(plotLeftCss - 4, py);
    ctx.lineTo(plotLeftCss, py);
    ctx.stroke();
    ctx.fillText(formatAxisTick(tv), plotLeftCss - 6, py);
  }

  // Axis titles
  const xTitle = state.xTitle ?? (payload.xUnit.length > 0 ? payload.xUnit : "");
  if (xTitle.length > 0) {
    ctx.fillStyle = style.axisTitleColor;
    ctx.font = `11px ${style.fontFamily}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(xTitle, plotLeftCss + plotWCss * 0.5, cssH - 4);
  }

  const yTitle = state.yTitle ?? (payload.yUnit.length > 0 ? payload.yUnit : "");
  if (yTitle.length > 0) {
    ctx.save();
    ctx.translate(12, plotTopCss + plotHCss * 0.5);
    ctx.rotate(-Math.PI * 0.5);
    ctx.fillStyle = style.axisTitleColor;
    ctx.font = `11px ${style.fontFamily}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(yTitle, 0, 0);
    ctx.restore();
  }

  // Color bar
  const barOpts: Required<HeatmapColorBarOptions> = {
    visible: state.colorBar?.visible ?? style.colorBar.visible,
    widthCss: state.colorBar?.widthCss ?? style.colorBar.widthCss,
    tickCount: state.colorBar?.tickCount ?? style.colorBar.tickCount,
    title:
      state.colorBar?.title ??
      (style.colorBar.title.length > 0 ? style.colorBar.title : payload.zUnit),
  };
  drawColorBar(ctx, transform, style, lut, domain, barOpts);
}

export function drawHeatmapOverlay(
  ctx: Heatmap2DContext,
  state: HeatmapRenderState,
  style: HeatmapStyle,
  clearFirst: boolean,
): void {
  const { transform, payload } = state;
  const dpr = transform.dpr;
  const cssW = transform.deviceWidth / dpr;
  const cssH = transform.deviceHeight / dpr;
  const plotLeftCss = transform.plotLeft / dpr;
  const plotTopCss = transform.plotTop / dpr;
  const plotWCss = transform.plotWidth / dpr;
  const plotHCss = transform.plotHeight / dpr;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (clearFirst) {
    ctx.clearRect(0, 0, cssW, cssH);
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(plotLeftCss, plotTopCss, plotWCss, plotHCss);
  ctx.clip();

  // Remote CrosshairSyncBus vertical cursor
  if (state.syncCursorX !== undefined && state.syncCursorX !== null && Number.isFinite(state.syncCursorX)) {
    const sx = projectAbsoluteX(transform, state.syncCursorX) / dpr;
    if (sx >= plotLeftCss && sx <= plotLeftCss + plotWCss) {
      ctx.strokeStyle = style.syncCursorStroke;
      ctx.lineWidth = 1.5;
      ctx.setLineDash(SYNC_DASH);
      ctx.beginPath();
      ctx.moveTo(sx, plotTopCss);
      ctx.lineTo(sx, plotTopCss + plotHCss);
      ctx.stroke();
    }
  }

  // Selected slice guide lines
  if (state.selectedSlice !== undefined && state.selectedSlice !== null && payload.rows > 0 && payload.cols > 0) {
    const { row, col, sliceAxis } = state.selectedSlice;
    ctx.strokeStyle = style.sliceGuideStroke;
    ctx.lineWidth = 1.5;
    ctx.setLineDash(GUIDE_DASH);
    if (sliceAxis === "row" || sliceAxis === "both") {
      const yPhys = getMatrixYAt(payload, row);
      if (Number.isFinite(yPhys)) {
        const py = projectY(transform, yPhys) / dpr;
        ctx.beginPath();
        ctx.moveTo(plotLeftCss, py);
        ctx.lineTo(plotLeftCss + plotWCss, py);
        ctx.stroke();
      }
    }
    if (sliceAxis === "col" || sliceAxis === "both") {
      const xPhys = getMatrixXAt(payload, col);
      if (Number.isFinite(xPhys)) {
        const px = projectAbsoluteX(transform, xPhys) / dpr;
        ctx.beginPath();
        ctx.moveTo(px, plotTopCss);
        ctx.lineTo(px, plotTopCss + plotHCss);
        ctx.stroke();
      }
    }
  }

  // Hover crosshair
  if (state.hoveredCell !== undefined && state.hoveredCell !== null && payload.rows > 0 && payload.cols > 0) {
    const hx = getMatrixXAt(payload, state.hoveredCell.col);
    const hy = getMatrixYAt(payload, state.hoveredCell.row);
    if (Number.isFinite(hx) && Number.isFinite(hy)) {
      const px = projectAbsoluteX(transform, hx) / dpr;
      const py = projectY(transform, hy) / dpr;
      ctx.strokeStyle = style.crosshairStroke;
      ctx.lineWidth = 1;
      ctx.setLineDash(SOLID_DASH);
      ctx.beginPath();
      ctx.moveTo(px, plotTopCss);
      ctx.lineTo(px, plotTopCss + plotHCss);
      ctx.moveTo(plotLeftCss, py);
      ctx.lineTo(plotLeftCss + plotWCss, py);
      ctx.stroke();
    }
  }

  // Keyboard focused cell ring
  if (state.focusedCell !== undefined && state.focusedCell !== null && payload.rows > 0 && payload.cols > 0) {
    const fx = getMatrixXAt(payload, state.focusedCell.col);
    const fy = getMatrixYAt(payload, state.focusedCell.row);
    if (Number.isFinite(fx) && Number.isFinite(fy)) {
      const px = projectAbsoluteX(transform, fx) / dpr;
      const py = projectY(transform, fy) / dpr;
      ctx.strokeStyle = style.focusStroke;
      ctx.lineWidth = 2;
      ctx.setLineDash(SOLID_DASH);
      ctx.strokeRect(px - 4, py - 4, 8, 8);
    }
  }

  // Shift-drag box-zoom rectangle
  if (state.boxZoomRect !== undefined && state.boxZoomRect !== null) {
    const { x0, y0, x1, y1 } = state.boxZoomRect;
    const rx = Math.min(x0, x1);
    const ry = Math.min(y0, y1);
    const rw = Math.abs(x1 - x0);
    const rh = Math.abs(y1 - y0);
    ctx.fillStyle = style.boxZoomFill;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeStyle = style.boxZoomStroke;
    ctx.lineWidth = 1;
    ctx.setLineDash(SOLID_DASH);
    ctx.strokeRect(rx, ry, rw, rh);
  }

  ctx.restore();
}

function createOffscreenBuffer(
  surface: Canvas2DSurface,
  width: number,
  height: number,
): { canvas: CanvasImageSource & { width: number; height: number }; ctx: Heatmap2DContext } | null {
  if (typeof OffscreenCanvas !== "undefined") {
    const oc = new OffscreenCanvas(width, height);
    const ctx = oc.getContext("2d");
    if (ctx !== null) {
      return { canvas: oc, ctx };
    }
  }
  if (!isOffscreenSurface(surface) && surface.ownerDocument !== null) {
    const el = surface.ownerDocument.createElement("canvas");
    el.width = width;
    el.height = height;
    const ctx = el.getContext("2d");
    if (ctx !== null) {
      return { canvas: el, ctx };
    }
  }
  return null;
}

function resolveCellRgba(
  physVal: number,
  domain: ColorScalePreparedDomain,
  lut: Uint8Array,
  sentinels: ColorScaleGlSentinels,
  sampleOut: ReturnType<typeof createColorScaleSampleResult>,
): RgbaTuple {
  normalizeColorScaleValue(physVal, domain, sampleOut);
  const st = sampleOut.status;
  if (st === COLOR_SCALE_STATUS_VALID) {
    const idx = sampleOut.lutIndex * 4;
    return [lut[idx]!, lut[idx + 1]!, lut[idx + 2]!, lut[idx + 3]!];
  }
  if (st === COLOR_SCALE_STATUS_UNDERFLOW) {
    return sentinels.underflowRgba;
  }
  if (st === COLOR_SCALE_STATUS_OVERFLOW) {
    return sentinels.overflowRgba;
  }
  return sentinels.nanRgba;
}

export class Canvas2DHeatmapRenderer implements HeatmapRenderer {
  readonly kind: HeatmapActiveEngineKind = "canvas2d";
  private readonly surface: Canvas2DSurface;
  private readonly ctx: Heatmap2DContext;
  private style: HeatmapStyle;

  private cssWidth = 0;
  private cssHeight = 0;
  private deviceWidth = 0;
  private deviceHeight = 0;
  private dpr = 1;
  private disposed = false;

  private readonly colorScaleResolver = new HeatmapColorScaleResolver();
  private readonly sampleOut = createColorScaleSampleResult();
  private readonly tickScratch = new Float64Array(32);

  private offscreenCanvas: (CanvasImageSource & { width: number; height: number }) | null = null;
  private offscreenCtx: Heatmap2DContext | null = null;
  private bakedImageData: ImageData | null = null;
  private bakedPayload: MatrixDataPayload | null = null;
  private bakedRevision = -1;
  private bakedSignature = "";
  private bakedCols = 0;
  private bakedRows = 0;

  constructor(options: Canvas2DHeatmapRendererOptions) {
    this.surface = options.surface;
    this.ctx = acquireHeatmap2DContext(options.surface, false);
    this.style = mergeHeatmapStyle(DEFAULT_HEATMAP_STYLE, options.style);
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    if (this.disposed) {
      return;
    }
    this.cssWidth = Math.max(0, cssWidth);
    this.cssHeight = Math.max(0, cssHeight);
    this.dpr = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
    this.deviceWidth = Math.max(1, Math.round(this.cssWidth * this.dpr));
    this.deviceHeight = Math.max(1, Math.round(this.cssHeight * this.dpr));
    if (this.surface.width !== this.deviceWidth) this.surface.width = this.deviceWidth;
    if (this.surface.height !== this.deviceHeight) this.surface.height = this.deviceHeight;
  }

  setStyle(style: Partial<HeatmapStyle>): void {
    if (this.disposed) {
      return;
    }
    this.style = mergeHeatmapStyle(this.style, style);
  }

  clear(): void {
    if (this.disposed) {
      return;
    }
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.fillStyle = this.style.background;
    this.ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);
  }

  private ensureBaked(
    payload: MatrixDataPayload,
    domain: ColorScalePreparedDomain,
    sentinels: ColorScaleGlSentinels,
    bakeSignature: string,
  ): boolean {
    const rows = payload.rows;
    const cols = payload.cols;
    if (rows <= 0 || cols <= 0) {
      return false;
    }

    if (
      this.bakedPayload === payload &&
      this.bakedRevision === payload.revision &&
      this.bakedSignature === bakeSignature &&
      this.bakedCols === cols &&
      this.bakedRows === rows &&
      this.offscreenCanvas !== null
    ) {
      return true;
    }

    if (this.offscreenCanvas === null || this.offscreenCtx === null) {
      const created = createOffscreenBuffer(this.surface, cols, rows);
      if (created === null) {
        return false;
      }
      this.offscreenCanvas = created.canvas;
      this.offscreenCtx = created.ctx;
    }

    if (this.offscreenCanvas.width !== cols) this.offscreenCanvas.width = cols;
    if (this.offscreenCanvas.height !== rows) this.offscreenCanvas.height = rows;

    const octx = this.offscreenCtx;
    if (typeof octx.createImageData !== "function" || typeof octx.putImageData !== "function") {
      return false;
    }

    if (
      this.bakedImageData === null ||
      this.bakedImageData.width !== cols ||
      this.bakedImageData.height !== rows
    ) {
      this.bakedImageData = octx.createImageData(cols, rows);
    }

    const data = this.bakedImageData.data;
    const lut = this.colorScaleResolver.lut;
    const vals = payload.values;
    const stride = payload.rowStride;
    const offset = payload.offset;
    const valueOrigin = payload.valueOrigin;
    const flipX = payload.xAxisKind === MATRIX_AXIS_UNIFORM && payload.xStep < 0;
    const flipY = payload.yAxisKind === MATRIX_AXIS_UNIFORM ? payload.yStep > 0 : true;

    for (let r = 0; r < rows; r += 1) {
      const dstRow = flipY ? rows - 1 - r : r;
      const srcBase = offset + r * stride;
      for (let c = 0; c < cols; c += 1) {
        const dstCol = flipX ? cols - 1 - c : c;
        const phys = valueOrigin + vals[srcBase + c]!;
        const rgba = resolveCellRgba(phys, domain, lut, sentinels, this.sampleOut);
        const pxIdx = (dstRow * cols + dstCol) * 4;
        data[pxIdx] = rgba[0];
        data[pxIdx + 1] = rgba[1];
        data[pxIdx + 2] = rgba[2];
        data[pxIdx + 3] = rgba[3];
      }
    }

    octx.putImageData(this.bakedImageData, 0, 0);
    this.bakedPayload = payload;
    this.bakedRevision = payload.revision;
    this.bakedSignature = bakeSignature;
    this.bakedCols = cols;
    this.bakedRows = rows;
    return true;
  }

  private blitMatrix(
    payload: MatrixDataPayload,
    transform: ViewportTransform,
    interpolation: "nearest" | "bilinear",
  ): void {
    const oc = this.offscreenCanvas;
    if (oc === null || payload.rows <= 0 || payload.cols <= 0) {
      return;
    }

    const dpr = transform.dpr;
    const plotLeftCss = transform.plotLeft / dpr;
    const plotTopCss = transform.plotTop / dpr;
    const plotWCss = transform.plotWidth / dpr;
    const plotHCss = transform.plotHeight / dpr;

    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(plotLeftCss, plotTopCss, plotWCss, plotHCss);
    ctx.clip();
    ctx.imageSmoothingEnabled = interpolation === "bilinear";

    const isUniformLinear =
      payload.xAxisKind === MATRIX_AXIS_UNIFORM &&
      payload.yAxisKind === MATRIX_AXIS_UNIFORM &&
      transform.yScaleKind !== Y_SCALE_KIND_LOG;

    if (isUniformLinear) {
      const x0 = getMatrixXAt(payload, 0) - 0.5 * payload.xStep;
      const x1 = getMatrixXAt(payload, payload.cols - 1) + 0.5 * payload.xStep;
      const xLo = Math.min(x0, x1);
      const xHi = Math.max(x0, x1);

      const y0 = getMatrixYAt(payload, 0) - 0.5 * payload.yStep;
      const y1 = getMatrixYAt(payload, payload.rows - 1) + 0.5 * payload.yStep;
      const yLo = Math.min(y0, y1);
      const yHi = Math.max(y0, y1);

      const visXLo = Math.max(xLo, transform.xDomainMin);
      const visXHi = Math.min(xHi, transform.xDomainMax);
      const visYLo = Math.max(yLo, transform.yDomainMin);
      const visYHi = Math.min(yHi, transform.yDomainMax);

      if (visXHi > visXLo && visYHi > visYLo && xHi > xLo && yHi > yLo) {
        const sx = ((visXLo - xLo) / (xHi - xLo)) * payload.cols;
        const sw = ((visXHi - visXLo) / (xHi - xLo)) * payload.cols;
        // Offscreen image y=0 is yHi (top), y=rows is yLo (bottom)
        const sy = ((yHi - visYHi) / (yHi - yLo)) * payload.rows;
        const sh = ((visYHi - visYLo) / (yHi - yLo)) * payload.rows;

        const dx = projectAbsoluteX(transform, visXLo) / dpr;
        const dxEnd = projectAbsoluteX(transform, visXHi) / dpr;
        const dy = projectY(transform, visYHi) / dpr;
        const dyEnd = projectY(transform, visYLo) / dpr;

        if (sw > 0 && sh > 0 && dxEnd > dx && dyEnd > dy) {
          ctx.drawImage(oc, sx, sy, sw, sh, dx, dy, dxEnd - dx, dyEnd - dy);
        }
      }
    } else {
      // Non-uniform monotonic axes or logarithmic Y: blit each row/col cell strip from cached offscreen
      const rows = payload.rows;
      const cols = payload.cols;
      const flipY = payload.yAxisKind === MATRIX_AXIS_UNIFORM ? payload.yStep > 0 : true;
      const flipX = payload.xAxisKind === MATRIX_AXIS_UNIFORM && payload.xStep < 0;

      for (let r = 0; r < rows; r += 1) {
        const yc = getMatrixYAt(payload, r);
        const yPrev = r > 0 ? getMatrixYAt(payload, r - 1) : yc - (rows > 1 ? getMatrixYAt(payload, 1) - yc : 1);
        const yNext = r < rows - 1 ? getMatrixYAt(payload, r + 1) : yc + (rows > 1 ? yc - getMatrixYAt(payload, r - 1) : 1);
        const yEdgeA = 0.5 * (yPrev + yc);
        const yEdgeB = 0.5 * (yc + yNext);
        const pyA = projectY(transform, yEdgeA) / dpr;
        const pyB = projectY(transform, yEdgeB) / dpr;
        const dy = Math.min(pyA, pyB);
        const dh = Math.abs(pyB - pyA);
        if (!Number.isFinite(dy) || !Number.isFinite(dh) || dh <= 0) continue;
        if (dy + dh < plotTopCss || dy > plotTopCss + plotHCss) continue;

        const srcRow = flipY ? rows - 1 - r : r;
        if (payload.xAxisKind === MATRIX_AXIS_UNIFORM) {
          const x0 = getMatrixXAt(payload, 0) - 0.5 * payload.xStep;
          const x1 = getMatrixXAt(payload, cols - 1) + 0.5 * payload.xStep;
          const dx = projectAbsoluteX(transform, Math.min(x0, x1)) / dpr;
          const dw = projectAbsoluteX(transform, Math.max(x0, x1)) / dpr - dx;
          if (dw > 0) {
            ctx.drawImage(oc, 0, srcRow, cols, 1, dx, dy, dw, dh);
          }
        } else {
          for (let c = 0; c < cols; c += 1) {
            const xc = getMatrixXAt(payload, c);
            const xPrev = c > 0 ? getMatrixXAt(payload, c - 1) : xc - (cols > 1 ? getMatrixXAt(payload, 1) - xc : 1);
            const xNext = c < cols - 1 ? getMatrixXAt(payload, c + 1) : xc + (cols > 1 ? xc - getMatrixXAt(payload, c - 1) : 1);
            const pxA = projectAbsoluteX(transform, 0.5 * (xPrev + xc)) / dpr;
            const pxB = projectAbsoluteX(transform, 0.5 * (xc + xNext)) / dpr;
            const dx = Math.min(pxA, pxB);
            const dw = Math.abs(pxB - pxA);
            if (dw <= 0 || dx + dw < plotLeftCss || dx > plotLeftCss + plotWCss) continue;
            const srcCol = flipX ? cols - 1 - c : c;
            ctx.drawImage(oc, srcCol, srcRow, 1, 1, dx, dy, dw, dh);
          }
        }
      }
    }

    ctx.restore();
  }

  render(state: HeatmapRenderState): void {
    if (this.disposed) {
      return;
    }
    const style =
      state.style !== undefined ? mergeHeatmapStyle(this.style, state.style) : this.style;
    const resolved = this.colorScaleResolver.resolve(state.colorScale, state.payload);

    // 1. Underlay (background, plot rect, axes, ticks, colorbar)
    drawHeatmapUnderlay(
      this.ctx,
      state,
      style,
      this.colorScaleResolver.lut,
      resolved.domain,
      this.tickScratch,
    );

    // 2. Bake offscreen ImageData only on revision/colorScale change & O(1) UV blit
    if (
      this.ensureBaked(
        state.payload,
        resolved.domain,
        resolved.sentinels,
        resolved.bakeSignature,
      )
    ) {
      this.blitMatrix(state.payload, state.transform, state.interpolation ?? "nearest");
    }

    // 3. Overlay (crosshair, slice guides, focus ring, sync cursor, box-zoom)
    drawHeatmapOverlay(this.ctx, state, style, false);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.offscreenCanvas = null;
    this.offscreenCtx = null;
    this.bakedImageData = null;
    this.bakedPayload = null;
    this.bakedRevision = -1;
  }
}
