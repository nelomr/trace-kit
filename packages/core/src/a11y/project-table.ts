/**
 * Pure, DOM-free tabular projection and concise screen-reader summary generator for
 * `SpectrumDataPayload` and `TraceCollection`.
 *
 * Uses `resolveSampleWindow` ($O(\log N)$, f64 `xOrigin + x[i]`) and a dedicated single-pass
 * bucket scanner that preserves narrow optical features (e.g., 4.0 pm pi-FBG notches) and retains
 * finite extrema across partial `NaN` gaps while annotating gap counts explicitly.
 */
import type { SpectrumDataPayload } from "../payload/spectrum-data-payload.js";
import type { TraceCollection } from "../payload/trace-collection.js";
import { createSampleSpan, resolveSampleWindow } from "../viewport/window.js";
import {
  clampOptionPrecision,
  deriveAutoXPrecision,
  formatA11yNumber,
  formatA11yYValue,
} from "./number-format.js";
import type {
  A11yDomainWindow,
  A11yLiveStatus,
  A11yRowKind,
  A11yTableOptions,
  A11yTableProjection,
  A11yTableRow,
  A11yTableSource,
  A11yTableSummary,
  A11yTraceSummary,
} from "./types.js";

/** Default maximum number of projected rows across all traces. */
export const DEFAULT_A11Y_MAX_ROWS = 32;
/** Minimum allowed `maxRows` budget after normalization. */
export const MIN_A11Y_ROWS = 2;
/** Hard upper bound on projected rows to protect assistive-technology DOM budgets. */
export const MAX_A11Y_ROWS = 256;

const DEFAULT_X_LABEL = "X";
const DEFAULT_Y_LABEL = "Y";
const DEFAULT_TRACE_LABEL = "Trace 1";
const GAP_LABEL = "Gap";

interface TraceWorkItem {
  readonly traceId: string;
  readonly payload: SpectrumDataPayload;
  readonly start: number;
  readonly end: number;
}

function isTraceCollection(source: A11yTableSource): source is TraceCollection {
  return "entries" in source && Array.isArray(source.entries);
}

function normalizeMaxRows(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) {
    return DEFAULT_A11Y_MAX_ROWS;
  }
  const floored = Math.floor(raw);
  if (floored < MIN_A11Y_ROWS) return MIN_A11Y_ROWS;
  if (floored > MAX_A11Y_ROWS) return MAX_A11Y_ROWS;
  return floored;
}

