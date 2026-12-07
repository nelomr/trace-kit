import type { DecimationSelection } from "@nmdevs/trace-kit-core";
import type { AxisLayout, FigureRenderer, FigureStyle } from "@nmdevs/trace-kit-renderers";
import {
  createSpectrumEngineController,
  createViewportInteractionController,
  type EngineChangeEvent,
  type EngineSelectionMode,
  type SpectrumEngineControllerOptions,
} from "@nmdevs/trace-kit-renderers/controller";
import { ensureDefaultFont } from "@nmdevs/trace-kit-renderers/font";
import {
  WebGL2FigureRenderer,
  type WebGL2FigureRendererOptions,
} from "@nmdevs/trace-kit-renderers/webgl2";
import { withBindingScope } from "../../shell/binding-scope.js";
import type { ViewHost, ViewTeardown } from "../../shell/view.js";
import {
  DEFAULT_OPTICAL_GENERATOR_PARAMS,
  STRESS_LAB_MAX_SAMPLES,
  STRESS_LAB_SAMPLE_PRESETS,
  STRESS_LAB_X_ORIGIN_NM,
  STRESS_LAB_X_SPAN_NM,
  createStressLabBufferPool,
  isOpticalPresetId,
  type OpticalPresetId,
} from "./generators.js";
import {
  DEFAULT_TELEMETRY_RING_CAPACITY,
  FrameTelemetryRing,
  TTFP_METHODOLOGY,
  TtfpTracker,
  createFramePercentileSnapshot,
  serializeStressTelemetry,
  triggerTelemetryJsonDownload,
  type StressDecimationChoice,
} from "./telemetry.js";

const INITIAL_SAMPLES = 10_000;
const STAGE_HEIGHT_PX = 420;
const LABEL_GUTTER_CSS = 56;

const DECIMATION_SELECTIONS: Readonly<
  Record<StressDecimationChoice, DecimationSelection | undefined>
> = {
  default: undefined,
  lttb: { algorithm: "lttb" },
  "min-max": { algorithm: "min-max" },
};

export interface StressTestLabViewOptions {
  /** Injectable Canvas2D renderer factory for deterministic happy-dom view tests. */
  readonly createCanvas2DRenderer?: SpectrumEngineControllerOptions["createCanvas2DRenderer"];
  /** Injectable WebGL2 renderer factory for deterministic happy-dom view tests. */
  readonly createWebGL2Renderer?: SpectrumEngineControllerOptions["createWebGL2Renderer"];
  /** Disable ResizeObserver in headless DOM tests when false. Default: true. */
  readonly autoResize?: boolean;
  /** Injectable font loader hook for tests. Default: `ensureDefaultFont`. */
  readonly ensureFont?: () => Promise<void>;
  /** Override maximum pool capacity (default `1_000_000`) for fast DOM tests. */
  readonly maxSamples?: number;
  /** Initial active sample count (default `10_000`). */
  readonly initialSamples?: number;
  /** Injectable monotonic clock for deterministic TTFP & frame-timing tests. */
  readonly now?: () => number;
  /** Injectable `requestAnimationFrame` for deterministic TTFP & stress-loop tests. */
  readonly raf?: (cb: FrameRequestCallback) => number;
  /** Injectable `cancelAnimationFrame` for deterministic teardown tests. */
  readonly caf?: (id: number) => void;
  /** Optional hook replacing browser Blob download when exporting JSON in tests. */
  readonly onExportJson?: (json: string) => void;
}

function readFigureTokensFromCss(): {
  style: Partial<FigureStyle>;
  axes: Partial<AxisLayout>;
} {
  const computed = getComputedStyle(document.documentElement);
  function token(name: string, fallback: string): string {
    const value = computed.getPropertyValue(name).trim();
    return value.length > 0 ? value : fallback;
  }

  const fontSize = token("--tk-figure-label-font-size", "13px");
  const fontFamily = token("--tk-figure-label-font-family", "system-ui, sans-serif");

  return {
    style: {
      backgroundColor: token("--tk-color-bg", "#0b0f14"),
      traceColor: token("--tk-color-accent", "#3fb6ff"),
      gridColor: token("--tk-color-grid", "#1c2530"),
      axisColor: token("--tk-color-axis", "#3a4756"),
      labelColor: token("--tk-color-label", "#8a97a8"),
      font: `${fontSize} ${fontFamily}`,
    },
    axes: {
      labelGutter: LABEL_GUTTER_CSS,
    },
  };
}

