/**
 * `Canvas2DWaferRenderer` plus shared 2D underlay/overlay and color-scale resolution helpers
 * reused by `WebGL2WaferRenderer` so both engines achieve exact visual and numerical parity.
 */

import {
  COLOR_SCALE_LUT_BYTES,
  COLOR_SCALE_LUT_ENTRIES,
  COLOR_SCALE_NORM_CATEGORICAL,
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
  WAFER_DIE_STATUS_EDGE_EXCLUDED,
  WAFER_DIE_STATUS_MISSING,
  WAFER_HIT_NONE,
  createColorScaleLut,
  createColorScaleSampleResult,
  fillCategoricalBinLut,
  fillColorScaleLut,
  normalizeColorScaleValue,
  prepareColorScaleDomain,
  type ColorScalePreparedDomain,
  type ColorScaleSampleResult,
  type RgbaTuple,
  type WaferGeometry,
  type WaferMapPayload,
  type WaferViewportTransform,
} from "@nmdevs/trace-kit-core";
import type { ColorScaleGlFilterMode, ColorScaleGlSentinels } from "../color-scale-gl/index.js";
import type { Canvas2DSurface } from "../surface.js";
import {
  DEFAULT_WAFER_STYLE,
  type Canvas2DWaferRendererOptions,
  type WaferActiveEngineKind,
  type WaferColorBarOptions,
  type WaferColorScaleConfig,
  type WaferRenderState,
  type WaferRenderer,
  type WaferStyle,
} from "./types.js";

export interface Wafer2DContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(
    x: number,
    y: number,
    radius: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean,
  ): void;
  fill(): void;
  stroke(): void;
  setLineDash(segments: number[]): void;
  fillText(text: string, x: number, y: number): void;
  save(): void;
  restore(): void;
}

const EDGE_DASH: number[] = [4, 4];
const SOLID_DASH: number[] = [];
const MIN_BORDER_DEV_PX = 4;
const MIN_LABEL_CSS_W = 36;
const MIN_LABEL_CSS_H = 22;

function isOffscreenSurface(surface: Canvas2DSurface): surface is OffscreenCanvas {
  return typeof OffscreenCanvas !== "undefined" && surface instanceof OffscreenCanvas;
}

export function acquireWafer2DContext(surface: Canvas2DSurface, alpha: boolean): Wafer2DContext {
  const ctx = isOffscreenSurface(surface)
    ? surface.getContext("2d", { alpha })
    : surface.getContext("2d", { alpha });
  if (ctx === null) {
    throw new TypeError("acquireWafer2DContext: getContext('2d') returned null.");
  }
  return ctx;
}

export function mergeWaferStyle(base: WaferStyle, override?: Partial<WaferStyle>): WaferStyle {
  if (override === undefined) {
    return base;
  }
  const mergedColorBar: Required<WaferColorBarOptions> =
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
    substrateFill: override.substrateFill ?? base.substrateFill,
    substrateStroke: override.substrateStroke ?? base.substrateStroke,
    edgeExclusionStroke: override.edgeExclusionStroke ?? base.edgeExclusionStroke,
    dieBorderStroke: override.dieBorderStroke ?? base.dieBorderStroke,
    dieBorderWidthPx: override.dieBorderWidthPx ?? base.dieBorderWidthPx,
    showBorders: override.showBorders ?? base.showBorders,
    hoverStroke: override.hoverStroke ?? base.hoverStroke,
    focusStroke: override.focusStroke ?? base.focusStroke,
    selectionStroke: override.selectionStroke ?? base.selectionStroke,
    labelColor: override.labelColor ?? base.labelColor,
    labelFontFamily: override.labelFontFamily ?? base.labelFontFamily,
    legendTextColor: override.legendTextColor ?? base.legendTextColor,
    colorBar: mergedColorBar,
  };
}

