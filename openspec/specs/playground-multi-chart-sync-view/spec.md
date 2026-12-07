# Capability: playground-multi-chart-sync-view

> Changes: `crosshair-sync-bus` (initial, Roadmap Step 13 — 4-chart synchronized photonic verification dashboard in `apps/playground` demonstrating mixed Canvas2D + WebGL2 engines, heterogeneous linear/log10 Y axes, multi-trace `NaN` gaps, independent X zoom alignment, zero-repaint proof, batched latency readout, and optional cross-tab `BroadcastChannel` toggle in pure vanilla TypeScript); `range-selection-events` (Roadmap Step 13.3 — enhance `/multi-chart-sync` with 4 synchronized `RangeSelectionController` instances, Drag Mode / Brush Mode / Clear Selection / CSV Range Export controls, live `resolveSampleWindow` sample-count HUD, cross-tab range sync, 0-repaint proof, and balanced 7-stage `unmount()` while preserving exact 8 routes and zero Vue/React dependencies).

## Requirements

### Requirement: Four-Chart Synchronized Photonic Verification Layout in Pure Vanilla TypeScript
`apps/playground/src/views/multi-chart-sync/mount.ts` MUST mount a 4-chart synchronized photonic dashboard sharing a single `CrosshairSyncBus` (from `@nmdevs/trace-kit-core`) and four `SpectrumEngineController` + `ViewportInteractionController` + `CrosshairController` + `RangeSelectionController` instances (from `@nmdevs/trace-kit-renderers/controller`) with **zero** dependencies on `vue` or `react` and preserving the playground's exact `8` routes:
1. **Chart 1 — Optical Transmission (dBm)**: `Canvas2D` engine, linear Y axis (`dBm`), dense photonic transmission spectrum (`xOrigin = 1550` nm).
2. **Chart 2 — High-Density Linear Power (mW, Log10 Y)**: `WebGL2` engine (`>= 80_000` samples, with deterministic Canvas2D fallback when WebGL2 is unavailable), `Y_SCALE_KIND_LOG` Y axis (`mW`), proving log10 Y brushing and live Canvas2D↔WebGL2 swap survival for both selection (`zIndex: 15`) and crosshair (`zIndex: 20`) overlays.
3. **Chart 3 — Multi-Trace Phase & Dispersion (with `NaN` Gaps)**: `TraceCollection` with multiple traces on heterogeneous grids and an explicit `NaN` dropout gap demonstrating gap-aware readout (`isGap: true`, hidden snap dot).
4. **Chart 4 — Independent Zoomed Window**: `Canvas2D` engine initialized to a narrower X domain window (`1555–1565` nm) demonstrating exact physical-X partial-overlap clipping of synced ranges and clean hiding when the cursor or range lies completely outside Chart 4's visible X bounds.

#### Scenario: Mounting `/multi-chart-sync` renders all four synchronized chart stages and moves hairlines across peers with zero canvas repaints
- **GIVEN**: the `/multi-chart-sync` view mounted into a host root element in the playground (or Playwright browser test)
- **WHEN**: a pointer hovers and sweeps across Chart 1's plot area
- **THEN**: all four chart containers contain `[data-trace-kit-overlay="crosshair"]`, active peer hairlines update via `translate3d`, Chart 4 hides its hairline when the cursor leaves Chart 4's zoomed X window, and the live canvas repaint counter increments by `0` during hover sweeps

#### Scenario: Brushing a range on Chart 1 synchronizes all four selection overlays with partial-overlap clipping on Chart 4 and zero canvas repaints
- **GIVEN**: the `/multi-chart-sync` view mounted in the playground with Drag Mode set to `"brush"`
- **WHEN**: a user drags a range spanning `1552–1560 nm` across Chart 1's plot area and releases (`pointerup`)
- **THEN**: all four chart containers contain `[data-trace-kit-overlay="selection"]` (`zIndex: 15`) beneath `[data-trace-kit-overlay="crosshair"]` (`zIndex: 20`), Charts 1–3 display the full `[1552, 1560]` band via `translate3d`, Chart 4 clips cleanly to `[1555, 1560]` inside its zoomed window, and the live canvas repaint counter increments by `0` during brushing

### Requirement: Live Zero-Repaint Counter, Consumer HUD Readout, Controls, and Cross-Tab `BroadcastChannel` Toggle
The `/multi-chart-sync` view MUST expose deterministic verification telemetry and interactive controls:
1. **Live HUD readout panel** (consumer-owned, outside `CrosshairOverlay` and `RangeSelectionOverlay`):
   - Crosshair readouts (`sourceId`, physical `X`, per-chart nearest-sample `Y`, `GAP / NaN` indicator).
   - Range selection HUD fields identified by exact `data-field` attributes:
     - `[data-field="range-window"]`: active physical `[xMin, xMax]` (and `[yMin, yMax]` when `hasY`) or inactive indicator.
     - `[data-field="brush-state"]`: current `BrushState` (`idle`, `armed`, `brushing`, `selected`, `cancelled`) and phase.
     - `[data-field="range-samples"]`: live pre-decimation sample count resolved from Chart 1's raw `SpectrumDataPayload` via `@nmdevs/trace-kit-core`'s `resolveSampleWindow(payload, range.xMin, range.xMax, span)`.
     - `[data-field="csv-export-status"]`: deterministic summary of the last range CSV export (exported row count and byte length).
