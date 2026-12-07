# Capability: react-sandbox-app

> Pure-TypeScript (`.ts`) React 19 Optical Spectrum Analyzer (`OSA-1550`) showcase workspace application (`apps/react-sandbox`, `@nmdevs/trace-kit-react-sandbox`) delivering 1:1 optical physics and feature parity with `apps/vue-sandbox`, an interactive Accessibility & Keyboard Inspector, standalone `vitest.config.ts` test execution, and GitHub Pages `/trace-kit/react/` deployment.

## Requirements

### Requirement: Pure-TypeScript React 19 + Vite 8 Workspace Application With Standalone Vitest Config
`apps/react-sandbox` (`@nmdevs/trace-kit-react-sandbox`, `"private": true`) MUST be authored in pure TypeScript (`.ts` using `createElement`, zero `.tsx` files, zero `@vitejs/plugin-react` dependency) so it adheres to the existing root `eslint.config.js` `**/*.ts` type-aware lint glob with zero `any`/`as never`/`as unknown as` violations.
- It MUST consume `@nmdevs/trace-kit-core`, `@nmdevs/trace-kit-renderers`, and `@nmdevs/trace-kit-react` via `"workspace:*"`, and consume `react`, `react-dom`, `@types/react`, `@types/react-dom`, `vite`, `vitest`, `happy-dom`, and `typescript` via `"catalog:"`.
- It MUST NOT declare any dependency on `vue`, `@nmdevs/trace-kit-vue`, or `@vitejs/plugin-react`.
- It MUST extend `../../tsconfig.base.json` without relaxing `strict` or `noUncheckedIndexedAccess`.
- It MUST ship a standalone `apps/react-sandbox/vitest.config.ts` (invoked by its `"test": "vitest run"` script via Turborepo) rather than modifying root `vitest.config.ts`, preserving the strict 12-project root Vitest workspace contract.
- `apps/react-sandbox/vite.config.ts` MUST configure `base: process.env.SANDBOX_BASE ?? "/"` and `build: { target: "es2022" }` so production builds deploy cleanly at `/trace-kit/react/`.

#### Scenario: apps/react-sandbox builds, typechecks, lints, and passes catalog and zero-Vue guards
- **GIVEN**: `apps/react-sandbox` registered in the pnpm workspace
- **WHEN**: `pnpm --filter @nmdevs/trace-kit-react-sandbox typecheck`, `pnpm --filter @nmdevs/trace-kit-react-sandbox lint`, `pnpm --filter @nmdevs/trace-kit-react-sandbox test`, `pnpm --filter @nmdevs/trace-kit-react-sandbox build`, and `scripts/verify-catalog-discipline.mjs` run
- **THEN**: all five commands exit `0`, `apps/react-sandbox/package.json` contains zero `vue` or `@vitejs/plugin-react` dependencies, and `apps/react-sandbox/dist/` contains a self-contained static bundle respecting `SANDBOX_BASE`

### Requirement: Vue-Free OSA-1550 Optical Physics Module With Verified 1:1 Fidelity
`apps/react-sandbox/src/signals.ts` MUST be self-contained and Vue-free (zero `vue` / `markRaw` imports) and MUST implement the four OSA-1550 optical physics scenarios with 1:1 numerical fidelity verified by `apps/react-sandbox/test/signals-physics.test.ts`:
1. **`fbg-1550`**: single `4.0 pm` (`0.004 nm`) $\pi$-phase-shifted FBG notch at `1550.000100 nm` using `f64 xOrigin` so sub-picometer precision is preserved in `f32` offsets.
2. **`dwdm-40ch`**: exact **ITU-T G.694.1** 100 GHz C-band DWDM grid (`Ch 21–60` anchored at `193.10 THz`, $c = 299\,792\,458\ \text{m/s}$), featuring the `Ch 34` `-10 dB` attenuation fault and `Ch 48` `+12 GHz` frequency drift across a 2-trace `TraceCollection` (reference + live).
3. **`live-60hz`**: in-place Path A streaming sweep generator mutating `payload.y` in place (`commitPayloadRevision` + `requestRender()`) with `0` React re-renders of the outer `<TraceSpectrumViewer>`.
4. **`log-y-mw`**: linear-power optical physics (mW summation converted to dBm via $10 \log_{10}(P_{\text{mW}})$) and 5-decade `Log10` optical power scaling (`0.001–100 mW`) toggleable live between `dBm` and `mW (Log10)` on the same spectrum.