export function rgbaTupleToCss(rgba: RgbaTuple): string {
  const r = rgba[0];
  const g = rgba[1];
  const b = rgba[2];
  const a = rgba[3];
  return a >= 255 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`;
}

export interface ResolvedWaferColorScale {
  readonly domain: ColorScalePreparedDomain;
  readonly filterMode: ColorScaleGlFilterMode;
  readonly sentinels: ColorScaleGlSentinels;
  readonly lutChanged: boolean;
}

export class WaferColorScaleResolver {
  readonly lut: Uint8Array = createColorScaleLut();
  private readonly staging: Uint8Array = createColorScaleLut();
  private hasInitializedLut = false;
  private lastConfigRef: WaferColorScaleConfig | null = null;
  private lastFilterMode: ColorScaleGlFilterMode = "linear";

  resolve(config: WaferColorScaleConfig, payload: WaferMapPayload): ResolvedWaferColorScale {
    const isCategorical =
      config.displayMode === "categorical" || config.normMode === COLOR_SCALE_NORM_CATEGORICAL;
    const normMode =
      config.normMode ?? (isCategorical ? COLOR_SCALE_NORM_CATEGORICAL : COLOR_SCALE_NORM_LINEAR);
    const overflowMode = config.overflowMode ?? COLOR_SCALE_OVERFLOW_CLAMP;
    const filterMode: ColorScaleGlFilterMode = isCategorical ? "nearest" : "linear";

    const domain = resolvePreparedDomain(config, payload, normMode, overflowMode);
    const sentinels: ColorScaleGlSentinels = {
      nanRgba: config.nanRgba ?? DEFAULT_NAN_RGBA,
      excludedRgba: config.excludedRgba ?? DEFAULT_EXCLUDED_RGBA,
      underflowRgba: config.underflowRgba ?? DEFAULT_UNDERFLOW_RGBA,
      overflowRgba: config.overflowRgba ?? DEFAULT_OVERFLOW_RGBA,
    };

    let lutChanged = false;
    const needsLutEval =
      !this.hasInitializedLut ||
      config !== this.lastConfigRef ||
      config.lut !== undefined ||
      filterMode !== this.lastFilterMode;

    if (needsLutEval) {
      if (config.lut !== undefined) {
        if (config.lut.byteLength !== COLOR_SCALE_LUT_BYTES) {
          throw new RangeError(
            `WaferColorScaleConfig.lut must have byteLength ${COLOR_SCALE_LUT_BYTES}, received ${config.lut.byteLength}`,
          );
        }
        this.staging.set(config.lut);
      } else if (isCategorical && config.categoricalBins !== undefined) {
        fillCategoricalBinLut(
          config.categoricalBins,
          config.categoricalFallbackRgba ?? sentinels.nanRgba,
          this.staging,
        );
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
      } else {
        for (let i = 0; i < COLOR_SCALE_LUT_BYTES; i += 1) {
          if (this.lut[i] !== this.staging[i]) {
            lutChanged = true;
            break;
          }
        }
        if (lutChanged) {
          this.lut.set(this.staging);
        }
      }
      if (filterMode !== this.lastFilterMode) {
        lutChanged = true;
      }
      this.lastConfigRef = config;
      this.lastFilterMode = filterMode;
    }

    return {
      domain,
      filterMode,
      sentinels,
      lutChanged,
    };
  }
}

function resolvePreparedDomain(
  config: WaferColorScaleConfig,
  payload: WaferMapPayload,
  normMode: ColorScalePreparedDomain["normMode"],
  overflowMode: ColorScalePreparedDomain["overflowMode"],
): ColorScalePreparedDomain {
  if (config.domain !== undefined) {
    return config.domain;
  }
  if (normMode === COLOR_SCALE_NORM_CATEGORICAL) {
    return prepareColorScaleDomain({
      mode: COLOR_SCALE_NORM_CATEGORICAL,
      overflow: overflowMode,
    });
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
    const rawMin = config.domainMin ?? (Number.isFinite(payload.valueMin) ? payload.valueMin : -1);
    const rawMax = config.domainMax ?? (Number.isFinite(payload.valueMax) ? payload.valueMax : 1);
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
      config.domainMin ?? (Number.isFinite(payload.valueMin) && payload.valueMin > 0 ? payload.valueMin : 1e-6);
    const min = rawMin > 0 && Number.isFinite(rawMin) ? rawMin : 1e-6;
    const rawMax =
      config.domainMax ??
      (Number.isFinite(payload.valueMax) && payload.valueMax >= min ? payload.valueMax : Math.max(min * 10, 1));
    const max = rawMax >= min && Number.isFinite(rawMax) ? rawMax : min;
    return prepareColorScaleDomain({
      mode: COLOR_SCALE_NORM_LOG,
      min,
      max,
      overflow: overflowMode,
    });
  }
  const rawMin = config.domainMin ?? (Number.isFinite(payload.valueMin) ? payload.valueMin : 0);
  const rawMax = config.domainMax ?? (Number.isFinite(payload.valueMax) ? payload.valueMax : 1);
  const min = Number.isFinite(rawMin) ? rawMin : 0;
  const max = Number.isFinite(rawMax) && rawMax >= min ? rawMax : min;
  return prepareColorScaleDomain({
    mode: COLOR_SCALE_NORM_LINEAR,
    min,
    max,
    overflow: overflowMode,
  });
}

function orientationAngleRad(orientation: WaferGeometry["orientation"]): number {
  switch (orientation) {
    case "bottom":
      return Math.PI * 0.5;
    case "top":
      return -Math.PI * 0.5;
    case "left":
      return Math.PI;
    case "right":
      return 0;
  }
}

export function drawWaferSubstrate(
  ctx: Wafer2DContext,
  geometry: WaferGeometry,
  transform: WaferViewportTransform,
  style: WaferStyle,
): void {
  const dpr = transform.dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = style.background;
  ctx.fillRect(0, 0, transform.cssWidth, transform.cssHeight);

  const cx = transform.centerCssX - transform.panXMm * transform.pxPerMm;
  const cy = transform.centerCssY + transform.panYMm * transform.pxPerMm;
  const radiusPx = geometry.radiusMm * transform.pxPerMm;
  if (radiusPx <= 0) {
    return;
  }

  ctx.beginPath();
  if (geometry.fiducialKind === "flat") {
    const theta = orientationAngleRad(geometry.orientation);
    const halfFlat = 0.22;
    ctx.arc(cx, cy, radiusPx, theta + halfFlat, theta + Math.PI * 2 - halfFlat);
    ctx.closePath();
  } else if (geometry.fiducialKind === "notch") {
    const theta = orientationAngleRad(geometry.orientation);
    const halfNotch = 0.035;
    const notchDepth = Math.max(3, radiusPx * 0.035);
    ctx.arc(cx, cy, radiusPx, theta + halfNotch, theta + Math.PI * 2 - halfNotch);
    ctx.lineTo(
      cx + Math.cos(theta) * (radiusPx - notchDepth),
      cy + Math.sin(theta) * (radiusPx - notchDepth),
    );
    ctx.closePath();
  } else {
    ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
  }
  ctx.fillStyle = style.substrateFill;
  ctx.fill();
  ctx.strokeStyle = style.substrateStroke;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

export function drawWaferOverlay(
  ctx: Wafer2DContext,
  state: WaferRenderState,
  style: WaferStyle,
  lut: Uint8Array,
  domain: ColorScalePreparedDomain,
  clearFirst: boolean,
): void {
  const { payload, transform } = state;
  const { geometry } = payload;
  const dpr = transform.dpr;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (clearFirst) {
    ctx.clearRect(0, 0, transform.cssWidth, transform.cssHeight);
  }

  const cx = transform.centerCssX - transform.panXMm * transform.pxPerMm;
  const cy = transform.centerCssY + transform.panYMm * transform.pxPerMm;

  // 1. Dashed edge-exclusion ring
  if (geometry.edgeExclusionMm > 0 && geometry.usableRadiusMm > 0) {
    const usablePx = geometry.usableRadiusMm * transform.pxPerMm;
    ctx.save();
    ctx.setLineDash(EDGE_DASH);
    ctx.strokeStyle = style.edgeExclusionStroke;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, usablePx, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash(SOLID_DASH);
    ctx.restore();
  }

  const dieCssW = geometry.dieWidthMm * transform.pxPerMm;
  const dieCssH = geometry.dieHeightMm * transform.pxPerMm;

  // 2. Zoomed die labels (visible frustum only, >= 36 x 22 CSS px)
  if (dieCssW >= MIN_LABEL_CSS_W && dieCssH >= MIN_LABEL_CSS_H && payload.dieCount > 0) {
    drawZoomedDieLabels(ctx, payload, transform, style, domain);
  }

  // 3. Selection, focus, and hover outlines
  const halfW = dieCssW * 0.5;
  const halfH = dieCssH * 0.5;

  if (state.selectedDieIndices.size > 0) {
    ctx.strokeStyle = style.selectionStroke;
    ctx.lineWidth = 2;
    state.selectedDieIndices.forEach((idx) => {
      if (idx >= 0 && idx < payload.dieCount) {
        const x = transform.centerCssX + (payload.xMm[idx]! - transform.panXMm) * transform.pxPerMm;
        const y = transform.centerCssY - (payload.yMm[idx]! - transform.panYMm) * transform.pxPerMm;
        ctx.strokeRect(x - halfW, y - halfH, dieCssW, dieCssH);
      }
    });
  }

  if (state.focusedDieIndex >= 0 && state.focusedDieIndex < payload.dieCount) {
    const idx = state.focusedDieIndex;
    const x = transform.centerCssX + (payload.xMm[idx]! - transform.panXMm) * transform.pxPerMm;
    const y = transform.centerCssY - (payload.yMm[idx]! - transform.panYMm) * transform.pxPerMm;
    ctx.strokeStyle = style.focusStroke;
    ctx.lineWidth = 2;
    ctx.strokeRect(x - halfW, y - halfH, dieCssW, dieCssH);
  }

  if (state.hoveredDieIndex >= 0 && state.hoveredDieIndex < payload.dieCount) {
    const idx = state.hoveredDieIndex;
    const x = transform.centerCssX + (payload.xMm[idx]! - transform.panXMm) * transform.pxPerMm;
    const y = transform.centerCssY - (payload.yMm[idx]! - transform.panYMm) * transform.pxPerMm;
    ctx.strokeStyle = style.hoverStroke;
    ctx.lineWidth = 2;
    ctx.strokeRect(x - halfW, y - halfH, dieCssW, dieCssH);
  }

  // 4. Optional color-bar legend
  const barOpts: Required<WaferColorBarOptions> =
    state.colorBar !== undefined
      ? {
          visible: state.colorBar.visible ?? style.colorBar.visible,
          widthCss: state.colorBar.widthCss ?? style.colorBar.widthCss,
          tickCount: state.colorBar.tickCount ?? style.colorBar.tickCount,
          title: state.colorBar.title ?? style.colorBar.title,
        }
      : style.colorBar;

  if (barOpts.visible && transform.cssWidth >= 140 && transform.cssHeight >= 100) {
    drawColorBarLegend(ctx, transform, style, barOpts, lut, domain, payload);
  }
}

function formatDieValue(value: number): string {
  if (!Number.isFinite(value)) {
    return "NaN";
  }
  const abs = Math.abs(value);
  if (abs === 0) return "0";
  if (abs >= 1000 || abs < 0.01) return value.toExponential(1);
  if (abs >= 100) return value.toFixed(1);
  return value.toFixed(2);
}

function drawZoomedDieLabels(
  ctx: Wafer2DContext,
  payload: WaferMapPayload,
  transform: WaferViewportTransform,
  style: WaferStyle,
  domain: ColorScalePreparedDomain,
): void {
  const { geometry } = payload;
  const pxPerMm = transform.pxPerMm;
  const halfW = geometry.dieWidthMm * 0.5;
  const halfH = geometry.dieHeightMm * 0.5;
  const minXMm = transform.panXMm - transform.centerCssX / pxPerMm - halfW;
  const maxXMm = transform.panXMm + (transform.cssWidth - transform.centerCssX) / pxPerMm + halfW;
  const minYMm = transform.panYMm - (transform.cssHeight - transform.centerCssY) / pxPerMm - halfH;
  const maxYMm = transform.panYMm + transform.centerCssY / pxPerMm + halfH;

  const isCategorical = domain.normMode === COLOR_SCALE_NORM_CATEGORICAL;
  ctx.fillStyle = style.labelColor;
  ctx.font = `10px ${style.labelFontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  if (
    geometry.colEdgesMm === null &&
    geometry.rowEdgesMm === null &&
    payload.gridRows > 0 &&
    payload.gridCols > 0
  ) {
    const c0 = Math.max(
      0,
      Math.floor((minXMm - payload.gridOriginXMm) / geometry.pitchXMm),
    );
    const c1 = Math.min(
      payload.gridCols - 1,
      Math.ceil((maxXMm - payload.gridOriginXMm) / geometry.pitchXMm),
    );
    const rawR0 = (geometry.rowDirection * (minYMm - payload.gridOriginYMm)) / geometry.pitchYMm;
    const rawR1 = (geometry.rowDirection * (maxYMm - payload.gridOriginYMm)) / geometry.pitchYMm;
    const r0 = Math.max(0, Math.floor(Math.min(rawR0, rawR1)));
    const r1 = Math.min(payload.gridRows - 1, Math.ceil(Math.max(rawR0, rawR1)));

    const grid = payload.occupancyGrid;
    const cols = payload.gridCols;
    for (let r = r0; r <= r1; r += 1) {
      const rowOffset = r * cols;
      for (let c = c0; c <= c1; c += 1) {
        const idx = grid[rowOffset + c]!;
        if (idx === WAFER_HIT_NONE || idx >= payload.dieCount) {
          continue;
        }
        const xMm = payload.xMm[idx]!;
        const yMm = payload.yMm[idx]!;
        if (xMm < minXMm || xMm > maxXMm || yMm < minYMm || yMm > maxYMm) {
          continue;
        }
        const cx = transform.centerCssX + (xMm - transform.panXMm) * pxPerMm;
        const cy = transform.centerCssY - (yMm - transform.panYMm) * pxPerMm;
        const st = payload.status[idx]!;
        const label =
          st === WAFER_DIE_STATUS_EDGE_EXCLUDED
            ? "EX"
            : st === WAFER_DIE_STATUS_MISSING
              ? "NaN"
              : isCategorical
                ? `B${payload.bins[idx]!}`
                : formatDieValue(payload.valueOrigin + payload.values[idx]!);
        ctx.fillText(label, cx, cy);
      }
    }
    return;
  }

  for (let idx = 0; idx < payload.dieCount; idx += 1) {
    const xMm = payload.xMm[idx]!;
    const yMm = payload.yMm[idx]!;
    if (xMm < minXMm || xMm > maxXMm || yMm < minYMm || yMm > maxYMm) {
      continue;
    }
    const cx = transform.centerCssX + (xMm - transform.panXMm) * pxPerMm;
    const cy = transform.centerCssY - (yMm - transform.panYMm) * pxPerMm;
    const st = payload.status[idx]!;
    const label =
      st === WAFER_DIE_STATUS_EDGE_EXCLUDED
        ? "EX"
        : st === WAFER_DIE_STATUS_MISSING
          ? "NaN"
          : isCategorical
            ? `B${payload.bins[idx]!}`
            : formatDieValue(payload.valueOrigin + payload.values[idx]!);
    ctx.fillText(label, cx, cy);
  }
}

function drawColorBarLegend(
  ctx: Wafer2DContext,
  transform: WaferViewportTransform,
  style: WaferStyle,
  barOpts: Required<WaferColorBarOptions>,
  lut: Uint8Array,
  domain: ColorScalePreparedDomain,
  payload: WaferMapPayload,
): void {
  const barW = Math.max(8, barOpts.widthCss);
  const barH = Math.max(48, Math.min(220, transform.cssHeight - 56));
  const barX = transform.cssWidth - barW - 54;
  const barY = (transform.cssHeight - barH) * 0.5;
  const steps = 32;
  const stepH = barH / steps;

  for (let s = 0; s < steps; s += 1) {
    const t = 1 - s / (steps - 1);
    const idx = Math.min(255, Math.max(0, Math.round(t * 255))) * 4;
    ctx.fillStyle = `rgb(${lut[idx]!},${lut[idx + 1]!},${lut[idx + 2]!})`;
    ctx.fillRect(barX, barY + s * stepH, barW, stepH + 0.5);
  }

  ctx.strokeStyle = style.substrateStroke;
  ctx.lineWidth = 1;
  ctx.strokeRect(barX, barY, barW, barH);

  const ticks = Math.max(2, barOpts.tickCount);
  ctx.fillStyle = style.legendTextColor;
  ctx.font = `10px ${style.labelFontFamily}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";

  const minVal = payload.valueOrigin + domain.domainMin;
  const maxVal = payload.valueOrigin + domain.domainMax;
  for (let i = 0; i < ticks; i += 1) {
    const frac = i / (ticks - 1);
    const y = barY + (1 - frac) * barH;
    const val = minVal + (maxVal - minVal) * frac;
    ctx.fillText(formatDieValue(val), barX + barW + 5, y);
  }

  const title = barOpts.title.length > 0 ? barOpts.title : payload.metricUnit;
  if (title.length > 0) {
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(title, barX + barW * 0.5, barY - 6);
  }
}

export class Canvas2DWaferRenderer implements WaferRenderer {
  readonly kind: WaferActiveEngineKind = "canvas2d";
  private readonly surface: Canvas2DSurface;
  private readonly ctx: Wafer2DContext;
  private style: WaferStyle;
  private cssWidth = 0;
  private cssHeight = 0;
  private dpr = 1;
  private disposed = false;

  private readonly colorScaleResolver = new WaferColorScaleResolver();
  private readonly lutCssStrings: string[] = new Array<string>(COLOR_SCALE_LUT_ENTRIES);
  private readonly sampleResult: ColorScaleSampleResult = createColorScaleSampleResult();
  private hasBakedLutCss = false;

  constructor(options: Canvas2DWaferRendererOptions) {
    this.surface = options.surface;
    this.ctx = acquireWafer2DContext(options.surface, false);
    this.style = mergeWaferStyle(DEFAULT_WAFER_STYLE, options.style);
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    if (this.disposed) {
      return;
    }
    this.cssWidth = Math.max(0, cssWidth);
    this.cssHeight = Math.max(0, cssHeight);
    this.dpr = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
    const devW = Math.max(1, Math.round(this.cssWidth * this.dpr));
    const devH = Math.max(1, Math.round(this.cssHeight * this.dpr));
    if (this.surface.width !== devW) {
      this.surface.width = devW;
    }
    if (this.surface.height !== devH) {
      this.surface.height = devH;
    }
  }

  setStyle(style: Partial<WaferStyle>): void {
    if (this.disposed) {
      return;
    }
    this.style = mergeWaferStyle(this.style, style);
  }

  clear(): void {
    if (this.disposed) {
      return;
    }
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.fillStyle = this.style.background;
    this.ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);
  }

  render(state: WaferRenderState): void {
    if (this.disposed) {
      return;
    }
    const { payload, transform } = state;
    const style =
      state.style !== undefined ? mergeWaferStyle(this.style, state.style) : this.style;

    const resolved = this.colorScaleResolver.resolve(state.colorScale, payload);
    if (!this.hasBakedLutCss || resolved.lutChanged) {
      const lut = this.colorScaleResolver.lut;
      for (let i = 0; i < COLOR_SCALE_LUT_ENTRIES; i += 1) {
        const base = i * 4;
        const r = lut[base]!;
        const g = lut[base + 1]!;
        const b = lut[base + 2]!;
        const a = lut[base + 3]!;
        this.lutCssStrings[i] =
          a >= 255 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`;
      }
      this.hasBakedLutCss = true;
    }

    // 1. Background & wafer substrate + SEMI fiducial
    drawWaferSubstrate(this.ctx, payload.geometry, transform, style);

    // 2. Frustum-culled dies with adaptive anti-moiré borders
    if (payload.dieCount > 0) {
      this.drawDies(payload, transform, style, resolved.domain, resolved.sentinels);
    }

    // 3. Edge exclusion ring, zoomed labels, hover/focus/selection highlights, color-bar legend
    drawWaferOverlay(
      this.ctx,
      state,
      style,
      this.colorScaleResolver.lut,
      resolved.domain,
      false,
    );
  }

  private drawDies(
    payload: WaferMapPayload,
    transform: WaferViewportTransform,
    style: WaferStyle,
    domain: ColorScalePreparedDomain,
    sentinels: ColorScaleGlSentinels,
  ): void {
    const ctx = this.ctx;
    const geom = payload.geometry;
    const pxPerMm = transform.pxPerMm;
    const dieCssW = geom.dieWidthMm * pxPerMm;
    const dieCssH = geom.dieHeightMm * pxPerMm;
    const halfCssW = dieCssW * 0.5;
    const halfCssH = dieCssH * 0.5;

    const drawBorders =
      style.showBorders &&
      dieCssW * transform.dpr >= MIN_BORDER_DEV_PX &&
      dieCssH * transform.dpr >= MIN_BORDER_DEV_PX;

    const nanCss = rgbaTupleToCss(sentinels.nanRgba);
    const excludedCss = rgbaTupleToCss(sentinels.excludedRgba);
    const underflowCss = rgbaTupleToCss(sentinels.underflowRgba);
    const overflowCss = rgbaTupleToCss(sentinels.overflowRgba);

    const halfMmW = geom.dieWidthMm * 0.5;
    const halfMmH = geom.dieHeightMm * 0.5;
    const minXMm = transform.panXMm - transform.centerCssX / pxPerMm - halfMmW;
    const maxXMm = transform.panXMm + (transform.cssWidth - transform.centerCssX) / pxPerMm + halfMmW;
    const minYMm = transform.panYMm - (transform.cssHeight - transform.centerCssY) / pxPerMm - halfMmH;
    const maxYMm = transform.panYMm + transform.centerCssY / pxPerMm + halfMmH;

    if (drawBorders) {
      ctx.strokeStyle = style.dieBorderStroke;
      ctx.lineWidth = style.dieBorderWidthPx;
    }

    const isCategorical = domain.normMode === COLOR_SCALE_NORM_CATEGORICAL;
    const xMmArr = payload.xMm;
    const yMmArr = payload.yMm;
    const valuesArr = payload.values;
    const binsArr = payload.bins;
    const statusArr = payload.status;
    const lutCss = this.lutCssStrings;
    const sample = this.sampleResult;

    const paintOne = (idx: number): void => {
      const xMm = xMmArr[idx]!;
      const yMm = yMmArr[idx]!;
      if (xMm < minXMm || xMm > maxXMm || yMm < minYMm || yMm > maxYMm) {
        return;
      }

      const st = statusArr[idx]!;
      let fill: string;
      if (st === WAFER_DIE_STATUS_EDGE_EXCLUDED) {
        fill = excludedCss;
      } else if (st === WAFER_DIE_STATUS_MISSING) {
        fill = nanCss;
      } else if (isCategorical) {
        const bin = binsArr[idx]!;
        fill = bin < COLOR_SCALE_LUT_ENTRIES ? lutCss[bin]! : nanCss;
      } else {
        normalizeColorScaleValue(valuesArr[idx]!, domain, sample);
        if (sample.status === COLOR_SCALE_STATUS_VALID && sample.lutIndex >= 0) {
          fill = lutCss[sample.lutIndex]!;
        } else if (sample.status === COLOR_SCALE_STATUS_UNDERFLOW) {
          fill = underflowCss;
        } else if (sample.status === COLOR_SCALE_STATUS_OVERFLOW) {
          fill = overflowCss;
        } else {
          fill = nanCss;
        }
      }

      const left = transform.centerCssX + (xMm - transform.panXMm) * pxPerMm - halfCssW;
      const top = transform.centerCssY - (yMm - transform.panYMm) * pxPerMm - halfCssH;
      ctx.fillStyle = fill;
      ctx.fillRect(left, top, dieCssW, dieCssH);
      if (drawBorders) {
        ctx.strokeRect(left, top, dieCssW, dieCssH);
      }
    };

    if (
      geom.colEdgesMm === null &&
      geom.rowEdgesMm === null &&
      payload.gridRows > 0 &&
      payload.gridCols > 0
    ) {
      const c0 = Math.max(
        0,
        Math.floor((minXMm - payload.gridOriginXMm) / geom.pitchXMm),
      );
      const c1 = Math.min(
        payload.gridCols - 1,
        Math.ceil((maxXMm - payload.gridOriginXMm) / geom.pitchXMm),
      );
      const rawR0 = (geom.rowDirection * (minYMm - payload.gridOriginYMm)) / geom.pitchYMm;
      const rawR1 = (geom.rowDirection * (maxYMm - payload.gridOriginYMm)) / geom.pitchYMm;
      const r0 = Math.max(0, Math.floor(Math.min(rawR0, rawR1)));
      const r1 = Math.min(payload.gridRows - 1, Math.ceil(Math.max(rawR0, rawR1)));

      const grid = payload.occupancyGrid;
      const cols = payload.gridCols;
      const dieCount = payload.dieCount;
      for (let r = r0; r <= r1; r += 1) {
        const rowOffset = r * cols;
        for (let c = c0; c <= c1; c += 1) {
          const idx = grid[rowOffset + c]!;
          if (idx !== WAFER_HIT_NONE && idx < dieCount) {
            paintOne(idx);
          }
        }
      }
      return;
    }

    const dieCount = payload.dieCount;
    for (let idx = 0; idx < dieCount; idx += 1) {
      paintOne(idx);
    }
  }

  dispose(): void {
    this.disposed = true;
  }
}
