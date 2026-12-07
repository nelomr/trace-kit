# Capability: a11y-tabular-projection

> Pure, zero-DOM, zero-side-effect tabular projection and screen-reader summary generation in `@nmdevs/trace-kit-core` (`packages/core/src/a11y/`), converting authoritative `SpectrumDataPayload` and `TraceCollection` buffers over a visible viewport window into bounded, narrow-feature-preserving, partial-gap-safe point-pair envelope rows and deterministic locale-independent strings.

## Requirements

### Requirement: Pure Zero-DOM, Zero-Side-Effect Core Module
`@nmdevs/trace-kit-core` MUST export `projectA11yTable` and `formatA11yDomainSummary` (along with their public TypeScript interfaces) from a pure, zero-DOM module (`packages/core/src/a11y/`) that preserves `"sideEffects": false` and executes cleanly in plain Node environments where `window`, `document`, and `HTMLElement` are `undefined`. Calling `projectA11yTable` or `formatA11yDomainSummary` MUST NOT mutate the input `SpectrumDataPayload`, `TraceCollection`, or domain object, and MUST NOT alter any hot-path rendering or decimation buffer ownership invariant.

#### Scenario: Importing and executing a11y projection in plain Node requires zero DOM globals
- **GIVEN**: a Vitest test in the `core` (`environment: "node"`) project where `typeof window === "undefined"` and `typeof document === "undefined"`
- **WHEN**: `projectA11yTable(payload, { xMin: 1549, xMax: 1551 })` and `formatA11yDomainSummary(projection)` are invoked on a committed `SpectrumDataPayload`
- **THEN**: both calls succeed without throwing, return frozen/immutable plain data structures, and leave `payload.x`, `payload.y`, `payload.sampleCount`, and `payload.revision` unchanged

### Requirement: Authoritative $O(\log N)$ Window Resolution With `f64` Origin Precision
`projectA11yTable` MUST resolve the visible sample span strictly by reusing `resolveSampleWindow(payload, xMin, xMax, span)` on absolute double-precision coordinates (`xOrigin + x[i]`, f64) for both `SpectrumDataPayload` and every entry in a `TraceCollection`. For a `TraceCollection`, each `TraceEntry` MUST be resolved against its own `payload.xOrigin`, `payload.xUnit`, `payload.yUnit`, and `entry.id`.

#### Scenario: Sub-nanometer optical wavelength origin resolves exact visible window via f64 xOrigin + x[i]
- **GIVEN**: a `SpectrumDataPayload` with `xOrigin = 1550.0`, `xUnit = "nm"`, `yUnit = "dBm"`, and `120_000` samples spanning offsets `[0, 0.002]` nm containing a `4.0 pm` (`0.004 nm`) notch centered at `1550.000100 nm`
- **WHEN**: `projectA11yTable(payload, { xMin: 1550.000050, xMax: 1550.000150 })` is called
- **THEN**: only samples whose absolute coordinate `1550.0 + x[i]` lies within `[1550.000050, 1550.000150]` are included in `projection.summary.totalVisibleSamples`, and every emitted row's `x` value lies within `[1550.000050, 1550.000150]`

#### Scenario: Multi-trace TraceCollection preserves per-entry id, xOrigin, and units
- **GIVEN**: a `TraceCollection` containing two entries (`id: "ref-ch"`, `xOrigin: 1530`, `xUnit: "nm"`, `yUnit: "dBm"`, and `id: "live-ch"`, `xOrigin: 1530.5`, `xUnit: "nm"`, `yUnit: "dBm"`)
- **WHEN**: `projectA11yTable(collection, { xMin: 1530, xMax: 1532 })` is called
- **THEN**: `projection.columns` includes a leading `"Trace"` column (`["Trace", "X (nm)", "Y (dBm)"]`), rows carry each entry's `traceId` (`"ref-ch"` / `"live-ch"`), and each trace's X coordinates reflect its own `xOrigin`

