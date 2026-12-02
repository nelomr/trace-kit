/**
 * Zero-allocation spatial wafer analytics kernels writing strictly into caller-owned
 * result records and preallocated typed arrays.
 */

import { hitTestWaferGrid } from "./hit-test.js";
import {
  WAFER_DIE_STATUS_EDGE_EXCLUDED,
  WAFER_DIE_STATUS_FAIL,
  WAFER_DIE_STATUS_MISSING,
  WAFER_DIE_STATUS_REFERENCE,
  WAFER_DIE_STATUS_VALID,
  type WaferMapPayload,
} from "./payload.js";

export interface WaferYieldSummary {
  total: number;
  valid: number;
  pass: number;
  fail: number;
  missing: number;
  edgeExcluded: number;
  reference: number;
  tested: number;
  yieldPercent: number;
  finiteCount: number;
  min: number;
  max: number;
  mean: number;
  variance: number;
  stdDev: number;
}

export interface WaferHistogramMeta {
  domainMin: number;
  domainMax: number;
  binCount: number;
  inRangeCount: number;
  underflowCount: number;
  overflowCount: number;
  nanCount: number;
  excludedCount: number;
  maxBinCount: number;
}

export interface WaferBinSummaryMeta {
  totalBinned: number;
  unbinnedCount: number;
  overflowBinCount: number;
  outOfRangeBinCount: number;
  excludedCount: number;
  distinctBins: number;
  dominantBin: number;
}

export interface WaferRadialProfile {
  readonly ringCount: number;
  radiusMm: number;
  readonly ringOuterMm: Float64Array;
  readonly counts: Uint32Array;
  readonly means: Float64Array;
  readonly stdDevs: Float64Array;
  readonly mins: Float64Array;
  readonly maxs: Float64Array;
}

export interface WaferDeltaStats {
  matchedCount: number;
  unmatchedCount: number;
  finiteCount: number;
  nanCount: number;
  minDelta: number;
  maxDelta: number;
  meanDelta: number;
  stdDevDelta: number;
  rmsDelta: number;
}

export function createWaferYieldSummary(): WaferYieldSummary {
  return {
    total: 0,
    valid: 0,
    pass: 0,
    fail: 0,
    missing: 0,
    edgeExcluded: 0,
    reference: 0,
    tested: 0,
    yieldPercent: Number.NaN,
    finiteCount: 0,
    min: Number.NaN,
    max: Number.NaN,
    mean: Number.NaN,
    variance: Number.NaN,
    stdDev: Number.NaN,
  };
}

export function computeWaferYieldSummary(
  payload: WaferMapPayload,
  out: WaferYieldSummary,
): WaferYieldSummary {
  const n = payload.dieCount;
  const status = payload.status;
  const values = payload.values;
  const origin = payload.valueOrigin;

  let valid = 0;
  let fail = 0;
  let missing = 0;
  let edgeExcluded = 0;
  let reference = 0;

  let finiteCount = 0;
  let offsetMin = Number.POSITIVE_INFINITY;
  let offsetMax = Number.NEGATIVE_INFINITY;
  let offsetMean = 0;
  let m2 = 0;

  for (let i = 0; i < n; i += 1) {
    const st = status[i]!;
    if (st === WAFER_DIE_STATUS_VALID) {
      valid += 1;
    } else if (st === WAFER_DIE_STATUS_FAIL) {
      fail += 1;
    } else if (st === WAFER_DIE_STATUS_EDGE_EXCLUDED) {
      edgeExcluded += 1;
      continue;
    } else if (st === WAFER_DIE_STATUS_MISSING) {
      missing += 1;
      continue;
    } else if (st === WAFER_DIE_STATUS_REFERENCE) {
      reference += 1;
    }

    const v = values[i]!;
    if (Number.isFinite(v)) {
      finiteCount += 1;
      if (v < offsetMin) offsetMin = v;
      if (v > offsetMax) offsetMax = v;
      const delta = v - offsetMean;
      offsetMean += delta / finiteCount;
      m2 += delta * (v - offsetMean);
    }
  }

  const tested = valid + fail;
  out.total = n;
  out.valid = valid;
  out.pass = valid;
  out.fail = fail;
  out.missing = missing;
  out.edgeExcluded = edgeExcluded;
  out.reference = reference;
  out.tested = tested;
  out.yieldPercent = tested > 0 ? (valid / tested) * 100 : Number.NaN;
  out.finiteCount = finiteCount;

  if (finiteCount > 0) {
    const variance = m2 / finiteCount;
    out.min = origin + offsetMin;
    out.max = origin + offsetMax;
    out.mean = origin + offsetMean;
    out.variance = variance;
    out.stdDev = Math.sqrt(variance);
  } else {
    out.min = Number.NaN;
    out.max = Number.NaN;
    out.mean = Number.NaN;
    out.variance = Number.NaN;
    out.stdDev = Number.NaN;
  }

  return out;
}

