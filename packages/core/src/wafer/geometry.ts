/**
 * SEMI standard and custom circular wafer geometry validation and descriptors.
 */

export const SEMI_WAFER_DIAMETERS_MM = /*#__PURE__*/ Object.freeze([100, 150, 200, 300] as const);

export type SemiWaferDiameterMm = (typeof SEMI_WAFER_DIAMETERS_MM)[number];
export type WaferFiducialKind = "notch" | "flat" | "none";
export type WaferOrientation = "bottom" | "top" | "left" | "right";
export type WaferRowDirection = 1 | -1;

export interface WaferGeometryOptions {
  /** Finite wafer diameter in mm (> 0). */
  readonly diameterMm: number;
  /** Finite die width in mm (> 0). */
  readonly dieWidthMm: number;
  /** Finite die height in mm (> 0). */
  readonly dieHeightMm: number;
  /** Horizontal scribe street width in mm (finite >= 0, default 0). */
  readonly scribeXMm?: number;
  /** Vertical scribe street height in mm (finite >= 0, default 0). */
  readonly scribeYMm?: number;
  /** Edge exclusion annulus width in mm (finite >= 0, <= diameterMm / 2, default 0). */
  readonly edgeExclusionMm?: number;
  /** SEMI fiducial kind (default "notch"). */
  readonly fiducialKind?: WaferFiducialKind;
  /** SEMI fiducial orientation (default "bottom"). */
  readonly orientation?: WaferOrientation;
  /** Physical X center of (row=0, col=0) in mm (finite, default 0). */
  readonly originOffsetXMm?: number;
  /** Physical Y center of (row=0, col=0) in mm (finite, default 0). */
  readonly originOffsetYMm?: number;
  /** +1 maps increasing rows to +Y mm (up); -1 maps increasing rows to -Y mm (down). Default 1. */
  readonly rowDirection?: WaferRowDirection;
  /** Optional strictly ascending non-uniform column street edges in mm (length >= 2). */
  readonly colEdgesMm?: Float64Array | null;
  /** Optional strictly ascending non-uniform row street edges in mm (length >= 2). */
  readonly rowEdgesMm?: Float64Array | null;
}

export interface WaferGeometry {
  readonly diameterMm: number;
  readonly radiusMm: number;
  readonly edgeExclusionMm: number;
  readonly usableRadiusMm: number;
  readonly fiducialKind: WaferFiducialKind;
  readonly orientation: WaferOrientation;
  readonly dieWidthMm: number;
  readonly dieHeightMm: number;
  readonly scribeXMm: number;
  readonly scribeYMm: number;
  readonly pitchXMm: number;
  readonly pitchYMm: number;
  readonly originOffsetXMm: number;
  readonly originOffsetYMm: number;
  readonly rowDirection: WaferRowDirection;
  readonly colEdgesMm: Float64Array | null;
  readonly rowEdgesMm: Float64Array | null;
}

function validateStreetEdges(edges: Float64Array, label: string): void {
  const len = edges.length;
  if (len < 2) {
    throw new RangeError(`${label} must have length >= 2, received ${len}`);
  }
  let invalidIdx = -1;
  let prev = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < len; i += 1) {
    const val = edges[i]!;
    if (!Number.isFinite(val) || (i > 0 && val <= prev)) {
      invalidIdx = i;
      break;
    }
    prev = val;
  }
  if (invalidIdx !== -1) {
    throw new RangeError(
      `${label} must contain strictly ascending finite coordinates (invalid at index ${invalidIdx})`,
    );
  }
}

export function createWaferGeometry(options: WaferGeometryOptions): WaferGeometry {
  const diameterMm = options.diameterMm;
  if (!Number.isFinite(diameterMm) || diameterMm <= 0) {
    throw new RangeError(`diameterMm must be finite and > 0, received ${String(diameterMm)}`);
  }

  const dieWidthMm = options.dieWidthMm;
  if (!Number.isFinite(dieWidthMm) || dieWidthMm <= 0) {
    throw new RangeError(`dieWidthMm must be finite and > 0, received ${String(dieWidthMm)}`);
  }

  const dieHeightMm = options.dieHeightMm;
  if (!Number.isFinite(dieHeightMm) || dieHeightMm <= 0) {
    throw new RangeError(`dieHeightMm must be finite and > 0, received ${String(dieHeightMm)}`);
  }

  const scribeXMm = options.scribeXMm ?? 0;
  if (!Number.isFinite(scribeXMm) || scribeXMm < 0) {
    throw new RangeError(`scribeXMm must be finite and >= 0, received ${String(scribeXMm)}`);
  }

  const scribeYMm = options.scribeYMm ?? 0;
  if (!Number.isFinite(scribeYMm) || scribeYMm < 0) {
    throw new RangeError(`scribeYMm must be finite and >= 0, received ${String(scribeYMm)}`);
  }

  const edgeExclusionMm = options.edgeExclusionMm ?? 0;
  if (!Number.isFinite(edgeExclusionMm) || edgeExclusionMm < 0) {
    throw new RangeError(
      `edgeExclusionMm must be finite and >= 0, received ${String(edgeExclusionMm)}`,
    );
  }

  const radiusMm = diameterMm * 0.5;
  const usableRadiusMm = radiusMm - edgeExclusionMm;
  if (usableRadiusMm < 0) {
    throw new RangeError(
      `edgeExclusionMm (${edgeExclusionMm}) exceeds wafer radiusMm (${radiusMm}); usableRadiusMm must be >= 0`,
    );
  }

  const fiducialKind = options.fiducialKind ?? "notch";
  if (fiducialKind !== "notch" && fiducialKind !== "flat" && fiducialKind !== "none") {
    throw new RangeError(`Invalid fiducialKind: ${String(fiducialKind)}`);
  }

  const orientation = options.orientation ?? "bottom";
  if (
    orientation !== "bottom" &&
    orientation !== "top" &&
    orientation !== "left" &&
    orientation !== "right"
  ) {
    throw new RangeError(`Invalid orientation: ${String(orientation)}`);
  }

  const originOffsetXMm = options.originOffsetXMm ?? 0;
  if (!Number.isFinite(originOffsetXMm)) {
    throw new RangeError(`originOffsetXMm must be finite, received ${String(originOffsetXMm)}`);
  }

  const originOffsetYMm = options.originOffsetYMm ?? 0;
  if (!Number.isFinite(originOffsetYMm)) {
    throw new RangeError(`originOffsetYMm must be finite, received ${String(originOffsetYMm)}`);
  }

  const rowDirection = options.rowDirection ?? 1;
  if (rowDirection !== 1 && rowDirection !== -1) {
    throw new RangeError(`rowDirection must be 1 or -1, received ${String(rowDirection)}`);
  }

  const colEdgesMm = options.colEdgesMm ?? null;
  if (colEdgesMm !== null) {
    validateStreetEdges(colEdgesMm, "colEdgesMm");
  }

  const rowEdgesMm = options.rowEdgesMm ?? null;
  if (rowEdgesMm !== null) {
    validateStreetEdges(rowEdgesMm, "rowEdgesMm");
  }

  const pitchXMm = dieWidthMm + scribeXMm;
  const pitchYMm = dieHeightMm + scribeYMm;

  return Object.freeze({
    diameterMm,
    radiusMm,
    edgeExclusionMm,
    usableRadiusMm,
    fiducialKind,
    orientation,
    dieWidthMm,
    dieHeightMm,
    scribeXMm,
    scribeYMm,
    pitchXMm,
    pitchYMm,
    originOffsetXMm,
    originOffsetYMm,
    rowDirection,
    colEdgesMm,
    rowEdgesMm,
  });
}