function resolveLabel(value: string | undefined, fallback: string): string {
  if (value === undefined) return fallback;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function formatHeader(label: string, unit: string): string {
  const trimmed = unit.trim();
  return trimmed.length > 0 ? `${label} (${trimmed})` : label;
}

function formatUnitSuffix(unit: string): string {
  const trimmed = unit.trim();
  return trimmed.length > 0 ? ` ${trimmed}` : "";
}

function formatGapNote(gapCount: number, allGap: boolean): string {
  if (gapCount <= 0) return "";
  if (allGap) {
    return gapCount === 1 ? "1 missing sample" : `${gapCount} missing samples`;
  }
  return gapCount === 1 ? "1 gap in interval" : `${gapCount} gaps in interval`;
}

function createRow(
  traceId: string,
  kind: A11yRowKind,
  x: number,
  y: number | null,
  xText: string,
  yText: string,
  xUnit: string,
  yUnit: string,
  sampleIndex: number,
  isGap: boolean,
  hasGap: boolean,
  gapCount: number,
  note: string,
): A11yTableRow {
  return Object.freeze({
    traceId,
    kind,
    x,
    y,
    xText,
    yText,
    xUnit,
    yUnit,
    sampleIndex,
    isGap,
    hasGap,
    gapCount,
    note,
  });
}

function createEmptyTraceSummary(
  traceId: string,
  xUnit: string,
  yUnit: string,
): A11yTraceSummary {
  return Object.freeze({
    traceId,
    xUnit,
    yUnit,
    visibleSamples: 0,
    finiteSamples: 0,
    gapSamples: 0,
    xMin: Number.NaN,
    xMax: Number.NaN,
    yMin: Number.NaN,
    yMax: Number.NaN,
    minX: Number.NaN,
    peakX: Number.NaN,
  });
}

function buildCaption(
  summary: A11yTableSummary,
  hasTraceColumn: boolean,
  rowCount: number,
  xPrecision: number,
  yPrecisionOpt: number | undefined,
): string {
  if (summary.totalVisibleSamples === 0) {
    if (hasTraceColumn && summary.traceCount > 0) {
      const traceWord = summary.traceCount === 1 ? "trace" : "traces";
      return `Spectrum data (${summary.traceCount} ${traceWord}): no visible samples in the current window.`;
    }
    return "Spectrum data: no visible samples in the current window.";
  }

  const xUnitSuffix = formatUnitSuffix(summary.xUnit);
  const yUnitSuffix = formatUnitSuffix(summary.yUnit);
  const xMinText = formatA11yNumber(summary.xMin, xPrecision);
  const xMaxText = formatA11yNumber(summary.xMax, xPrecision);
  const sampleWord = summary.totalVisibleSamples === 1 ? "sample" : "samples";
  const rowWord = rowCount === 1 ? "row" : "rows";
  const tracePrefix = hasTraceColumn
    ? ` (${summary.traceCount} ${summary.traceCount === 1 ? "trace" : "traces"})`
    : "";

  let text = `Spectrum data${tracePrefix} from ${xMinText} to ${xMaxText}${xUnitSuffix}: ${summary.totalVisibleSamples} visible ${sampleWord} (${rowCount} ${rowWord} shown)`;

  if (summary.totalFiniteSamples > 0) {
    if (summary.heterogeneousYUnits) {
      text += `; ${summary.totalFiniteSamples} finite samples across multiple Y units`;
    } else {
      const yMinText = formatA11yYValue(summary.yMin, yPrecisionOpt);
      const yMaxText = formatA11yYValue(summary.yMax, yPrecisionOpt);
      const peakXText = formatA11yNumber(summary.peakX, xPrecision);
      text += `; Y range ${yMinText} to ${yMaxText}${yUnitSuffix}, peak ${yMaxText}${yUnitSuffix} at ${peakXText}${xUnitSuffix}`;
    }
  } else {
    text += "; all samples missing (gaps)";
  }

  if (summary.totalGapSamples > 0) {
    const gapWord = summary.totalGapSamples === 1 ? "gap" : "gaps";
    text += `; ${summary.totalGapSamples} ${gapWord}`;
  }

  return text + ".";
}

function createEmptyProjection(
  xLabel: string,
  yLabel: string,
  xUnit: string,
  yUnit: string,
  hasTraceColumn: boolean,
  heterogeneousYUnits: boolean,
  maxRows: number,
  traces: readonly A11yTraceSummary[],
): A11yTableProjection {
  const columns = hasTraceColumn
    ? Object.freeze([
        "Trace",
        formatHeader(xLabel, xUnit),
        heterogeneousYUnits ? yLabel : formatHeader(yLabel, yUnit),
      ])
    : Object.freeze([formatHeader(xLabel, xUnit), formatHeader(yLabel, yUnit)]);

  const summary: A11yTableSummary = Object.freeze({
    traceCount: traces.length,
    totalVisibleSamples: 0,
    totalFiniteSamples: 0,
    totalGapSamples: 0,
    xMin: Number.NaN,
    xMax: Number.NaN,
    yMin: Number.NaN,
    yMax: Number.NaN,
    minX: Number.NaN,
    peakX: Number.NaN,
    xUnit,
    yUnit,
    heterogeneousYUnits,
    traces: Object.freeze([...traces]),
  });

  const caption = buildCaption(summary, hasTraceColumn, 0, 3, undefined);
  return Object.freeze({
    caption,
    columns,
    hasTraceColumn,
    rows: Object.freeze([]),
    summary,
    maxRows,
    truncated: false,
  });
}

function scanTraceIntoRows(
  item: TraceWorkItem,
  budget: number,
  xPrecision: number,
  yPrecisionOpt: number | undefined,
  rowsOut: A11yTableRow[],
): { readonly summary: A11yTraceSummary; readonly truncated: boolean } {
  const { traceId, payload, start, end } = item;
  const visibleCount = end - start;
  const xUnit = payload.xUnit;
  const yUnit = payload.yUnit;

  if (visibleCount <= 0) {
    return {
      summary: createEmptyTraceSummary(traceId, xUnit, yUnit),
      truncated: false,
    };
  }

  const xArr = payload.x;
  const yArr = payload.y;
  const xOrigin = payload.xOrigin;

  let traceFinite = 0;
  let traceGaps = 0;
  let traceXMin = Number.POSITIVE_INFINITY;
  let traceXMax = Number.NEGATIVE_INFINITY;
  let traceYMin = Number.POSITIVE_INFINITY;
  let traceYMax = Number.NEGATIVE_INFINITY;
  let traceMinX = Number.NaN;
  let tracePeakX = Number.NaN;

  // Case 1: Trace omitted from rows because active traces exceed maxRows (budget === 0)
  // or compressed to a single representative row (budget === 1).
  if (budget <= 1) {
    let peakIdx = -1;
    let peakVal = Number.NEGATIVE_INFINITY;
    for (let i = start; i < end; i += 1) {
      const absX = xOrigin + (xArr[i] as number);
      if (absX < traceXMin) traceXMin = absX;
      if (absX > traceXMax) traceXMax = absX;
      const yi = yArr[i] as number;
      if (Number.isFinite(yi)) {
        traceFinite += 1;
        if (yi < traceYMin) {
          traceYMin = yi;
          traceMinX = absX;
        }
        if (yi > traceYMax) {
          traceYMax = yi;
          tracePeakX = absX;
        }
        if (yi > peakVal) {
          peakVal = yi;
          peakIdx = i;
        }
      } else {
        traceGaps += 1;
      }
    }

    if (budget === 1) {
      if (traceFinite > 0 && peakIdx >= 0) {
        const absX = xOrigin + (xArr[peakIdx] as number);
        const yVal = yArr[peakIdx] as number;
        const hasGap = traceGaps > 0;
        rowsOut.push(
          createRow(
            traceId,
            visibleCount === 1 ? "sample" : "max",
            absX,
            yVal,
            formatA11yNumber(absX, xPrecision),
            formatA11yYValue(yVal, yPrecisionOpt),
            xUnit,
            yUnit,
            peakIdx,
            false,
            hasGap,
            traceGaps,
            formatGapNote(traceGaps, false),
          ),
        );
      } else {
        const midIdx = start + Math.floor(visibleCount / 2);
        const absX = xOrigin + (xArr[midIdx] as number);
        rowsOut.push(
          createRow(
            traceId,
            "gap",
            absX,
            null,
            formatA11yNumber(absX, xPrecision),
            GAP_LABEL,
            xUnit,
            yUnit,
            midIdx,
            true,
            true,
            traceGaps,
            formatGapNote(traceGaps, true),
          ),
        );
      }
    }

    const summary: A11yTraceSummary = Object.freeze({
      traceId,
      xUnit,
      yUnit,
      visibleSamples: visibleCount,
      finiteSamples: traceFinite,
      gapSamples: traceGaps,
      xMin: traceXMin,
      xMax: traceXMax,
      yMin: traceFinite > 0 ? traceYMin : Number.NaN,
      yMax: traceFinite > 0 ? traceYMax : Number.NaN,
      minX: traceMinX,
      peakX: tracePeakX,
    });
    return { summary, truncated: budget === 0 || visibleCount > 1 };
  }

  // Case 2: Unbucketed direct pass-through (visibleCount <= budget).
  if (visibleCount <= budget) {
    let gapRunStart = -1;
    let gapRunCount = 0;

    for (let i = start; i < end; i += 1) {
      const absX = xOrigin + (xArr[i] as number);
      if (absX < traceXMin) traceXMin = absX;
      if (absX > traceXMax) traceXMax = absX;
      const yi = yArr[i] as number;

      if (Number.isFinite(yi)) {
        if (gapRunCount > 0) {
          const midIdx = gapRunStart + Math.floor(gapRunCount / 2);
          const gapX = xOrigin + (xArr[midIdx] as number);
          rowsOut.push(
            createRow(
              traceId,
              "gap",
              gapX,
              null,
              formatA11yNumber(gapX, xPrecision),
              GAP_LABEL,
              xUnit,
              yUnit,
              midIdx,
              true,
              true,
              gapRunCount,
              formatGapNote(gapRunCount, true),
            ),
          );
          gapRunCount = 0;
          gapRunStart = -1;
        }

        traceFinite += 1;
        if (yi < traceYMin) {
          traceYMin = yi;
          traceMinX = absX;
        }
        if (yi > traceYMax) {
          traceYMax = yi;
          tracePeakX = absX;
        }

        rowsOut.push(
          createRow(
            traceId,
            "sample",
            absX,
            yi,
            formatA11yNumber(absX, xPrecision),
            formatA11yYValue(yi, yPrecisionOpt),
            xUnit,
            yUnit,
            i,
            false,
            false,
            0,
            "",
          ),
        );
      } else {
        traceGaps += 1;
        if (gapRunCount === 0) {
          gapRunStart = i;
        }
        gapRunCount += 1;
      }
    }

    if (gapRunCount > 0) {
      const midIdx = gapRunStart + Math.floor(gapRunCount / 2);
      const gapX = xOrigin + (xArr[midIdx] as number);
      rowsOut.push(
        createRow(
          traceId,
          "gap",
          gapX,
          null,
          formatA11yNumber(gapX, xPrecision),
          GAP_LABEL,
          xUnit,
          yUnit,
          midIdx,
          true,
          true,
          gapRunCount,
          formatGapNote(gapRunCount, true),
        ),
      );
    }

    const summary: A11yTraceSummary = Object.freeze({
      traceId,
      xUnit,
      yUnit,
      visibleSamples: visibleCount,
      finiteSamples: traceFinite,
      gapSamples: traceGaps,
      xMin: traceXMin,
      xMax: traceXMax,
      yMin: traceFinite > 0 ? traceYMin : Number.NaN,
      yMax: traceFinite > 0 ? traceYMax : Number.NaN,
      minX: traceMinX,
      peakX: tracePeakX,
    });
    return { summary, truncated: false };
  }

  // Case 3: Single-pass point-pair envelope bucketing (visibleCount > budget, budget >= 2).
  // Preserves narrow peaks/notches and retains finite extrema across partial NaN gaps.
  const bucketCount = Math.max(1, Math.floor(budget / 2));

  for (let b = 0; b < bucketCount; b += 1) {
    const bStart = start + Math.floor((b * visibleCount) / bucketCount);
    const bEnd = start + Math.floor(((b + 1) * visibleCount) / bucketCount);
    if (bEnd <= bStart) continue;

    let minIdx = -1;
    let maxIdx = -1;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let bFinite = 0;
    let bGaps = 0;

    for (let i = bStart; i < bEnd; i += 1) {
      const absX = xOrigin + (xArr[i] as number);
      if (absX < traceXMin) traceXMin = absX;
      if (absX > traceXMax) traceXMax = absX;
      const yi = yArr[i] as number;

      if (Number.isFinite(yi)) {
        bFinite += 1;
        traceFinite += 1;
        if (yi < minY) {
          minY = yi;
          minIdx = i;
        }
        if (yi > maxY) {
          maxY = yi;
          maxIdx = i;
        }
        if (yi < traceYMin) {
          traceYMin = yi;
          traceMinX = absX;
        }
        if (yi > traceYMax) {
          traceYMax = yi;
          tracePeakX = absX;
        }
      } else {
        bGaps += 1;
        traceGaps += 1;
      }
    }

    if (bFinite === 0 || minIdx < 0 || maxIdx < 0) {
      const midIdx = bStart + Math.floor((bEnd - bStart) / 2);
      const gapX = xOrigin + (xArr[midIdx] as number);
      rowsOut.push(
        createRow(
          traceId,
          "gap",
          gapX,
          null,
          formatA11yNumber(gapX, xPrecision),
          GAP_LABEL,
          xUnit,
          yUnit,
          midIdx,
          true,
          true,
          bGaps,
          formatGapNote(bGaps, true),
        ),
      );
      continue;
    }

    const hasGap = bGaps > 0;
    const note = formatGapNote(bGaps, false);

    if (minIdx === maxIdx) {
      const absX = xOrigin + (xArr[minIdx] as number);
      rowsOut.push(
        createRow(
          traceId,
          "sample",
          absX,
          minY,
          formatA11yNumber(absX, xPrecision),
          formatA11yYValue(minY, yPrecisionOpt),
          xUnit,
          yUnit,
          minIdx,
          false,
          hasGap,
          bGaps,
          note,
        ),
      );
      continue;
    }

    // Emit point-pair envelope in monotone source-index order.
    if (minIdx < maxIdx) {
      const minAbsX = xOrigin + (xArr[minIdx] as number);
      const maxAbsX = xOrigin + (xArr[maxIdx] as number);
      rowsOut.push(
        createRow(
          traceId,
          "min",
          minAbsX,
          minY,
          formatA11yNumber(minAbsX, xPrecision),
          formatA11yYValue(minY, yPrecisionOpt),
          xUnit,
          yUnit,
          minIdx,
          false,
          hasGap,
          bGaps,
          note,
        ),
      );
      rowsOut.push(
        createRow(
          traceId,
          "max",
          maxAbsX,
          maxY,
          formatA11yNumber(maxAbsX, xPrecision),
          formatA11yYValue(maxY, yPrecisionOpt),
          xUnit,
          yUnit,
          maxIdx,
          false,
          hasGap,
          bGaps,
          note,
        ),
      );
    } else {
      const maxAbsX = xOrigin + (xArr[maxIdx] as number);
      const minAbsX = xOrigin + (xArr[minIdx] as number);
      rowsOut.push(
        createRow(
          traceId,
          "max",
          maxAbsX,
          maxY,
          formatA11yNumber(maxAbsX, xPrecision),
          formatA11yYValue(maxY, yPrecisionOpt),
          xUnit,
          yUnit,
          maxIdx,
          false,
          hasGap,
          bGaps,
          note,
        ),
      );
      rowsOut.push(
        createRow(
          traceId,
          "min",
          minAbsX,
          minY,
          formatA11yNumber(minAbsX, xPrecision),
          formatA11yYValue(minY, yPrecisionOpt),
          xUnit,
          yUnit,
          minIdx,
          false,
          hasGap,
          bGaps,
          note,
        ),
      );
    }
  }

  const summary: A11yTraceSummary = Object.freeze({
    traceId,
    xUnit,
    yUnit,
    visibleSamples: visibleCount,
    finiteSamples: traceFinite,
    gapSamples: traceGaps,
    xMin: traceXMin,
    xMax: traceXMax,
    yMin: traceFinite > 0 ? traceYMin : Number.NaN,
    yMax: traceFinite > 0 ? traceYMax : Number.NaN,
    minX: traceMinX,
    peakX: tracePeakX,
  });
  return { summary, truncated: true };
}

/**
 * Projects a `SpectrumDataPayload` or `TraceCollection` over an optional inclusive X domain
 * window into a bounded, frozen, locale-independent tabular representation suitable for
 * screen-reader semantic `<table>` rendering and `aria-live` summaries.
 */
export function projectA11yTable(
  source: A11yTableSource | null | undefined,
  domain?: A11yDomainWindow | null,
  options?: A11yTableOptions,
): A11yTableProjection {
  const maxRows = normalizeMaxRows(options?.maxRows);
  const xLabel = resolveLabel(options?.xLabel, DEFAULT_X_LABEL);
  const yLabel = resolveLabel(options?.yLabel, DEFAULT_Y_LABEL);
  const traceLabel = resolveLabel(options?.traceLabel, DEFAULT_TRACE_LABEL);
  const xPrecisionOpt = clampOptionPrecision(options?.xPrecision);
  const yPrecisionOpt = clampOptionPrecision(options?.yPrecision);

  if (source === null || source === undefined) {
    return createEmptyProjection(xLabel, yLabel, "", "", false, false, maxRows, []);
  }

  // Omitted / null domain selects the full payload extent; explicit domain bounds (including
  // inverted or NaN bounds) are forwarded verbatim to `resolveSampleWindow` which yields an
  // empty span safely.
  const effXMin =
    domain === undefined || domain === null ? Number.NEGATIVE_INFINITY : domain.xMin;
  const effXMax =
    domain === undefined || domain === null ? Number.POSITIVE_INFINITY : domain.xMax;

  const hasTraceColumn = isTraceCollection(source);
  const span = createSampleSpan();
  const workItems: TraceWorkItem[] = [];

  let firstXUnit = "";
  let firstYUnit = "";
  let hasAnyTrace = false;
  let heterogeneousXUnits = false;
  let heterogeneousYUnits = false;
  let activeCount = 0;
  let previewXMin = Number.POSITIVE_INFINITY;
  let previewXMax = Number.NEGATIVE_INFINITY;

  if (hasTraceColumn) {
    const entries = source.entries;
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (entry === undefined) continue;
      const payload = entry.payload;
      if (!hasAnyTrace) {
        firstXUnit = payload.xUnit;
        firstYUnit = payload.yUnit;
        hasAnyTrace = true;
      } else {
        if (payload.xUnit !== firstXUnit) heterogeneousXUnits = true;
        if (payload.yUnit !== firstYUnit) heterogeneousYUnits = true;
      }

      resolveSampleWindow(payload, effXMin, effXMax, span);
      const start = span.start;
      const end = span.end;
      if (end > start) {
        activeCount += 1;
        const leftX = payload.xOrigin + (payload.x[start] as number);
        const rightX = payload.xOrigin + (payload.x[end - 1] as number);
        if (leftX < previewXMin) previewXMin = leftX;
        if (rightX > previewXMax) previewXMax = rightX;
      }
      workItems.push({ traceId: entry.id, payload, start, end });
    }
  } else {
    firstXUnit = source.xUnit;
    firstYUnit = source.yUnit;
    hasAnyTrace = true;
    resolveSampleWindow(source, effXMin, effXMax, span);
    const start = span.start;
    const end = span.end;
    if (end > start) {
      activeCount = 1;
      previewXMin = source.xOrigin + (source.x[start] as number);
      previewXMax = source.xOrigin + (source.x[end - 1] as number);
    }
    workItems.push({ traceId: traceLabel, payload: source, start, end });
  }

  const sharedXUnit = heterogeneousXUnits ? "" : firstXUnit;
  const sharedYUnit = heterogeneousYUnits ? "" : firstYUnit;

  if (activeCount === 0) {
    const emptyTraces: A11yTraceSummary[] = [];
    for (let i = 0; i < workItems.length; i += 1) {
      const item = workItems[i]!;
      emptyTraces.push(
        createEmptyTraceSummary(item.traceId, item.payload.xUnit, item.payload.yUnit),
      );
    }
    return createEmptyProjection(
      xLabel,
      yLabel,
      sharedXUnit,
      sharedYUnit,
      hasTraceColumn,
      heterogeneousYUnits,
      maxRows,
      emptyTraces,
    );
  }

  let visibleSpan = previewXMax - previewXMin;
  if (
    !(visibleSpan > 0) &&
    domain !== undefined &&
    domain !== null &&
    Number.isFinite(domain.xMin) &&
    Number.isFinite(domain.xMax) &&
    domain.xMax > domain.xMin
  ) {
    visibleSpan = domain.xMax - domain.xMin;
  }
  const xPrecision = xPrecisionOpt ?? deriveAutoXPrecision(visibleSpan);

  const rows: A11yTableRow[] = [];
  const traceSummaries: A11yTraceSummary[] = [];

  let totalVisibleSamples = 0;
  let totalFiniteSamples = 0;
  let totalGapSamples = 0;
  let globalXMin = Number.POSITIVE_INFINITY;
  let globalXMax = Number.NEGATIVE_INFINITY;
  let globalYMin = Number.POSITIVE_INFINITY;
  let globalYMax = Number.NEGATIVE_INFINITY;
  let globalMinX = Number.NaN;
  let globalPeakX = Number.NaN;
  let truncated = false;

  const baseBudget = activeCount <= maxRows ? Math.floor(maxRows / activeCount) : 0;
  const remBudget = activeCount <= maxRows ? maxRows - baseBudget * activeCount : 0;
  let activeIndex = 0;

  for (let i = 0; i < workItems.length; i += 1) {
    const item = workItems[i]!;
    const visible = item.end - item.start;
    let traceBudget = 0;
    if (visible > 0) {
      if (activeCount <= maxRows) {
        traceBudget = baseBudget + (activeIndex < remBudget ? 1 : 0);
      } else {
        traceBudget = activeIndex < maxRows ? 1 : 0;
      }
      activeIndex += 1;
    }

    const scanned = scanTraceIntoRows(item, traceBudget, xPrecision, yPrecisionOpt, rows);
    const ts = scanned.summary;
    traceSummaries.push(ts);
    if (scanned.truncated) truncated = true;

    totalVisibleSamples += ts.visibleSamples;
    totalFiniteSamples += ts.finiteSamples;
    totalGapSamples += ts.gapSamples;

    if (ts.visibleSamples > 0) {
      if (ts.xMin < globalXMin) globalXMin = ts.xMin;
      if (ts.xMax > globalXMax) globalXMax = ts.xMax;
    }
    if (!heterogeneousYUnits && ts.finiteSamples > 0) {
      if (ts.yMin < globalYMin) {
        globalYMin = ts.yMin;
        globalMinX = ts.minX;
      }
      if (ts.yMax > globalYMax) {
        globalYMax = ts.yMax;
        globalPeakX = ts.peakX;
      }
    }
  }

  const hasGlobalY = !heterogeneousYUnits && totalFiniteSamples > 0;
  const summary: A11yTableSummary = Object.freeze({
    traceCount: workItems.length,
    totalVisibleSamples,
    totalFiniteSamples,
    totalGapSamples,
    xMin: totalVisibleSamples > 0 ? globalXMin : Number.NaN,
    xMax: totalVisibleSamples > 0 ? globalXMax : Number.NaN,
    yMin: hasGlobalY ? globalYMin : Number.NaN,
    yMax: hasGlobalY ? globalYMax : Number.NaN,
    minX: hasGlobalY ? globalMinX : Number.NaN,
    peakX: hasGlobalY ? globalPeakX : Number.NaN,
    xUnit: sharedXUnit,
    yUnit: sharedYUnit,
    heterogeneousYUnits,
    traces: Object.freeze(traceSummaries),
  });

  const columns = hasTraceColumn
    ? Object.freeze([
        "Trace",
        formatHeader(xLabel, sharedXUnit),
        heterogeneousYUnits ? yLabel : formatHeader(yLabel, sharedYUnit),
      ])
    : Object.freeze([formatHeader(xLabel, sharedXUnit), formatHeader(yLabel, sharedYUnit)]);

  const caption = buildCaption(summary, hasTraceColumn, rows.length, xPrecision, yPrecisionOpt);

  return Object.freeze({
    caption,
    columns,
    hasTraceColumn,
    rows: Object.freeze(rows),
    summary,
    maxRows,
    truncated,
  });
}