function isEngineSelectionMode(value: string): value is EngineSelectionMode {
  return value === "auto" || value === "canvas2d" || value === "webgl2";
}

function isDecimationChoice(value: string): value is StressDecimationChoice {
  return value === "default" || value === "lttb" || value === "min-max";
}

function createSelectControl(
  labelText: string,
  action: string,
  items: ReadonlyArray<{ readonly value: string; readonly label: string }>,
): { readonly wrapper: HTMLLabelElement; readonly select: HTMLSelectElement } {
  const wrapper = document.createElement("label");
  wrapper.style.cssText =
    "display:inline-flex;align-items:center;gap:0.35rem;font-size:0.8rem;" +
    "color:var(--tk-color-muted,#94a3b8)";

  const caption = document.createElement("span");
  caption.textContent = labelText;

  const select = document.createElement("select");
  select.setAttribute("data-action", action);
  select.style.cssText =
    "padding:0.28rem 0.48rem;border-radius:4px;font-size:0.8rem;" +
    "border:1px solid var(--tk-color-border,#1e293b);" +
    "background:var(--tk-color-surface,#0f172a);color:var(--tk-color-fg,#e2e8f0)";

  for (const item of items) {
    const opt = document.createElement("option");
    opt.value = item.value;
    opt.textContent = item.label;
    select.appendChild(opt);
  }

  wrapper.append(caption, select);
  return { wrapper, select };
}

function createActionButton(labelText: string, action: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = labelText;
  button.setAttribute("data-action", action);
  button.style.cssText =
    "padding:0.32rem 0.68rem;border-radius:4px;font-size:0.8rem;cursor:pointer;" +
    "border:1px solid var(--tk-color-border,#1e293b);" +
    "background:var(--tk-color-surface-raised,#161e27);color:var(--tk-color-fg,#e2e8f0)";
  return button;
}

interface StressHudFields {
  readonly ttfp: HTMLElement;
  readonly p50: HTMLElement;
  readonly p95: HTMLElement;
  readonly p99: HTMLElement;
  readonly activeEngine: HTMLElement;
  readonly framesRendered: HTMLElement;
  readonly engineSwaps: HTMLElement;
  readonly activeSamples: HTMLElement;
  readonly ttfpMethodology: HTMLElement;
}

function createStressHud(parent: HTMLElement): StressHudFields {
  const container = document.createElement("div");
  container.setAttribute("data-role", "stress-test-lab-hud");
  container.style.cssText =
    "display:flex;flex-direction:column;gap:0.45rem;padding:0.65rem 0.75rem;" +
    "border-radius:6px;border:1px solid var(--tk-color-border,#1e293b);" +
    "background:var(--tk-color-surface,#0f172a)";

  const grid = document.createElement("div");
  grid.style.cssText =
    "display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:0.5rem";

  function makeCell(title: string, field: string, initial: string): HTMLElement {
    const cell = document.createElement("div");
    cell.style.cssText = "display:flex;flex-direction:column;gap:0.15rem;min-width:0";

    const label = document.createElement("span");
    label.textContent = title;
    label.style.cssText =
      "font-size:0.68rem;text-transform:uppercase;letter-spacing:0.04em;" +
      "color:var(--tk-color-muted,#94a3b8)";

    const value = document.createElement("strong");
    value.setAttribute("data-field", field);
    value.textContent = initial;
    value.style.cssText =
      "font-size:0.84rem;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;" +
      "color:var(--tk-color-fg,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis";

    cell.append(label, value);
    grid.appendChild(cell);
    return value;
  }

  const methodologyNote = document.createElement("p");
  methodologyNote.setAttribute("data-field", "ttfp-methodology");
  methodologyNote.textContent = `TTFP methodology: ${TTFP_METHODOLOGY}`;
  methodologyNote.style.cssText =
    "margin:0;font-size:0.72rem;color:var(--tk-color-muted,#94a3b8);line-height:1.35";

  const fields: StressHudFields = {
    ttfp: makeCell("TTFP (2nd rAF)", "ttfp", "pending…"),
    p50: makeCell("Frame p50", "p50", "0.00 ms"),
    p95: makeCell("Frame p95", "p95", "0.00 ms"),
    p99: makeCell("Frame p99", "p99", "0.00 ms"),
    activeEngine: makeCell("Active Engine", "active-engine", "canvas2d"),
    framesRendered: makeCell("Frames Rendered", "frames-rendered", "0"),
    engineSwaps: makeCell("Engine Swaps", "engine-swaps", "0"),
    activeSamples: makeCell("Active Samples", "active-samples", "0"),
    ttfpMethodology: methodologyNote,
  };

  container.append(grid, methodologyNote);
  parent.appendChild(container);
  return fields;
}

