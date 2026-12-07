import type {
  CreateMarkerAnchorOptions,
  CrosshairSyncBus,
  EvaluatedMarker,
  MarkerAnchor,
  MarkerDeltaOptions,
  MarkerDeltaResult,
  MarkerKind,
  OpticalFsrOptions,
  OpticalFsrResult,
  OpticalFwhmOptions,
  OpticalFwhmResult,
  OpticalQFactorOptions,
  OpticalQFactorResult,
  PeakDetectionOptions,
  PeakDetectionResult,
  PeakPolarity,
} from "@nmdevs/trace-kit-core";
import type { SpectrumEngineController } from "./types.js";

/** Compositor-layer styling for `MeasurementMarkerOverlay` (default `zIndex: 25`). */
export interface MeasurementMarkerStyle {
  readonly lineColor: string;
  readonly selectedLineColor: string;
  readonly lineWidth: number;
  readonly lineStyle: "solid" | "dashed" | "dotted";
  readonly pinRadius: number;
  readonly pinFillColor: string;
  readonly selectedPinFillColor: string;
  readonly pinStrokeColor: string;
  readonly pinStrokeWidth: number;
  readonly badgeBackground: string;
  readonly selectedBadgeBackground: string;
  readonly badgeTextColor: string;
  readonly badgeBorderColor: string;
  readonly deltaBarColor: string;
  readonly fwhmBarColor: string;
  readonly zIndex: number;
}

/** Projected plot-relative CSS geometry for one pooled marker slot in `MeasurementMarkerOverlay`. */
export interface MarkerOverlayEntry {
  readonly id: string;
  readonly kind: MarkerKind;
  readonly label: string;
  readonly selected: boolean;
  readonly visible: boolean;
  /** X coordinate in CSS pixels relative to the plot clip box origin. */
  readonly relXCss: number;
  /** Y coordinate in CSS pixels relative to the plot clip box origin (`NaN` when off-axis or on a gap). */
  readonly relYCss: number;
  readonly hasY: boolean;
  readonly color?: string;
}

/** Projected plot-relative CSS geometry for the pairwise delta connector bar. */
export interface MeasurementOverlayDeltaBar {
  readonly visible: boolean;
  readonly x1Css: number;
  readonly x2Css: number;
  readonly yCss: number;
  readonly label?: string;
}

/** Projected plot-relative CSS geometry for the active optical FWHM span bar. */
export interface MeasurementOverlayFwhmBar {
  readonly visible: boolean;
  readonly leftXCss: number;
  readonly rightXCss: number;
  readonly halfLevelYCss: number;
  readonly label?: string;
}

export interface MeasurementMarkerOverlayOptions {
  readonly container: HTMLElement;
  readonly style?: Partial<MeasurementMarkerStyle>;
}

/**
 * Compositor-layer sibling `<div data-trace-kit-overlay="markers">` mounted at `zIndex: 25`
 * above `CrosshairOverlay` (`20`) and `RangeSelectionOverlay` (`15`).
 * Positions all pooled marker nodes exclusively via `translate3d` with zero canvas repaints.
 */
export interface MeasurementMarkerOverlay {
  readonly element: HTMLDivElement;
  readonly visible: boolean;
  readonly disposed: boolean;
  setPlotRect(leftCss: number, topCss: number, widthCss: number, heightCss: number): void;
  syncMarkers(entries: readonly MarkerOverlayEntry[], count?: number): void;
  setDeltaBar(bar: MeasurementOverlayDeltaBar | null): void;
  setFwhmBar(bar: MeasurementOverlayFwhmBar | null): void;
  setStyle(patch?: Partial<MeasurementMarkerStyle>): void;
  hide(): void;
  dispose(): void;
}

/** Interactive click-placement policy. Defaults to `"manual"` so plot clicks are never hijacked. */
export type MarkerPlacementTrigger = "manual" | "mod-click" | "click";

export interface MarkerDragEvent {
  readonly phase: "start" | "move" | "end" | "cancel";
  readonly markerId: string;
  readonly x: number;
  readonly y: number;
  readonly found: boolean;
  readonly isGap: boolean;
}

