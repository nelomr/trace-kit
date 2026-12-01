# Capability: playground-multi-chart-sync-view

> Changes: `crosshair-sync-bus` (initial, Roadmap Step 13 — 4-chart synchronized photonic verification dashboard in `apps/playground` demonstrating mixed Canvas2D + WebGL2 engines, heterogeneous linear/log10 Y axes, multi-trace `NaN` gaps, independent X zoom alignment, zero-repaint proof, batched latency readout, and optional cross-tab `BroadcastChannel` toggle in pure vanilla TypeScript).

## Requirements

### Requirement: Four-Chart Synchronized Photonic Verification Layout in Pure Vanilla TypeScript
`apps/playground/src/views/multi-chart-sync/mount.ts` MUST mount a 4-chart synchronized photonic dashboard sharing a single `CrosshairSyncBus` (from `@trace-kit/core`) and four `SpectrumEngineController` + `ViewportInteractionController` + `CrosshairController` instances (from `@trace-kit/renderers/controller`) with **zero** dependencies on `vue` or `react`:
1. **Chart 1 — Optical Transmission (dBm)**: `Canvas2D` engine, linear Y axis (`dBm`), dense photonic transmission spectrum (`xOrigin = 1550` nm).
2. **Chart 2 — High-Density Linear Power (mW, Log10 Y)**: `WebGL2` engine (`>= 80_000` samples, with deterministic Canvas2D fallback when WebGL2 is unavailable), `Y_SCALE_KIND_LOG` Y axis (`mW`).
3. **Chart 3 — Multi-Trace Phase & Dispersion (with `NaN` Gaps)**: `TraceCollection` with multiple traces on heterogeneous grids and an explicit `NaN` dropout gap demonstrating gap-aware readout (`isGap: true`, hidden snap dot).
4. **Chart 4 — Independent Zoomed Window**: `Canvas2D` engine initialized to a narrower X domain window demonstrating exact physical-X alignment inside its sub-range and clean hiding when the synced cursor moves outside its visible X bounds.

#### Scenario: Mounting `/multi-chart-sync` renders all four synchronized chart stages and moves hairlines across peers with zero canvas repaints
- **GIVEN**: the `/multi-chart-sync` view mounted into a host root element in the playground (or Playwright browser test)
- **WHEN**: a pointer hovers and sweeps across Chart 1's plot area
- **THEN**: all four chart containers contain `[data-trace-kit-overlay="crosshair"]`, active peer hairlines update via `translate3d`, Chart 4 hides its hairline when the cursor leaves Chart 4's zoomed X window, and the live canvas repaint counter increments by `0` during hover sweeps

### Requirement: Live Zero-Repaint Counter, Consumer HUD Readout, Controls, and Cross-Tab `BroadcastChannel` Toggle
The `/multi-chart-sync` view MUST expose deterministic verification telemetry and interactive controls:
1. **Live HUD readout panel** (consumer-owned, outside `CrosshairOverlay`): updates from `onReadout` showing active `sourceId`, physical `X` coordinate, per-chart nearest-sample `Y` readouts, and explicit gap status (`GAP / NaN`) when hovering a gap sample.
2. **Deterministic work-count & batched latency metrics**:
   - Displays a live `hoverRepaints` counter verifying `0` canvas repaints during crosshair hover sweeps.
   - Provides a button/control that executes a batched N-iteration sync benchmark (e.g., `1_000` bus publishes + `resolveNearestSample` lookups across all 4 charts, dividing total elapsed ms by N per Confirmed Decision 3) and displays the batched per-iteration latency and deterministic delivery count.
3. **Interactive controls**:
   - Sync mode toggle (`"x"` vs `"xy"`).
   - `snapToSample` toggle (`true` vs `false`).
   - `hideDuringGesture` toggle (`true` vs `false`).
   - Engine swap toggle (`"canvas2d"` <-> `"webgl2"`) proving crosshair overlays survive live engine swaps untouched.
   - Optional cross-tab `BroadcastChannel` sync toggle backed by `createBrowserBroadcastBridge(bus, "trace-kit-playground-sync")` that degrades gracefully when `BroadcastChannel` is unavailable.

#### Scenario: Engine swap and sync-mode toggles update active controllers without breaking synchronization
- **GIVEN**: `/multi-chart-sync` mounted with all 4 charts active
- **WHEN**: the user toggles sync mode `"x" -> "xy"`, toggles a chart between `"canvas2d"` and `"webgl2"`, and toggles cross-tab sync on and off
- **THEN**: all 4 `CrosshairController` instances reflect `syncMode === "xy"`, the swapped chart preserves its `[data-trace-kit-overlay="crosshair"]` node and stays synchronized, and toggling cross-tab sync off disposes the `BroadcastSyncBridge` cleanly

### Requirement: Balanced Mount/Unmount Lifecycle With Zero Leaked Controllers, Bridges, Listeners, or Frames
The `unmount()` function returned by `/multi-chart-sync` MUST dispose every resource created during `mount()` in strict deterministic order:
1. Dispose any active `BroadcastSyncBridge`.
2. Dispose all four `CrosshairController` instances.
3. Dispose all four `ViewportInteractionController` instances.
4. Dispose all four `SpectrumEngineController` instances.
5. Dispose the shared `CrosshairSyncBus`.
6. Dispose any Tweakpane/control panel and detach every DOM listener registered by the view.

After `unmount()` completes, net outstanding DOM event listeners, pending `requestAnimationFrame` callbacks, and `bus.listenerCount` MUST all equal `0`.

#### Scenario: Mounting and unmounting `/multi-chart-sync` leaves zero leaked listeners, rAF handles, or DOM overlays
- **GIVEN**: an instrumented playground host container tracking `addEventListener`/`removeEventListener` and `requestAnimationFrame`/`cancelAnimationFrame`
- **WHEN**: `/multi-chart-sync` mounts, processes synthetic pointer sweeps (with cross-tab toggle enabled), and unmounts
- **THEN**: every registered listener is removed (`net === 0`), every scheduled animation frame is cancelled, `container.children.length === 0`, and calling `unmount()` a second time is a safe no-op