### Requirement: Single-Pass Point-Pair Envelope Bucketing Preserving Narrow Features and Partial `NaN` Gaps
When the number of visible samples for a trace exceeds its per-trace row budget `B`, `projectA11yTable` MUST NOT reuse `minMaxEnvelopeIndices` (which invalidates an entire bucket on a single `NaN`). Instead, it MUST partition the visible index span `[start, end)` into `bucketCount = Math.max(1, Math.floor(B / 2))` contiguous buckets and scan each bucket in a single pass, tracking the finite minimum `(minIdx, minY)`, finite maximum `(maxIdx, maxY)`, `finiteCount`, and `gapCount`:
1. **All-finite or partial-gap bucket (`finiteCount > 0`)**:
   - Emit point-pair envelope rows in monotone source-index order: if `minIdx === maxIdx`, emit `1` row; otherwise emit `2` rows ordered `[earlierIdx, laterIdx]` (`minIdx < maxIdx ? [min, max] : [max, min]`).
   - If `gapCount > 0` (partial `NaN` gap inside the bucket), MUST retain the finite min/max extrema AND annotate the bucket's emitted row(s) with `hasGap: true`, `gapCount > 0`, and an explicit partial-gap marker in the formatted cell output so screen readers observe both the optical feature and the gap presence.
2. **All-`NaN` bucket (`finiteCount === 0`)**:
   - Emit `1` explicit gap row with `isGap: true`, `hasGap: true`, `gapCount`, `y: null`, and a deterministic non-numeric gap label (e.g., `"Gap"`).
3. **Unbucketed pass-through (`visibleSamples <= B`)**:
   - Emit samples directly in monotone X order (`isGap: true`, `y: null` for any `NaN` sample; finite `x`/`y` for finite samples).

#### Scenario: Narrow 4.0 pm pi-FBG notch across 120,000 samples is preserved in 32-row envelope projection
- **GIVEN**: a `120_000`-sample `SpectrumDataPayload` spanning `1549.5–1550.5 nm` at a baseline of `-15 dBm` with a single `4.0 pm`-wide notch dropping to `-52.4 dBm` at `1550.000100 nm`
- **WHEN**: `projectA11yTable(payload, { xMin: 1549.5, xMax: 1550.5 }, { maxRows: 32 })` is called
- **THEN**: `projection.rows.length <= 32`, rows are ordered with non-decreasing `x` values, at least one emitted row captures the `-52.4 dBm` notch minimum at `1550.000100 nm`, and `projection.summary.yMin` equals `-52.4` (within f32 precision)

#### Scenario: Partial NaN gap inside a bucket preserves finite peaks and notches while marking partial-gap metadata
- **GIVEN**: a `1_000`-sample payload where bucket `k` contains a sharp peak of `-3.2 dBm`, a trough of `-61.8 dBm`, and `5` interspersed `Number.NaN` samples
- **WHEN**: `projectA11yTable(payload, { xMin: 0, xMax: 999 }, { maxRows: 16 })` is called
- **THEN**: bucket `k` is NOT erased; its emitted point-pair rows preserve both `-3.2 dBm` and `-61.8 dBm` in monotone X order, carry `isGap: false`, `hasGap: true`, and `gapCount === 5`, and `projection.summary.totalGapSamples` includes those `5` gaps

#### Scenario: All-NaN bucket emits an explicit gap row instead of raw NaN text
- **GIVEN**: a `1_000`-sample payload whose middle `200` samples are all `Number.NaN`
- **WHEN**: `projectA11yTable(payload, { xMin: 0, xMax: 999 }, { maxRows: 20 })` is called
- **THEN**: at least one row in `projection.rows` has `isGap: true`, `hasGap: true`, `y === null`, `gapCount > 0`, and formatted Y text naming a gap (never literal `"NaN"` or `"Infinity"`)

