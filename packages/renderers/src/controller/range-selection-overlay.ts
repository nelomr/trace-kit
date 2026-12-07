import type { RangeSyncPhase } from "@nmdevs/trace-kit-core";
import type {
  RangeSelectionOverlay,
  RangeSelectionOverlayOptions,
  RangeSelectionStyle,
} from "./range-selection-types.js";

const OVERLAY_ATTR = "data-trace-kit-overlay";
const OVERLAY_ROLE = "selection";
const PART_ATTR = "data-trace-kit-selection";
const PHASE_ATTR = "data-trace-kit-selection-phase";

/** Default compositor-layer styling for `RangeSelectionOverlay` (`zIndex: 15 < CrosshairOverlay 20`). */
export const DEFAULT_RANGE_SELECTION_STYLE: Readonly<RangeSelectionStyle> = Object.freeze({
  fillColor: "rgba(56, 189, 248, 0.18)",
  borderColor: "rgba(56, 189, 248, 0.85)",
  borderWidth: 1,
  brushingFillColor: "rgba(56, 189, 248, 0.26)",
  brushingBorderColor: "rgba(125, 211, 252, 0.95)",
  zIndex: 15,
});

interface MutableRangeSelectionStyle {
  fillColor: string;
  borderColor: string;
  borderWidth: number;
  brushingFillColor: string;
  brushingBorderColor: string;
  zIndex: number;
}

function resolveStyle(patch?: Partial<RangeSelectionStyle>): MutableRangeSelectionStyle {
  return {
    fillColor: patch?.fillColor ?? DEFAULT_RANGE_SELECTION_STYLE.fillColor,
    borderColor: patch?.borderColor ?? DEFAULT_RANGE_SELECTION_STYLE.borderColor,
    borderWidth: patch?.borderWidth ?? DEFAULT_RANGE_SELECTION_STYLE.borderWidth,
    brushingFillColor:
      patch?.brushingFillColor ?? DEFAULT_RANGE_SELECTION_STYLE.brushingFillColor,
    brushingBorderColor:
      patch?.brushingBorderColor ?? DEFAULT_RANGE_SELECTION_STYLE.brushingBorderColor,
    zIndex: patch?.zIndex ?? DEFAULT_RANGE_SELECTION_STYLE.zIndex,
  };
}

class RangeSelectionOverlayImpl implements RangeSelectionOverlay {
  readonly #root: HTMLDivElement;
  readonly #clip: HTMLDivElement;
  readonly #band: HTMLDivElement;
  readonly #style: MutableRangeSelectionStyle;

  #disposed = false;
  #rootVisible = false;
  #bandVisible = false;
  #phase: Exclude<RangeSyncPhase, "idle"> = "committed";

  #plotLeft = Number.NaN;
  #plotTop = Number.NaN;
  #plotWidth = Number.NaN;
  #plotHeight = Number.NaN;

  #bandX = Number.NaN;
  #bandY = Number.NaN;
  #bandWidth = Number.NaN;
  #bandHeight = Number.NaN;

