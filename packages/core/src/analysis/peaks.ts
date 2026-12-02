/**
 * Single-pass O(N) streaming monotonic-stack topographic prominence peak and valley detector
 * with exact SciPy `peak_prominences` parity, `NaN` gap segment isolation, and in-place iterative
 * heapsort minimum-distance suppression.
 *
 * Pure ES2022 module with zero DOM/Node globals, zero top-level side effects, zero loop
 * allocations, and zero transcendental `Math.*` calls inside loops.
 */
import type { SpectrumDataPayload } from "../payload/spectrum-data-payload.js";
import type { IndexRangeOptions, PeakPolarity } from "./interpolation.js";

export type { PeakPolarity };

/** Mutable caller-owned slot populated by `detectPeaks`. */
export interface DetectedPeak {
  sampleIndex: number;
  /** Discrete authoritative binary64 physical X (`xOrigin + x[sampleIndex]`). */
  x: number;
  /** Discrete authoritative Y (`y[sampleIndex]`). */
  y: number;
  /** Parabolically refined binary64 X (equals `x` when `refined === false`). */
  refinedX: number;
  /** Parabolically refined binary64 Y (equals `y` when `refined === false`). */
  refinedY: number;
  refined: boolean;
  /** Exact topographic prominence `>= 0` in native Y units. */
  prominence: number;
  /** Sample index of left prominence base (within the same finite segment). */
  leftBaseIndex: number;
  /** Sample index of right prominence base (within the same finite segment). */
  rightBaseIndex: number;
  /** Authoritative Y value of the higher prominence col (`y - sign * prominence`). */
  baseLevelY: number;
}

/** Preallocated typed-array scratch workspace reused across `detectPeaks` calls. */
export interface PeakDetectionScratch {
  readonly capacity: number;
  readonly stackPeakIndex: Int32Array;
  readonly stackPeakVal: Float64Array;
  readonly stackLeftMin: Float64Array;
  readonly stackLeftMinIdx: Int32Array;
  readonly stackMinSince: Float64Array;
  readonly stackMinSinceIdx: Int32Array;
  readonly candIndex: Int32Array;
  readonly candVal: Float64Array;
  readonly candProminence: Float64Array;
  readonly candLeftBase: Int32Array;
  readonly candRightBase: Int32Array;
  readonly candBaseLevelY: Float64Array;
  readonly candX: Float64Array;
  readonly orderBuf: Int32Array;
  readonly suppressed: Uint8Array;
}

export interface PeakDetectionOptions extends IndexRangeOptions {
  /** `"peak"` (local maxima, default) or `"valley"` (local minima / transmission notches). */
  readonly polarity?: PeakPolarity;
  /** Minimum required topographic prominence in native Y units. Default: `0`. */
  readonly minProminence?: number;
  /** Minimum physical X distance between accepted extrema (binary64). Default: `0`. */
  readonly minDistanceX?: number;
  /** Minimum sample index spacing between accepted extrema. Default: `0`. */
  readonly minDistanceSamples?: number;
  /** Minimum raw Y value (`y >= minValue`). Default: `-Infinity`. */
  readonly minValue?: number;
  /** Maximum raw Y value (`y <= maxValue`). Default: `+Infinity`. */
  readonly maxValue?: number;
  /** Optional cap on accepted peaks (`<= out.capacity`). Default: `out.capacity`. */
  readonly maxPeaks?: number;
  /** Run 3-point Lagrange parabolic vertex refinement on accepted extrema. Default: `true`. */
  readonly refineVertices?: boolean;
}

/** Caller-owned output envelope populated by `detectPeaks`. */
export interface PeakDetectionResult {
  readonly peaks: readonly DetectedPeak[];
  count: number;
  readonly capacity: number;
  truncated: boolean;
  polarity: PeakPolarity;
  sourceRevision: number;
}

const DEFAULT_MAX_CANDIDATES = 4096;
const DEFAULT_MAX_PEAKS = 256;

