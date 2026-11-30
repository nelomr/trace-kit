/**
 * Deterministic, locale-independent number formatting for accessible table cells, captions, and
 * polite screen-reader summaries.
 *
 * Deliberately avoids `Intl.NumberFormat` and `Number.prototype.toLocaleString()` so Node SSR and
 * browser client output are byte-identical regardless of system locale (always ASCII `.` decimal
 * separator, never grouping commas, and `-0` normalized to `"0"`).
 */

function trimFixedZeros(text: string): string {
  const dotIdx = text.indexOf(".");
  if (dotIdx === -1) {
    return text === "-0" ? "0" : text;
  }
  let end = text.length;
  while (end > dotIdx + 1 && text.charCodeAt(end - 1) === 48) {
    end -= 1;
  }
  if (end === dotIdx + 1) {
    end = dotIdx;
  }
  const trimmed = end === text.length ? text : text.slice(0, end);
  return trimmed === "-0" ? "0" : trimmed;
}

function trimExponential(text: string): string {
  const expIdx = text.indexOf("e");
  if (expIdx === -1) {
    return trimFixedZeros(text);
  }
  const mantissa = trimFixedZeros(text.slice(0, expIdx));
  if (mantissa === "0") {
    return "0";
  }
  return mantissa + text.slice(expIdx);
}

/**
 * Formats a numeric value using locale-independent ASCII decimal notation with at most
 * `maxFractionDigits` fractional digits, stripping redundant trailing fractional zeros and
 * normalizing `-0` (and values rounding to `-0`) to `"0"`.
 */
export function formatA11yNumber(value: number, maxFractionDigits: number): string {
  if (Number.isNaN(value)) return "NaN";
  if (value === Number.POSITIVE_INFINITY) return "Infinity";
  if (value === Number.NEGATIVE_INFINITY) return "-Infinity";
  if (value === 0) return "0";

  const digits = !Number.isFinite(maxFractionDigits)
    ? 2
    : Math.min(12, Math.max(0, Math.floor(maxFractionDigits)));

  if (Math.abs(value) >= 1e21) {
    return trimExponential(value.toExponential(Math.min(digits, 6)));
  }

  return trimFixedZeros(value.toFixed(digits));
}

/** Clamps an optional user-specified precision into `[0, 6]`, ignoring non-finite inputs. */
export function clampOptionPrecision(precision: number | undefined): number | undefined {
  if (precision === undefined || !Number.isFinite(precision)) {
    return undefined;
  }
  return Math.min(6, Math.max(0, Math.floor(precision)));
}

/**
 * Derives deterministic X decimal precision (`0..6`) from the visible X span without
 * transcendental `Math.log10` platform drift. Targets ~4+ significant grid steps across the span
 * (e.g., `1.0 nm` -> `4` decimals preserving `1550.0001 nm`; `0.002 nm` -> `6` decimals).
 */
export function deriveAutoXPrecision(xSpan: number): number {
  if (!Number.isFinite(xSpan) || xSpan <= 0) {
    return 3;
  }
  const ratio = xSpan / 10_000;
  if (ratio >= 1) return 0;
  if (ratio >= 0.1) return 1;
  if (ratio >= 0.01) return 2;
  if (ratio >= 0.001) return 3;
  if (ratio >= 0.0001) return 4;
  if (ratio >= 0.00001) return 5;
  return 6;
}

/**
 * Formats a finite Y value using either an explicit precision or magnitude-adaptive auto
 * precision (`2` decimals for ordinary values, `4` for `1e-4 <= |v| < 0.01` to preserve 5-decade
 * optical `mW` values such as `0.001 mW`, and `toExponential(3)` for extreme magnitudes).
 */
export function formatA11yYValue(
  value: number,
  explicitPrecision: number | undefined,
): string {
  if (!Number.isFinite(value)) return "Gap";
  if (value === 0) return "0";
  if (explicitPrecision !== undefined) {
    return formatA11yNumber(value, explicitPrecision);
  }
  const abs = Math.abs(value);
  if (abs < 1e-4 || abs >= 1e6) {
    return trimExponential(value.toExponential(3));
  }
  if (abs < 0.01) {
    return formatA11yNumber(value, 4);
  }
  return formatA11yNumber(value, 2);
}