  constructor(options: RangeSelectionOverlayOptions) {
    const { container } = options;
    const doc = container.ownerDocument;
    this.#style = resolveStyle(options.style);

    const root = doc.createElement("div");
    root.setAttribute(OVERLAY_ATTR, OVERLAY_ROLE);
    root.style.position = "absolute";
    root.style.inset = "0";
    root.style.pointerEvents = "none";
    root.style.overflow = "hidden";
    root.style.zIndex = String(this.#style.zIndex);
    root.style.display = "none";

    const clip = doc.createElement("div");
    clip.setAttribute(PART_ATTR, "clip");
    clip.style.position = "absolute";
    clip.style.left = "0";
    clip.style.top = "0";
    clip.style.width = "0";
    clip.style.height = "0";
    clip.style.pointerEvents = "none";
    clip.style.overflow = "hidden";

    const band = doc.createElement("div");
    band.setAttribute(PART_ATTR, "band");
    band.setAttribute(PHASE_ATTR, "committed");
    band.style.position = "absolute";
    band.style.left = "0";
    band.style.top = "0";
    band.style.pointerEvents = "none";
    band.style.willChange = "transform";
    band.style.boxSizing = "border-box";
    band.style.display = "none";

    clip.appendChild(band);
    root.appendChild(clip);
    container.appendChild(root);

    this.#root = root;
    this.#clip = clip;
    this.#band = band;
    this.#applyPhaseStyle();
  }

  get element(): HTMLDivElement {
    return this.#root;
  }

  get visible(): boolean {
    return this.#rootVisible;
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  setPlotRect(leftCss: number, topCss: number, widthCss: number, heightCss: number): void {
    if (this.#disposed) return;
    const safeW = widthCss > 0 ? widthCss : 0;
    const safeH = heightCss > 0 ? heightCss : 0;
    if (
      leftCss === this.#plotLeft &&
      topCss === this.#plotTop &&
      safeW === this.#plotWidth &&
      safeH === this.#plotHeight
    ) {
      return;
    }
    this.#plotLeft = leftCss;
    this.#plotTop = topCss;
    this.#plotWidth = safeW;
    this.#plotHeight = safeH;
    this.#clip.style.left = `${leftCss}px`;
    this.#clip.style.top = `${topCss}px`;
    this.#clip.style.width = `${safeW}px`;
    this.#clip.style.height = `${safeH}px`;
  }

  setBand(
    relXCss: number,
    relYCss: number,
    widthCss: number,
    heightCss: number,
    phase: Exclude<RangeSyncPhase, "idle">,
  ): void {
    if (this.#disposed) return;
    if (
      !Number.isFinite(relXCss) ||
      !Number.isFinite(relYCss) ||
      !Number.isFinite(widthCss) ||
      !Number.isFinite(heightCss) ||
      widthCss < 0 ||
      heightCss < 0
    ) {
      this.hide();
      return;
    }

    if (relXCss !== this.#bandX || relYCss !== this.#bandY) {
      this.#bandX = relXCss;
      this.#bandY = relYCss;
      this.#band.style.transform = `translate3d(${relXCss}px, ${relYCss}px, 0)`;
    }
    const safeW = widthCss > 0 ? widthCss : 0;
    const safeH = heightCss > 0 ? heightCss : 0;
    if (safeW !== this.#bandWidth) {
      this.#bandWidth = safeW;
      this.#band.style.width = `${safeW}px`;
    }
    if (safeH !== this.#bandHeight) {
      this.#bandHeight = safeH;
      this.#band.style.height = `${safeH}px`;
    }
    if (phase !== this.#phase) {
      this.#phase = phase;
      this.#band.setAttribute(PHASE_ATTR, phase);
      this.#applyPhaseStyle();
    }
    if (!this.#bandVisible) {
      this.#band.style.display = "block";
      this.#bandVisible = true;
    }
    if (!this.#rootVisible) {
      this.#root.style.display = "block";
      this.#rootVisible = true;
    }
  }

  setStyle(patch?: Partial<RangeSelectionStyle>): void {
    if (this.#disposed || patch === undefined) return;
    if (patch.fillColor !== undefined) this.#style.fillColor = patch.fillColor;
    if (patch.borderColor !== undefined) this.#style.borderColor = patch.borderColor;
    if (patch.borderWidth !== undefined) this.#style.borderWidth = patch.borderWidth;
    if (patch.brushingFillColor !== undefined) {
      this.#style.brushingFillColor = patch.brushingFillColor;
    }
    if (patch.brushingBorderColor !== undefined) {
      this.#style.brushingBorderColor = patch.brushingBorderColor;
    }
    if (patch.zIndex !== undefined) this.#style.zIndex = patch.zIndex;

    this.#root.style.zIndex = String(this.#style.zIndex);
    this.#applyPhaseStyle();
  }

  hide(): void {
    if (this.#disposed) return;
    if (this.#bandVisible) {
      this.#band.style.display = "none";
      this.#bandVisible = false;
    }
    if (this.#rootVisible) {
      this.#root.style.display = "none";
      this.#rootVisible = false;
    }
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#rootVisible = false;
    this.#bandVisible = false;
    this.#root.remove();
  }

  #applyPhaseStyle(): void {
    const isBrushing = this.#phase === "brushing";
    this.#band.style.backgroundColor = isBrushing
      ? this.#style.brushingFillColor
      : this.#style.fillColor;
    this.#band.style.border = `${this.#style.borderWidth}px solid ${
      isBrushing ? this.#style.brushingBorderColor : this.#style.borderColor
    }`;
  }
}

/**
 * Creates a compositor-layer sibling `<div data-trace-kit-overlay="selection">` inside
 * `options.container` with plot-clipped `translate3d` positioning and dirty-tracked phase styles.
 */
export function createRangeSelectionOverlay(
  options: RangeSelectionOverlayOptions,
): RangeSelectionOverlay {
  return new RangeSelectionOverlayImpl(options);
}
