/**
 * Public TypeScript contracts and frozen defaults for `@nmdevs/trace-kit-renderers/wafer`.
 *
 * Exposes exact 21 public types plus `DEFAULT_WAFER_STYLE` and `DEFAULT_WAFER_HYSTERESIS`.
 * Pure module: zero top-level side effects, zero DOM access at import time.
 */

import type {
  CategoricalBinColor,
  ColorScaleNormMode,
  ColorScaleOverflowMode,
  ColorScalePreparedDomain,
  ColorScalePresetId,
  ColorScaleStop,
  RgbaTuple,
  WaferDieStatus,
  WaferMapPayload,
  WaferViewportTransform,
} from "@nmdevs/trace-kit-core";
import type { Canvas2DSurface } from "../surface.js";
import type { Gl2WaferContext } from "./webgl2-wafer-frame.js";

export type WaferEngineMode = "auto" | "canvas2d" | "webgl2";
export type WaferActiveEngineKind = "canvas2d" | "webgl2";
export type WaferDisplayMode = "continuous" | "categorical";

export interface WaferColorScaleConfig {
  readonly displayMode?: WaferDisplayMode;
  readonly preset?: ColorScalePresetId;
  readonly stops?: readonly ColorScaleStop[];
  readonly reverse?: boolean;
  readonly categoricalBins?: readonly CategoricalBinColor[];
  readonly categoricalFallbackRgba?: RgbaTuple;
  readonly normMode?: ColorScaleNormMode;
  readonly overflowMode?: ColorScaleOverflowMode;
  readonly domainMin?: number;
  readonly domainMax?: number;
  readonly center?: number;
  readonly halfSpan?: number;
  /** Optional caller-owned 256x4 straight-alpha RGBA8 LUT overriding preset/stops/categoricalBins. */
  readonly lut?: Uint8Array;
  /** Optional pre-prepared domain overriding domainMin/domainMax/normMode/overflowMode. */
  readonly domain?: ColorScalePreparedDomain;
  readonly nanRgba?: RgbaTuple;
  readonly excludedRgba?: RgbaTuple;
  readonly underflowRgba?: RgbaTuple;
  readonly overflowRgba?: RgbaTuple;
}

export interface WaferColorBarOptions {
  readonly visible?: boolean;
  readonly widthCss?: number;
  readonly tickCount?: number;
  readonly title?: string;
}

export interface WaferStyle {
  readonly background: string;
  readonly substrateFill: string;
  readonly substrateStroke: string;
  readonly edgeExclusionStroke: string;
  readonly dieBorderStroke: string;
  readonly dieBorderWidthPx: number;
  readonly showBorders: boolean;
  readonly hoverStroke: string;
  readonly focusStroke: string;
  readonly selectionStroke: string;
  readonly labelColor: string;
  readonly labelFontFamily: string;
  readonly legendTextColor: string;
  readonly colorBar: Required<WaferColorBarOptions>;
}

export interface WaferHysteresisConfig {
  readonly upThreshold: number;
  readonly downThreshold: number;
}

export interface WaferViewportState {
  readonly zoom: number;
  readonly panXMm: number;
  readonly panYMm: number;
}

export interface WaferRenderState {
  readonly payload: WaferMapPayload;
  readonly transform: WaferViewportTransform;
  readonly colorScale: WaferColorScaleConfig;
  readonly hoveredDieIndex: number;
  readonly focusedDieIndex: number;
  readonly selectedDieIndices: ReadonlySet<number>;
  readonly style?: Partial<WaferStyle>;
  readonly colorBar?: WaferColorBarOptions;
}

export interface WaferRenderer {
  readonly kind: WaferActiveEngineKind;
  resize(cssWidth: number, cssHeight: number, dpr: number): void;
  setStyle(style: Partial<WaferStyle>): void;
  render(state: WaferRenderState): void;
  clear(): void;
  dispose(): void;
}

export interface Canvas2DWaferRendererOptions {
  readonly surface: Canvas2DSurface;
  readonly style?: Partial<WaferStyle>;
}

export interface WebGL2WaferSurfaces {
  readonly underlay: Canvas2DSurface;
  readonly plot: Canvas2DSurface;
  readonly overlay: Canvas2DSurface;
}

export interface WebGL2WaferRendererOptions {
  readonly surfaces: WebGL2WaferSurfaces;
  readonly style?: Partial<WaferStyle>;
  /** Optional pre-acquired GL context for deterministic Node unit testing. */
  readonly gl?: Gl2WaferContext;
}

export interface WaferDieEvent {
  readonly dieIndex: number;
  readonly row: number;
  readonly col: number;
  readonly xMm: number;
  readonly yMm: number;
  readonly value: number;
  readonly bin: number;
  readonly status: WaferDieStatus;
}

