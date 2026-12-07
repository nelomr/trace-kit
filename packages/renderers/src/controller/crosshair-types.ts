import type { CrosshairSyncBus } from "@nmdevs/trace-kit-core";
import type { SpectrumEngineController } from "./types.js";

/** Synchronization mode controlling how remote bus updates map onto peer charts. */
export type CrosshairSyncMode = "x" | "xy";

/** Visual style configuration for `CrosshairOverlay` hairlines and snap dots. */
export interface CrosshairStyle {
  readonly lineColor: string;
  readonly lineWidth: number;
  readonly lineStyle: "solid" | "dashed" | "dotted";
  readonly dotRadius: number;
  readonly dotStrokeColor: string;
  readonly dotStrokeWidth: number;
  readonly zIndex: number;
}

/** Resolved pre-decimation nearest-sample entry delivered inside `CrosshairReadoutEvent`. */
export interface CrosshairReadoutEntry {
  readonly traceId: string;
  readonly yAxisId: string;
  readonly found: boolean;
  readonly sampleIndex: number;
  /** Binary64 physical X (`payload.xOrigin + payload.x[sampleIndex]`), or `NaN` when not found. */
  readonly x: number;
  /** Authoritative Y value (`payload.y[sampleIndex]`), or `NaN` on gap / not found. */
  readonly y: number;
  /** Signed physical distance `x - targetX`, or `NaN` when not found. */
  readonly dx: number;
  /** `true` when `found` is `true` and `!Number.isFinite(y)` (gap sentinel). */
  readonly isGap: boolean;
  /** `true` when the active X lies within both the visible X window and trace domain bounds. */
  readonly inBounds: boolean;
  /** Resolved CSS color for this trace's snap indicator. */
  readonly color: string;
}

/**
 * Reusable live readout event passed to `onReadout`.
 * Consumers retaining values across frames MUST copy the fields they need.
 */
export interface CrosshairReadoutEvent {
  readonly active: boolean;
  readonly sourceId: string | null;
  /** `true` when this controller originated the hover; `false` for remote broadcasts or inactive state. */
  readonly isLocal: boolean;
  /** Binary64 physical X (`NaN` when inactive). */
  readonly x: number;
  /** Cursor Y in the active chart's primary Y scale (`NaN` when inactive or `!hasY`). */
  readonly y: number;
  readonly hasY: boolean;
  /** Reusable scratch view of nearest-sample entries (`[0, entryCount)` are valid). */
  readonly entries: readonly CrosshairReadoutEntry[];
  /** Number of valid entries in `entries` (`0` when inactive or no data). */
  readonly entryCount: number;
}

/** Options accepted by `createCrosshairOverlay`. */
export interface CrosshairOverlayOptions {
  /** Host container into which `<div data-trace-kit-overlay="crosshair">` is appended as a trailing sibling. */
  readonly container: HTMLElement;
  /** Optional partial visual style overrides merged over `DEFAULT_CROSSHAIR_STYLE`. */
  readonly style?: Partial<CrosshairStyle>;
}

/** Compositor-layer `translate3d` hairline & pooled snap-dot sibling DOM overlay. */
export interface CrosshairOverlay {
  /** Mounted `<div data-trace-kit-overlay="crosshair">` root element (detached after `dispose()`). */
  readonly element: HTMLDivElement;
  /** Whether the overlay is currently visible. */
  readonly visible: boolean;
  /** Whether `dispose()` has been called. */
  readonly disposed: boolean;
  /** Updates the plot clipping rectangle in CSS pixels relative to `container`. Dirty-tracked. */
  setPlotRect(leftCss: number, topCss: number, widthCss: number, heightCss: number): void;
  /** Positions vertical and horizontal hairlines in plot-local CSS coordinates via `translate3d`. */
  setLines(
    showVertical: boolean,
    relXCss: number,
    showHorizontal: boolean,
    relYCss: number,
  ): void;
  /** Positions a pooled snap dot at `index` in plot-local CSS coordinates via `translate3d`. */
  setDot(index: number, relXCss: number, relYCss: number, color: string, traceId: string): void;
  /** Hides all pooled snap dots at indices `>= activeDotCount` and updates root visibility. */
  commitDots(activeDotCount: number): void;
  /** Merges and applies visual style updates in place without recreating overlay elements. */
  setStyle(style?: Partial<CrosshairStyle>): void;
  /** Hides the overlay root, hairlines, and all active snap dots. */
  hide(): void;
  /** Idempotently removes the overlay root from `container`. */
  dispose(): void;
}

/** Options accepted by `createCrosshairController`. */
export interface CrosshairControllerOptions {
  readonly controller: SpectrumEngineController;
  readonly bus?: CrosshairSyncBus | null;
  readonly sourceId?: string;
  /** `"x"` (default) syncs physical X only; `"xy"` also projects remote Y onto peer horizontal hairlines. */
  readonly syncMode?: CrosshairSyncMode;
  /** Snap vertical hairline & render snap dots on nearest authoritative sample(s). Default: `true`. */
  readonly snapToSample?: boolean;
  /**
   * Controls horizontal hairline visibility:
   * - `false`: never show horizontal hairline.
   * - `true`: show on local chart and on peer charts (`"xy"` projected Y, or primary snapped sample Y in `"x"` mode).
   * - `undefined` (default): show on local chart and on peer charts in `"xy"` mode; hidden on peer charts in `"x"` mode.
   */
  readonly showHorizontal?: boolean;
  /** Suppress crosshair emission and hide guides while `controller.gestureActive === true`. Default: `true`. */
  readonly hideDuringGesture?: boolean;
  /** Enable pointer capture and overlay rendering. Default: `true`. */
  readonly enabled?: boolean;
  readonly style?: Partial<CrosshairStyle>;
  readonly onReadout?: (event: CrosshairReadoutEvent) => void;
  // Injectable test/platform seams:
  readonly requestAnimationFrame?: (callback: FrameRequestCallback) => number;
  readonly cancelAnimationFrame?: (handle: number) => void;
  readonly scrollTarget?: EventTarget | null;
}

/** Framework-agnostic controller coordinating pointer hover, `CrosshairSyncBus`, and `CrosshairOverlay`. */
export interface CrosshairController {
  readonly sourceId: string;
  readonly bus: CrosshairSyncBus | null;
  readonly enabled: boolean;
  readonly syncMode: CrosshairSyncMode;
  readonly active: boolean;
  readonly disposed: boolean;
  setEnabled(enabled: boolean): void;
  setBus(bus: CrosshairSyncBus | null): void;
  setSyncMode(mode: CrosshairSyncMode): void;
  setOptions(
    patch: Partial<
      Pick<
        CrosshairControllerOptions,
        "syncMode" | "snapToSample" | "showHorizontal" | "hideDuringGesture" | "style" | "onReadout"
      >
    >,
  ): void;
  /** Recomputes overlay pixel coordinates from current bus/local state and `controller.transform` (0 canvas repaints). */
  reposition(): void;
  /** Clears active local crosshair state (and clears bus if owned by this `sourceId`). */
  clear(): void;
  /** Idempotent teardown: clears owned bus state, unsubscribes, removes listeners, cancels rAF, removes overlay. */
  dispose(): void;
}
