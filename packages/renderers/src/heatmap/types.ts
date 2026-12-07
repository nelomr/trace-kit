/**
 * Public TypeScript contracts and frozen defaults for `@nmdevs/trace-kit-renderers/heatmap`.
 *
 * Exposes exact 24 public types plus `DEFAULT_HEATMAP_STYLE` and `DEFAULT_HEATMAP_HYSTERESIS`.
 * Pure module: zero top-level side effects, zero DOM access at import time.
 */

import type {
  ColorScaleNormMode,
  ColorScaleOverflowMode,
  ColorScalePreparedDomain,
  ColorScalePresetId,
  ColorScaleStop,
  CrosshairSyncBus,
  MatrixDataPayload,
  RgbaTuple,
  ViewportTransform,
} from "@nmdevs/trace-kit-core";
import type { Canvas2DSurface } from "../surface.js";
import type { Gl2HeatmapContext } from "./webgl2-heatmap-frame.js";

export type HeatmapEngineMode = "auto" | "canvas2d" | "webgl2";
export type HeatmapActiveEngineKind = "canvas2d" | "webgl2";
export type HeatmapTexturePrecision = "auto" | "f32" | "u8";
export type HeatmapActiveTexturePrecision = "r32f" | "rg8";
export type HeatmapInterpolationMode = "nearest" | "bilinear";
export type HeatmapSliceAxis = "row" | "col" | "both";

export interface HeatmapColorScaleConfig {
  readonly preset?: ColorScalePresetId;
  readonly stops?: readonly ColorScaleStop[];
  readonly reverse?: boolean;
  readonly normMode?: ColorScaleNormMode;
  readonly overflowMode?: ColorScaleOverflowMode;
  readonly domainMin?: number;
  readonly domainMax?: number;
  readonly center?: number;
  readonly halfSpan?: number;
  /** Optional caller-owned 256x4 straight-alpha RGBA8 LUT overriding preset/stops. */
  readonly lut?: Uint8Array;
  /** Optional pre-prepared domain overriding domainMin/domainMax/normMode/overflowMode. */
  readonly domain?: ColorScalePreparedDomain;
  readonly nanRgba?: RgbaTuple;
  readonly underflowRgba?: RgbaTuple;
  readonly overflowRgba?: RgbaTuple;
}

export interface HeatmapColorBarOptions {
  readonly visible?: boolean;
  readonly widthCss?: number;
  readonly tickCount?: number;
  readonly title?: string;
}

export interface HeatmapStyle {
  readonly background: string;
  readonly plotBackground: string;
  readonly axisStroke: string;
  readonly tickLabelColor: string;
  readonly axisTitleColor: string;
  readonly fontFamily: string;
  readonly crosshairStroke: string;
  readonly sliceGuideStroke: string;
  readonly focusStroke: string;
  readonly syncCursorStroke: string;
  readonly boxZoomFill: string;
  readonly boxZoomStroke: string;
  readonly insetLeft: number;
  readonly insetRight: number;
  readonly insetTop: number;
  readonly insetBottom: number;
  readonly colorBar: Required<HeatmapColorBarOptions>;
}

export interface HeatmapHysteresisConfig {
  readonly upThreshold: number;
  readonly downThreshold: number;
}

export interface HeatmapDomain {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
}

export interface HeatmapRenderState {
  readonly payload: MatrixDataPayload;
  readonly transform: ViewportTransform;
  readonly colorScale: HeatmapColorScaleConfig;
  readonly interpolation?: HeatmapInterpolationMode;
  readonly hoveredCell?: { readonly row: number; readonly col: number } | null;
  readonly focusedCell?: { readonly row: number; readonly col: number } | null;
  readonly selectedSlice?: {
    readonly row: number;
    readonly col: number;
    readonly sliceAxis: HeatmapSliceAxis;
  } | null;
  readonly syncCursorX?: number | null;
  readonly boxZoomRect?: {
    readonly x0: number;
    readonly y0: number;
    readonly x1: number;
    readonly y1: number;
  } | null;
  readonly style?: Partial<HeatmapStyle>;
  readonly colorBar?: HeatmapColorBarOptions;
  readonly xTitle?: string;
  readonly yTitle?: string;
}

export interface HeatmapRenderer {
  readonly kind: HeatmapActiveEngineKind;
  resize(cssWidth: number, cssHeight: number, dpr: number): void;
  setStyle(style: Partial<HeatmapStyle>): void;
  render(state: HeatmapRenderState): void;
  clear(): void;
  dispose(): void;
}

export interface Canvas2DHeatmapRendererOptions {
  readonly surface: Canvas2DSurface;
  readonly style?: Partial<HeatmapStyle>;
}

export interface WebGL2HeatmapSurfaces {
  readonly underlay: Canvas2DSurface;
  readonly plot: Canvas2DSurface;
  readonly overlay: Canvas2DSurface;
}

export interface WebGL2HeatmapRendererOptions {
  readonly surfaces: WebGL2HeatmapSurfaces;
  readonly style?: Partial<HeatmapStyle>;
  readonly texturePrecision?: HeatmapTexturePrecision;
  /** Optional pre-acquired GL context for deterministic Node unit testing. */
  readonly gl?: Gl2HeatmapContext;
}

export interface HeatmapCellEvent {
  readonly row: number;
  readonly col: number;
  readonly flatIndex: number;
  readonly xPhys: number;
  readonly yPhys: number;
  readonly value: number;
}

export interface HeatmapSliceEvent {
  readonly row: number;
  readonly col: number;
  readonly xPhys: number;
  readonly yPhys: number;
  readonly value: number;
  readonly sliceAxis: HeatmapSliceAxis;
}

