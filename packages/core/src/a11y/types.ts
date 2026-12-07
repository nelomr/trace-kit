/**
 * Pure, DOM-free accessibility projection and live-summary contracts for `@nmdevs/trace-kit-core`.
 */
import type { SpectrumDataPayload } from "../payload/spectrum-data-payload.js";
import type { TraceCollection } from "../payload/trace-collection.js";

/** Supported data sources accepted by `projectA11yTable`. */
export type A11yTableSource = SpectrumDataPayload | TraceCollection;

/** Inclusive visible X (and optional Y) domain window for projection. */
export interface A11yDomainWindow {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin?: number | undefined;
  readonly yMax?: number | undefined;
}

/** Semantic kind of an emitted row in `A11yTableProjection`. */
export type A11yRowKind = "sample" | "min" | "max" | "gap";

/** Options governing `projectA11yTable` row budget, labels, and deterministic formatting. */
export interface A11yTableOptions {
  /** Maximum total data rows across all traces. Clamped to `[2, 256]`. Default: `32`. */
  readonly maxRows?: number | undefined;
  /** Optional X column label prefix (e.g. `"Wavelength"` -> `"Wavelength (nm)"`). Default: `"X"`. */
  readonly xLabel?: string | undefined;
  /** Optional Y column label prefix (e.g. `"Power"` -> `"Power (dBm)"`). Default: `"Y"`. */
  readonly yLabel?: string | undefined;
  /** Optional trace identifier used when projecting a single `SpectrumDataPayload`. Default: `"Trace 1"`. */
  readonly traceLabel?: string | undefined;
  /** Explicit decimal places for X values (`0..6`). When omitted, derived deterministically from visible X span. */
  readonly xPrecision?: number | undefined;
  /** Explicit decimal places for Y values (`0..6`). When omitted, derived deterministically from Y magnitude. */
  readonly yPrecision?: number | undefined;
}

/** One projected row in the accessible data table. */
export interface A11yTableRow {
  readonly traceId: string;
  readonly kind: A11yRowKind;
  /** Absolute f64 X coordinate (`xOrigin + x[sampleIndex]`). */
  readonly x: number;
  /** Finite Y sample value, or `null` when `isGap === true` (`kind === "gap"`). */
  readonly y: number | null;
  /** Locale-free formatted X text. */
  readonly xText: string;
  /** Locale-free formatted Y text (`"Gap"` when `isGap === true`; never `"NaN"` or `"Infinity"`). */
  readonly yText: string;
  /** Authoritative units copied from the source payload. */
  readonly xUnit: string;
  readonly yUnit: string;
  /** Authoritative source sample index in `[0, sampleCount)`. */
  readonly sampleIndex: number;
  /** `true` when this row represents an all-non-finite gap (`kind === "gap"`, `y === null`). */
  readonly isGap: boolean;
  /** `true` when this row or its source bucket contained one or more non-finite (`NaN`/`±Infinity`) Y samples. */
  readonly hasGap: boolean;
  /** Count of non-finite (`NaN`/`±Infinity`) Y samples in this row's source bucket or gap run. */
  readonly gapCount: number;
  /** Concise deterministic annotation (e.g. `""`, `"5 gaps in interval"`, `"200 missing samples"`). */
  readonly note: string;
}

/** Per-trace visible-window statistics accumulated during the single-pass scan. */
export interface A11yTraceSummary {
  readonly traceId: string;
  readonly xUnit: string;
  readonly yUnit: string;
  readonly visibleSamples: number;
  readonly finiteSamples: number;
  readonly gapSamples: number;
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly minX: number;
  readonly peakX: number;
}

/** Global visible-window statistics driving `<caption>` and `aria-live` summaries. */
export interface A11yTableSummary {
  readonly traceCount: number;
  readonly totalVisibleSamples: number;
  readonly totalFiniteSamples: number;
  readonly totalGapSamples: number;
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly minX: number;
  readonly peakX: number;
  readonly xUnit: string;
  readonly yUnit: string;
  readonly heterogeneousYUnits: boolean;
  readonly traces: readonly A11yTraceSummary[];
}

/** Frozen tabular projection returned by `projectA11yTable`. */
export interface A11yTableProjection {
  readonly caption: string;
  readonly columns: readonly string[];
  readonly hasTraceColumn: boolean;
  readonly rows: readonly A11yTableRow[];
  readonly summary: A11yTableSummary;
  readonly maxRows: number;
  readonly truncated: boolean;
}

/** Optional runtime engine/interaction status folded into `formatA11yDomainSummary`. */
export interface A11yLiveStatus {
  readonly activeKind?: "canvas2d" | "webgl2" | undefined;
  readonly contextLost?: boolean | undefined;
  readonly contextRestored?: boolean | undefined;
  readonly webgl2Fallback?: boolean | undefined;
  readonly reason?: string | undefined;
  readonly prefix?: string | undefined;
}
