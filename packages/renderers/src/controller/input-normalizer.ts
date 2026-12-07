import {
  AXIS_MASK_NONE,
  AXIS_MASK_X,
  AXIS_MASK_XY,
  AXIS_MASK_Y,
  isInsidePlotArea,
  type AxisMask,
  type ViewportTransform,
} from "@nmdevs/trace-kit-core";
import type { PointerRegion, WheelZoomAxis } from "./interaction-types.js";

/** Default CSS pixel height per discrete line for `DOM_DELTA_LINE` wheel events. */
export const DEFAULT_WHEEL_LINE_HEIGHT_PX = 32;
/** Default fallback page height in CSS pixels for `DOM_DELTA_PAGE` when viewport height is invalid. */
export const DEFAULT_WHEEL_PAGE_FALLBACK_PX = 800;
/** Maximum absolute normalized CSS pixel delta per wheel event. */
export const MAX_WHEEL_DELTA_PX = 400;
/** Default exponential wheel sensitivity (`factor = exp(deltaPx * sensitivity)`). */
export const DEFAULT_WHEEL_SENSITIVITY = 0.001;
/** Default minimum CSS pixel displacement to promote box-zoom from `"pending"` to `"active"`. */
export const DEFAULT_MIN_BOX_SIZE_CSS = 4;
/** Default trailing settle debounce duration in milliseconds for wheel bursts. */
export const DEFAULT_SETTLE_DEBOUNCE_MS = 120;
/** Default fraction of visible span panned on unmodified `Arrow*` keys (10%). */
export const DEFAULT_KEYBOARD_PAN_FRACTION = 0.1;
/** Default fraction of visible span panned on `Shift+Arrow*` fine precision keys (2%). */
export const DEFAULT_KEYBOARD_FINE_PAN_FRACTION = 0.02;
/** Default zoom-in multiplicative factor on `+`/`=` keys (`0.8x`). */
export const DEFAULT_KEYBOARD_ZOOM_IN_FACTOR = 0.8;
/** Default zoom-out multiplicative factor on `-`/`_` keys (`1.25x`). */
export const DEFAULT_KEYBOARD_ZOOM_OUT_FACTOR = 1.25;

/** Normalized viewport action produced by a focus-scoped keyboard shortcut. */
export type KeyboardViewportAction =
  | { readonly kind: "pan"; readonly fractionX: number; readonly fractionY: number }
  | { readonly kind: "zoom"; readonly factorX: number; readonly factorY: number }
  | { readonly kind: "reset" }
  | { readonly kind: "cancel" };

const DOM_DELTA_LINE = 1;
const DOM_DELTA_PAGE = 2;

/**
 * Partitions a device-pixel coordinate `(deviceX, deviceY)` into one of four mutually disjoint
 * regions against `transform`: `"plot"`, `"x-gutter"`, `"y-gutter"`, or `"outside"`.
 */
export function classifyPointerRegion(
  transform: ViewportTransform,
  deviceX: number,
  deviceY: number,
): PointerRegion {
  if (!Number.isFinite(deviceX) || !Number.isFinite(deviceY)) {
    return "outside";
  }
  if (isInsidePlotArea(transform, deviceX, deviceY)) {
    return "plot";
  }
  const plotRight = transform.plotLeft + transform.plotWidth;
  const plotBottom = transform.plotTop + transform.plotHeight;
  if (
    deviceY > plotBottom &&
    deviceY <= transform.deviceHeight &&
    deviceX >= transform.plotLeft &&
    deviceX <= plotRight
  ) {
    return "x-gutter";
  }
  if (
    deviceX >= 0 &&
    deviceX < transform.plotLeft &&
    deviceY >= transform.plotTop &&
    deviceY <= plotBottom
  ) {
    return "y-gutter";
  }
  return "outside";
}

/**
 * Normalizes cross-browser wheel deltas (`DOM_DELTA_PIXEL`, `DOM_DELTA_LINE`, `DOM_DELTA_PAGE`,
 * and macOS `Shift + Wheel` `deltaX` remapping) into clamped CSS pixels in
 * `[-MAX_WHEEL_DELTA_PX, +MAX_WHEEL_DELTA_PX]`.
 */