### Requirement: Bounded Row Budget and Safe Degenerate Window Handling
`projectA11yTable` MUST enforce a strict upper bound on emitted table rows:
- Default `maxRows` MUST be `32`.
- Hard cap MUST be `256`: any requested `maxRows > 256` MUST clamp to `256`.
- Any requested `maxRows < 2` or non-finite `maxRows` MUST normalize deterministically (clamping finite values `< 2` to `2` and defaulting non-finite values to `32`).
- Total `projection.rows.length` across single-trace or multi-trace projections MUST NEVER exceed the effective `maxRows` budget.
- Empty payloads (`sampleCount === 0`), out-of-range windows, inverted domains (`xMin > xMax`), `NaN` domain bounds, and all-`NaN` windows MUST return a valid empty/gap projection with a descriptive `caption` and zero uncaught exceptions.

#### Scenario: Excessive maxRows values are clamped to the 256 hard cap
- **GIVEN**: a `10_000`-sample `SpectrumDataPayload`
- **WHEN**: `projectA11yTable(payload, { xMin: 0, xMax: 9999 }, { maxRows: 5000 })` is called
- **THEN**: `projection.maxRows === 256` and `projection.rows.length <= 256`

#### Scenario: Empty payload, inverted domain, and NaN bounds return safe zero-row projections
- **GIVEN**: a committed payload with `sampleCount = 0`, and a populated payload queried with `{ xMin: 100, xMax: 50 }` and `{ xMin: Number.NaN, xMax: 100 }`
- **WHEN**: `projectA11yTable` is invoked for each degenerate case
- **THEN**: no exception is thrown, `projection.rows` is `[]`, `projection.summary.totalVisibleSamples === 0`, and `projection.caption` is a non-empty descriptive summary stating no visible samples are present

### Requirement: Global Caption Summary, Concise Live Summary, and Locale-Independent Formatting
`projectA11yTable` MUST populate `projection.caption` with a global visible-window summary string covering:
- visible X range and unit (when non-empty),
- total visible sample count and row count shown (plus trace count for `TraceCollection`),
- global finite Y minimum and maximum with unit (and peak X coordinate when finite samples exist), and
- total `NaN` gap count when `totalGapSamples > 0`.

`formatA11yDomainSummary(projection, status?)` MUST return a concise, single-sentence screen-reader string suitable for `aria-live="polite"`, combining the visible domain span and Y range with optional runtime status annotations (`activeKind`, `contextLost`, `webgl2Fallback`, or custom `prefix`).

All numeric strings produced by `projectA11yTable` and `formatA11yDomainSummary` MUST use deterministic, locale-independent formatting (zero `Intl.NumberFormat`, zero `Number.prototype.toLocaleString`, zero raw full-precision IEEE-754 float noise, normalizing `-0` to `"0"`) so Node SSR output and browser client output are byte-identical regardless of system locale.

#### Scenario: Formatted cells, caption, and live summary are deterministic and locale-independent
- **GIVEN**: a `SpectrumDataPayload` containing `-0`, `-42.19384765625`, and `1550.0001` with `xUnit: "nm"` and `yUnit: "dBm"`
- **WHEN**: `projectA11yTable` and `formatA11yDomainSummary` execute twice across runs and with `LC_ALL=es_ES.UTF-8` vs `LC_ALL=C`
- **THEN**: the returned `caption`, formatted row `xText`/`yText`, and live summary strings are byte-for-byte identical, contain ASCII `.` decimal separators (never locale commas), never emit `"-0"`, and include `"nm"` and `"dBm"` units

#### Scenario: formatA11yDomainSummary incorporates runtime engine and WebGL2 context status
- **GIVEN**: a `projectA11yTable` result over `1530–1565 nm` with Y range `-72.0` to `-10.5 dBm`
- **WHEN**: `formatA11yDomainSummary(projection, { activeKind: "canvas2d", webgl2Fallback: true, contextLost: false })` and `formatA11yDomainSummary(projection, { contextLost: true })` are called
- **THEN**: the first summary reports the visible domain/range and Canvas2D fallback status, and the second explicitly announces WebGL2 graphics context loss
