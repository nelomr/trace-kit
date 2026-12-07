# Capability: playground-spectral-heatmap-view

> Changes: `spectral-heatmap-engine` (Step 14.5). New capability (`apps/playground`).

## Requirements

### Requirement: Pure Vanilla TypeScript `/spectral-heatmap` Photonic Characterization Workbench
`apps/playground/src/views/spectral-heatmap/mount.ts` and `apps/playground/src/views/spectral-heatmap/register.ts` MUST implement a pure vanilla TypeScript workbench view (zero `vue` or `react` dependencies in `apps/playground/package.json`) combining:
1. A 2D `createHeatmapController` (`@nmdevs/trace-kit-renderers/heatmap`) rendering photonic characterization datasets, AND
2. A live 1D `createSpectrumEngineController` (`@nmdevs/trace-kit-renderers/controller`) displaying the extracted row/column cross-section (`extractMatrixRowToPayload` / `extractMatrixColToPayload`) synchronized along the X axis via a shared `CrosshairSyncBus`.

The view MUST provide three deterministic photonic presets selectable via `data-action="preset"`:
- `"thermal-sweep"`: 2D wavelength (nm) vs. heater voltage (V) thermal tuning sweep showing resonant mode shift,
- `"waterfall-live"`: live streaming time-frequency optical waterfall appending rows via `appendMatrixRow` + `texSubImage2D` (toggled via `data-action="stream-toggle"`),
- `"nonuniform-log"`: non-uniform monotonic axis dataset with `NaN` gaps and log-scale normalization.

#### Scenario: Mounting `/spectral-heatmap` renders both the 2D heatmap and synchronized 1D cross-section spectrum
- **GIVEN**: a DOM container passed to the `/spectral-heatmap` view's `mount(container)` function
- **WHEN**: the view mounts with default preset `"thermal-sweep"`
- **THEN**: a `data-trace-kit-heatmap-host` canvas stack and a 1D `SpectrumEngineController` canvas are mounted, initial row cross-section data is extracted into the 1D spectrum, and `data-field="matrix-dims"` and `data-field="stats-readout"` display non-empty values

### Requirement: Deterministic `data-action` Controls and `data-field` Readouts
The `/spectral-heatmap` view MUST expose deterministic DOM hooks for automated DOM tests:
- `data-action` controls: `"preset"`, `"engine"`, `"precision"`, `"interpolation"`, `"colormap"`, `"slice-axis"`, `"stream-toggle"`, `"reset-domain"`, and `"retry-webgl2"`.
- `data-field` readouts: `"active-engine"`, `"texture-precision"`, `"matrix-dims"`, `"hover-readout"`, `"slice-readout"`, `"stats-readout"`, `"fps"`, and `"sync-x"`.

#### Scenario: Changing controls updates controller state and refreshes deterministic `data-field` readouts
- **GIVEN**: a mounted `/spectral-heatmap` view
- **WHEN**: the user switches `data-action="preset"` to `"nonuniform-log"`, `data-action="precision"` to `"u8"`, `data-action="interpolation"` to `"bilinear"`, and `data-action="slice-axis"` to `"col"`
- **THEN**: the heatmap controller updates its payload, texture precision, interpolation mode, and slice axis, and `data-field="matrix-dims"`, `data-field="texture-precision"`, and `data-field="slice-readout"` reflect the new state

### Requirement: Balanced Mount/Unmount Lifecycle With Zero Leaked Resources
Unmounting `/spectral-heatmap` MUST dispose both `HeatmapController` and `SpectrumEngineController`, cancel any active waterfall `requestAnimationFrame` / interval timer, remove all DOM event listeners attached during mount, and clear container content so net-zero listeners, timers, or observers remain.

#### Scenario: Unmounting `/spectral-heatmap` leaves zero active listeners, timers, or controllers
- **GIVEN**: a mounted `/spectral-heatmap` view with `"waterfall-live"` streaming active
- **WHEN**: `unmount()` is invoked
- **THEN**: the streaming rAF loop is cancelled, both controllers are disposed, all mount-time event listeners are removed, and calling `unmount()` a second time is a safe no-op
