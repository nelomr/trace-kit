/**
 * Pure domain-pinned marker anchor model and zero-allocation authoritative marker evaluation.
 *
 * Pure ES2022 module with zero DOM/Node globals, zero top-level side effects, zero hidden module
 * scratch, and zero heap allocations on steady-state evaluation calls.
 */
import type { SpectrumDataPayload } from "../payload/spectrum-data-payload.js";
import type { TraceCollection, TraceEntry } from "../payload/trace-collection.js";
import type { InterpolateSampleOptions } from "./interpolation.js";

export type MarkerKind = "point" | "peak" | "valley" | "delta";
export type MarkerInterpolationMode = "linear" | "nearest";

/** Frozen pure domain marker descriptor (zero pixel, CSS, viewport, or DOM state). */
export interface MarkerAnchor {
  readonly id: string;
  /** Binary64 absolute physical X (`xOrigin + x[i]` space). */
  readonly x: number;
  /** Target trace ID inside a `TraceCollection`, or `null` for single-trace / primary trace. */
  readonly traceId: string | null;
  readonly kind: MarkerKind;
  readonly label: string;
  /** Reference marker ID when `kind === "delta"`, or `null`. */
  readonly referenceMarkerId: string | null;
}

export interface CreateMarkerAnchorOptions {
  readonly id: string;
  readonly x: number;
  readonly traceId?: string | null;
  readonly kind?: MarkerKind;
  readonly label?: string;
  readonly referenceMarkerId?: string | null;
}

export interface EvaluateMarkerOptions extends InterpolateSampleOptions {
  /** Default: `"linear"`. `"nearest"` snaps to the nearest authoritative sample (`resolveNearestSample` semantics). */
  readonly interpolation?: MarkerInterpolationMode;
}

/** Caller-owned mutable scratch record populated by `evaluateMarkerAnchor` / `evaluateMarkerAnchorOnCollection`. */
export interface EvaluatedMarker {
  id: string;
  traceId: string | null;
  kind: MarkerKind;
  label: string;
  referenceMarkerId: string | null;
  /** Original anchored binary64 physical X (`anchor.x`). */
  anchorX: number;
  /** Evaluated binary64 X (`anchor.x` for linear in-bounds, nearest sample X for `"nearest"`, or `NaN`). */
  x: number;
  /** Authoritative evaluated Y, or `NaN` on gap / not found. */
  y: number;
  found: boolean;
  inBounds: boolean;
  isGap: boolean;
  interpolated: boolean;
  leftIndex: number;
  rightIndex: number;
  /** Monotonic `payload.revision` from which this evaluation was derived, or `-1` when unresolved. */
  sourceRevision: number;
}

/**
 * Creates a frozen pure domain `MarkerAnchor` descriptor. Validates non-empty `id` and finite `x`,
 * throwing `RangeError` synchronously on invalid inputs.
 */
export function createMarkerAnchor(options: CreateMarkerAnchorOptions): MarkerAnchor {
  if (typeof options.id !== "string" || options.id.trim().length === 0) {
    throw new RangeError("MarkerAnchor id must be a non-empty string.");
  }
  if (!Number.isFinite(options.x)) {
    throw new RangeError(`MarkerAnchor x must be finite; received ${String(options.x)}.`);
  }
  return Object.freeze({
    id: options.id,
    x: options.x,
    traceId: options.traceId ?? null,
    kind: options.kind ?? "point",
    label: options.label ?? options.id,
    referenceMarkerId: options.referenceMarkerId ?? null,
  });
}

/** Allocates one reusable `EvaluatedMarker` scratch record. Cold path. */
export function createEvaluatedMarker(): EvaluatedMarker {
  return {
    id: "",
    traceId: null,
    kind: "point",
    label: "",
    referenceMarkerId: null,
    anchorX: Number.NaN,
    x: Number.NaN,
    y: Number.NaN,
    found: false,
    inBounds: false,
    isGap: false,
    interpolated: false,
    leftIndex: -1,
    rightIndex: -1,
    sourceRevision: -1,
  };
}