#### Scenario: Optical physics unit tests verify ITU-T G.694.1 grid, pi-FBG notch, and mW/dBm equivalence
- **GIVEN**: `apps/react-sandbox/test/signals-physics.test.ts` running via `pnpm --filter @nmdevs/trace-kit-react-sandbox test`
- **WHEN**: `fbg-1550`, `dwdm-40ch`, `live-60hz`, and `log-y-mw` payloads/collections are generated and measured
- **THEN**: the $\pi$-FBG notch resolves within `4.0 pm` at `1550.000100 nm`, `dwdm-40ch` places `40` C-band channels on exact ITU-T G.694.1 wavelengths with the `Ch 34` `-10 dB` drop and `Ch 48` `+12 GHz` shift, `log-y-mw` produces strictly positive `mW` values spanning `0.001–100 mW` consistent with `10 * log10(mW) === dBm`, and `signals.ts` has zero `vue` imports

### Requirement: Full OSA-1550 Workbench Parity With `apps/vue-sandbox`
`apps/react-sandbox` MUST provide full interactive workbench parity with `apps/vue-sandbox` powered by `@nmdevs/trace-kit-react`'s `<TraceSpectrumViewer>`:
- Off-main-thread `apps/react-sandbox/src/decimation.worker.ts` calling `attachCurrentDecimationWorker()` wired into `<TraceSpectrumViewer>` via `decimationPort`.
- Dual-engine hysteresis presets (`10k`, `64k`, `72k`, `80k`, `150k`, `250k`) and manual engine mode selection (`auto`, `canvas2d`, `webgl2`).
- Synchronized **Split Compare** mode mounting two `<TraceSpectrumViewer>` instances (`WebGL2 Min-Max` vs `Canvas2D LTTB`) linked via shared controlled `domain` state exercising React's Dual Echo Guard with zero feedback loops.
- WebGL2 context loss and recovery simulation controls, visible-window SVG / raw CSV / NumPy `.npy` export actions, 3-state `system`/`dark`/`light` theme persisted under `tk-sandbox-scheme`, and roving-tabindex toolbar keyboard navigation.

#### Scenario: Split Compare synchronizes controlled domain across two TraceSpectrumViewer instances without echo loops
- **GIVEN**: `apps/react-sandbox` rendered in `happy-dom` with Split Compare enabled
- **WHEN**: the left viewer emits `onDomainChange` for a pan or keyboard zoom mutation
- **THEN**: the shared controlled `domain` updates the right viewer to identical bounds without triggering recursive echo `onDomainChange` loops

### Requirement: Live Interactive Accessibility & Keyboard Inspector Panel
`apps/react-sandbox` MUST include an interactive **Accessibility & Keyboard Inspector** panel that makes the Step 11.5 accessibility layer observable and testable directly in the browser:
1. Displays the active/recent `aria-live="polite"` announcement text emitted by the viewer.
2. Documents the keyboard shortcut legend (`Arrow*` = 10% pan, `Shift+Arrow*` = 2% fine pan, `+`/`=` = zoom in, `-`/`_` = zoom out, `Home`/`0` = reset, `Esc` = cancel) and provides a focus-chart button to test keyboard navigation immediately.
3. Renders a visible, synchronized preview of the projected `sr-only` data table (`caption`, columns, bounded envelope rows, and partial-gap markers) matching the live `[data-trace-kit-a11y-table]` DOM inside `<TraceSpectrumViewer>`.

#### Scenario: Accessibility Inspector mirrors live sr-only table projection and polite announcements
- **GIVEN**: `apps/react-sandbox` mounted in `happy-dom` with the Accessibility & Keyboard Inspector panel open
- **WHEN**: the user focuses the viewer and dispatches a keyboard navigation key (e.g., `ArrowRight` or `"+"`) and debounce settles
- **THEN**: the inspector updates its live announcement readout and visible table preview to match the viewer's `[data-trace-kit-a11y-live]` text and `[data-trace-kit-a11y-table]` caption/rows