export function createWaferHistogramMeta(): WaferHistogramMeta {
  return {
    domainMin: Number.NaN,
    domainMax: Number.NaN,
    binCount: 0,
    inRangeCount: 0,
    underflowCount: 0,
    overflowCount: 0,
    nanCount: 0,
    excludedCount: 0,
    maxBinCount: 0,
  };
}

export function computeWaferHistogram(
  payload: WaferMapPayload,
  domainMin: number,
  domainMax: number,
  outCounts: Uint32Array,
  outMeta: WaferHistogramMeta,
): WaferHistogramMeta {
  const binCount = outCounts.length;
  if (binCount < 1) {
    throw new RangeError("Histogram outCounts buffer must have length >= 1");
  }
  if (!Number.isFinite(domainMin) || !Number.isFinite(domainMax) || domainMin > domainMax) {
    throw new RangeError("Histogram requires finite domainMin <= domainMax");
  }

  for (let b = 0; b < binCount; b += 1) {
    outCounts[b] = 0;
  }

  const n = payload.dieCount;
  const status = payload.status;
  const values = payload.values;
  const origin = payload.valueOrigin;
  const span = domainMax - domainMin;
  const invSpan = span > 0 ? binCount / span : 0;
  const lastBin = binCount - 1;

  let inRangeCount = 0;
  let underflowCount = 0;
  let overflowCount = 0;
  let nanCount = 0;
  let excludedCount = 0;
  let maxBinCount = 0;

  for (let i = 0; i < n; i += 1) {
    const st = status[i]!;
    if (st === WAFER_DIE_STATUS_EDGE_EXCLUDED) {
      excludedCount += 1;
      continue;
    }
    if (st === WAFER_DIE_STATUS_MISSING) {
      nanCount += 1;
      continue;
    }
    const raw = values[i]!;
    if (!Number.isFinite(raw)) {
      nanCount += 1;
      continue;
    }

    const v = origin + raw;
    if (v < domainMin) {
      underflowCount += 1;
    } else if (v > domainMax) {
      overflowCount += 1;
    } else {
      inRangeCount += 1;
      let bin: number;
      if (span === 0) {
        bin = 0;
      } else if (v === domainMax) {
        bin = lastBin;
      } else {
        bin = Math.floor((v - domainMin) * invSpan);
        if (bin < 0) bin = 0;
        if (bin > lastBin) bin = lastBin;
      }
      const next = outCounts[bin]! + 1;
      outCounts[bin] = next;
      if (next > maxBinCount) {
        maxBinCount = next;
      }
    }
  }

  outMeta.domainMin = domainMin;
  outMeta.domainMax = domainMax;
  outMeta.binCount = binCount;
  outMeta.inRangeCount = inRangeCount;
  outMeta.underflowCount = underflowCount;
  outMeta.overflowCount = overflowCount;
  outMeta.nanCount = nanCount;
  outMeta.excludedCount = excludedCount;
  outMeta.maxBinCount = maxBinCount;
  return outMeta;
}

export function createWaferBinSummaryMeta(): WaferBinSummaryMeta {
  return {
    totalBinned: 0,
    unbinnedCount: 0,
    overflowBinCount: 0,
    outOfRangeBinCount: 0,
    excludedCount: 0,
    distinctBins: 0,
    dominantBin: -1,
  };
}

