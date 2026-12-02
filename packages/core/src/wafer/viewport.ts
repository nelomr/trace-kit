/**
 * 1:1 millimeter isotropic wafer viewport transform and allocation-free projection/pan/zoom math.
 */

export interface WaferViewportOptions {
  readonly diameterMm: number;
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly dpr?: number;
  readonly zoom?: number;
  readonly panXMm?: number;
  readonly panYMm?: number;
  readonly marginCss?: number;
}

export interface WaferViewportTransform {
  readonly diameterMm: number;
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly dpr: number;
  readonly zoom: number;
  readonly panXMm: number;
  readonly panYMm: number;
  readonly marginCss: number;
  readonly fitPxPerMm: number;
  readonly pxPerMm: number;
  readonly centerCssX: number;
  readonly centerCssY: number;
}

export interface MutableWaferViewportState {
  zoom: number;
  panXMm: number;
  panYMm: number;
}

export interface WaferPoint2D {
  x: number;
  y: number;
}

export function createWaferViewportTransform(
  options: WaferViewportOptions,
): WaferViewportTransform {
  const diameterMm = options.diameterMm;
  const cssWidth = options.cssWidth;
  const cssHeight = options.cssHeight;
  const dpr = options.dpr ?? 1;
  const zoom = options.zoom ?? 1;
  const panXMm = options.panXMm ?? 0;
  const panYMm = options.panYMm ?? 0;
  const marginCss = options.marginCss ?? 24;

  if (!Number.isFinite(diameterMm) || diameterMm <= 0) {
    throw new RangeError(`diameterMm must be finite and > 0, received ${String(diameterMm)}`);
  }
  if (!Number.isFinite(cssWidth) || cssWidth <= 0) {
    throw new RangeError(`cssWidth must be finite and > 0, received ${String(cssWidth)}`);
  }
  if (!Number.isFinite(cssHeight) || cssHeight <= 0) {
    throw new RangeError(`cssHeight must be finite and > 0, received ${String(cssHeight)}`);
  }
  if (!Number.isFinite(dpr) || dpr <= 0) {
    throw new RangeError(`dpr must be finite and > 0, received ${String(dpr)}`);
  }
  if (!Number.isFinite(zoom) || zoom <= 0) {
    throw new RangeError(`zoom must be finite and > 0, received ${String(zoom)}`);
  }
  if (!Number.isFinite(panXMm) || !Number.isFinite(panYMm)) {
    throw new RangeError("panXMm and panYMm must be finite");
  }
  if (!Number.isFinite(marginCss) || marginCss < 0) {
    throw new RangeError(`marginCss must be finite and >= 0, received ${String(marginCss)}`);
  }

  const minDim = cssWidth < cssHeight ? cssWidth : cssHeight;
  const fitPxPerMm = Math.max(1e-6, (minDim - 2 * marginCss) / diameterMm);
  const pxPerMm = fitPxPerMm * zoom;

  return Object.freeze({
    diameterMm,
    cssWidth,
    cssHeight,
    dpr,
    zoom,
    panXMm,
    panYMm,
    marginCss,
    fitPxPerMm,
    pxPerMm,
    centerCssX: cssWidth * 0.5,
    centerCssY: cssHeight * 0.5,
  });
}

export function projectWaferMmToCss(
  transform: WaferViewportTransform,
  xMm: number,
  yMm: number,
  out: WaferPoint2D,
): WaferPoint2D {
  out.x = transform.centerCssX + (xMm - transform.panXMm) * transform.pxPerMm;
  out.y = transform.centerCssY - (yMm - transform.panYMm) * transform.pxPerMm;
  return out;
}

export function unprojectWaferCssToMm(
  transform: WaferViewportTransform,
  cssX: number,
  cssY: number,
  out: WaferPoint2D,
): WaferPoint2D {
  const invPxPerMm = 1 / transform.pxPerMm;
  out.x = transform.panXMm + (cssX - transform.centerCssX) * invPxPerMm;
  out.y = transform.panYMm - (cssY - transform.centerCssY) * invPxPerMm;
  return out;
}

export function createMutableWaferViewportState(): MutableWaferViewportState {
  return {
    zoom: 1,
    panXMm: 0,
    panYMm: 0,
  };
}

export function zoomWaferViewportAtCss(
  transform: WaferViewportTransform,
  state: MutableWaferViewportState,
  cssX: number,
  cssY: number,
  zoomFactor: number,
  minZoom: number,
  maxZoom: number,
): MutableWaferViewportState {
  if (
    !Number.isFinite(cssX) ||
    !Number.isFinite(cssY) ||
    !Number.isFinite(zoomFactor) ||
    zoomFactor <= 0 ||
    !Number.isFinite(minZoom) ||
    !Number.isFinite(maxZoom) ||
    minZoom <= 0 ||
    maxZoom < minZoom
  ) {
    state.zoom = transform.zoom;
    state.panXMm = transform.panXMm;
    state.panYMm = transform.panYMm;
    return state;
  }

  let nextZoom = transform.zoom * zoomFactor;
  if (nextZoom < minZoom) nextZoom = minZoom;
  if (nextZoom > maxZoom) nextZoom = maxZoom;

  const dxCss = cssX - transform.centerCssX;
  const dyCss = cssY - transform.centerCssY;
  const invOld = 1 / transform.pxPerMm;
  const anchorXMm = transform.panXMm + dxCss * invOld;
  const anchorYMm = transform.panYMm - dyCss * invOld;

  const invNew = 1 / (transform.fitPxPerMm * nextZoom);
  state.zoom = nextZoom;
  state.panXMm = anchorXMm - dxCss * invNew;
  state.panYMm = anchorYMm + dyCss * invNew;
  return state;
}

export function panWaferViewportByCss(
  transform: WaferViewportTransform,
  state: MutableWaferViewportState,
  deltaCssX: number,
  deltaCssY: number,
): MutableWaferViewportState {
  if (!Number.isFinite(deltaCssX) || !Number.isFinite(deltaCssY)) {
    state.zoom = transform.zoom;
    state.panXMm = transform.panXMm;
    state.panYMm = transform.panYMm;
    return state;
  }
  const invPxPerMm = 1 / transform.pxPerMm;
  state.zoom = transform.zoom;
  state.panXMm = transform.panXMm - deltaCssX * invPxPerMm;
  state.panYMm = transform.panYMm + deltaCssY * invPxPerMm;
  return state;
}