export async function mountStressTestLab(
  host: ViewHost,
  options?: StressTestLabViewOptions,
): Promise<ViewTeardown> {
  if (options?.ensureFont !== undefined) {
    await options.ensureFont();
  } else {
    await ensureDefaultFont();
  }

  if (host.signal.aborted) {
    return () => {};
  }

  const now = options?.now ?? (() => performance.now());
  const raf = options?.raf ?? ((cb: FrameRequestCallback) => window.requestAnimationFrame(cb));
  const caf = options?.caf ?? ((id: number) => window.cancelAnimationFrame(id));
  const maxSamples = Math.max(1, Math.floor(options?.maxSamples ?? STRESS_LAB_MAX_SAMPLES));
  const initialSamples = Math.max(
    1,
    Math.min(maxSamples, Math.floor(options?.initialSamples ?? INITIAL_SAMPLES)),
  );

  // Single pre-allocated 1,000,000-sample payload pool (strict === X/Y identity across regenerations).
  const pool = createStressLabBufferPool(maxSamples);
  const telemetryRing = new FrameTelemetryRing(DEFAULT_TELEMETRY_RING_CAPACITY);
  const percentileSnapshot = createFramePercentileSnapshot();
  const ttfpTracker = new TtfpTracker({ now, raf, caf });

  const controlState: {
    preset: OpticalPresetId;
    sampleCount: number;
    mode: EngineSelectionMode;
    decimation: StressDecimationChoice;
    noiseFloor: number;
    fanoQ: number;
    stressLoop: boolean;
  } = {
    preset: "lorentzian",
    sampleCount: initialSamples,
    mode: "auto",
    decimation: "lttb",
    noiseFloor: DEFAULT_OPTICAL_GENERATOR_PARAMS.noiseFloor,
    fanoQ: DEFAULT_OPTICAL_GENERATOR_PARAMS.fanoQ,
    stressLoop: false,
  };

  // Register controls cleanly into the shared docked Tweakpane (hideable via nav-bar Options toggle).
  const scope = withBindingScope(host.panel);
  const presetBinding = scope.addBinding(controlState, "preset", {
    label: "Line Shape",
    options: {
      Lorentzian: "lorentzian",
      Fano: "fano",
      "Fabry-Perot": "fabry-perot",
      Gaussian: "gaussian",
    },
  });
  const sampleCountOptions: Record<string, number> = {};
  for (const presetCount of STRESS_LAB_SAMPLE_PRESETS) {
    if (presetCount <= maxSamples) {
      sampleCountOptions[presetCount.toLocaleString("en-US")] = presetCount;
    }
  }
  if (!Object.values(sampleCountOptions).includes(initialSamples)) {
    sampleCountOptions[initialSamples.toLocaleString("en-US")] = initialSamples;
  }
  const sampleCountBinding = scope.addBinding(controlState, "sampleCount", {
    label: "Samples",
    options: sampleCountOptions,
  });
  const modeBinding = scope.addBinding(controlState, "mode", {
    label: "Engine",
    options: { Auto: "auto", Canvas2D: "canvas2d", WebGL2: "webgl2" },
  });
  const decimationBinding = scope.addBinding(controlState, "decimation", {
    label: "Decimation",
    options: { Default: "default", LTTB: "lttb", "Min-Max": "min-max" },
  });
  scope.addBinding(controlState, "noiseFloor", {
    label: "Noise Floor",
    min: 0,
    max: 0.1,
    step: 0.005,
  });
  scope.addBinding(controlState, "fanoQ", {
    label: "Fano q",
    min: -5,
    max: 5,
    step: 0.1,
  });
  const stressLoopBinding = scope.addBinding(controlState, "stressLoop", {
    label: "Stress Loop",
  });

  const root = document.createElement("div");
  root.setAttribute("data-view", "stress-test-lab");
  root.style.cssText =
    "display:flex;flex-direction:column;gap:0.75rem;padding:0.75rem;" +
    "font-family:var(--tk-font-family,system-ui,sans-serif)";

  const hud = createStressHud(root);

  const controlsBar = document.createElement("div");
  controlsBar.style.cssText = "display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center";

  const presetControl = createSelectControl("Preset", "preset-select", [
    { value: "lorentzian", label: "Lorentzian" },
    { value: "fano", label: "Fano" },
    { value: "fabry-perot", label: "Fabry-Perot" },
    { value: "gaussian", label: "Gaussian" },
  ]);

  const sampleItems = STRESS_LAB_SAMPLE_PRESETS.filter((n) => n <= maxSamples).map((n) => ({
    value: String(n),
    label: n.toLocaleString("en-US"),
  }));
  if (sampleItems.length === 0) {
    sampleItems.push({
      value: String(initialSamples),
      label: initialSamples.toLocaleString("en-US"),
    });
  }
  const sampleControl = createSelectControl("Samples", "sample-count-select", sampleItems);
  sampleControl.select.value = String(initialSamples);

  const engineControl = createSelectControl("Engine", "engine-mode-select", [
    { value: "auto", label: "Auto (64k/80k)" },
    { value: "canvas2d", label: "Canvas2D" },
    { value: "webgl2", label: "WebGL2" },
  ]);

  const decimationControl = createSelectControl("Decimation", "decimation-select", [
    { value: "lttb", label: "LTTB" },
    { value: "min-max", label: "Min-Max" },
    { value: "default", label: "Default" },
  ]);
  decimationControl.select.value = controlState.decimation;

  const stressLoopBtn = createActionButton("Start Stress Loop", "stress-loop-toggle");
  const resetDomainBtn = createActionButton("Reset Domain", "reset-domain");
  const exportJsonBtn = createActionButton("Export JSON", "export-json");

  controlsBar.append(
    presetControl.wrapper,
    sampleControl.wrapper,
    engineControl.wrapper,
    decimationControl.wrapper,
    stressLoopBtn,
    resetDomainBtn,
    exportJsonBtn,
  );
  root.appendChild(controlsBar);

  const stage = document.createElement("div");
  stage.setAttribute("data-role", "stress-test-lab-stage");
  stage.style.cssText =
    `position:relative;width:100%;height:${STAGE_HEIGHT_PX}px;` +
    "border:1px solid var(--tk-color-border,#1c2530);border-radius:6px;overflow:hidden;" +
    "background:var(--tk-color-bg,#0b0f14)";
  root.appendChild(stage);
  host.container.appendChild(root);

  let disposed = false;
  let framesRendered = 0;
  let engineSwaps = 0;
  let stressRafId: number | null = null;
  let stressTick = 0;
  let syncingPanel = false;

  const { style, axes } = readFigureTokensFromCss();

  // Populate initial dataset before starting TTFP timer.
  pool.populate(controlState.preset, controlState.sampleCount, {
    seed: DEFAULT_OPTICAL_GENERATOR_PARAMS.seed,
    noiseFloor: controlState.noiseFloor,
    fanoQ: controlState.fanoQ,
  });

  // Mark TTFP t0 immediately before SpectrumEngineController construction.
  ttfpTracker.markStart();

  const controllerOptions: SpectrumEngineControllerOptions = {
    container: stage,
    mode: controlState.mode,
    style,
    axes,
    autoResize: options?.autoResize ?? true,
    initialWidth: 800,
    initialHeight: STAGE_HEIGHT_PX,
    createWebGL2Renderer:
      options?.createWebGL2Renderer ??
      ((glOptions: WebGL2FigureRendererOptions): FigureRenderer =>
        new WebGL2FigureRenderer(glOptions)),
    ...(options?.createCanvas2DRenderer !== undefined
      ? { createCanvas2DRenderer: options.createCanvas2DRenderer }
      : {}),
    onEngineChange(event: EngineChangeEvent): void {
      if (event.previousKind !== null) {
        engineSwaps += 1;
      }
    },
  };

  const controller = createSpectrumEngineController(controllerOptions);

  function computeFullDomain(): { xMin: number; xMax: number; yMin: number; yMax: number } {
    const p = pool.payload;
    const ySpan = p.yMax - p.yMin;
    const yPad = !Number.isFinite(ySpan) || ySpan === 0 ? 0.25 : ySpan * 0.1;
    const yMin = Number.isFinite(p.yMin) ? p.yMin - yPad : -0.2;
    const yMax = Number.isFinite(p.yMax) ? p.yMax + yPad : 1.2;
    return {
      xMin: STRESS_LAB_X_ORIGIN_NM,
      xMax: STRESS_LAB_X_ORIGIN_NM + STRESS_LAB_X_SPAN_NM,
      yMin,
      yMax,
    };
  }

  const initialDomain = computeFullDomain();
  const interaction = createViewportInteractionController({
    controller,
    homeDomain: initialDomain,
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
  });

  function syncHud(): void {
    telemetryRing.readSnapshot(percentileSnapshot);
    hud.ttfp.textContent =
      ttfpTracker.ttfpMs !== null ? `${ttfpTracker.ttfpMs.toFixed(2)} ms` : "pending…";
    hud.p50.textContent = `${percentileSnapshot.p50.toFixed(2)} ms`;
    hud.p95.textContent = `${percentileSnapshot.p95.toFixed(2)} ms`;
    hud.p99.textContent = `${percentileSnapshot.p99.toFixed(2)} ms`;
    hud.activeEngine.textContent = controller.activeKind;
    hud.framesRendered.textContent = String(framesRendered);
    hud.engineSwaps.textContent = String(engineSwaps);
    hud.activeSamples.textContent = pool.payload.sampleCount.toLocaleString("en-US");
  }

  function renderFrame(): void {
    if (disposed) return;
    const start = now();
    controller.render();
    const duration = Math.max(0, now() - start);
    framesRendered += 1;
    telemetryRing.push(duration);
    syncHud();
  }

  const populateParams = {
    seed: DEFAULT_OPTICAL_GENERATOR_PARAMS.seed,
    noiseFloor: controlState.noiseFloor,
    fanoQ: controlState.fanoQ,
  };

  function applyDatasetAndRender(resetDomain: boolean): void {
    if (disposed) return;
    populateParams.seed = (DEFAULT_OPTICAL_GENERATOR_PARAMS.seed + stressTick) >>> 0;
    populateParams.noiseFloor = controlState.noiseFloor;
    populateParams.fanoQ = controlState.fanoQ;
    pool.populate(controlState.preset, controlState.sampleCount, populateParams);
    controller.setData(pool.payload);
    if (resetDomain) {
      const domain = computeFullDomain();
      interaction.setHomeDomain(domain.xMin, domain.xMax, domain.yMin, domain.yMax);
      controller.setDomain(domain.xMin, domain.xMax, domain.yMin, domain.yMax);
    }
    renderFrame();
  }

  function stopStressLoop(): void {
    controlState.stressLoop = false;
    if (stressRafId !== null) {
      caf(stressRafId);
      stressRafId = null;
    }
    stressLoopBtn.textContent = "Start Stress Loop";
    syncingPanel = true;
    stressLoopBinding.refresh();
    syncingPanel = false;
  }

  function stepStressLoop(): void {
    stressRafId = null;
    if (disposed || !controlState.stressLoop) {
      return;
    }
    stressTick += 1;
    applyDatasetAndRender(false);
    stressRafId = raf(stepStressLoop);
  }

  function startStressLoop(): void {
    if (disposed || stressRafId !== null) return;
    controlState.stressLoop = true;
    stressLoopBtn.textContent = "Stop Stress Loop";
    syncingPanel = true;
    stressLoopBinding.refresh();
    syncingPanel = false;
    stressRafId = raf(stepStressLoop);
  }

  function syncToolbarFromState(): void {
    presetControl.select.value = controlState.preset;
    sampleControl.select.value = String(controlState.sampleCount);
    engineControl.select.value = controlState.mode;
    decimationControl.select.value = controlState.decimation;
    stressLoopBtn.textContent = controlState.stressLoop ? "Stop Stress Loop" : "Start Stress Loop";
  }

  function syncPanelFromState(): void {
    syncingPanel = true;
    presetBinding.refresh();
    sampleCountBinding.refresh();
    modeBinding.refresh();
    decimationBinding.refresh();
    stressLoopBinding.refresh();
    syncingPanel = false;
  }

  const onPanelChange = (): void => {
    if (disposed || syncingPanel) return;
    syncToolbarFromState();
    controller.setMode(controlState.mode);
    controller.setDecimation(DECIMATION_SELECTIONS[controlState.decimation]);
    applyDatasetAndRender(true);
    if (controlState.stressLoop && stressRafId === null) {
      startStressLoop();
    } else if (!controlState.stressLoop && stressRafId !== null) {
      stopStressLoop();
    }
  };

  const onPresetSelectChange = (): void => {
    if (disposed) return;
    const value = presetControl.select.value;
    if (isOpticalPresetId(value)) {
      controlState.preset = value;
      syncPanelFromState();
      applyDatasetAndRender(true);
    }
  };

  const onSampleSelectChange = (): void => {
    if (disposed) return;
    const parsed = Number(sampleControl.select.value);
    if (Number.isFinite(parsed) && parsed >= 1) {
      controlState.sampleCount = Math.min(maxSamples, Math.floor(parsed));
      syncPanelFromState();
      applyDatasetAndRender(true);
    }
  };

  const onEngineSelectChange = (): void => {
    if (disposed) return;
    const value = engineControl.select.value;
    if (isEngineSelectionMode(value)) {
      controlState.mode = value;
      syncPanelFromState();
      controller.setMode(value);
      renderFrame();
    }
  };

  const onDecimationSelectChange = (): void => {
    if (disposed) return;
    const value = decimationControl.select.value;
    if (isDecimationChoice(value)) {
      controlState.decimation = value;
      syncPanelFromState();
      controller.setDecimation(DECIMATION_SELECTIONS[value]);
      renderFrame();
    }
  };

  const onStressLoopClick = (): void => {
    if (disposed) return;
    if (controlState.stressLoop) {
      stopStressLoop();
    } else {
      startStressLoop();
    }
  };

  const onResetDomainClick = (): void => {
    if (disposed) return;
    const domain = computeFullDomain();
    interaction.setHomeDomain(domain.xMin, domain.xMax, domain.yMin, domain.yMax);
    controller.setDomain(domain.xMin, domain.xMax, domain.yMin, domain.yMax);
    renderFrame();
  };

  const onExportJsonClick = (): void => {
    if (disposed) return;
    telemetryRing.readSnapshot(percentileSnapshot);
    const json = serializeStressTelemetry({
      preset: controlState.preset,
      sampleCount: controlState.sampleCount,
      requestedMode: controlState.mode,
      activeKind: controller.activeKind,
      decimationAlgorithm: controlState.decimation,
      ttfpMs: ttfpTracker.ttfpMs,
      windowSize: telemetryRing.capacity,
      percentiles: percentileSnapshot,
      framesRendered,
      engineSwaps,
      activeSamples: pool.payload.sampleCount,
      viewportWidth: stage.clientWidth || 800,
      viewportHeight: stage.clientHeight || STAGE_HEIGHT_PX,
      dpr: window.devicePixelRatio || 1,
      crossOriginIsolated: Boolean(globalThis.crossOriginIsolated),
    });
    if (options?.onExportJson !== undefined) {
      options.onExportJson(json);
    } else {
      triggerTelemetryJsonDownload(json);
    }
  };

  host.panel.on("change", onPanelChange);
  presetControl.select.addEventListener("change", onPresetSelectChange);
  sampleControl.select.addEventListener("change", onSampleSelectChange);
  engineControl.select.addEventListener("change", onEngineSelectChange);
  decimationControl.select.addEventListener("change", onDecimationSelectChange);
  stressLoopBtn.addEventListener("click", onStressLoopClick);
  resetDomainBtn.addEventListener("click", onResetDomainClick);
  exportJsonBtn.addEventListener("click", onExportJsonClick);

  // Initial synchronous render & two-rAF TTFP tracking.
  controller.setDecimation(DECIMATION_SELECTIONS[controlState.decimation]);
  controller.setData(pool.payload);
  controller.setDomain(
    initialDomain.xMin,
    initialDomain.xMax,
    initialDomain.yMin,
    initialDomain.yMax,
  );
  renderFrame();
  ttfpTracker.onFirstRenderComplete(() => {
    if (!disposed) {
      syncHud();
    }
  });

  return () => {
    if (disposed) return;
    disposed = true;
    ttfpTracker.cancel();
    if (stressRafId !== null) {
      caf(stressRafId);
      stressRafId = null;
    }
    host.panel.off("change", onPanelChange);
    scope.disposeAll();
    presetControl.select.removeEventListener("change", onPresetSelectChange);
    sampleControl.select.removeEventListener("change", onSampleSelectChange);
    engineControl.select.removeEventListener("change", onEngineSelectChange);
    decimationControl.select.removeEventListener("change", onDecimationSelectChange);
    stressLoopBtn.removeEventListener("click", onStressLoopClick);
    resetDomainBtn.removeEventListener("click", onResetDomainClick);
    exportJsonBtn.removeEventListener("click", onExportJsonClick);
    interaction.dispose();
    controller.dispose();
    root.remove();
  };
}

export function mount(host: ViewHost): Promise<ViewTeardown> {
  return mountStressTestLab(host);
}