export interface HeatmapEngineChangeEvent {
  readonly previousKind: HeatmapActiveEngineKind | null;
  readonly activeKind: HeatmapActiveEngineKind;
  readonly reason: "init" | "mode" | "hysteresis" | "fallback" | "retry";
  readonly cellCount: number;
}

export interface HeatmapWebGL2FallbackEvent {
  readonly reason: "heatmap-webgl2-fallback";
  readonly cause: string;
}

export interface HeatmapContextLostEvent {
  readonly activeKind: "webgl2";
  readonly statusMessage: string;
}

export interface HeatmapContextRestoredEvent {
  readonly activeKind: "webgl2";
  readonly rehydrated: boolean;
  readonly restoreCount: number;
}

export interface HeatmapControllerOptions {
  readonly container: HTMLElement;
  readonly payload?: MatrixDataPayload | null;
  readonly mode?: HeatmapEngineMode;
  readonly hysteresis?: Partial<HeatmapHysteresisConfig>;
  readonly colorScale?: HeatmapColorScaleConfig;
  readonly texturePrecision?: HeatmapTexturePrecision;
  readonly interpolation?: HeatmapInterpolationMode;
  readonly sliceAxis?: HeatmapSliceAxis;
  readonly yScaleKind?: number;
  readonly xTitle?: string;
  readonly yTitle?: string;
  readonly style?: Partial<HeatmapStyle>;
  readonly ariaLabel?: string;
  readonly autoResize?: boolean;
  readonly initialWidth?: number;
  readonly initialHeight?: number;
  readonly initialDpr?: number;
  readonly syncBus?: CrosshairSyncBus;
  readonly syncSourceId?: string;
  readonly onCellHover?: (event: HeatmapCellEvent | null) => void;
  readonly onSliceSelect?: (event: HeatmapSliceEvent | null) => void;
  readonly onDomainChange?: (domain: HeatmapDomain) => void;
  readonly onEngineChange?: (event: HeatmapEngineChangeEvent) => void;
  readonly onWebGL2Fallback?: (event: HeatmapWebGL2FallbackEvent) => void;
  readonly onContextLost?: (event: HeatmapContextLostEvent) => void;
  readonly onContextRestored?: (event: HeatmapContextRestoredEvent) => void;
  readonly createCanvas2DHeatmapRenderer?: (
    options: Canvas2DHeatmapRendererOptions,
  ) => HeatmapRenderer;
  readonly createWebGL2HeatmapRenderer?: (
    options: WebGL2HeatmapRendererOptions,
  ) => HeatmapRenderer;
  readonly createCanvas?: () => HTMLCanvasElement;
  readonly getDevicePixelRatio?: () => number;
  readonly requestAnimationFrame?: (cb: FrameRequestCallback) => number;
  readonly cancelAnimationFrame?: (handle: number) => void;
  readonly createResizeObserver?: (
    cb: (
      entries: ReadonlyArray<{
        readonly contentRect: { readonly width: number; readonly height: number };
      }>,
    ) => void,
  ) => { observe(target: Element): void; disconnect(): void };
}

export interface HeatmapController {
  readonly activeKind: HeatmapActiveEngineKind;
  readonly mode: HeatmapEngineMode;
  readonly webgl2Fallback: boolean;
  readonly contextLost: boolean;
  readonly disposed: boolean;
  readonly activeTexturePrecision: HeatmapActiveTexturePrecision | null;
  readonly canvases: readonly HTMLCanvasElement[];
  readonly interpolation: HeatmapInterpolationMode;
  readonly sliceAxis: HeatmapSliceAxis;
  setPayload(payload: MatrixDataPayload): void;
  setColorScale(colorScale: HeatmapColorScaleConfig): void;
  setInterpolation(mode: HeatmapInterpolationMode): void;
  setTexturePrecision(precision: HeatmapTexturePrecision): void;
  setSliceAxis(axis: HeatmapSliceAxis): void;
  setStyle(style: Partial<HeatmapStyle>): void;
  setMode(mode: HeatmapEngineMode): void;
  setDomain(domain: HeatmapDomain): void;
  resetDomain(): void;
  getDomain(): HeatmapDomain;
  getTransform(): ViewportTransform | null;
  resize(cssWidth: number, cssHeight: number, dpr?: number): void;
  requestRender(): void;
  renderNow(): void;
  retryWebGL2(): boolean;
  dispose(): void;
}

const DEFAULT_HEATMAP_COLOR_BAR: Required<HeatmapColorBarOptions> = /*#__PURE__*/ Object.freeze({
  visible: true,
  widthCss: 14,
  tickCount: 5,
  title: "",
});

export const DEFAULT_HEATMAP_STYLE: HeatmapStyle = /*#__PURE__*/ Object.freeze({
  background: "#0f172a",
  plotBackground: "#0b1120",
  axisStroke: "#475569",
  tickLabelColor: "#cbd5e1",
  axisTitleColor: "#e2e8f0",
  fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
  crosshairStroke: "rgba(248, 250, 252, 0.65)",
  sliceGuideStroke: "#facc15",
  focusStroke: "#38bdf8",
  syncCursorStroke: "#38bdf8",
  boxZoomFill: "rgba(56, 189, 248, 0.16)",
  boxZoomStroke: "#38bdf8",
  insetLeft: 56,
  insetRight: 72,
  insetTop: 18,
  insetBottom: 40,
  colorBar: DEFAULT_HEATMAP_COLOR_BAR,
});

export const DEFAULT_HEATMAP_HYSTERESIS: HeatmapHysteresisConfig = /*#__PURE__*/ Object.freeze({
  upThreshold: 65_536,
  downThreshold: 49_152,
});
