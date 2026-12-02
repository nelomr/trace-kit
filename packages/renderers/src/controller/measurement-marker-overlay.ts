import type {
  MarkerOverlayEntry,
  MeasurementMarkerOverlay,
  MeasurementMarkerOverlayOptions,
  MeasurementMarkerStyle,
  MeasurementOverlayDeltaBar,
  MeasurementOverlayFwhmBar,
} from "./measurement-marker-types.js";

const OVERLAY_ATTR = "data-trace-kit-overlay";
const OVERLAY_ROLE = "markers";
const PART_ATTR = "data-trace-kit-marker";
const MARKER_ID_ATTR = "data-trace-kit-marker-id";
const MARKER_KIND_ATTR = "data-trace-kit-marker-kind";
const MARKER_SELECTED_ATTR = "data-trace-kit-marker-selected";

/**
 * Default compositor-layer styling for `MeasurementMarkerOverlay`
 * (`zIndex: 25 > CrosshairOverlay 20 > RangeSelectionOverlay 15`).
 */
export const DEFAULT_MEASUREMENT_MARKER_STYLE: Readonly<MeasurementMarkerStyle> = Object.freeze({
  lineColor: "rgba(251, 191, 36, 0.78)",
  selectedLineColor: "rgba(56, 189, 248, 0.95)",
  lineWidth: 1,
  lineStyle: "dashed",
  pinRadius: 5,
  pinFillColor: "#f59e0b",
  selectedPinFillColor: "#38bdf8",
  pinStrokeColor: "#0f172a",
  pinStrokeWidth: 1.5,
  badgeBackground: "rgba(15, 23, 42, 0.88)",
  selectedBadgeBackground: "rgba(14, 116, 144, 0.94)",
  badgeTextColor: "#f8fafc",
  badgeBorderColor: "rgba(251, 191, 36, 0.85)",
  deltaBarColor: "rgba(56, 189, 248, 0.9)",
  fwhmBarColor: "rgba(52, 211, 153, 0.92)",
  zIndex: 25,
});

interface MutableMarkerStyle {
  lineColor: string;
  selectedLineColor: string;
  lineWidth: number;
  lineStyle: "solid" | "dashed" | "dotted";
  pinRadius: number;
  pinFillColor: string;
  selectedPinFillColor: string;
  pinStrokeColor: string;
  pinStrokeWidth: number;
  badgeBackground: string;
  selectedBadgeBackground: string;
  badgeTextColor: string;
  badgeBorderColor: string;
  deltaBarColor: string;
  fwhmBarColor: string;
  zIndex: number;
}

interface PooledMarkerNodes {
  readonly line: HTMLDivElement;
  readonly pin: HTMLDivElement;
  readonly badge: HTMLDivElement;
  id: string;
  kind: string;
  label: string;
  selected: boolean;
  lineVisible: boolean;
  pinVisible: boolean;
  badgeVisible: boolean;
  color: string;
  relX: number;
  relY: number;
  badgeX: number;
  badgeY: number;
}