export function normalizeWheelDeltaPx(
  deltaX: number,
  deltaY: number,
  deltaMode: number,
  shiftKey: boolean,
  pageHeightCss: number,
): number {
  const raw = shiftKey
    ? Math.abs(deltaY) >= Math.abs(deltaX)
      ? deltaY
      : deltaX
    : deltaY;
  if (!Number.isFinite(raw) || raw === 0) {
    return 0;
  }

  let px: number;
  if (deltaMode === DOM_DELTA_LINE) {
    px = raw * DEFAULT_WHEEL_LINE_HEIGHT_PX;
  } else if (deltaMode === DOM_DELTA_PAGE) {
    const pageHeight =
      Number.isFinite(pageHeightCss) && pageHeightCss > 0
        ? pageHeightCss
        : DEFAULT_WHEEL_PAGE_FALLBACK_PX;
    px = raw * pageHeight;
  } else {
    px = raw;
  }

  if (!Number.isFinite(px)) {
    return 0;
  }
  if (px > MAX_WHEEL_DELTA_PX) {
    return MAX_WHEEL_DELTA_PX;
  }
  if (px < -MAX_WHEEL_DELTA_PX) {
    return -MAX_WHEEL_DELTA_PX;
  }
  return px;
}

/**
 * Resolves the active `AxisMask` for a wheel zoom event given the hit-tested `region`,
 * configured `wheelAxis`, `gutterInteraction` flag, and `altKey`/`shiftKey` modifiers.
 */
export function resolveWheelAxisMask(
  region: PointerRegion,
  wheelAxis: WheelZoomAxis,
  gutterInteraction: boolean,
  altKey: boolean,
  shiftKey: boolean,
): AxisMask {
  if (region === "outside") {
    return AXIS_MASK_NONE;
  }
  if (gutterInteraction && region === "x-gutter") {
    return AXIS_MASK_X;
  }
  if (gutterInteraction && region === "y-gutter") {
    return AXIS_MASK_Y;
  }
  if (!gutterInteraction && region !== "plot") {
    return AXIS_MASK_NONE;
  }
  if (altKey && !shiftKey) {
    return AXIS_MASK_X;
  }
  if (shiftKey && !altKey) {
    return AXIS_MASK_Y;
  }
  if (wheelAxis === "x") {
    return AXIS_MASK_X;
  }
  if (wheelAxis === "y") {
    return AXIS_MASK_Y;
  }
  return AXIS_MASK_XY;
}

/**
 * Maps a container-local CSS X coordinate to device pixels using cached rect width, falling back
 * to `cssX * transform.dpr` when layout dimensions are unavailable (`rectWidth <= 0`).
 */
export function mapCssToDeviceX(
  cssX: number,
  rectWidth: number,
  transform: ViewportTransform,
): number {
  if (rectWidth > 0 && Number.isFinite(rectWidth)) {
    return (cssX / rectWidth) * transform.deviceWidth;
  }
  return cssX * transform.dpr;
}

/**
 * Maps a container-local CSS Y coordinate to device pixels using cached rect height, falling back
 * to `cssY * transform.dpr` when layout dimensions are unavailable (`rectHeight <= 0`).
 */
export function mapCssToDeviceY(
  cssY: number,
  rectHeight: number,
  transform: ViewportTransform,
): number {
  if (rectHeight > 0 && Number.isFinite(rectHeight)) {
    return (cssY / rectHeight) * transform.deviceHeight;
  }
  return cssY * transform.dpr;
}

/**
 * Maps a device-pixel X coordinate back to container-local CSS pixels for overlay positioning.
 */
export function mapDeviceToCssX(
  deviceX: number,
  rectWidth: number,
  transform: ViewportTransform,
): number {
  if (rectWidth > 0 && Number.isFinite(rectWidth) && transform.deviceWidth > 0) {
    return (deviceX / transform.deviceWidth) * rectWidth;
  }
  return transform.dpr > 0 ? deviceX / transform.dpr : deviceX;
}

/**
 * Maps a device-pixel Y coordinate back to container-local CSS pixels for overlay positioning.
 */
export function mapDeviceToCssY(
  deviceY: number,
  rectHeight: number,
  transform: ViewportTransform,
): number {
  if (rectHeight > 0 && Number.isFinite(rectHeight) && transform.deviceHeight > 0) {
    return (deviceY / transform.deviceHeight) * rectHeight;
  }
  return transform.dpr > 0 ? deviceY / transform.dpr : deviceY;
}