2. **Deterministic work-count & batched latency metrics**:
   - Displays a live `hoverRepaints` counter verifying `0` canvas repaints during crosshair hover sweeps AND during range brushing.
   - Retains the batched N-iteration sync benchmark control (e.g., `1_000` bus publishes + `resolveNearestSample` lookups across all 4 charts, dividing total elapsed ms by N per Confirmed Decision 3) displaying batched per-iteration latency and deterministic delivery count.
3. **Interactive controls** (including exact `data-action` hooks for deterministic Playwright verification):
   - `[data-action="drag-mode-select"]`: switches Drag Mode (`"pan"` / `"box-zoom"` / `"brush"`) across all four `ViewportInteractionController` and `RangeSelectionController` instances in lockstep (`trigger: "primary"` in `"brush"`, `"alt"` otherwise).
   - `[data-action="brush-mode-select"]`: switches Brush Mode (`"x"` / `"xy"`) across all four `RangeSelectionController` instances.
   - `[data-action="clear-selection"]`: clears the active range across all four charts via `bus.clearRange()` / `clear()`.
   - `[data-action="export-range-csv"]`: exports the active committed range `[xMin, xMax]` from Chart 1's authoritative raw payload using `@nmdevs/trace-kit-core`'s `exportCsv` and updates `[data-field="csv-export-status"]`.
   - Existing sync mode (`"x"` vs `"xy"`), `snapToSample`, `hideDuringGesture`, engine swap (`"canvas2d"` <-> `"webgl2"`), and cross-tab `BroadcastChannel` toggle (`createBrowserBroadcastBridge(bus, "trace-kit-playground-sync")` syncing both crosshair and range envelopes and degrading gracefully when `BroadcastChannel` is unavailable).

#### Scenario: Engine swap and sync-mode toggles update active controllers without breaking synchronization
- **GIVEN**: `/multi-chart-sync` mounted with all 4 charts active
- **WHEN**: the user toggles sync mode `"x" -> "xy"`, toggles a chart between `"canvas2d"` and `"webgl2"`, and toggles cross-tab sync on and off
- **THEN**: all 4 `CrosshairController` instances reflect `syncMode === "xy"`, the swapped chart preserves its `[data-trace-kit-overlay="crosshair"]` node and stays synchronized, and toggling cross-tab sync off disposes the `BroadcastSyncBridge` cleanly

#### Scenario: Drag mode, brush mode, resolveSampleWindow HUD, CSV range export, and clear selection operate end-to-end
- **GIVEN**: `/multi-chart-sync` mounted in Playwright or DOM harness
- **WHEN**: the user selects `"brush"` via `[data-action="drag-mode-select"]`, selects `"xy"` via `[data-action="brush-mode-select"]`, brushes a range on Chart 1, clicks `[data-action="export-range-csv"]`, and then clicks `[data-action="clear-selection"]`
- **THEN**: after commit `[data-field="range-window"]` displays normalized `xMin < xMax` bounds, `[data-field="brush-state"]` displays `"selected"`, `[data-field="range-samples"]` displays a positive `resolveSampleWindow` count, `[data-action="export-range-csv"]` populates `[data-field="csv-export-status"]` with non-zero exported rows/bytes, and `[data-action="clear-selection"]` resets all 4 charts and HUD fields to idle

### Requirement: Balanced Mount/Unmount Lifecycle With Zero Leaked Controllers, Bridges, Listeners, or Frames
The `unmount()` function returned by `/multi-chart-sync` MUST dispose every resource created during `mount()` in strict deterministic 7-stage order:
1. Dispose any active `BroadcastSyncBridge`.
2. Dispose all four `RangeSelectionController` instances.
3. Dispose all four `CrosshairController` instances.
4. Dispose all four `ViewportInteractionController` instances.
5. Dispose all four `SpectrumEngineController` instances.
6. Dispose the shared `CrosshairSyncBus`.
7. Dispose the binding scope / control panel and detach every DOM listener and root child registered by the view.

After `unmount()` completes, net outstanding DOM event listeners, pending `requestAnimationFrame` callbacks, `bus.listenerCount`, and `bus.rangeListenerCount` MUST all equal `0`.

#### Scenario: Mounting and unmounting `/multi-chart-sync` after brushing leaves zero leaked listeners, rAF handles, or overlays
- **GIVEN**: an instrumented playground host container tracking `addEventListener`/`removeEventListener` and `requestAnimationFrame`/`cancelAnimationFrame`
- **WHEN**: `/multi-chart-sync` mounts, brushes a range across Chart 1 (with cross-tab toggle enabled), and unmounts
- **THEN**: teardown executes in strict order `broadcastBridge -> rangeSelections -> crosshairs -> interactions -> controllers -> bus -> bindingScope/DOM`, every registered listener is removed (`net === 0`), every scheduled animation frame is cancelled, `container.children.length === 0`, and calling `unmount()` a second time is a safe no-op