export function computeWaferBinSummary(
  payload: WaferMapPayload,
  outBinCounts: Uint32Array,
  outMeta: WaferBinSummaryMeta,
): WaferBinSummaryMeta {
  const maxSlots = outBinCounts.length;
  for (let b = 0; b < maxSlots; b += 1) {
    outBinCounts[b] = 0;
  }

  const n = payload.dieCount;
  const status = payload.status;
  const bins = payload.bins;

  let totalBinned = 0;
  let unbinnedCount = 0;
  let overflowBinCount = 0;
  let excludedCount = 0;
  let distinctBins = 0;
  let dominantBin = -1;
  let dominantCount = 0;

  for (let i = 0; i < n; i += 1) {
    const st = status[i]!;
    if (st === WAFER_DIE_STATUS_EDGE_EXCLUDED) {
      excludedCount += 1;
      continue;
    }
    if (st === WAFER_DIE_STATUS_MISSING) {
      unbinnedCount += 1;
      continue;
    }

    const bin = bins[i]!;
    if (bin >= maxSlots) {
      overflowBinCount += 1;
      continue;
    }

    const next = outBinCounts[bin]! + 1;
    outBinCounts[bin] = next;
    if (next === 1) {
      distinctBins += 1;
    }
    if (next > dominantCount) {
      dominantCount = next;
      dominantBin = bin;
    }
    totalBinned += 1;
  }

  outMeta.totalBinned = totalBinned;
  outMeta.unbinnedCount = unbinnedCount;
  outMeta.overflowBinCount = overflowBinCount;
  outMeta.outOfRangeBinCount = overflowBinCount;
  outMeta.excludedCount = excludedCount;
  outMeta.distinctBins = distinctBins;
  outMeta.dominantBin = dominantBin;
  return outMeta;
}

export function createWaferRadialProfile(ringCount: number): WaferRadialProfile {
  if (!Number.isInteger(ringCount) || ringCount < 1) {
    throw new RangeError(`ringCount must be a positive integer, received ${String(ringCount)}`);
  }
  return {
    ringCount,
    radiusMm: 0,
    ringOuterMm: new Float64Array(ringCount),
    counts: new Uint32Array(ringCount),
    means: new Float64Array(ringCount),
    stdDevs: new Float64Array(ringCount),
    mins: new Float64Array(ringCount),
    maxs: new Float64Array(ringCount),
  };
}

export function computeWaferRadialProfile(
  payload: WaferMapPayload,
  out: WaferRadialProfile,
): WaferRadialProfile {
  const ringCount = out.ringCount;
  if (ringCount < 1) {
    throw new RangeError("WaferRadialProfile ringCount must be >= 1");
  }

  const usableRadius =
    payload.geometry.usableRadiusMm > 0
      ? payload.geometry.usableRadiusMm
      : payload.geometry.radiusMm;
  const usableRadiusSq = usableRadius * usableRadius;
  const ringWidth = usableRadius / ringCount;

  out.radiusMm = usableRadius;

  const ringOuterMm = out.ringOuterMm;
  const counts = out.counts;
  const means = out.means;
  const stdDevs = out.stdDevs;
  const mins = out.mins;
  const maxs = out.maxs;

  for (let k = 0; k < ringCount; k += 1) {
    ringOuterMm[k] = (k + 1) * ringWidth;
    counts[k] = 0;
    means[k] = 0;
    stdDevs[k] = 0;
    mins[k] = Number.POSITIVE_INFINITY;
    maxs[k] = Number.NEGATIVE_INFINITY;
  }

  const n = payload.dieCount;
  const status = payload.status;
  const values = payload.values;
  const xMm = payload.xMm;
  const yMm = payload.yMm;
  const origin = payload.valueOrigin;
  const lastRing = ringCount - 1;

  // Per-die pass uses squared radius rSq = x*x + y*y against squared ring edges
  // (zero Math.hypot / Math.sqrt inside the per-die loop).
  for (let i = 0; i < n; i += 1) {
    const st = status[i]!;
    if (st === WAFER_DIE_STATUS_EDGE_EXCLUDED || st === WAFER_DIE_STATUS_MISSING) {
      continue;
    }
    const v = values[i]!;
    if (!Number.isFinite(v)) {
      continue;
    }

    const x = xMm[i]!;
    const y = yMm[i]!;
    const rSq = x * x + y * y;
    if (rSq > usableRadiusSq) {
      continue;
    }

    let lo = 0;
    let hi = lastRing;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const edge = ringOuterMm[mid]!;
      if (rSq <= edge * edge) {
        hi = mid;
      } else {
        lo = mid + 1;
      }
    }
    const ring = lo;

    const countNext = counts[ring]! + 1;
    counts[ring] = countNext;
    const prevMean = means[ring]!;
    const delta = v - prevMean;
    const nextMean = prevMean + delta / countNext;
    means[ring] = nextMean;
    stdDevs[ring] = stdDevs[ring]! + delta * (v - nextMean);
    if (v < mins[ring]!) mins[ring] = v;
    if (v > maxs[ring]!) maxs[ring] = v;
  }

  for (let k = 0; k < ringCount; k += 1) {
    const c = counts[k]!;
    if (c === 0) {
      means[k] = Number.NaN;
      stdDevs[k] = Number.NaN;
      mins[k] = Number.NaN;
      maxs[k] = Number.NaN;
    } else {
      means[k] = origin + means[k]!;
      mins[k] = origin + mins[k]!;
      maxs[k] = origin + maxs[k]!;
      stdDevs[k] = Math.sqrt(stdDevs[k]! / c);
    }
  }

  return out;
}

