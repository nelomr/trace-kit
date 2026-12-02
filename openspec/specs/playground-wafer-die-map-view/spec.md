# Capability: playground-wafer-die-map-view

> Changes: `wafer-die-map` (initial, Roadmap Step 14 — pure vanilla TypeScript silicon-photonics characterization workbench under `apps/playground/src/views/wafer-die-map/` (`mount.ts` and `register.ts`), registered additively at `/wafer-die-map` (`9 -> 10` routes) with zero `vue` or `react` dependencies).

## Requirements

### Requirement: Pure Vanilla TypeScript `/wafer-die-map` Silicon-Photonics Workbench View
`apps/playground` MUST implement a pure vanilla TypeScript verification workbench under `apps/playground/src/views/wafer-die-map/` (`mount.ts` and `register.ts`), introducing zero `vue` or `react` dependencies into `apps/playground/package.json`:

1. **Three Synthetic Silicon-Photonics Wafer Presets** (selected via `data-action="select-wafer-preset"`):
   - `wafer-200mm-photonics`: 200 mm wafer (`~1,200` dies — defaults to Canvas2D under `"auto"` hysteresis) modeling concentric radial CMP/etch resonance-wavelength roll-off, linear gradient, localized defect cluster, 3 mm edge exclusion, `NaN` unmeasured dies, reference PCM dies, and categorical hard/soft bins.
   - `wafer-300mm-production`: 300 mm wafer (`~10,000` dies — triggers WebGL2 auto-upgrade under `"auto"` hysteresis) with realistic radial roll-off, defect cluster, and reference dies.
   - `wafer-300mm-stress`: 300 mm high-density wafer (`~50,000` dies) exercising single-draw-call instanced WebGL2 rendering and `< 4` device px anti-moiré border suppression.
2. **Display Modes** (selected via `data-action="select-display-mode"`):
   - `continuous`: scalar metrology mapped through the selected scientific continuous LUT (`viridis`, `plasma`, `inferno`, `magma`, `cividis`, `turbo`, `rdbu`, `coolwarm`).
   - `categorical`: integer hard/soft pass/fail bin map using `fillCategoricalBinLut`.
   - `delta`: wafer-to-wafer shift map computed via `computeWaferDelta` against a reference wafer and rendered with a symmetric-diverging color scale (`rdbu` / `coolwarm`).
3. **Interactive Controls (`data-action` hooks)**:
   - `select-wafer-preset` (`wafer-200mm-photonics` | `wafer-300mm-production` | `wafer-300mm-stress`)
   - `select-display-mode` (`continuous` | `categorical` | `delta`)
   - `select-color-scale` (all `8` `COLOR_SCALE_PRESET_IDS`)
   - `select-engine-mode` (`auto` | `canvas2d` | `webgl2`)
   - `reset-viewport` (calls `waferController.resetViewport()`)
   - `clear-selection` (calls `waferController.clearSelection()`)
   - `retry-webgl2` (calls `waferController.retryWebGL2()`)
4. **Live Telemetry HUD Fields (`data-field` hooks)**:
   - `active-engine` (`"canvas2d"` | `"webgl2"`)
   - `die-count` (active die count)
   - `yield-percent` (live `computeWaferYieldSummary` yield %)
   - `pass-fail-counts` (pass / fail / missing / excluded summary)
   - `metric-mean-std` (binary64 Welford mean ± σ with metric unit)
   - `radial-edge-rolloff` (inner-ring vs outer-ring mean readout from `computeWaferRadialProfile`)
   - `frame-time-ms` (most recent render frame time in ms)
   - `hovered-die` (live hovered `(row, col)`, physical `(xMm, yMm)`, metric value, bin, status)
   - `selected-dies` (selected die count and primary die summary)
   - `linked-die-spectrum` (caption / resonance metadata of the die-linked spectrum chart)
5. **Die-to-Spectrum Cross-Link Preview**:
   - Mount a live `SpectrumEngineController` beside the wafer map. Clicking/selecting any die on the wafer map (via `onDieSelect`) MUST synthesize and load that die's physical optical ring-resonator transmission spectrum (Lorentzian notch shifted by that die's exact `λ₀ = valueOrigin + value` and depth scaled by its die metric/status) into the linked `SpectrumEngineController` and update `data-field="linked-die-spectrum"`.
6. **Balanced Mount/Unmount Teardown**:
   - Unmounting `/wafer-die-map` MUST call `dispose()` on both `WaferMapController` and `SpectrumEngineController` and remove every control event listener, leaving net-zero active listeners, observers, and animation frames.

#### Scenario: Mounting `/wafer-die-map` initializes the 200 mm photonics wafer, telemetry HUD, and linked spectrum chart
- **GIVEN**: a mounted `/wafer-die-map` playground view in Happy-DOM
- **WHEN**: initial mount completes on the default `wafer-200mm-photonics` preset
- **THEN**: `[data-trace-kit-wafer-host="true"]` is mounted inside the view, `[data-field="active-engine"]`, `[data-field="die-count"]`, `[data-field="yield-percent"]`, `[data-field="pass-fail-counts"]`, `[data-field="metric-mean-std"]`, `[data-field="radial-edge-rolloff"]`, and `[data-field="linked-die-spectrum"]` all display finite populated telemetry, and `apps/playground/package.json` contains zero `vue` or `react` dependencies

#### Scenario: Switching presets, display modes, color scales, engine modes, and selecting a die updates telemetry and cross-linked spectrum
- **GIVEN**: a mounted `/wafer-die-map` playground view
- **WHEN**: the user switches `data-action="select-wafer-preset"` to `wafer-300mm-production`, switches `data-action="select-display-mode"` to `categorical` and then `delta`, switches `data-action="select-color-scale"` to `"coolwarm"`, triggers `data-action="select-engine-mode"`, clicks `data-action="reset-viewport"`, and selects a die via keyboard/pointer
- **THEN**: `data-field="die-count"` updates to the 300 mm production count (`~10,000`), `data-field="selected-dies"` and `data-field="linked-die-spectrum"` update with the selected die's coordinates and Lorentzian resonance parameters, and clicking `data-action="clear-selection"` clears the selection readout cleanly

#### Scenario: Unmounting `/wafer-die-map` leaves net-zero listeners, observers, and animation frames
- **GIVEN**: a mounted `/wafer-die-map` view with instrumented `addEventListener`/`removeEventListener` and `requestAnimationFrame`/`cancelAnimationFrame`
- **WHEN**: `unmount()` runs
- **THEN**: all registered event listeners and animation frames balance to net-zero and both `WaferMapController` and `SpectrumEngineController` are disposed cleanly
