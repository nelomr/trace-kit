/**
 * Pre-decimation O(log N) binary64 physical-X nearest-sample lookup.
 *
 * Searches authoritative `SpectrumDataPayload` typed arrays in IEEE 754 binary64 physical X
 * (`payload.xOrigin + payload.x[i]`) — never decimated renderer vertices — writing results into
 * caller-owned scratch records with zero steady-state heap allocations and preserving `NaN` gap
 * sentinels without cross-gap interpolation.
 */
import type { SpectrumDataPayload } from "../payload/spectrum-data-payload.js";
import type { TraceCollection } from "../payload/trace-collection.js";

/** Mutable caller-owned scratch record populated by `resolveNearestSample`. */
export interface SampleReadout {
  found: boolean;
  sampleIndex: number;
  /** Binary64 physical X (`payload.xOrigin + payload.x[sampleIndex]`), or `NaN` when not found. */
  x: number;
  /** Authoritative Y value (`payload.y[sampleIndex]`), or `NaN` on gap / not found. */
  y: number;
  /** Signed physical distance `x - targetX`, or `NaN` when not found. */
  dx: number;
  /** `true` when `found` is `true` and `!Number.isFinite(y)` (gap sentinel). */
  isGap: boolean;
  /** `true` when `targetX` lies within `[firstX, lastX]` inclusive of the searched range. */
  inBounds: boolean;
}

/** Mutable caller-owned scratch record populated per entry by `resolveTraceCollectionReadout`. */
export interface TraceSampleReadout extends SampleReadout {
  traceId: string;
  yAxisId: string;
}

export interface NearestSampleOptions {
  /** Inclusive lower sample index bound (clamped to `[0, sampleCount]`). Default: `0`. */
  readonly startIndex?: number;
  /** Exclusive upper sample index bound (clamped to `[startIndex, sampleCount]`). Default: `sampleCount`. */
  readonly endIndex?: number;
}

/** Allocates one reusable `SampleReadout` scratch record. Cold path. */
export function createSampleReadout(): SampleReadout {
  return {
    found: false,
    sampleIndex: -1,
    x: Number.NaN,
    y: Number.NaN,
    dx: Number.NaN,
    isGap: false,
    inBounds: false,
  };
}

/**
 * Allocates one reusable `TraceSampleReadout` scratch record. Cold path.
 * Leading properties mirror `createSampleReadout()` in identical order so V8 keeps matching
 * in-object field offsets across both shapes.
 */
export function createTraceSampleReadout(): TraceSampleReadout {
  return {
    found: false,
    sampleIndex: -1,
    x: Number.NaN,
    y: Number.NaN,
    dx: Number.NaN,
    isGap: false,
    inBounds: false,
    traceId: "",
    yAxisId: "",
  };
}

function writeNotFound(out: SampleReadout): SampleReadout {
  out.found = false;
  out.sampleIndex = -1;
  out.x = Number.NaN;
  out.y = Number.NaN;
  out.dx = Number.NaN;
  out.isGap = false;
  out.inBounds = false;
  return out;
}

/**
 * Resolves the sample nearest to `targetX` in binary64 physical X (`payload.xOrigin + payload.x[i]`)
 * over `[startIndex, endIndex)` (default `[0, payload.sampleCount)`), writing into `out` and
 * returning `out`.
 *
 * Precondition: absolute X is non-decreasing over `[startIndex, endIndex)`. Always terminates in
 * `<= Math.ceil(Math.log2(n + 1))` array probes with zero heap allocations.
 */
export function resolveNearestSample(
  payload: SpectrumDataPayload,
  targetX: number,
  out: SampleReadout,
  options?: NearestSampleOptions,
): SampleReadout {
  const n = payload.sampleCount;
  let start = 0;
  let end = n;
  if (options !== undefined) {
    const rawStart = options.startIndex;
    if (rawStart !== undefined) {
      if (Number.isNaN(rawStart) || rawStart <= 0) {
        start = 0;
      } else if (rawStart >= n) {
        start = n;
      } else {
        start = Math.floor(rawStart);
      }
    }
    const rawEnd = options.endIndex;
    if (rawEnd !== undefined) {
      if (Number.isNaN(rawEnd) || rawEnd <= start) {
        end = start;
      } else if (rawEnd >= n) {
        end = n;
      } else {
        end = Math.floor(rawEnd);
      }
    }
  }

  if (start >= end || !Number.isFinite(targetX)) {
    return writeNotFound(out);
  }

  const x = payload.x;
  const y = payload.y;
  const origin = payload.xOrigin;

  // Single lower-bound binary search on `[start, end)` tracking the bracketing values `leftX`
  // (at `lo - 1`) and `rightX` (at `hi`) so zero extra array probes are needed after the loop,
  // strictly guaranteeing `<= Math.ceil(Math.log2(end - start + 1))` probes for all `n >= 1`.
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
    // Equidistant ties between adjacent samples `lo - 1` and `lo` select the lower index `lo - 1`.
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
  out.sampleIndex = chosen;
  out.x = chosenX;
  out.y = isGap ? Number.NaN : rawY;
  out.dx = chosenX - targetX;
  out.isGap = isGap;
  out.inBounds = inBounds;
  return out;
}

/**
 * Resolves the nearest sample for every entry in `collection` independently against each trace's
 * own `xOrigin` and sampling grid, writing into `out[0..count-1]` and returning `count`.
 *
 * Lazily grows `out` only when `out.length < collection.entries.length`; in steady state performs
 * zero heap allocations (inlining the binary search directly so `targetX` stays unboxed in a
 * float64 register across all traces without per-trace JS call-boundary boxing).
 */
export function resolveTraceCollectionReadout(
  collection: TraceCollection,
  targetX: number,
  out: TraceSampleReadout[],
): number {
  const entries = collection.entries;
  const count = entries.length;
  const finiteTarget = Number.isFinite(targetX);

  for (let i = 0; i < count; i += 1) {
    const entry = entries[i]!;
    let slot = out[i];
    if (slot === undefined) {
      slot = createTraceSampleReadout();
      out[i] = slot;
    }
    slot.traceId = entry.id;
    slot.yAxisId = entry.yAxisId;

    const payload = entry.payload;
    const n = payload.sampleCount;
    if (n === 0 || !finiteTarget) {
      slot.found = false;
      slot.sampleIndex = -1;
      slot.x = Number.NaN;
      slot.y = Number.NaN;
      slot.dx = Number.NaN;
      slot.isGap = false;
      slot.inBounds = false;
      continue;
    }

    const x = payload.x;
    const y = payload.y;
    const origin = payload.xOrigin;

    let lo = 0;
    let hi = n;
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

    let chosen: number;
    let chosenX: number;
    let inBounds: boolean;
    if (lo === 0) {
      chosen = 0;
      chosenX = rightX;
      inBounds = targetX === rightX;
    } else if (lo === n) {
      chosen = n - 1;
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

    slot.found = true;
    slot.sampleIndex = chosen;
    slot.x = chosenX;
    slot.y = isGap ? Number.NaN : rawY;
    slot.dx = chosenX - targetX;
    slot.isGap = isGap;
    slot.inBounds = inBounds;
  }
  return count;
}