export interface WaferSelectionEvent {
  readonly selectedIndices: readonly number[];
  readonly primaryDie: WaferDieEvent | null;
  readonly trigger: "pointer" | "keyboard" | "programmatic";
}

export interface WaferEngineChangeEvent {
  readonly previousKind: WaferActiveEngineKind | null;
  readonly activeKind: WaferActiveEngineKind;
  readonly reason: "init" | "mode" | "hysteresis" | "fallback" | "retry";
  readonly dieCount: number;
}

export interface WaferWebGL2FallbackEvent {
  readonly reason: "wafer-webgl2-fallback";
  readonly cause: string;
}

export interface WaferContextLostEvent {
  readonly activeKind: "webgl2";
  readonly statusMessage: string;
}

export interface WaferContextRestoredEvent {
  readonly activeKind: "webgl2";
  readonly rehydrated: boolean;
  readonly restoreCount: number;
}

export interface WaferMapControllerOptions {
  readonly container: HTMLElement;
  readonly payload?: WaferMapPayload | null;
  readonly mode?: WaferEngineMode;
  readonly hysteresis?: Partial<WaferHysteresisConfig>;
  readonly colorScale?: WaferColorScaleConfig;
  readonly style?: Partial<WaferStyle>;
  readonly ariaLabel?: string;
  readonly autoResize?: boolean;
  readonly initialWidth?: number;
  readonly initialHeight?: number;
  readonly initialDpr?: number;
  readonly minZoom?: number;
  readonly maxZoom?: number;
  readonly onDieHover?: (event: WaferDieEvent | null) => void;
  readonly onDieSelect?: (event: WaferSelectionEvent) => void;
  readonly onEngineChange?: (event: WaferEngineChangeEvent) => void;
  readonly onWebGL2Fallback?: (event: WaferWebGL2FallbackEvent) => void;
  readonly onContextLost?: (event: WaferContextLostEvent) => void;
  readonly onContextRestored?: (event: WaferContextRestoredEvent) => void;
  readonly createCanvas2DWaferRenderer?: (options: Canvas2DWaferRendererOptions) => WaferRenderer;
  readonly createWebGL2WaferRenderer?: (options: WebGL2WaferRendererOptions) => WaferRenderer;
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

export interface WaferMapController {
  readonly activeKind: WaferActiveEngineKind;
  readonly mode: WaferEngineMode;
  readonly webgl2Fallback: boolean;
  readonly contextLost: boolean;
  readonly disposed: boolean;
  readonly canvases: readonly HTMLCanvasElement[];
  readonly viewport: WaferViewportState;
  readonly selectedDieIndices: ReadonlySet<number>;
  readonly hoveredDieIndex: number;
  readonly focusedDieIndex: number;
  setPayload(payload: WaferMapPayload): void;
  setColorScale(colorScale: WaferColorScaleConfig): void;
  setStyle(style: Partial<WaferStyle>): void;
  setMode(mode: WaferEngineMode): void;
  setViewport(viewport: Partial<WaferViewportState>): void;
  resetViewport(): void;
  getSelectedIndices(): readonly number[];
  setSelectedIndices(indices: readonly number[]): void;
  clearSelection(): void;
  resize(cssWidth: number, cssHeight: number, dpr?: number): void;
  requestRender(): void;
  renderNow(): void;
  retryWebGL2(): boolean;
  getTransform(): WaferViewportTransform | null;
  dispose(): void;
}

const DEFAULT_COLOR_BAR_OPTIONS: Required<WaferColorBarOptions> = /*#__PURE__*/ Object.freeze({
  visible: true,
  widthCss: 14,
  tickCount: 5,
  title: "",
});

export const DEFAULT_WAFER_STYLE: WaferStyle = /*#__PURE__*/ Object.freeze({
  background: "#0f172a",
  substrateFill: "#1e293b",
  substrateStroke: "#64748b",
  edgeExclusionStroke: "#94a3b8",
  dieBorderStroke: "#0f172a",
  dieBorderWidthPx: 1,
  showBorders: true,
  hoverStroke: "#f8fafc",
  focusStroke: "#38bdf8",
  selectionStroke: "#facc15",
  labelColor: "#0f172a",
  labelFontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
  legendTextColor: "#e2e8f0",
  colorBar: DEFAULT_COLOR_BAR_OPTIONS,
});

export const DEFAULT_WAFER_HYSTERESIS: WaferHysteresisConfig = /*#__PURE__*/ Object.freeze({
  upThreshold: 4000,
  downThreshold: 3000,
});