export function createWaferDeltaStats(): WaferDeltaStats {
  return {
    matchedCount: 0,
    unmatchedCount: 0,
    finiteCount: 0,
    nanCount: 0,
    minDelta: Number.NaN,
    maxDelta: Number.NaN,
    meanDelta: Number.NaN,
    stdDevDelta: Number.NaN,
    rmsDelta: Number.NaN,
  };
}

export function computeWaferDelta(
  payloadA: WaferMapPayload,
  payloadB: WaferMapPayload,
  outDeltaValues: Float32Array,
  outStats: WaferDeltaStats,
): WaferDeltaStats {
  const n = payloadA.dieCount;
  if (outDeltaValues.length < n) {
    throw new RangeError(
      `outDeltaValues length (${outDeltaValues.length}) must be >= payloadA.dieCount (${n})`,
    );
  }

  const rowsA = payloadA.rows;
  const colsA = payloadA.cols;
  const valuesA = payloadA.values;
  const statusA = payloadA.status;
  const valuesB = payloadB.values;
  const statusB = payloadB.status;
  const originDiff = payloadA.valueOrigin - payloadB.valueOrigin;

  let matchedCount = 0;
  let unmatchedCount = 0;
  let finiteCount = 0;
  let nanCount = 0;
  let minDelta = Number.POSITIVE_INFINITY;
  let maxDelta = Number.NEGATIVE_INFINITY;
  let meanDelta = 0;
  let m2 = 0;
  let sumSq = 0;

  for (let i = 0; i < n; i += 1) {
    const j = hitTestWaferGrid(payloadB, rowsA[i]!, colsA[i]!);
    if (j < 0 || j >= payloadB.dieCount) {
      unmatchedCount += 1;
      nanCount += 1;
      outDeltaValues[i] = Number.NaN;
      continue;
    }

    matchedCount += 1;
    const stA = statusA[i]!;
    const stB = statusB[j]!;
    if (
      stA === WAFER_DIE_STATUS_EDGE_EXCLUDED ||
      stA === WAFER_DIE_STATUS_MISSING ||
      stB === WAFER_DIE_STATUS_EDGE_EXCLUDED ||
      stB === WAFER_DIE_STATUS_MISSING
    ) {
      nanCount += 1;
      outDeltaValues[i] = Number.NaN;
      continue;
    }

    const valA = valuesA[i]!;
    const valB = valuesB[j]!;
    if (!Number.isFinite(valA) || !Number.isFinite(valB)) {
      nanCount += 1;
      outDeltaValues[i] = Number.NaN;
      continue;
    }

    const delta = originDiff + (valA - valB);
    outDeltaValues[i] = delta;
    finiteCount += 1;
    if (delta < minDelta) minDelta = delta;
    if (delta > maxDelta) maxDelta = delta;
    const d = delta - meanDelta;
    meanDelta += d / finiteCount;
    m2 += d * (delta - meanDelta);
    sumSq += delta * delta;
  }

  outStats.matchedCount = matchedCount;
  outStats.unmatchedCount = unmatchedCount;
  outStats.finiteCount = finiteCount;
  outStats.nanCount = nanCount;

  if (finiteCount > 0) {
    outStats.minDelta = minDelta;
    outStats.maxDelta = maxDelta;
    outStats.meanDelta = meanDelta;
    outStats.stdDevDelta = Math.sqrt(m2 / finiteCount);
    outStats.rmsDelta = Math.sqrt(sumSq / finiteCount);
  } else {
    outStats.minDelta = Number.NaN;
    outStats.maxDelta = Number.NaN;
    outStats.meanDelta = Number.NaN;
    outStats.stdDevDelta = Number.NaN;
    outStats.rmsDelta = Number.NaN;
  }

  return outStats;
}
