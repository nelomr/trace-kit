import type {
  CrosshairOverlay,
  CrosshairOverlayOptions,
  CrosshairStyle,
} from "./crosshair-types.js";

const OVERLAY_ATTR = "data-trace-kit-overlay";
const OVERLAY_ROLE = "crosshair";
const PART_ATTR = "data-trace-kit-crosshair";
const TRACE_ID_ATTR = "data-trace-kit-trace-id";

/** Default compositor-layer styling for `CrosshairOverlay` hairlines and snap dots. */
export const DEFAULT_CROSSHAIR_STYLE: Readonly<CrosshairStyle> = Object.freeze({
  lineColor: "rgba(148, 163, 184, 0.75)",
  lineWidth: 1,
  lineStyle: "dashed",
  dotRadius: 4,
  dotStrokeColor: "#0f172a",
  dotStrokeWidth: 1.5,
  zIndex: 20,
});

interface MutableCrosshairStyle {
  lineColor: string;
  lineWidth: number;
  lineStyle: "solid" | "dashed" | "dotted";
  dotRadius: number;
  dotStrokeColor: string;
  dotStrokeWidth: number;
  zIndex: number;
}

interface PooledDot {
  readonly element: HTMLDivElement;
  visible: boolean;
  color: string;
  traceId: string;
  relX: number;
  relY: number;
}

function resolveStyle(patch?: Partial<CrosshairStyle>): MutableCrosshairStyle {
  return {
    lineColor: patch?.lineColor ?? DEFAULT_CROSSHAIR_STYLE.lineColor,
    lineWidth: patch?.lineWidth ?? DEFAULT_CROSSHAIR_STYLE.lineWidth,
    lineStyle: patch?.lineStyle ?? DEFAULT_CROSSHAIR_STYLE.lineStyle,
    dotRadius: patch?.dotRadius ?? DEFAULT_CROSSHAIR_STYLE.dotRadius,
    dotStrokeColor: patch?.dotStrokeColor ?? DEFAULT_CROSSHAIR_STYLE.dotStrokeColor,
    dotStrokeWidth: patch?.dotStrokeWidth ?? DEFAULT_CROSSHAIR_STYLE.dotStrokeWidth,
    zIndex: patch?.zIndex ?? DEFAULT_CROSSHAIR_STYLE.zIndex,
  };
}

function createLineElement(
  doc: Document,
  kind: "v" | "h",
  style: MutableCrosshairStyle,
): HTMLDivElement {
  const el = doc.createElement("div");
  el.setAttribute(PART_ATTR, kind);
  el.style.position = "absolute";
  el.style.left = "0";
  el.style.top = "0";
  el.style.pointerEvents = "none";
  el.style.willChange = "transform";
  el.style.boxSizing = "border-box";
  el.style.display = "none";
  if (kind === "v") {
    el.style.width = "0";
    el.style.height = "100%";
    el.style.borderLeft = `${style.lineWidth}px ${style.lineStyle} ${style.lineColor}`;
  } else {
    el.style.height = "0";
    el.style.width = "100%";
    el.style.borderTop = `${style.lineWidth}px ${style.lineStyle} ${style.lineColor}`;
  }
  return el;
}

function createDotElement(doc: Document, style: MutableCrosshairStyle): HTMLDivElement {
  const el = doc.createElement("div");
  el.setAttribute(PART_ATTR, "dot");
  el.style.position = "absolute";
  el.style.left = "0";
  el.style.top = "0";
  el.style.pointerEvents = "none";
  el.style.willChange = "transform";
  el.style.boxSizing = "border-box";
  el.style.borderRadius = "50%";
  const diameter = style.dotRadius * 2;
  el.style.width = `${diameter}px`;
  el.style.height = `${diameter}px`;
  el.style.border = `${style.dotStrokeWidth}px solid ${style.dotStrokeColor}`;
  el.style.display = "none";
  return el;
}

class CrosshairOverlayImpl implements CrosshairOverlay {
  readonly #doc: Document;
  readonly #root: HTMLDivElement;
  readonly #clip: HTMLDivElement;
  readonly #vLine: HTMLDivElement;
  readonly #hLine: HTMLDivElement;
  readonly #style: MutableCrosshairStyle;
  readonly #dots: PooledDot[] = [];

  #disposed = false;
  #rootVisible = false;
  #vVisible = false;
  #hVisible = false;
  #activeDotCount = 0;

  #vRelX = Number.NaN;
  #hRelY = Number.NaN;

  #plotLeft = Number.NaN;
  #plotTop = Number.NaN;
  #plotWidth = Number.NaN;
  #plotHeight = Number.NaN;