function prependPrefix(prefix: string, body: string): string {
  if (prefix.length === 0) return body;
  const last = prefix.charCodeAt(prefix.length - 1);
  // ':' = 58, '.' = 46, '!' = 33, '?' = 63
  if (last === 58 || last === 46 || last === 33 || last === 63) {
    return `${prefix} ${body}`;
  }
  return `${prefix}: ${body}`;
}

/**
 * Formats a concise, locale-independent screen-reader summary suitable for `aria-live="polite"`,
 * combining the visible domain span and Y range with optional runtime engine/context status.
 */
export function formatA11yDomainSummary(
  projection: A11yTableProjection,
  status?: A11yLiveStatus,
): string {
  const trimmedPrefix = status?.prefix !== undefined ? status.prefix.trim() : "";

  if (status?.contextLost === true) {
    return prependPrefix(
      trimmedPrefix,
      "GPU WebGL2 context lost. Rendering suspended while awaiting recovery.",
    );
  }

  const summary = projection.summary;
  const restoredLead = status?.contextRestored === true ? "WebGL2 context restored. " : "";
  const actionLead =
    trimmedPrefix.length > 0
      ? ""
      : status?.reason === "reset"
        ? "Viewport reset: "
        : "Viewport updated: ";

  let core: string;
  if (summary.totalVisibleSamples === 0) {
    core = "No visible samples in the current window.";
  } else {
    const xSpan =
      Number.isFinite(summary.xMin) && Number.isFinite(summary.xMax)
        ? summary.xMax - summary.xMin
        : 0;
    const xPrecision = deriveAutoXPrecision(xSpan);
    const xUnitSuffix = formatUnitSuffix(summary.xUnit);
    const yUnitSuffix = formatUnitSuffix(summary.yUnit);
    const xMinText = formatA11yNumber(summary.xMin, xPrecision);
    const xMaxText = formatA11yNumber(summary.xMax, xPrecision);
    const sampleWord = summary.totalVisibleSamples === 1 ? "sample" : "samples";

    core = `${xMinText} to ${xMaxText}${xUnitSuffix}, ${summary.totalVisibleSamples} visible ${sampleWord}`;
    if (summary.traceCount > 1) {
      core += `, ${summary.traceCount} traces`;
    }
    if (summary.totalFiniteSamples > 0) {
      if (summary.heterogeneousYUnits) {
        core += `, ${summary.totalFiniteSamples} finite samples across multiple Y units`;
      } else {
        const yMinText = formatA11yYValue(summary.yMin, undefined);
        const yMaxText = formatA11yYValue(summary.yMax, undefined);
        const peakXText = formatA11yNumber(summary.peakX, xPrecision);
        core += `, range ${yMinText} to ${yMaxText}${yUnitSuffix}, peak ${yMaxText}${yUnitSuffix} at ${peakXText}${xUnitSuffix}`;
      }
    } else {
      core += `, all ${summary.totalGapSamples} samples missing (gaps)`;
    }
    if (summary.totalGapSamples > 0 && summary.totalFiniteSamples > 0) {
      const gapWord = summary.totalGapSamples === 1 ? "gap" : "gaps";
      core += `, ${summary.totalGapSamples} ${gapWord}`;
    }
    core += ".";
  }

  let rendererSuffix = "";
  if (status?.webgl2Fallback === true) {
    rendererSuffix = " Renderer: Canvas2D (WebGL2 fallback).";
  } else if (status?.activeKind === "webgl2") {
    rendererSuffix = " Renderer: WebGL2.";
  } else if (status?.activeKind === "canvas2d") {
    rendererSuffix = " Renderer: Canvas2D.";
  }

  return prependPrefix(trimmedPrefix, `${restoredLead}${actionLead}${core}${rendererSuffix}`);
}
