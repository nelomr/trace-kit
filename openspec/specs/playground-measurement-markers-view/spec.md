# Capability: playground-measurement-markers-view

> Changes: `analytical-measurement-markers` (initial, Roadmap Step 13.5 — pure vanilla TypeScript `/measurement-markers` OSA workbench view in `apps/playground/src/views/measurement-markers/`).

## Requirements

### Requirement: Pure Vanilla TypeScript `/measurement-markers` OSA Workbench View
`apps/playground` MUST implement a pure vanilla TypeScript verification view under `apps/playground/src/views/measurement-markers/` (`mount.ts` and `register.ts`), introducing zero `vue` or `react` dependencies into `apps/playground/package.json`.

1. **Three analytical optical bench presets**:
   - `data-action="preset-ring-notch"`: Ring-resonator notch comb (`dBm`, `xOrigin = 1550 nm`, `100_000` samples triggering WebGL2 auto-upgrade) with periodic Lorentzian transmission notches of known analytical FWHM, Q, and FSR.
   - `data-action="preset-fp-comb"`: DWDM Fabry-Pérot Airy comb (`mW` linear power, `xOrigin = 1545 nm`, `20_000` samples) verifying linear power ratio `10 * log10(y2 / y1)` and wavelength-to-GHz FSR.
   - `data-action="preset-fbg-gap"`: $\pi$-phase-shifted FBG resonance (`dBm` + explicit `NaN` gap region, `50_000` samples) verifying gap-safe interpolation (`isGap: true` inside gap) and gap-isolated peak/notch detection.
2. **Interactive controls (`data-action` hooks)**:
   - `preset-ring-notch`, `preset-fp-comb`, `preset-fbg-gap` (switch analytical dataset)
   - `toggle-engine` (toggle Canvas2D ↔ WebGL2 to prove live zoom/engine invariance)
   - `add-marker`, `clear-markers` (programmatic marker management alongside pin dragging and `Ctrl/Cmd+Click` `"mod-click"` placement)
   - `detect-peaks`, `detect-peaks-range` (full-spectrum detection and Step 13.3 `Alt+Drag` brushed-range peak detection via `CrosshairSyncBus`)
   - `prev-peak`, `next-peak`, `prev-notch`, `next-notch` (peak/notch stepping alongside `[` / `]` keyboard shortcuts)
   - `prominence-slider` (interactive `minProminence` threshold control)
3. **Live analytical telemetry fields (`data-field` hooks)**:
   - `active-engine`, `canvas-repaints`, `marker-count`, `m1-readout`, `m2-readout`, `delta-x`, `delta-freq`, `delta-y`, `delta-db`, `linear-ratio`, `slope`, `fwhm`, `q-factor`, `fsr`, `fsr-ghz`, `range-summary`.
4. **Zero-repaint & balanced teardown invariants**:
   - Dragging a marker pin or hovering the crosshair MUST increment `data-field="canvas-repaints"` by `0`.
   - Switching engines via `data-action="toggle-engine"` MUST keep the reported marker `y`, delta, FWHM, Q, and FSR readouts identical.
   - Unmounting the view MUST dispose `MeasurementMarkerController`, `RangeSelectionController`, `CrosshairController`, `ViewportInteractionController`, `CrosshairSyncBus`, and `SpectrumEngineController` cleanly, leaving net-zero active listeners, observers, and animation frames.

#### Scenario: Mounting `/measurement-markers` renders the initial optical preset and populates live analytical readouts
- **GIVEN**: a mounted `/measurement-markers` playground view in Happy-DOM
- **WHEN**: mount completes on the default ring-resonator notch preset
- **THEN**: `[data-trace-kit-overlay="markers"]` is mounted inside the chart container, `[data-field="active-engine"]` displays the active engine, `[data-field="m1-readout"]`, `[data-field="m2-readout"]`, `[data-field="fwhm"]`, `[data-field="q-factor"]`, and `[data-field="fsr"]` display finite physical numbers, and `[data-field="canvas-repaints"]` stays unchanged during marker stepping or pin drag

#### Scenario: Switching presets, stepping peaks/notches, detecting peaks in brushed range, and toggling engine preserve honest readouts
- **GIVEN**: a mounted `/measurement-markers` playground view
- **WHEN**: the user activates `data-action="preset-fp-comb"`, clicks `data-action="detect-peaks"`, clicks `data-action="next-peak"`, toggles `data-action="toggle-engine"`, and commits a range brush followed by `data-action="detect-peaks-range"`
- **THEN**: `data-field="delta-db"` and `data-field="fsr-ghz"` populate with finite values for the linear `mW` Fabry-Pérot comb, toggling Canvas2D↔WebGL2 keeps reported FWHM/Q/FSR invariant, and `data-action="detect-peaks-range"` updates `data-field="range-summary"` with peaks inside the brushed range

#### Scenario: Unmounting `/measurement-markers` leaves zero leaked listeners, timers, or overlay elements
- **GIVEN**: a mounted `/measurement-markers` view with instrumented `addEventListener`/`removeEventListener` and `requestAnimationFrame`/`cancelAnimationFrame`
- **WHEN**: `unmount()` runs
- **THEN**: all registered listeners and animation frames balance to net-zero, `[data-trace-kit-overlay="markers"]` is removed from the DOM, and `apps/playground/package.json` contains zero `vue` or `react` dependencies