function resolveStyle(patch?: Partial<MeasurementMarkerStyle>): MutableMarkerStyle {
  return {
    lineColor: patch?.lineColor ?? DEFAULT_MEASUREMENT_MARKER_STYLE.lineColor,
    selectedLineColor:
      patch?.selectedLineColor ?? DEFAULT_MEASUREMENT_MARKER_STYLE.selectedLineColor,
    lineWidth: patch?.lineWidth ?? DEFAULT_MEASUREMENT_MARKER_STYLE.lineWidth,
    lineStyle: patch?.lineStyle ?? DEFAULT_MEASUREMENT_MARKER_STYLE.lineStyle,
    pinRadius: patch?.pinRadius ?? DEFAULT_MEASUREMENT_MARKER_STYLE.pinRadius,
    pinFillColor: patch?.pinFillColor ?? DEFAULT_MEASUREMENT_MARKER_STYLE.pinFillColor,
    selectedPinFillColor:
      patch?.selectedPinFillColor ?? DEFAULT_MEASUREMENT_MARKER_STYLE.selectedPinFillColor,
    pinStrokeColor: patch?.pinStrokeColor ?? DEFAULT_MEASUREMENT_MARKER_STYLE.pinStrokeColor,
    pinStrokeWidth: patch?.pinStrokeWidth ?? DEFAULT_MEASUREMENT_MARKER_STYLE.pinStrokeWidth,
    badgeBackground: patch?.badgeBackground ?? DEFAULT_MEASUREMENT_MARKER_STYLE.badgeBackground,
    selectedBadgeBackground:
      patch?.selectedBadgeBackground ?? DEFAULT_MEASUREMENT_MARKER_STYLE.selectedBadgeBackground,
    badgeTextColor: patch?.badgeTextColor ?? DEFAULT_MEASUREMENT_MARKER_STYLE.badgeTextColor,
    badgeBorderColor: patch?.badgeBorderColor ?? DEFAULT_MEASUREMENT_MARKER_STYLE.badgeBorderColor,
    deltaBarColor: patch?.deltaBarColor ?? DEFAULT_MEASUREMENT_MARKER_STYLE.deltaBarColor,
    fwhmBarColor: patch?.fwhmBarColor ?? DEFAULT_MEASUREMENT_MARKER_STYLE.fwhmBarColor,
    zIndex: patch?.zIndex ?? DEFAULT_MEASUREMENT_MARKER_STYLE.zIndex,
  };
}

function createBarElement(
  doc: Document,
  part: "delta-bar" | "fwhm-bar",
  color: string,
): HTMLDivElement {
  const el = doc.createElement("div");
  el.setAttribute(PART_ATTR, part);
  el.style.position = "absolute";
  el.style.left = "0";
  el.style.top = "0";
  el.style.height = "2px";
  el.style.width = "0";
  el.style.pointerEvents = "none";
  el.style.willChange = "transform";
  el.style.boxSizing = "border-box";
  el.style.backgroundColor = color;
  el.style.color = color;
  el.style.fontSize = "10px";
  el.style.lineHeight = "1";
  el.style.whiteSpace = "nowrap";
  el.style.display = "none";
  return el;
}

function createPooledMarkerNodes(doc: Document, style: MutableMarkerStyle): PooledMarkerNodes {
  const line = doc.createElement("div");
  line.setAttribute(PART_ATTR, "line");
  line.setAttribute(MARKER_ID_ATTR, "");
  line.setAttribute(MARKER_KIND_ATTR, "point");
  line.setAttribute(MARKER_SELECTED_ATTR, "false");
  line.style.position = "absolute";
  line.style.left = "0";
  line.style.top = "0";
  line.style.width = "0";
  line.style.height = "100%";
  line.style.pointerEvents = "none";
  line.style.willChange = "transform";
  line.style.boxSizing = "border-box";
  line.style.borderLeft = `${style.lineWidth}px ${style.lineStyle} ${style.lineColor}`;
  line.style.display = "none";

  const pin = doc.createElement("div");
  pin.setAttribute(PART_ATTR, "pin");
  pin.setAttribute(MARKER_ID_ATTR, "");
  pin.setAttribute(MARKER_KIND_ATTR, "point");
  pin.setAttribute(MARKER_SELECTED_ATTR, "false");
  pin.style.position = "absolute";
  pin.style.left = "0";
  pin.style.top = "0";
  pin.style.pointerEvents = "auto";
  pin.style.cursor = "ew-resize";
  pin.style.willChange = "transform";
  pin.style.boxSizing = "border-box";
  pin.style.borderRadius = "50%";
  const diameter = style.pinRadius * 2;
  pin.style.width = `${diameter}px`;
  pin.style.height = `${diameter}px`;
  pin.style.backgroundColor = style.pinFillColor;
  pin.style.border = `${style.pinStrokeWidth}px solid ${style.pinStrokeColor}`;
  pin.style.display = "none";

  const badge = doc.createElement("div");
  badge.setAttribute(PART_ATTR, "badge");
  badge.setAttribute(MARKER_ID_ATTR, "");
  badge.setAttribute(MARKER_KIND_ATTR, "point");
  badge.setAttribute(MARKER_SELECTED_ATTR, "false");
  badge.style.position = "absolute";
  badge.style.left = "0";
  badge.style.top = "0";
  badge.style.pointerEvents = "auto";
  badge.style.cursor = "ew-resize";
  badge.style.willChange = "transform";
  badge.style.boxSizing = "border-box";
  badge.style.padding = "1px 5px";
  badge.style.borderRadius = "3px";
  badge.style.fontSize = "10px";
  badge.style.fontWeight = "600";
  badge.style.lineHeight = "14px";
  badge.style.whiteSpace = "nowrap";
  badge.style.userSelect = "none";
  badge.style.backgroundColor = style.badgeBackground;
  badge.style.color = style.badgeTextColor;
  badge.style.border = `1px solid ${style.badgeBorderColor}`;
  badge.style.display = "none";

  return {
    line,
    pin,
    badge,
    id: "",
    kind: "point",
    label: "",
    selected: false,
    lineVisible: false,
    pinVisible: false,
    badgeVisible: false,
    color: "",
    relX: Number.NaN,
    relY: Number.NaN,
    badgeX: Number.NaN,
    badgeY: Number.NaN,
  };
}

