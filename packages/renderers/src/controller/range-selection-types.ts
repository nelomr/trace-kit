import type { CrosshairSyncBus, RangeSyncPhase } from "@nmdevs/trace-kit-core";
import type { SpectrumEngineController } from "./types.js";

/** Explicit 5-state finite state machine for interactive range selection brushing. */
export type BrushState = "idle" | "armed" | "brushing" | "selected" | "cancelled";

/** Brush geometry mode (`"x"` full-height vertical band or `"xy"` 2D selection box). */
export type BrushMode = "x" | "xy";

/** Pointer trigger required to arm a brush inside the plot area. */
export type BrushTrigger = "alt" | "primary";

/** Typed cause emitted when a brush transitions through `"cancelled"` before settling to `"idle"`. */
export type BrushCancelReason =
  | "escape"
  | "pointer-cancel"
  | "lost-pointer-capture"
  | "sub-threshold"
  | "zero-extent"
  | "blur"
  | "disabled"
  | "programmatic"
  | "dispose";

/** Event delivered to `onStateChange` on every `BrushState` transition. */
export interface BrushStateChangeEvent {
  readonly previousState: BrushState;
  readonly state: BrushState;
  readonly cancelReason: BrushCancelReason | null;
}

/** Visual style configuration for `RangeSelectionOverlay`. */
export interface RangeSelectionStyle {
  readonly fillColor: string;
  readonly borderColor: string;
  readonly borderWidth: number;
  readonly brushingFillColor: string;
  readonly brushingBorderColor: string;
  readonly zIndex: number;
}

/**
 * Reusable live selection event passed to `onRangeChange`.
 * Consumers retaining values across frames MUST copy the fields they need.
 */
export interface RangeSelectionEvent {
  readonly active: boolean;
  readonly phase: RangeSyncPhase;
  readonly sourceId: string | null;
  /** `true` when this controller originated the range; `false` for remote broadcasts or inactive state. */
  readonly isLocal: boolean;
  /** Normalized binary64 physical lower X bound (`xMin < xMax` when active, `NaN` when inactive). */
  readonly xMin: number;
  /** Normalized binary64 physical upper X bound (`xMin < xMax` when active, `NaN` when inactive). */
  readonly xMax: number;
  /** Normalized lower Y bound (`yMin < yMax` when `hasY`, `NaN` otherwise). */
  readonly yMin: number;
  /** Normalized upper Y bound (`yMin < yMax` when `hasY`, `NaN` otherwise). */
  readonly yMax: number;
  readonly hasY: boolean;
  readonly seq: number;
}

/** Options accepted by `createRangeSelectionOverlay`. */
export interface RangeSelectionOverlayOptions {
  /** Host container into which `<div data-trace-kit-overlay="selection">` is appended as a trailing sibling. */
  readonly container: HTMLElement;
  /** Optional partial visual style overrides merged over `DEFAULT_RANGE_SELECTION_STYLE`. */
  readonly style?: Partial<RangeSelectionStyle>;
}

/** Compositor-layer `translate3d` range-selection sibling DOM overlay. */
export interface RangeSelectionOverlay {
  /** Mounted `<div data-trace-kit-overlay="selection">` root element (detached after `dispose()`). */
  readonly element: HTMLDivElement;
  /** Whether the overlay is currently visible. */
  readonly visible: boolean;
  /** Whether `dispose()` has been called. */
  readonly disposed: boolean;
  /** Updates the plot clipping rectangle in CSS pixels relative to `container`. Dirty-tracked. */
  setPlotRect(leftCss: number, topCss: number, widthCss: number, heightCss: number): void;
  /** Positions and sizes the selection band in plot-local CSS coordinates via `translate3d`. */
  setBand(
    relXCss: number,
    relYCss: number,
    widthCss: number,
    heightCss: number,
    phase: Exclude<RangeSyncPhase, "idle">,
  ): void;
  /** Merges and applies visual style updates in place without recreating overlay elements. */
  setStyle(style?: Partial<RangeSelectionStyle>): void;
  /** Hides the overlay root and selection band. */
  hide(): void;
  /** Idempotently removes the overlay root from `container`. */
  dispose(): void;
}