interface KeyboardElementLike {
  readonly tagName: string;
  readonly parentElement?: EventTarget | null;
  readonly isContentEditable?: boolean;
  hasAttribute(qualifiedName: string): boolean;
  getAttribute(qualifiedName: string): string | null;
}

function isKeyboardElementLike(node: unknown): node is KeyboardElementLike {
  return (
    typeof node === "object" &&
    node !== null &&
    "tagName" in node &&
    typeof node.tagName === "string" &&
    "hasAttribute" in node &&
    typeof node.hasAttribute === "function" &&
    "getAttribute" in node &&
    typeof node.getAttribute === "function"
  );
}

function isInteractiveTag(tag: string): boolean {
  switch (tag) {
    case "INPUT":
    case "TEXTAREA":
    case "SELECT":
    case "BUTTON":
    case "SUMMARY":
    case "DETAILS":
      return true;
    default:
      return false;
  }
}

function isInteractiveAriaRole(role: string): boolean {
  switch (role) {
    case "button":
    case "textbox":
    case "searchbox":
    case "combobox":
    case "listbox":
    case "spinbutton":
    case "slider":
    case "switch":
    case "checkbox":
    case "radio":
    case "menuitem":
    case "menuitemcheckbox":
    case "menuitemradio":
    case "option":
    case "tab":
    case "treeitem":
    case "link":
    case "gridcell":
      return true;
    default:
      return false;
  }
}

/**
 * Returns `true` when `target` is (or is contained within) an interactive descendant strictly below
 * `boundary` — native form/action controls, `a[href]`, `[contenteditable]`, or interactive ARIA
 * widget roles — so focus-scoped viewport shortcuts never hijack typing or overlay controls.
 */
export function isInteractiveKeyboardTarget(
  target: EventTarget | null,
  boundary: EventTarget | null,
): boolean {
  let current: unknown = target;
  while (current !== null && current !== undefined && current !== boundary) {
    if (isKeyboardElementLike(current)) {
      const tag = current.tagName.toUpperCase();
      if (isInteractiveTag(tag)) {
        return true;
      }
      if (tag === "A" && current.hasAttribute("href")) {
        return true;
      }
      if (current.isContentEditable === true) {
        return true;
      }
      const contentEditable = current.getAttribute("contenteditable");
      if (contentEditable !== null) {
        const normalized = contentEditable.trim().toLowerCase();
        if (normalized === "" || normalized === "true" || normalized === "plaintext-only") {
          return true;
        }
      }
      const role = current.getAttribute("role");
      if (role !== null && isInteractiveAriaRole(role.trim().toLowerCase())) {
        return true;
      }
      current = current.parentElement ?? null;
    } else if (typeof current === "object" && "parentElement" in current) {
      current = current.parentElement;
    } else {
      break;
    }
  }
  return false;
}

/**
 * Resolves a keyboard `event.key` and `shiftKey` state into a normalized viewport action, or
 * returns `null` when the key is unbound so callers apply `preventDefault()` selectively.
 */
export function resolveKeyboardViewportAction(
  key: string,
  shiftKey: boolean,
  panFraction: number,
  finePanFraction: number,
  zoomInFactor: number,
  zoomOutFactor: number,
): KeyboardViewportAction | null {
  const step = shiftKey ? finePanFraction : panFraction;
  switch (key) {
    case "ArrowLeft":
      return { kind: "pan", fractionX: -step, fractionY: 0 };
    case "ArrowRight":
      return { kind: "pan", fractionX: step, fractionY: 0 };
    case "ArrowUp":
      return { kind: "pan", fractionX: 0, fractionY: step };
    case "ArrowDown":
      return { kind: "pan", fractionX: 0, fractionY: -step };
    case "+":
    case "=":
      return { kind: "zoom", factorX: zoomInFactor, factorY: zoomInFactor };
    case "-":
    case "_":
      return { kind: "zoom", factorX: zoomOutFactor, factorY: zoomOutFactor };
    case "Home":
    case "0":
      return { kind: "reset" };
    case "Escape":
      return { kind: "cancel" };
    default:
      return null;
  }
}