  constructor(options: CrosshairOverlayOptions) {
    const { container } = options;
    const doc = container.ownerDocument;
    this.#doc = doc;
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

    const vLine = createLineElement(doc, "v", this.#style);
    const hLine = createLineElement(doc, "h", this.#style);

    clip.appendChild(vLine);
    clip.appendChild(hLine);
    root.appendChild(clip);
    container.appendChild(root);

    this.#root = root;
    this.#clip = clip;
    this.#vLine = vLine;
    this.#hLine = hLine;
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

  setLines(
    showVertical: boolean,
    relXCss: number,
    showHorizontal: boolean,
    relYCss: number,
  ): void {
    if (this.#disposed) return;

    if (showVertical && Number.isFinite(relXCss)) {
      if (relXCss !== this.#vRelX) {
        this.#vRelX = relXCss;
        this.#vLine.style.transform = `translate3d(${relXCss}px, 0px, 0)`;
      }
      if (!this.#vVisible) {
        this.#vLine.style.display = "block";
        this.#vVisible = true;
      }
    } else if (this.#vVisible) {
      this.#vLine.style.display = "none";
      this.#vVisible = false;
    }

    if (showHorizontal && Number.isFinite(relYCss)) {
      if (relYCss !== this.#hRelY) {
        this.#hRelY = relYCss;
        this.#hLine.style.transform = `translate3d(0px, ${relYCss}px, 0)`;
      }
      if (!this.#hVisible) {
        this.#hLine.style.display = "block";
        this.#hVisible = true;
      }
    } else if (this.#hVisible) {
      this.#hLine.style.display = "none";
      this.#hVisible = false;
    }

    this.#syncRootVisibility();
  }

  setDot(index: number, relXCss: number, relYCss: number, color: string, traceId: string): void {
    if (this.#disposed || index < 0) return;

    while (this.#dots.length <= index) {
      const element = createDotElement(this.#doc, this.#style);
      this.#clip.appendChild(element);
      this.#dots.push({
        element,
        visible: false,
        color: "",
        traceId: "",
        relX: Number.NaN,
        relY: Number.NaN,
      });
    }

    const slot = this.#dots[index]!;
    if (slot.color !== color) {
      slot.color = color;
      slot.element.style.backgroundColor = color;
    }
    if (slot.traceId !== traceId) {
      slot.traceId = traceId;
      slot.element.setAttribute(TRACE_ID_ATTR, traceId);
    }
    if (slot.relX !== relXCss || slot.relY !== relYCss) {
      slot.relX = relXCss;
      slot.relY = relYCss;
      const r = this.#style.dotRadius;
      slot.element.style.transform = `translate3d(${relXCss - r}px, ${relYCss - r}px, 0)`;
    }
    if (!slot.visible) {
      slot.element.style.display = "block";
      slot.visible = true;
    }
  }

  commitDots(activeDotCount: number): void {
    if (this.#disposed) return;
    const count = activeDotCount > 0 ? activeDotCount : 0;
    for (let i = count; i < this.#dots.length; i += 1) {
      const slot = this.#dots[i]!;
      if (slot.visible) {
        slot.element.style.display = "none";
        slot.visible = false;
      }
    }
    this.#activeDotCount = count;
    this.#syncRootVisibility();
  }

  setStyle(patch?: Partial<CrosshairStyle>): void {
    if (this.#disposed || patch === undefined) return;
    const prevRadius = this.#style.dotRadius;
    if (patch.lineColor !== undefined) this.#style.lineColor = patch.lineColor;
    if (patch.lineWidth !== undefined) this.#style.lineWidth = patch.lineWidth;
    if (patch.lineStyle !== undefined) this.#style.lineStyle = patch.lineStyle;
    if (patch.dotRadius !== undefined) this.#style.dotRadius = patch.dotRadius;
    if (patch.dotStrokeColor !== undefined) this.#style.dotStrokeColor = patch.dotStrokeColor;
    if (patch.dotStrokeWidth !== undefined) this.#style.dotStrokeWidth = patch.dotStrokeWidth;
    if (patch.zIndex !== undefined) this.#style.zIndex = patch.zIndex;

    this.#root.style.zIndex = String(this.#style.zIndex);
    this.#vLine.style.borderLeft = `${this.#style.lineWidth}px ${this.#style.lineStyle} ${this.#style.lineColor}`;
    this.#hLine.style.borderTop = `${this.#style.lineWidth}px ${this.#style.lineStyle} ${this.#style.lineColor}`;

    const diameter = this.#style.dotRadius * 2;
    const border = `${this.#style.dotStrokeWidth}px solid ${this.#style.dotStrokeColor}`;
    const radiusChanged = prevRadius !== this.#style.dotRadius;
    for (let i = 0; i < this.#dots.length; i += 1) {
      const slot = this.#dots[i]!;
      slot.element.style.width = `${diameter}px`;
      slot.element.style.height = `${diameter}px`;
      slot.element.style.border = border;
      if (radiusChanged && Number.isFinite(slot.relX) && Number.isFinite(slot.relY)) {
        const r = this.#style.dotRadius;
        slot.element.style.transform = `translate3d(${slot.relX - r}px, ${slot.relY - r}px, 0)`;
      }
    }
  }

  hide(): void {
    if (this.#disposed) return;
    if (this.#vVisible) {
      this.#vLine.style.display = "none";
      this.#vVisible = false;
    }
    if (this.#hVisible) {
      this.#hLine.style.display = "none";
      this.#hVisible = false;
    }
    for (let i = 0; i < this.#dots.length; i += 1) {
      const slot = this.#dots[i]!;
      if (slot.visible) {
        slot.element.style.display = "none";
        slot.visible = false;
      }
    }
    this.#activeDotCount = 0;
    if (this.#rootVisible) {
      this.#root.style.display = "none";
      this.#rootVisible = false;
    }
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#rootVisible = false;
    this.#vVisible = false;
    this.#hVisible = false;
    this.#activeDotCount = 0;
    this.#dots.length = 0;
    this.#root.remove();
  }

  #syncRootVisibility(): void {
    const shouldShow = this.#vVisible || this.#hVisible || this.#activeDotCount > 0;
    if (shouldShow && !this.#rootVisible) {
      this.#root.style.display = "block";
      this.#rootVisible = true;
    } else if (!shouldShow && this.#rootVisible) {
      this.#root.style.display = "none";
      this.#rootVisible = false;
    }
  }
}

/**
 * Creates a compositor-layer sibling `<div data-trace-kit-overlay="crosshair">` inside
 * `options.container` with plot-clipped `translate3d` hairlines and lazily pooled snap dots.
 */
export function createCrosshairOverlay(options: CrosshairOverlayOptions): CrosshairOverlay {
  return new CrosshairOverlayImpl(options);
}