/** Options accepted by `createRangeSelectionController`. */
export interface RangeSelectionControllerOptions {
  readonly controller: SpectrumEngineController;
  readonly bus?: CrosshairSyncBus | null;
  readonly sourceId?: string;
  /** Local brush geometry mode (`"x"` default, or `"xy"`). */
  readonly mode?: BrushMode;
  /** How remote 2D (`hasY: true`) ranges project onto this chart (`"x"` default, or `"xy"`). */
  readonly syncMode?: BrushMode;
  /** Qualifying pointer trigger inside `"plot"`: `"alt"` (default) or `"primary"`. */
  readonly trigger?: BrushTrigger;
  /** Publish `"brushing"` previews to `bus` during drag (`true`, default) or commit-only (`false`). */
  readonly liveSync?: boolean;
  /** Minimum CSS drag displacement to promote `"armed"` -> `"brushing"`. Default: `4`. */
  readonly minBrushSizeCss?: number;
  /** Dismiss committed `"selected"` range on `Escape` when focused on `keyboardTarget`. Default: `true`. */
  readonly clearOnEscape?: boolean;
  /** Dismiss prior committed selection on a qualifying sub-threshold click. Default: `true`. */
  readonly clearOnClick?: boolean;
  /** Initial enabled state. Default: `true`. */
  readonly enabled?: boolean;
  /** Optional partial visual style overrides merged over `DEFAULT_RANGE_SELECTION_STYLE`. */
  readonly style?: Partial<RangeSelectionStyle>;
  /**
   * EventTarget receiving focus-scoped `Escape` to clear a committed selection.
   * Defaults to `controller.container` when `undefined`; pass `null` to skip attachment.
   */
  readonly keyboardTarget?: EventTarget | null | undefined;
  readonly onRangeChange?: (event: RangeSelectionEvent) => void;
  readonly onStateChange?: (event: BrushStateChangeEvent) => void;
  // Injectable test/platform seams:
  readonly scrollTarget?: EventTarget | null;
  readonly windowTarget?: EventTarget | null;
}

/** Framework-agnostic controller coordinating range brushing, `CrosshairSyncBus`, and `RangeSelectionOverlay`. */
export interface RangeSelectionController {
  readonly sourceId: string;
  readonly bus: CrosshairSyncBus | null;
  readonly state: BrushState;
  readonly mode: BrushMode;
  readonly syncMode: BrushMode;
  readonly trigger: BrushTrigger;
  readonly enabled: boolean;
  readonly active: boolean;
  readonly disposed: boolean;
  setEnabled(enabled: boolean): void;
  setBus(bus: CrosshairSyncBus | null): void;
  setMode(mode: BrushMode): void;
  setSyncMode(mode: BrushMode): void;
  setTrigger(trigger: BrushTrigger): void;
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
  ): void;
  /** Programmatically commits a normalized physical range; returns `false` on invalid input or after `dispose()`. */
  setRange(
    xMin: number,
    xMax: number,
    yMin?: number,
    yMax?: number,
    hasY?: boolean,
  ): boolean;
  /** Cancels any active drag or dismisses any active selection and clears the bus range unconditionally by default. */
  clear(all?: boolean): void;
  /** Aborts an in-progress `"armed"` or `"brushing"` drag with `reason` (default `"programmatic"`). */
  cancel(reason?: BrushCancelReason): void;
  /** Recomputes overlay pixel coordinates from current bus/local state and `controller.transform` (0 canvas repaints). */
  reposition(): void;
  /** Idempotent teardown: aborts active drag (`"dispose"`), clears owned bus range, removes listeners, removes overlay. */
  dispose(): void;
}