class MeasurementMarkerOverlayImpl implements MeasurementMarkerOverlay {
  readonly #doc: Document;
  readonly #root: HTMLDivElement;
  readonly #clip: HTMLDivElement;
  readonly #deltaBar: HTMLDivElement;
  readonly #fwhmBar: HTMLDivElement;
  readonly #style: MutableMarkerStyle;
  readonly #slots: PooledMarkerNodes[] = [];

  #disposed = false;
  #rootVisible = false;
  #visibleMarkerCount = 0;

  #plotLeft = Number.NaN;
  #plotTop = Number.NaN;
  #plotWidth = Number.NaN;
  #plotHeight = Number.NaN;

  #deltaVisible = false;
  #deltaX = Number.NaN;
  #deltaY = Number.NaN;
  #deltaW = Number.NaN;
  #deltaLabel = "";

  #fwhmVisible = false;
  #fwhmX = Number.NaN;
  #fwhmY = Number.NaN;
  #fwhmW = Number.NaN;
  #fwhmLabel = "";

  constructor(options: MeasurementMarkerOverlayOptions) {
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

    const deltaBar = createBarElement(doc, "delta-bar", this.#style.deltaBarColor);
    const fwhmBar = createBarElement(doc, "fwhm-bar", this.#style.fwhmBarColor);

    clip.appendChild(deltaBar);
    clip.appendChild(fwhmBar);
    root.appendChild(clip);
    container.appendChild(root);

    this.#root = root;
    this.#clip = clip;
    this.#deltaBar = deltaBar;
    this.#fwhmBar = fwhmBar;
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

  syncMarkers(entries: readonly MarkerOverlayEntry[], count?: number): void {
    if (this.#disposed) return;
    const targetCount =
      count !== undefined
        ? count < entries.length
          ? count > 0
            ? count
            : 0
          : entries.length
        : entries.length;

    while (this.#slots.length < targetCount) {
      const slot = createPooledMarkerNodes(this.#doc, this.#style);
      this.#clip.appendChild(slot.line);
      this.#clip.appendChild(slot.pin);
      this.#clip.appendChild(slot.badge);
      this.#slots.push(slot);
    }

    const r = this.#style.pinRadius;
    let visibleCount = 0;

    for (let i = 0; i < targetCount; i += 1) {
      const entry = entries[i]!;
      const slot = this.#slots[i]!;

      if (!entry.visible || !Number.isFinite(entry.relXCss)) {
        this.#hideSlot(slot);
        continue;
      }

      visibleCount += 1;

      if (slot.id !== entry.id) {
        slot.id = entry.id;
        slot.line.setAttribute(MARKER_ID_ATTR, entry.id);
        slot.pin.setAttribute(MARKER_ID_ATTR, entry.id);
        slot.badge.setAttribute(MARKER_ID_ATTR, entry.id);
      }

      if (slot.kind !== entry.kind) {
        slot.kind = entry.kind;
        slot.line.setAttribute(MARKER_KIND_ATTR, entry.kind);
        slot.pin.setAttribute(MARKER_KIND_ATTR, entry.kind);
        slot.badge.setAttribute(MARKER_KIND_ATTR, entry.kind);
      }

      const customColor = entry.color ?? "";
      const selectionOrColorChanged = slot.selected !== entry.selected || slot.color !== customColor;
      if (selectionOrColorChanged) {
        slot.selected = entry.selected;
        slot.color = customColor;
        const selectedAttr = entry.selected ? "true" : "false";
        slot.line.setAttribute(MARKER_SELECTED_ATTR, selectedAttr);
        slot.pin.setAttribute(MARKER_SELECTED_ATTR, selectedAttr);
        slot.badge.setAttribute(MARKER_SELECTED_ATTR, selectedAttr);
        this.#applySlotColors(slot);
      }

      if (slot.label !== entry.label) {
        slot.label = entry.label;
        slot.badge.textContent = entry.label;
      }

      const xChanged = slot.relX !== entry.relXCss;
      if (xChanged) {
        slot.relX = entry.relXCss;
        slot.line.style.transform = `translate3d(${entry.relXCss}px, 0px, 0)`;
      }
      if (!slot.lineVisible) {
        slot.line.style.display = "block";
        slot.lineVisible = true;
      }

      const badgeX = entry.relXCss + 4;
      const badgeY = 4 + (i % 3) * 18;
      if (slot.badgeX !== badgeX || slot.badgeY !== badgeY) {
        slot.badgeX = badgeX;
        slot.badgeY = badgeY;
        slot.badge.style.transform = `translate3d(${badgeX}px, ${badgeY}px, 0)`;
      }
      if (!slot.badgeVisible) {
        slot.badge.style.display = "block";
        slot.badgeVisible = true;
      }

      if (entry.hasY && Number.isFinite(entry.relYCss)) {
        if (xChanged || slot.relY !== entry.relYCss || !slot.pinVisible) {
          slot.relY = entry.relYCss;
          slot.pin.style.transform = `translate3d(${entry.relXCss - r}px, ${entry.relYCss - r}px, 0)`;
        }
        if (!slot.pinVisible) {
          slot.pin.style.display = "block";
          slot.pinVisible = true;
        }
      } else if (slot.pinVisible) {
        slot.pin.style.display = "none";
        slot.pinVisible = false;
      }
    }

    for (let i = targetCount; i < this.#slots.length; i += 1) {
      this.#hideSlot(this.#slots[i]!);
    }

    this.#visibleMarkerCount = visibleCount;
    this.#syncRootVisibility();
  }

  setDeltaBar(bar: MeasurementOverlayDeltaBar | null): void {
    if (this.#disposed) return;
    if (
      bar === null ||
      !bar.visible ||
      !Number.isFinite(bar.x1Css) ||
      !Number.isFinite(bar.x2Css) ||
      !Number.isFinite(bar.yCss)
    ) {
      if (this.#deltaVisible) {
        this.#deltaBar.style.display = "none";
        this.#deltaVisible = false;
        this.#syncRootVisibility();
      }
      return;
    }

    const left = bar.x1Css <= bar.x2Css ? bar.x1Css : bar.x2Css;
    const width = Math.abs(bar.x2Css - bar.x1Css);
    if (left !== this.#deltaX || bar.yCss !== this.#deltaY) {
      this.#deltaX = left;
      this.#deltaY = bar.yCss;
      this.#deltaBar.style.transform = `translate3d(${left}px, ${bar.yCss}px, 0)`;
    }
    if (width !== this.#deltaW) {
      this.#deltaW = width;
      this.#deltaBar.style.width = `${width}px`;
    }
    const label = bar.label ?? "";
    if (label !== this.#deltaLabel) {
      this.#deltaLabel = label;
      this.#deltaBar.textContent = label;
    }
    if (!this.#deltaVisible) {
      this.#deltaBar.style.display = "block";
      this.#deltaVisible = true;
    }
    this.#syncRootVisibility();
  }

  setFwhmBar(bar: MeasurementOverlayFwhmBar | null): void {
    if (this.#disposed) return;
    if (
      bar === null ||
      !bar.visible ||
      !Number.isFinite(bar.leftXCss) ||
      !Number.isFinite(bar.rightXCss) ||
      !Number.isFinite(bar.halfLevelYCss)
    ) {
      if (this.#fwhmVisible) {
        this.#fwhmBar.style.display = "none";
        this.#fwhmVisible = false;
        this.#syncRootVisibility();
      }
      return;
    }

    const left = bar.leftXCss <= bar.rightXCss ? bar.leftXCss : bar.rightXCss;
    const width = Math.abs(bar.rightXCss - bar.leftXCss);
    if (left !== this.#fwhmX || bar.halfLevelYCss !== this.#fwhmY) {
      this.#fwhmX = left;
      this.#fwhmY = bar.halfLevelYCss;
      this.#fwhmBar.style.transform = `translate3d(${left}px, ${bar.halfLevelYCss}px, 0)`;
    }
    if (width !== this.#fwhmW) {
      this.#fwhmW = width;
      this.#fwhmBar.style.width = `${width}px`;
    }
    const label = bar.label ?? "";
    if (label !== this.#fwhmLabel) {
      this.#fwhmLabel = label;
      this.#fwhmBar.textContent = label;
    }
    if (!this.#fwhmVisible) {
      this.#fwhmBar.style.display = "block";
      this.#fwhmVisible = true;
    }
    this.#syncRootVisibility();
  }

  setStyle(patch?: Partial<MeasurementMarkerStyle>): void {
    if (this.#disposed || patch === undefined) return;
    const prevRadius = this.#style.pinRadius;
    if (patch.lineColor !== undefined) this.#style.lineColor = patch.lineColor;
    if (patch.selectedLineColor !== undefined) {
      this.#style.selectedLineColor = patch.selectedLineColor;
    }
    if (patch.lineWidth !== undefined) this.#style.lineWidth = patch.lineWidth;
    if (patch.lineStyle !== undefined) this.#style.lineStyle = patch.lineStyle;
    if (patch.pinRadius !== undefined) this.#style.pinRadius = patch.pinRadius;
    if (patch.pinFillColor !== undefined) this.#style.pinFillColor = patch.pinFillColor;
    if (patch.selectedPinFillColor !== undefined) {
      this.#style.selectedPinFillColor = patch.selectedPinFillColor;
    }
    if (patch.pinStrokeColor !== undefined) this.#style.pinStrokeColor = patch.pinStrokeColor;
    if (patch.pinStrokeWidth !== undefined) this.#style.pinStrokeWidth = patch.pinStrokeWidth;
    if (patch.badgeBackground !== undefined) this.#style.badgeBackground = patch.badgeBackground;
    if (patch.selectedBadgeBackground !== undefined) {
      this.#style.selectedBadgeBackground = patch.selectedBadgeBackground;
    }
    if (patch.badgeTextColor !== undefined) this.#style.badgeTextColor = patch.badgeTextColor;
    if (patch.badgeBorderColor !== undefined) {
      this.#style.badgeBorderColor = patch.badgeBorderColor;
    }
    if (patch.deltaBarColor !== undefined) this.#style.deltaBarColor = patch.deltaBarColor;
    if (patch.fwhmBarColor !== undefined) this.#style.fwhmBarColor = patch.fwhmBarColor;
    if (patch.zIndex !== undefined) this.#style.zIndex = patch.zIndex;

    this.#root.style.zIndex = String(this.#style.zIndex);
    this.#deltaBar.style.backgroundColor = this.#style.deltaBarColor;
    this.#deltaBar.style.color = this.#style.deltaBarColor;
    this.#fwhmBar.style.backgroundColor = this.#style.fwhmBarColor;
    this.#fwhmBar.style.color = this.#style.fwhmBarColor;

    const diameter = this.#style.pinRadius * 2;
    const pinBorder = `${this.#style.pinStrokeWidth}px solid ${this.#style.pinStrokeColor}`;
    const radiusChanged = prevRadius !== this.#style.pinRadius;

    for (let i = 0; i < this.#slots.length; i += 1) {
      const slot = this.#slots[i]!;
      slot.pin.style.width = `${diameter}px`;
      slot.pin.style.height = `${diameter}px`;
      slot.pin.style.border = pinBorder;
      slot.badge.style.color = this.#style.badgeTextColor;
      this.#applySlotColors(slot);
      if (radiusChanged && Number.isFinite(slot.relX) && Number.isFinite(slot.relY)) {
        const r = this.#style.pinRadius;
        slot.pin.style.transform = `translate3d(${slot.relX - r}px, ${slot.relY - r}px, 0)`;
      }
    }
  }

  hide(): void {
    if (this.#disposed) return;
    for (let i = 0; i < this.#slots.length; i += 1) {
      this.#hideSlot(this.#slots[i]!);
    }
    this.#visibleMarkerCount = 0;
    if (this.#deltaVisible) {
      this.#deltaBar.style.display = "none";
      this.#deltaVisible = false;
    }
    if (this.#fwhmVisible) {
      this.#fwhmBar.style.display = "none";
      this.#fwhmVisible = false;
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
    this.#visibleMarkerCount = 0;
    this.#deltaVisible = false;
    this.#fwhmVisible = false;
    this.#slots.length = 0;
    this.#root.remove();
  }

  #hideSlot(slot: PooledMarkerNodes): void {
    if (slot.lineVisible) {
      slot.line.style.display = "none";
      slot.lineVisible = false;
    }
    if (slot.pinVisible) {
      slot.pin.style.display = "none";
      slot.pinVisible = false;
    }
    if (slot.badgeVisible) {
      slot.badge.style.display = "none";
      slot.badgeVisible = false;
    }
  }

  #applySlotColors(slot: PooledMarkerNodes): void {
    const lineColor = slot.selected
      ? this.#style.selectedLineColor
      : slot.color.length > 0
        ? slot.color
        : this.#style.lineColor;
    const pinColor = slot.selected
      ? this.#style.selectedPinFillColor
      : slot.color.length > 0
        ? slot.color
        : this.#style.pinFillColor;
    const badgeBg = slot.selected
      ? this.#style.selectedBadgeBackground
      : this.#style.badgeBackground;
    const badgeBorder = slot.selected
      ? this.#style.selectedLineColor
      : slot.color.length > 0
        ? slot.color
        : this.#style.badgeBorderColor;

    slot.line.style.borderLeft = `${this.#style.lineWidth}px ${this.#style.lineStyle} ${lineColor}`;
    slot.pin.style.backgroundColor = pinColor;
    slot.badge.style.backgroundColor = badgeBg;
    slot.badge.style.border = `1px solid ${badgeBorder}`;
  }

  #syncRootVisibility(): void {
    const shouldShow = this.#visibleMarkerCount > 0 || this.#deltaVisible || this.#fwhmVisible;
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
 * Creates a compositor-layer sibling `<div data-trace-kit-overlay="markers">` inside
 * `options.container` at `zIndex: 25` with lazily pooled `translate3d` marker parts.
 */
export function createMeasurementMarkerOverlay(
  options: MeasurementMarkerOverlayOptions,
): MeasurementMarkerOverlay {
  return new MeasurementMarkerOverlayImpl(options);
}