export interface MeasurementMarkerChangeEvent {
  readonly reason:
    | "add"
    | "update"
    | "remove"
    | "clear"
    | "select"
    | "delta-pair"
    | "drag"
    | "step"
    | "sync";
  readonly markerId: string | null;
  readonly markers: readonly EvaluatedMarker[];
  readonly selectedMarkerId: string | null;
  readonly deltaPair: readonly [string | null, string | null];
}

export interface MeasurementMarkerControllerOptions {
  readonly controller: SpectrumEngineController;
  /** Optional sync bus observed read-only for Step 13.3 brushed-range window integration. */
  readonly bus?: CrosshairSyncBus;
  readonly enabled?: boolean;
  /** Default: `"manual"` — never intercepts canvas clicks unless opted in. */
  readonly placementTrigger?: MarkerPlacementTrigger;
  /** Default: `16`. Caps interactive marker count cleanly. */
  readonly maxMarkers?: number;
  /** Focus-scoped keyboard target for `[`/`]` stepping and `Delete`/`Backspace` removal. Defaults to `controller.container`; pass `null` to skip. */
  readonly keyboardTarget?: EventTarget | null;
  /** Optional scroll target used to invalidate cached container rect. Defaults to `window`. */
  readonly scrollTarget?: EventTarget | null;
  /** Optional window target used to abort an active pin drag on blur. Defaults to `window`. */
  readonly windowTarget?: EventTarget | null;
  readonly style?: Partial<MeasurementMarkerStyle>;
  readonly onChange?: (event: MeasurementMarkerChangeEvent) => void;
  readonly onDrag?: (event: MarkerDragEvent) => void;
}

export interface MeasurementMarkerController {
  readonly overlay: MeasurementMarkerOverlay;
  readonly enabled: boolean;
  readonly placementTrigger: MarkerPlacementTrigger;
  readonly dragging: boolean;
  readonly disposed: boolean;
  setEnabled(enabled: boolean): void;
  setPlacementTrigger(trigger: MarkerPlacementTrigger): void;
  addMarker(anchor: MarkerAnchor | CreateMarkerAnchorOptions): EvaluatedMarker;
  updateMarker(
    id: string,
    patch: Partial<Pick<MarkerAnchor, "x" | "traceId" | "kind" | "label" | "referenceMarkerId">>,
  ): EvaluatedMarker | null;
  removeMarker(id: string): boolean;
  clearMarkers(): void;
  selectMarker(id: string | null): void;
  getSelectedMarkerId(): string | null;
  setDeltaPair(firstId: string | null, secondId: string | null): void;
  getMarkers(): readonly EvaluatedMarker[];
  getMarker(id: string): EvaluatedMarker | null;
  getDelta(options?: MarkerDeltaOptions): Readonly<MarkerDeltaResult> | null;
  detectPeaks(
    options?: PeakDetectionOptions & {
      readonly traceId?: string | null;
      readonly useBrushedRange?: boolean;
    },
  ): PeakDetectionResult;
  detectPeaksInRange(
    options?: PeakDetectionOptions & {
      readonly traceId?: string | null;
      readonly xMin?: number;
      readonly xMax?: number;
    },
  ): PeakDetectionResult;
  stepMarker(
    id: string,
    direction: 1 | -1,
    options?: PeakDetectionOptions & { readonly useBrushedRange?: boolean },
  ): EvaluatedMarker | null;
  extractFwhm(
    id: string,
    options?: OpticalFwhmOptions & {
      readonly polarity?: PeakPolarity;
      readonly showOverlayBar?: boolean;
    },
  ): OpticalFwhmResult | null;
  extractQFactor(
    id: string,
    options?: OpticalQFactorOptions &
      OpticalFwhmOptions & {
        readonly polarity?: PeakPolarity;
        readonly showOverlayBar?: boolean;
      },
  ): OpticalQFactorResult | null;
  extractFsr(
    options?: OpticalFsrOptions &
      PeakDetectionOptions & {
        readonly traceId?: string | null;
        readonly useBrushedRange?: boolean;
      },
  ): OpticalFsrResult;
  reposition(): void;
  sync(): void;
  dispose(): void;
}