function assertPositiveIntCapacity(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive integer >= 1; received ${String(value)}.`);
  }
}

function createDetectedPeakSlot(): DetectedPeak {
  return {
    sampleIndex: -1,
    x: Number.NaN,
    y: Number.NaN,
    refinedX: Number.NaN,
    refinedY: Number.NaN,
    refined: false,
    prominence: 0,
    leftBaseIndex: -1,
    rightBaseIndex: -1,
    baseLevelY: Number.NaN,
  };
}

/** Allocates a reusable typed-array scratch workspace for `detectPeaks`. Cold path. */
export function createPeakDetectionScratch(
  maxCandidates: number = DEFAULT_MAX_CANDIDATES,
): PeakDetectionScratch {
  assertPositiveIntCapacity(maxCandidates, "maxCandidates");
  return {
    capacity: maxCandidates,
    stackPeakIndex: new Int32Array(maxCandidates),
    stackPeakVal: new Float64Array(maxCandidates),
    stackLeftMin: new Float64Array(maxCandidates),
    stackLeftMinIdx: new Int32Array(maxCandidates),
    stackMinSince: new Float64Array(maxCandidates),
    stackMinSinceIdx: new Int32Array(maxCandidates),
    candIndex: new Int32Array(maxCandidates),
    candVal: new Float64Array(maxCandidates),
    candProminence: new Float64Array(maxCandidates),
    candLeftBase: new Int32Array(maxCandidates),
    candRightBase: new Int32Array(maxCandidates),
    candBaseLevelY: new Float64Array(maxCandidates),
    candX: new Float64Array(maxCandidates),
    orderBuf: new Int32Array(maxCandidates),
    suppressed: new Uint8Array(maxCandidates),
  };
}

/** Allocates a reusable `PeakDetectionResult` container with preallocated peak slots. Cold path. */
export function createPeakDetectionResult(
  maxPeaks: number = DEFAULT_MAX_PEAKS,
): PeakDetectionResult {
  assertPositiveIntCapacity(maxPeaks, "maxPeaks");
  const peaks = new Array<DetectedPeak>(maxPeaks);
  for (let i = 0; i < maxPeaks; i += 1) {
    peaks[i] = createDetectedPeakSlot();
  }
  return {
    peaks,
    count: 0,
    capacity: maxPeaks,
    truncated: false,
    polarity: "peak",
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
 * Returns `true` when candidate `a` has strictly lower priority than candidate `b`
 * (higher `candVal` first, then higher `candProminence`, then smaller `candIndex`).
 * Used to build a max-heap that sorts `orderBuf` in descending priority order.
 */
function hasHigherPriority(
  a: number,
  b: number,
  candVal: Float64Array,
  candProminence: Float64Array,
  candIndex: Int32Array,
): boolean {
  const va = candVal[a] as number;
  const vb = candVal[b] as number;
  if (va !== vb) return va > vb;
  const pa = candProminence[a] as number;
  const pb = candProminence[b] as number;
  if (pa !== pb) return pa > pb;
  return (candIndex[a] as number) < (candIndex[b] as number);
}

/**
 * In-place iterative heapsort of `orderBuf[0..len)` in descending priority order
 * (highest priority at index 0). Zero recursion, zero closures, zero allocations.
 */
function heapSortByPriority(
  orderBuf: Int32Array,
  len: number,
  candVal: Float64Array,
  candProminence: Float64Array,
  candIndex: Int32Array,
): void {
  if (len <= 1) return;

  // Build min-heap by priority (lowest priority at root) so popping yields descending priority.
  for (let start = Math.floor(len / 2) - 1; start >= 0; start -= 1) {
    let root = start;
    while (true) {
      const left = root * 2 + 1;
      if (left >= len) break;
      let worst = root;
      if (
        hasHigherPriority(
          orderBuf[worst] as number,
          orderBuf[left] as number,
          candVal,
          candProminence,
          candIndex,
        )
      ) {
        worst = left;
      }
      const right = left + 1;
      if (
        right < len &&
        hasHigherPriority(
          orderBuf[worst] as number,
          orderBuf[right] as number,
          candVal,
          candProminence,
          candIndex,
        )
      ) {
        worst = right;
      }
      if (worst === root) break;
      const tmp = orderBuf[root] as number;
      orderBuf[root] = orderBuf[worst] as number;
      orderBuf[worst] = tmp;
      root = worst;
    }
  }

  for (let end = len - 1; end > 0; end -= 1) {
    const tmp = orderBuf[0] as number;
    orderBuf[0] = orderBuf[end] as number;
    orderBuf[end] = tmp;

    let root = 0;
    while (true) {
      const left = root * 2 + 1;
      if (left >= end) break;
      let worst = root;
      if (
        hasHigherPriority(
          orderBuf[worst] as number,
          orderBuf[left] as number,
          candVal,
          candProminence,
          candIndex,
        )
      ) {
        worst = left;
      }
      const right = left + 1;
      if (
        right < end &&
        hasHigherPriority(
          orderBuf[worst] as number,
          orderBuf[right] as number,
          candVal,
          candProminence,
          candIndex,
        )
      ) {
        worst = right;
      }
      if (worst === root) break;
      const swap = orderBuf[root] as number;
      orderBuf[root] = orderBuf[worst] as number;
      orderBuf[worst] = swap;
      root = worst;
    }
  }
}

/**
 * In-place iterative heapsort of `orderBuf[0..len)` in ascending `candIndex` order.
 * Zero recursion, zero closures, zero allocations.
 */
function heapSortBySampleIndex(
  orderBuf: Int32Array,
  len: number,
  candIndex: Int32Array,
): void {
  if (len <= 1) return;

  // Build max-heap by candIndex so popping yields ascending candIndex order.
  for (let start = Math.floor(len / 2) - 1; start >= 0; start -= 1) {
    let root = start;
    while (true) {
      const left = root * 2 + 1;
      if (left >= len) break;
      let largest = root;
      if ((candIndex[orderBuf[left] as number] as number) > (candIndex[orderBuf[largest] as number] as number)) {
        largest = left;
      }
      const right = left + 1;
      if (
        right < len &&
        (candIndex[orderBuf[right] as number] as number) > (candIndex[orderBuf[largest] as number] as number)
      ) {
        largest = right;
      }
      if (largest === root) break;
      const tmp = orderBuf[root] as number;
      orderBuf[root] = orderBuf[largest] as number;
      orderBuf[largest] = tmp;
      root = largest;
    }
  }

  for (let end = len - 1; end > 0; end -= 1) {
    const tmp = orderBuf[0] as number;
    orderBuf[0] = orderBuf[end] as number;
    orderBuf[end] = tmp;

    let root = 0;
    while (true) {
      const left = root * 2 + 1;
      if (left >= end) break;
      let largest = root;
      if ((candIndex[orderBuf[left] as number] as number) > (candIndex[orderBuf[largest] as number] as number)) {
        largest = left;
      }
      const right = left + 1;
      if (
        right < end &&
        (candIndex[orderBuf[right] as number] as number) > (candIndex[orderBuf[largest] as number] as number)
      ) {
        largest = right;
      }
      if (largest === root) break;
      const swap = orderBuf[root] as number;
      orderBuf[root] = orderBuf[largest] as number;
      orderBuf[largest] = swap;
      root = largest;
    }
  }
}

/**
 * Scalar-only local-offset 3-point Lagrange refinement writing directly into a `DetectedPeak`
 * slot without allocating a temporary `RefinedExtremum` record.
 */
function refineIntoPeakSlot(
  payload: SpectrumDataPayload,
  slot: DetectedPeak,
  isPeak: boolean,
  start: number,
  end: number,
): void {
  const idx = slot.sampleIndex;
  slot.refined = false;
  slot.refinedX = slot.x;
  slot.refinedY = slot.y;

  if (idx <= start || idx >= end - 1) {
    return;
  }

  const x = payload.x;
  const y = payload.y;
  const origin = payload.xOrigin;

  const y0 = y[idx - 1] as number;
  const y1 = slot.y;
  const y2 = y[idx + 1] as number;
  if (!Number.isFinite(y0) || !Number.isFinite(y1) || !Number.isFinite(y2)) {
    return;
  }

  const off0 = x[idx - 1] as number;
  const off1 = x[idx] as number;
  const off2 = x[idx + 1] as number;
  const x0 = origin + off0;
  const x1 = slot.x;
  const x2 = origin + off2;
  const d10 = off1 - off0;
  const d21 = off2 - off1;
  const d20 = d10 + d21;
  if (!(d10 > 0) || !(d21 > 0) || !(d20 > 0) || !(x0 < x1) || !(x1 < x2)) {
    return;
  }

  const s1 = (y1 - y0) / d10;
  const s2 = (y2 - y1) / d21;
  const a = (s2 - s1) / d20;
  if (!(isPeak ? a < 0 : a > 0) || !Number.isFinite(a)) {
    return;
  }

  const b = (s1 * d21 + s2 * d10) / d20;
  const uStar = -b / (2 * a);
  if (!(uStar > -d10) || !(uStar < d21)) {
    return;
  }

  const xStar = x1 + uStar;
  const yStar = y1 - (b * b) / (4 * a);
  if (!Number.isFinite(xStar) || !Number.isFinite(yStar) || !(xStar > x0) || !(xStar < x2)) {
    return;
  }

  slot.refined = true;
  slot.refinedX = xStar;
  slot.refinedY = yStar;
}

/**
 * Detects interior local peaks or valleys (`polarity: "peak" | "valley"`) in a single O(N)
 * streaming monotonic-stack pass with exact SciPy `peak_prominences` parity, `NaN` gap isolation,
 * streaming threshold rejection, and in-place heapsort `minDistanceX`/`minDistanceSamples`
 * suppression. Zero heap allocations during steady-state execution.
 */
export function detectPeaks(
  payload: SpectrumDataPayload,
  scratch: PeakDetectionScratch,
  out: PeakDetectionResult,
  options?: PeakDetectionOptions,
): PeakDetectionResult {
  const polarity: PeakPolarity =
    options !== undefined && options.polarity === "valley" ? "valley" : "peak";
  const isPeak = polarity === "peak";
  const sign = isPeak ? 1 : -1;

  const minProminence =
    options !== undefined && options.minProminence !== undefined && Number.isFinite(options.minProminence)
      ? options.minProminence
      : 0;
  const minDistanceX =
    options !== undefined && options.minDistanceX !== undefined && options.minDistanceX > 0
      ? options.minDistanceX
      : 0;
  const minDistanceSamples =
    options !== undefined &&
    options.minDistanceSamples !== undefined &&
    options.minDistanceSamples > 0
      ? options.minDistanceSamples
      : 0;
  const minValue =
    options !== undefined && options.minValue !== undefined
      ? options.minValue
      : Number.NEGATIVE_INFINITY;
  const maxValue =
    options !== undefined && options.maxValue !== undefined
      ? options.maxValue
      : Number.POSITIVE_INFINITY;
  const refineVertices = options === undefined || options.refineVertices !== false;

  let effectiveMaxPeaks = out.capacity;
  if (options !== undefined && options.maxPeaks !== undefined) {
    if (Number.isNaN(options.maxPeaks) || options.maxPeaks <= 0) {
      effectiveMaxPeaks = 0;
    } else if (options.maxPeaks < effectiveMaxPeaks) {
      effectiveMaxPeaks = Math.floor(options.maxPeaks);
    }
  }

  out.count = 0;
  out.truncated = false;
  out.polarity = polarity;
  out.sourceRevision = payload.revision;

  const n = payload.sampleCount;
  let start = 0;
  let end = n;
  if (options !== undefined) {
    start = resolveStartIndex(n, options.startIndex);
    end = resolveEndIndex(n, start, options.endIndex);
  }

  if (end - start < 3) {
    return out;
  }

  const x = payload.x;
  const y = payload.y;
  const origin = payload.xOrigin;
  const cap = scratch.capacity;

  const stackPeakIndex = scratch.stackPeakIndex;
  const stackPeakVal = scratch.stackPeakVal;
  const stackLeftMin = scratch.stackLeftMin;
  const stackLeftMinIdx = scratch.stackLeftMinIdx;
  const stackMinSince = scratch.stackMinSince;
  const stackMinSinceIdx = scratch.stackMinSinceIdx;

  const candIndex = scratch.candIndex;
  const candVal = scratch.candVal;
  const candProminence = scratch.candProminence;
  const candLeftBase = scratch.candLeftBase;
  const candRightBase = scratch.candRightBase;
  const candBaseLevelY = scratch.candBaseLevelY;
  const candX = scratch.candX;
  const orderBuf = scratch.orderBuf;

  let candCount = 0;
  let truncated = false;

  let inSegment = false;
  let stackTop = 0;
  let prevV = 0;
  let rising = false;
  let plateauStart = 0;
  let runningMin = 0;
  let runningMinFirstIdx = 0;
  let runningMinLastIdx = 0;

  for (let i = start; i <= end; i += 1) {
    const isFiniteSample = i < end && Number.isFinite(y[i]);

    if (!isFiniteSample) {
      if (inSegment && stackTop > 0) {
        // Flush active monotonic stack segment at NaN gap or end-of-range
        let tailMin = runningMin;
        let tailMinIdx = runningMinFirstIdx;
        while (stackTop > 0) {
          stackTop -= 1;
          const ms = stackMinSince[stackTop] as number;
          let rMin: number;
          let rMinIdx: number;
          if (ms <= tailMin) {
            rMin = ms;
            rMinIdx = stackMinSinceIdx[stackTop] as number;
          } else {
            rMin = tailMin;
            rMinIdx = tailMinIdx;
          }
          const pIdx = stackPeakIndex[stackTop] as number;
          const pVal = stackPeakVal[stackTop] as number;
          const lMin = stackLeftMin[stackTop] as number;
          const colVal = lMin >= rMin ? lMin : rMin;
          const prom = pVal - colVal;
          const rawPeakY = sign * pVal;

          if (prom >= minProminence && rawPeakY >= minValue && rawPeakY <= maxValue) {
            if (candCount < cap) {
              candIndex[candCount] = pIdx;
              candVal[candCount] = pVal;
              candProminence[candCount] = prom;
              candLeftBase[candCount] = stackLeftMinIdx[stackTop] as number;
              candRightBase[candCount] = rMinIdx;
              candBaseLevelY[candCount] = sign * colVal;
              candX[candCount] = origin + (x[pIdx] as number);
              candCount += 1;
            } else {
              truncated = true;
            }
          }

          tailMin = rMin;
          tailMinIdx = rMinIdx;
        }
      }
      inSegment = false;
      stackTop = 0;
      rising = false;
      continue;
    }

    const v = sign * (y[i] as number);

    if (!inSegment) {
      inSegment = true;
      prevV = v;
      rising = false;
      plateauStart = i;
      runningMin = v;
      runningMinFirstIdx = i;
      runningMinLastIdx = i;
      continue;
    }

    if (v > prevV) {
      rising = true;
      plateauStart = i;
      prevV = v;
      continue;
    }

    if (v === prevV) {
      if (!rising && v === runningMin) {
        runningMinLastIdx = i;
      }
      continue;
    }

    // v < prevV
    if (rising) {
      const peakIdx = Math.floor((plateauStart + (i - 1)) / 2);
      const peakVal = prevV;

      let rightSpanMin = runningMin;
      let rightSpanMinIdx = runningMinFirstIdx;
      let curLeftMin = runningMin;
      let curLeftMinIdx = runningMinLastIdx;

      while (stackTop > 0 && (stackPeakVal[stackTop - 1] as number) < peakVal) {
        stackTop -= 1;
        const ms = stackMinSince[stackTop] as number;
        let rMin: number;
        let rMinIdx: number;
        if (ms <= rightSpanMin) {
          rMin = ms;
          rMinIdx = stackMinSinceIdx[stackTop] as number;
        } else {
          rMin = rightSpanMin;
          rMinIdx = rightSpanMinIdx;
        }

        const pIdx = stackPeakIndex[stackTop] as number;
        const pVal = stackPeakVal[stackTop] as number;
        const lMin = stackLeftMin[stackTop] as number;
        const lMinIdx = stackLeftMinIdx[stackTop] as number;
        const colVal = lMin >= rMin ? lMin : rMin;
        const prom = pVal - colVal;
        const rawPeakY = sign * pVal;

        if (prom >= minProminence && rawPeakY >= minValue && rawPeakY <= maxValue) {
          if (candCount < cap) {
            candIndex[candCount] = pIdx;
            candVal[candCount] = pVal;
            candProminence[candCount] = prom;
            candLeftBase[candCount] = lMinIdx;
            candRightBase[candCount] = rMinIdx;
            candBaseLevelY[candCount] = sign * colVal;
            candX[candCount] = origin + (x[pIdx] as number);
            candCount += 1;
          } else {
            truncated = true;
          }
        }

        rightSpanMin = rMin;
        rightSpanMinIdx = rMinIdx;

        if (lMin < curLeftMin) {
          curLeftMin = lMin;
          curLeftMinIdx = lMinIdx;
        }
        if (rMin < curLeftMin) {
          curLeftMin = rMin;
          curLeftMinIdx = rMinIdx;
        }
      }

      if (stackTop > 0) {
        const below = stackTop - 1;
        if (rightSpanMin < (stackMinSince[below] as number)) {
          stackMinSince[below] = rightSpanMin;
          stackMinSinceIdx[below] = rightSpanMinIdx;
        }
        // O(1) transitive equal-height inheritance (SciPy strict `>` barrier semantics)
        if (
          (stackPeakVal[below] as number) === peakVal &&
          (stackLeftMin[below] as number) < curLeftMin
        ) {
          curLeftMin = stackLeftMin[below] as number;
          curLeftMinIdx = stackLeftMinIdx[below] as number;
        }
      }

      if (stackTop < cap) {
        stackPeakIndex[stackTop] = peakIdx;
        stackPeakVal[stackTop] = peakVal;
        stackLeftMin[stackTop] = curLeftMin;
        stackLeftMinIdx[stackTop] = curLeftMinIdx;
        stackMinSince[stackTop] = peakVal;
        stackMinSinceIdx[stackTop] = peakIdx;
        stackTop += 1;
      } else {
        truncated = true;
      }

      rising = false;
      runningMin = v;
      runningMinFirstIdx = i;
      runningMinLastIdx = i;
      prevV = v;
    } else {
      if (v < runningMin) {
        runningMin = v;
        runningMinFirstIdx = i;
        runningMinLastIdx = i;
      } else if (v === runningMin) {
        runningMinLastIdx = i;
      }
      prevV = v;
    }
  }

  if (candCount === 0) {
    out.truncated = truncated;
    return out;
  }

  for (let k = 0; k < candCount; k += 1) {
    orderBuf[k] = k;
  }

  const hasDistanceFilter = minDistanceX > 0 || minDistanceSamples > 0;
  let kept = 0;

  if (hasDistanceFilter || candCount > effectiveMaxPeaks) {
    heapSortByPriority(orderBuf, candCount, candVal, candProminence, candIndex);

    if (hasDistanceFilter) {
      for (let k = 0; k < candCount; k += 1) {
        const c = orderBuf[k] as number;
        const cx = candX[c] as number;
        const ci = candIndex[c] as number;
        let blocked = false;
        for (let a = 0; a < kept; a += 1) {
          const accepted = orderBuf[a] as number;
          if (
            (minDistanceX > 0 && Math.abs(cx - (candX[accepted] as number)) < minDistanceX) ||
            (minDistanceSamples > 0 &&
              Math.abs(ci - (candIndex[accepted] as number)) < minDistanceSamples)
          ) {
            blocked = true;
            break;
          }
        }
        if (!blocked) {
          if (kept < effectiveMaxPeaks) {
            orderBuf[kept] = c;
            kept += 1;
          } else {
            truncated = true;
            break;
          }
        }
      }
    } else {
      kept = effectiveMaxPeaks;
      truncated = true;
    }
  } else {
    kept = candCount;
  }

  // Emit accepted peaks strictly in ascending sampleIndex / physical X order
  heapSortBySampleIndex(orderBuf, kept, candIndex);

  const peaks = out.peaks;
  for (let j = 0; j < kept; j += 1) {
    const c = orderBuf[j] as number;
    const slot = peaks[j]!;
    const pIdx = candIndex[c] as number;
    const rawY = y[pIdx] as number;
    slot.sampleIndex = pIdx;
    slot.x = candX[c] as number;
    slot.y = rawY;
    slot.prominence = candProminence[c] as number;
    slot.leftBaseIndex = candLeftBase[c] as number;
    slot.rightBaseIndex = candRightBase[c] as number;
    slot.baseLevelY = candBaseLevelY[c] as number;
    if (refineVertices) {
      refineIntoPeakSlot(payload, slot, isPeak, start, end);
    } else {
      slot.refined = false;
      slot.refinedX = slot.x;
      slot.refinedY = slot.y;
    }
  }

  out.count = kept;
  out.truncated = truncated;
  return out;
}