function resolveStartIndex(n: number, rawStart: number | undefined): number {
  if (rawStart === undefined || Number.isNaN(rawStart) || rawStart <= 0) {
    return 0;
  }
  if (rawStart >= n) {
    return n;
  }
  return Math.floor(rawStart);
}

function resolveEndIndex(n: number, start: number, rawEnd: number | undefined): number {
  if (rawEnd === undefined) {
    return n;
  }
  if (Number.isNaN(rawEnd) || rawEnd <= start) {
    return start;
  }
  if (rawEnd >= n) {
    return n;
  }
  return Math.floor(rawEnd);
}

/**
 * Evaluates a `MarkerAnchor` directly against an authoritative pre-decimation `SpectrumDataPayload`,
 * writing into caller-owned `out` with zero heap allocations and stamping `out.sourceRevision = payload.revision`.
 */
export function evaluateMarkerAnchor(
  anchor: MarkerAnchor,
  payload: SpectrumDataPayload,
  out: EvaluatedMarker,
  options?: EvaluateMarkerOptions,
): EvaluatedMarker {
  out.id = anchor.id;
  out.traceId = anchor.traceId;
  out.kind = anchor.kind;
  out.label = anchor.label;
  out.referenceMarkerId = anchor.referenceMarkerId;
  out.anchorX = anchor.x;
  out.sourceRevision = payload.revision;

  const n = payload.sampleCount;
  let start = 0;
  let end = n;
  let clampToBounds = false;
  let nearestMode = false;
  if (options !== undefined) {
    start = resolveStartIndex(n, options.startIndex);
    end = resolveEndIndex(n, start, options.endIndex);
    clampToBounds = options.clampToBounds === true;
    nearestMode = options.interpolation === "nearest";
  }

  const targetX = anchor.x;
  if (start >= end || !Number.isFinite(targetX)) {
    out.found = false;
    out.inBounds = false;
    out.isGap = false;
    out.interpolated = false;
    out.x = Number.NaN;
    out.y = Number.NaN;
    out.leftIndex = -1;
    out.rightIndex = -1;
    return out;
  }

  const x = payload.x;
  const y = payload.y;
  const origin = payload.xOrigin;

  let lo = start;
  let hi = end;
  let leftX = Number.NaN;
  let rightX = Number.NaN;
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    const midX = origin + (x[mid] as number);
    if (midX < targetX) {
      lo = mid + 1;
      leftX = midX;
    } else {
      hi = mid;
      rightX = midX;
    }
  }

  if (nearestMode) {
    let chosen: number;
    let chosenX: number;
    let inBounds: boolean;
    if (lo === start) {
      chosen = start;
      chosenX = rightX;
      inBounds = targetX === rightX;
    } else if (lo === end) {
      chosen = end - 1;
      chosenX = leftX;
      inBounds = false;
    } else {
      inBounds = true;
      if (targetX - leftX <= rightX - targetX) {
        chosen = lo - 1;
        chosenX = leftX;
      } else {
        chosen = lo;
        chosenX = rightX;
      }
    }
    const rawY = y[chosen] as number;
    const isGap = !Number.isFinite(rawY);
    out.found = true;
    out.inBounds = inBounds;
    out.isGap = isGap;
    out.interpolated = false;
    out.x = chosenX;
    out.y = isGap ? Number.NaN : rawY;
    out.leftIndex = chosen;
    out.rightIndex = chosen;
    return out;
  }

  if (lo === start) {
    if (targetX === rightX) {
      const rawY = y[start] as number;
      const isGap = !Number.isFinite(rawY);
      out.found = true;
      out.inBounds = true;
      out.isGap = isGap;
      out.interpolated = false;
      out.x = targetX;
      out.y = isGap ? Number.NaN : rawY;
      out.leftIndex = start;
      out.rightIndex = start;
      return out;
    }
    if (!clampToBounds) {
      out.found = false;
      out.inBounds = false;
      out.isGap = false;
      out.interpolated = false;
      out.x = targetX;
      out.y = Number.NaN;
      out.leftIndex = -1;
      out.rightIndex = -1;
      return out;
    }
    const rawY = y[start] as number;
    const isGap = !Number.isFinite(rawY);
    out.found = true;
    out.inBounds = false;
    out.isGap = isGap;
    out.interpolated = false;
    out.x = rightX;
    out.y = isGap ? Number.NaN : rawY;
    out.leftIndex = start;
    out.rightIndex = start;
    return out;
  }

  if (lo === end) {
    if (!clampToBounds) {
      out.found = false;
      out.inBounds = false;
      out.isGap = false;
      out.interpolated = false;
      out.x = targetX;
      out.y = Number.NaN;
      out.leftIndex = -1;
      out.rightIndex = -1;
      return out;
    }
    const lastIdx = end - 1;
    const rawY = y[lastIdx] as number;
    const isGap = !Number.isFinite(rawY);
    out.found = true;
    out.inBounds = false;
    out.isGap = isGap;
    out.interpolated = false;
    out.x = leftX;
    out.y = isGap ? Number.NaN : rawY;
    out.leftIndex = lastIdx;
    out.rightIndex = lastIdx;
    return out;
  }

  if (targetX === rightX) {
    const rawY = y[lo] as number;
    const isGap = !Number.isFinite(rawY);
    out.found = true;
    out.inBounds = true;
    out.isGap = isGap;
    out.interpolated = false;
    out.x = targetX;
    out.y = isGap ? Number.NaN : rawY;
    out.leftIndex = lo;
    out.rightIndex = lo;
    return out;
  }

  const i0 = lo - 1;
  const i1 = lo;
  const y0 = y[i0] as number;
  const y1 = y[i1] as number;
  const spanX = rightX - leftX;
  const fraction = spanX > 0 ? (targetX - leftX) / spanX : 0;

  if (!Number.isFinite(y0) || !Number.isFinite(y1)) {
    out.found = true;
    out.inBounds = true;
    out.isGap = true;
    out.interpolated = false;
    out.x = targetX;
    out.y = Number.NaN;
    out.leftIndex = i0;
    out.rightIndex = i1;
    return out;
  }

  out.found = true;
  out.inBounds = true;
  out.isGap = false;
  out.interpolated = true;
  out.x = targetX;
  out.y = y0 + (y1 - y0) * fraction;
  out.leftIndex = i0;
  out.rightIndex = i1;
  return out;
}

/**
 * Evaluates a `MarkerAnchor` against its targeted trace inside a `TraceCollection` using an
 * indexed `for` loop (zero `Map` or closure allocations). When `anchor.traceId === null`, targets
 * `collection.entries[0]` when non-empty and stamps `out.traceId = entry.id`.
 */
export function evaluateMarkerAnchorOnCollection(
  anchor: MarkerAnchor,
  collection: TraceCollection,
  out: EvaluatedMarker,
  options?: EvaluateMarkerOptions,
): EvaluatedMarker {
  const entries = collection.entries;
  const count = entries.length;
  let matched: TraceEntry | undefined;

  if (count > 0) {
    const targetTraceId = anchor.traceId;
    if (targetTraceId === null) {
      matched = entries[0];
    } else {
      for (let i = 0; i < count; i += 1) {
        const entry = entries[i]!;
        if (entry.id === targetTraceId) {
          matched = entry;
          break;
        }
      }
    }
  }

  if (matched === undefined) {
    out.id = anchor.id;
    out.traceId = anchor.traceId;
    out.kind = anchor.kind;
    out.label = anchor.label;
    out.referenceMarkerId = anchor.referenceMarkerId;
    out.anchorX = anchor.x;
    out.x = anchor.x;
    out.y = Number.NaN;
    out.found = false;
    out.inBounds = false;
    out.isGap = false;
    out.interpolated = false;
    out.leftIndex = -1;
    out.rightIndex = -1;
    out.sourceRevision = -1;
    return out;
  }

  evaluateMarkerAnchor(anchor, matched.payload, out, options);
  out.traceId = matched.id;
  return out;
}
