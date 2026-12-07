import {
  COLOR_SCALE_NORM_LINEAR,
  COLOR_SCALE_NORM_LOG,
  COLOR_SCALE_PRESET_IDS,
  MATRIX_AXIS_MONOTONIC,
  MATRIX_AXIS_UNIFORM,
  allocateMatrixBuffer,
  appendMatrixRow,
  commitMatrixRevision,
  computeMatrixStats,
  createCrosshairSyncBus,
  createMatrixDataPayload,
  createMatrixStats,
  createSpectrumDataPayload,
  extractMatrixColToPayload,
  extractMatrixRowToPayload,
  getMatrixXAt,
  getMatrixYAt,
  isColorScalePresetId,
  type ColorScaleNormMode,
  type ColorScalePresetId,
  type CrosshairSyncBus,
  type CrosshairSyncState,
  type MatrixDataPayload,
  type SpectrumDataPayload,
} from "@nmdevs/trace-kit-core";
import {
  Canvas2DRenderer,
  type Canvas2DRendererOptions,
  type FigureRenderer,
} from "@nmdevs/trace-kit-renderers";
import {
  createSpectrumEngineController,
  type SpectrumEngineController,
  type SpectrumEngineControllerOptions,
} from "@nmdevs/trace-kit-renderers/controller";
import { ensureDefaultFont } from "@nmdevs/trace-kit-renderers/font";
import {
  Canvas2DHeatmapRenderer,
  WebGL2HeatmapRenderer,
  createHeatmapController,
  type Canvas2DHeatmapRendererOptions,
  type HeatmapCellEvent,
  type HeatmapColorScaleConfig,
  type HeatmapController,
  type HeatmapControllerOptions,
  type HeatmapEngineMode,
  type HeatmapInterpolationMode,
  type HeatmapRenderer,
  type HeatmapSliceAxis,
  type HeatmapSliceEvent,
  type HeatmapTexturePrecision,
  type WebGL2HeatmapRendererOptions,
} from "@nmdevs/trace-kit-renderers/heatmap";
import {
  WebGL2FigureRenderer,
  type WebGL2FigureRendererOptions,
} from "@nmdevs/trace-kit-renderers/webgl2";
import type { ViewHost, ViewTeardown } from "../../shell/view.js";

const HEATMAP_STAGE_WIDTH_PX = 560;
const HEATMAP_STAGE_HEIGHT_PX = 440;
const SPECTRUM_STAGE_WIDTH_PX = 460;
const SPECTRUM_STAGE_HEIGHT_PX = 440;
const SLICE_CAPACITY = 512;

export type SpectralHeatmapPresetId =
  | "thermal-sweep"
  | "waterfall-live"
  | "nonuniform-log";

export interface SpectralHeatmapViewOptions {
  readonly createCanvas2DHeatmapRenderer?: HeatmapControllerOptions["createCanvas2DHeatmapRenderer"];
  readonly createWebGL2HeatmapRenderer?: HeatmapControllerOptions["createWebGL2HeatmapRenderer"];
  readonly createSpectrumCanvas2DRenderer?: SpectrumEngineControllerOptions["createCanvas2DRenderer"];
  readonly createSpectrumWebGL2Renderer?: SpectrumEngineControllerOptions["createWebGL2Renderer"];
  readonly autoResize?: boolean;
  readonly ensureFont?: () => Promise<void>;
  readonly syncBus?: CrosshairSyncBus;
}

interface PresetDataset {
  readonly id: SpectralHeatmapPresetId;
  readonly label: string;
  readonly payload: MatrixDataPayload;
  readonly xTitle: string;
  readonly yTitle: string;
  readonly colorBarTitle: string;
  readonly normMode: ColorScaleNormMode;
  readonly domainMin: number;
  readonly domainMax: number;
  readonly defaultSliceRow: number;
  readonly defaultSliceCol: number;
}

function isPresetId(value: string): value is SpectralHeatmapPresetId {
  return (
    value === "thermal-sweep" ||
    value === "waterfall-live" ||
    value === "nonuniform-log"
  );
}

function isEngineMode(value: string): value is HeatmapEngineMode {
  return value === "auto" || value === "canvas2d" || value === "webgl2";
}

function isTexturePrecision(value: string): value is HeatmapTexturePrecision {
  return value === "auto" || value === "f32" || value === "u8";
}

function isInterpolationMode(value: string): value is HeatmapInterpolationMode {
  return value === "nearest" || value === "bilinear";
}

function isSliceAxis(value: string): value is HeatmapSliceAxis {
  return value === "row" || value === "col" || value === "both";
}

function buildThermalSweepPreset(): PresetDataset {
  const rows = 128;
  const cols = 256;
  const values = allocateMatrixBuffer(rows * cols);
  const xStart = 1546.0;
  const xStep = 8.0 / (cols - 1);
  const yStart = 0.0;
  const yStep = 10.0 / (rows - 1);

  for (let r = 0; r < rows; r += 1) {
    const heaterV = yStart + r * yStep;
    const shiftNm = 0.028 * heaterV * heaterV;
    const lambda0 = 1548.2 + shiftNm;
    const lambda1 = 1551.4 + shiftNm;
    const rowBase = r * cols;
    for (let c = 0; c < cols; c += 1) {
      const wl = xStart + c * xStep;
      const d0 = (wl - lambda0) / 0.16;
      const d1 = (wl - lambda1) / 0.19;
      const dip = 0.94 / (1 + d0 * d0) + 0.85 / (1 + d1 * d1);
      const trans = Math.max(1e-3, 1 - Math.min(0.996, dip));
      values[rowBase + c] = 10 * Math.log10(trans);
    }
  }

  const payload = createMatrixDataPayload({
    values,
    rows,
    cols,
    xAxisKind: MATRIX_AXIS_UNIFORM,
    xStart,
    xStep,
    yAxisKind: MATRIX_AXIS_UNIFORM,
    yStart,
    yStep,
  });
  commitMatrixRevision(payload);

  return {
    id: "thermal-sweep",
    label: "Thermal Tuning Sweep (128×256 · nm vs V)",
    payload,
    xTitle: "Wavelength (nm)",
    yTitle: "Heater Voltage (V)",
    colorBarTitle: "Transmission (dB)",
    normMode: COLOR_SCALE_NORM_LINEAR,
    domainMin: -24,
    domainMax: 0,
    defaultSliceRow: Math.floor(rows / 2),
    defaultSliceCol: Math.floor(cols / 2),
  };
}

function fillWaterfallRow(
  dest: Float32Array,
  cols: number,
  xStart: number,
  xStep: number,
  frameIdx: number,
): void {
  const center1 = 1549.5 + Math.sin(frameIdx * 0.08) * 1.4;
  const center2 = 1551.8 + Math.cos(frameIdx * 0.05) * 0.9;
  for (let c = 0; c < cols; c += 1) {
    const wl = xStart + c * xStep;
    const g1 = Math.exp(-0.5 * Math.pow((wl - center1) / 0.22, 2));
    const g2 = 0.72 * Math.exp(-0.5 * Math.pow((wl - center2) / 0.3, 2));
    const ripple = 0.05 * Math.sin(c * 0.18 + frameIdx * 0.25);
    dest[c] = -60 + 55 * Math.min(1, g1 + g2) + ripple * 10;
  }
}

function buildWaterfallLivePreset(): PresetDataset {
  const rows = 256;
  const cols = 256;
  const values = allocateMatrixBuffer(rows * cols);
  const xStart = 1546.0;
  const xStep = 8.0 / (cols - 1);
  const yStart = 0.0;
  const yStep = 0.05;
  const scratch = new Float32Array(cols);

  for (let r = 0; r < rows; r += 1) {
    fillWaterfallRow(scratch, cols, xStart, xStep, r);
    values.set(scratch, r * cols);
  }

  const payload = createMatrixDataPayload({
    values,
    rows,
    cols,
    xAxisKind: MATRIX_AXIS_UNIFORM,
    xStart,
    xStep,
    yAxisKind: MATRIX_AXIS_UNIFORM,
    yStart,
    yStep,
  });
  commitMatrixRevision(payload);

  return {
    id: "waterfall-live",
    label: "Optical Waterfall Live (256×256 · WebGL2)",
    payload,
    xTitle: "Wavelength (nm)",
    yTitle: "Elapsed Time (s)",
    colorBarTitle: "Power (dBm)",
    normMode: COLOR_SCALE_NORM_LINEAR,
    domainMin: -65,
    domainMax: -5,
    defaultSliceRow: rows - 1,
    defaultSliceCol: Math.floor(cols / 2),
  };
}

function buildNonUniformLogPreset(): PresetDataset {
  const rows = 96;
  const cols = 192;
  const values = allocateMatrixBuffer(rows * cols);
  const xValues = new Float32Array(cols);
  const yValues = new Float32Array(rows);

  for (let c = 0; c < cols; c += 1) {
    const t = c / (cols - 1);
    xValues[c] = 1540.0 + 20.0 * (0.35 * t + 0.65 * t * t);
  }
  for (let r = 0; r < rows; r += 1) {
    const t = r / (rows - 1);
    yValues[r] = 1.0 + 99.0 * Math.pow(t, 1.35);
  }

  for (let r = 0; r < rows; r += 1) {
    const rowBase = r * cols;
    const freqMHz = yValues[r]!;
    for (let c = 0; c < cols; c += 1) {
      // Deliberate NaN gap band to exercise NaN-safe rendering & bilinear interpolation
      if (r >= 40 && r <= 46 && c >= 80 && c <= 98) {
        values[rowBase + c] = Number.NaN;
        continue;
      }
      const wl = xValues[c]!;
      const peak1 = Math.exp(-0.5 * Math.pow((wl - 1547.5) / 1.1, 2));
      const peak2 = Math.exp(-0.5 * Math.pow((freqMHz - 42.0) / 14.0, 2));
      values[rowBase + c] = 0.02 + 95.0 * peak1 * peak2 + 0.5 * Math.abs(Math.sin(wl * 0.7));
    }
  }

  const payload = createMatrixDataPayload({
    values,
    rows,
    cols,
    xAxisKind: MATRIX_AXIS_MONOTONIC,
    xValues,
    yAxisKind: MATRIX_AXIS_MONOTONIC,
    yValues,
  });
  commitMatrixRevision(payload);

  return {
    id: "nonuniform-log",
    label: "Non-Uniform Monotonic + Log (96×192 · NaN gaps)",
    payload,
    xTitle: "Wavelength (nm, non-uniform)",
    yTitle: "RF Frequency (MHz, non-uniform)",
    colorBarTitle: "Optical Power (mW, log)",
    normMode: COLOR_SCALE_NORM_LOG,
    domainMin: 0.01,
    domainMax: 100.0,
    defaultSliceRow: Math.floor(rows / 2),
    defaultSliceCol: Math.floor(cols / 2),
  };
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
    "padding:0.25rem 0.45rem;border-radius:4px;font-size:0.8rem;" +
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
    "padding:0.3rem 0.65rem;border-radius:4px;font-size:0.8rem;cursor:pointer;" +
    "border:1px solid var(--tk-color-border,#1e293b);" +
    "background:var(--tk-color-surface,#111827);color:var(--tk-color-fg,#e2e8f0)";
  return button;
}

interface TelemetryHud {
  readonly activeEngine: HTMLElement;
  readonly texturePrecision: HTMLElement;
  readonly matrixDims: HTMLElement;
  readonly hoverReadout: HTMLElement;
  readonly sliceReadout: HTMLElement;
  readonly statsReadout: HTMLElement;
  readonly fps: HTMLElement;
  readonly syncX: HTMLElement;
}

function createTelemetryHud(parent: HTMLElement): TelemetryHud {
  const grid = document.createElement("div");
  grid.setAttribute("data-role", "spectral-heatmap-hud");
  grid.style.cssText =
    "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:0.5rem;" +
    "padding:0.65rem 0.75rem;border-radius:6px;" +
    "border:1px solid var(--tk-color-border,#1e293b);" +
    "background:var(--tk-color-surface,#0f172a)";

  function makeCell(title: string, field: string, initial: string): HTMLElement {
    const cell = document.createElement("div");
    cell.style.cssText = "display:flex;flex-direction:column;gap:0.15rem;min-width:0";

    const label = document.createElement("span");
    label.textContent = title;
    label.style.cssText =
      "font-size:0.7rem;text-transform:uppercase;letter-spacing:0.04em;" +
      "color:var(--tk-color-muted,#94a3b8)";

    const value = document.createElement("span");
    value.setAttribute("data-field", field);
    value.textContent = initial;
    value.style.cssText =
      "font-size:0.82rem;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;" +
      "color:var(--tk-color-fg,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis";

    cell.append(label, value);
    grid.appendChild(cell);
    return value;
  }

  const hud: TelemetryHud = {
    activeEngine: makeCell("Active Engine", "active-engine", "canvas2d"),
    texturePrecision: makeCell("Texture Precision", "texture-precision", "canvas2d"),
    matrixDims: makeCell("Matrix Dims", "matrix-dims", "—"),
    hoverReadout: makeCell("Hover Cell", "hover-readout", "—"),
    sliceReadout: makeCell("Cross-Section Slice", "slice-readout", "—"),
    statsReadout: makeCell("Matrix Stats", "stats-readout", "—"),
    fps: makeCell("Stream FPS", "fps", "idle"),
    syncX: makeCell("Sync X", "sync-x", "—"),
  };

  parent.appendChild(grid);
  return hud;
}

export async function mountSpectralHeatmap(
  host: ViewHost,
  options?: SpectralHeatmapViewOptions,
): Promise<ViewTeardown> {
  if (options?.ensureFont !== undefined) {
    await options.ensureFont();
  } else {
    await ensureDefaultFont();
  }

  if (host.signal.aborted) {
    return () => {};
  }

  const root = document.createElement("div");
  root.setAttribute("data-view", "spectral-heatmap");
  root.style.cssText =
    "display:flex;flex-direction:column;gap:0.75rem;padding:0.75rem;" +
    "font-family:var(--tk-font-family,system-ui,sans-serif)";

  const hud = createTelemetryHud(root);

  const controlsBar = document.createElement("div");
  controlsBar.style.cssText = "display:flex;flex-wrap:wrap;gap:0.55rem;align-items:center";

  const presetControl = createSelectControl("Preset", "preset", [
    { value: "thermal-sweep", label: "Thermal Sweep (128×256)" },
    { value: "waterfall-live", label: "Waterfall Live (256×256)" },
    { value: "nonuniform-log", label: "Non-Uniform Log (96×192)" },
  ]);

  const engineControl = createSelectControl("Engine", "engine", [
    { value: "auto", label: "Auto (Hysteresis)" },
    { value: "canvas2d", label: "Canvas2D" },
    { value: "webgl2", label: "WebGL2" },
  ]);

  const precisionControl = createSelectControl("Precision", "precision", [
    { value: "auto", label: "Auto (R32F -> RG8)" },
    { value: "f32", label: "R32F (Float32)" },
    { value: "u8", label: "RG8 (4-State U8)" },
  ]);

  const interpolationControl = createSelectControl("Interpolation", "interpolation", [
    { value: "nearest", label: "Nearest" },
    { value: "bilinear", label: "Bilinear (4-Tap NaN-safe)" },
  ]);

  const colormapControl = createSelectControl(
    "Colormap",
    "colormap",
    COLOR_SCALE_PRESET_IDS.map((id) => ({ value: id, label: id })),
  );

  const sliceAxisControl = createSelectControl("Slice Axis", "slice-axis", [
    { value: "row", label: "Row (X Cross-Section)" },
    { value: "col", label: "Column (Y Cross-Section)" },
    { value: "both", label: "Both (Row -> 1D)" },
  ]);

  const streamToggleBtn = createActionButton("Start Stream", "stream-toggle");
  const resetDomainBtn = createActionButton("Reset Domain", "reset-domain");
  const retryWebgl2Btn = createActionButton("Retry WebGL2", "retry-webgl2");

  controlsBar.append(
    presetControl.wrapper,
    engineControl.wrapper,
    precisionControl.wrapper,
    interpolationControl.wrapper,
    colormapControl.wrapper,
    sliceAxisControl.wrapper,
    streamToggleBtn,
    resetDomainBtn,
    retryWebgl2Btn,
  );
  root.appendChild(controlsBar);

  const stagesGrid = document.createElement("div");
  stagesGrid.style.cssText =
    "display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:0.75rem;align-items:stretch";

  const heatmapStage = document.createElement("div");
  heatmapStage.setAttribute("data-role", "spectral-heatmap-stage");
  heatmapStage.style.cssText =
    `position:relative;width:100%;height:${HEATMAP_STAGE_HEIGHT_PX}px;` +
    "border:1px solid var(--tk-color-border,#1c2530);border-radius:6px;overflow:hidden;" +
    "background:var(--tk-color-bg,#0b0f14)";

  const spectrumStage = document.createElement("div");
  spectrumStage.setAttribute("data-role", "spectral-heatmap-slice-stage");
  spectrumStage.style.cssText =
    `position:relative;width:100%;height:${SPECTRUM_STAGE_HEIGHT_PX}px;` +
    "border:1px solid var(--tk-color-border,#1c2530);border-radius:6px;overflow:hidden;" +
    "background:var(--tk-color-bg,#0b0f14)";

  stagesGrid.append(heatmapStage, spectrumStage);
  root.appendChild(stagesGrid);
  host.container.appendChild(root);

  const presetCache = new Map<SpectralHeatmapPresetId, PresetDataset>();
  function getPreset(id: SpectralHeatmapPresetId): PresetDataset {
    const cached = presetCache.get(id);
    if (cached !== undefined) {
      return cached;
    }
    let created: PresetDataset;
    if (id === "thermal-sweep") {
      created = buildThermalSweepPreset();
    } else if (id === "waterfall-live") {
      created = buildWaterfallLivePreset();
    } else {
      created = buildNonUniformLogPreset();
    }
    presetCache.set(id, created);
    return created;
  }

  let activePresetId: SpectralHeatmapPresetId = "thermal-sweep";
  let activePreset = getPreset(activePresetId);
  let activeColormap: ColorScalePresetId = "viridis";
  let activeSliceAxis: HeatmapSliceAxis = "row";
  let activeSliceRow = activePreset.defaultSliceRow;
  let activeSliceCol = activePreset.defaultSliceCol;
  let requestedPrecision: HeatmapTexturePrecision = "auto";
  let streamingActive = false;
  let streamRafId: number | null = null;
  let waterfallFrame = activePreset.payload.rows;
  let lastStreamTs = 0;
  let streamFpsEma = 0;

  const waterfallScratch = new Float32Array(256);
  const statsTarget = createMatrixStats();
  const slicePayload: SpectrumDataPayload = createSpectrumDataPayload({
    capacity: SLICE_CAPACITY,
    xOrigin: 1546.0,
    xUnit: "nm",
    yUnit: "dB",
  });

  const syncBus = options?.syncBus ?? createCrosshairSyncBus();

  const spectrumController: SpectrumEngineController = createSpectrumEngineController({
    container: spectrumStage,
    mode: "canvas2d",
    autoResize: options?.autoResize ?? true,
    initialWidth: SPECTRUM_STAGE_WIDTH_PX,
    initialHeight: SPECTRUM_STAGE_HEIGHT_PX,
    createCanvas2DRenderer:
      options?.createSpectrumCanvas2DRenderer ??
      ((opts: Canvas2DRendererOptions): FigureRenderer => new Canvas2DRenderer(opts)),
    createWebGL2Renderer:
      options?.createSpectrumWebGL2Renderer ??
      ((opts: WebGL2FigureRendererOptions): FigureRenderer => new WebGL2FigureRenderer(opts)),
  });

  function buildColorScale(preset: PresetDataset): HeatmapColorScaleConfig {
    return {
      preset: activeColormap,
      normMode: preset.normMode,
      domainMin: preset.domainMin,
      domainMax: preset.domainMax,
    };
  }

  let heatmapController: HeatmapController | null = null;

  function updateEngineTelemetry(): void {
    if (heatmapController === null) {
      return;
    }
    hud.activeEngine.textContent = heatmapController.activeKind;
    const prec = heatmapController.activeTexturePrecision;
    if (prec !== null) {
      hud.texturePrecision.textContent = prec;
    } else if (heatmapController.activeKind === "webgl2") {
      hud.texturePrecision.textContent = requestedPrecision === "u8" ? "rg8" : "r32f";
    } else {
      hud.texturePrecision.textContent = `canvas2d (${requestedPrecision})`;
    }
  }

  function updateStatsAndDims(): void {
    const p = activePreset.payload;
    hud.matrixDims.textContent = `${p.rows}×${p.cols} (${(p.rows * p.cols).toLocaleString("en-US")} cells)`;
    computeMatrixStats(p, statsTarget);
    if (statsTarget.finiteCount === 0) {
      hud.statsReadout.textContent = "all NaN";
    } else {
      hud.statsReadout.textContent =
        `min ${statsTarget.min.toFixed(2)} · max ${statsTarget.max.toFixed(2)} · ` +
        `μ ${statsTarget.mean.toFixed(2)} · NaN ${statsTarget.nanCount}`;
    }
  }

  function extractActiveSlice(): void {
    const p = activePreset.payload;
    const clampedRow = Math.max(0, Math.min(p.rows - 1, activeSliceRow));
    const clampedCol = Math.max(0, Math.min(p.cols - 1, activeSliceCol));
    activeSliceRow = clampedRow;
    activeSliceCol = clampedCol;

    let xMin = 0;
    let xMax = 1;
    let count = 0;

    if (activeSliceAxis === "col") {
      count = extractMatrixColToPayload(p, clampedCol, slicePayload);
      const y0 = getMatrixYAt(p, 0);
      const y1 = getMatrixYAt(p, p.rows - 1);
      xMin = Math.min(y0, y1);
      xMax = Math.max(y0, y1);
      const xPhys = getMatrixXAt(p, clampedCol);
      hud.sliceReadout.textContent = `col ${clampedCol} (x=${xPhys.toFixed(2)}) · ${count} pts`;
    } else {
      count = extractMatrixRowToPayload(p, clampedRow, slicePayload);
      const x0 = getMatrixXAt(p, 0);
      const x1 = getMatrixXAt(p, p.cols - 1);
      xMin = Math.min(x0, x1);
      xMax = Math.max(x0, x1);
      const yPhys = getMatrixYAt(p, clampedRow);
      hud.sliceReadout.textContent =
        `${activeSliceAxis} r=${clampedRow} (y=${yPhys.toFixed(2)}) · ${count} pts`;
    }

    let yMin = Number.POSITIVE_INFINITY;
    let yMax = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < count; i += 1) {
      const v = slicePayload.y[i]!;
      if (Number.isFinite(v)) {
        if (v < yMin) yMin = v;
        if (v > yMax) yMax = v;
      }
    }
    if (!Number.isFinite(yMin) || !Number.isFinite(yMax) || yMin === yMax) {
      yMin = activePreset.domainMin;
      yMax = activePreset.domainMax;
    } else {
      const pad = (yMax - yMin) * 0.08;
      yMin -= pad;
      yMax += pad;
    }

    spectrumController.setData(slicePayload);
    spectrumController.setDomain(xMin, xMax, yMin, yMax);
    spectrumController.render();
  }

  heatmapController = createHeatmapController({
    container: heatmapStage,
    payload: activePreset.payload,
    mode: "auto",
    texturePrecision: requestedPrecision,
    interpolation: "nearest",
    sliceAxis: activeSliceAxis,
    colorScale: buildColorScale(activePreset),
    xTitle: activePreset.xTitle,
    yTitle: activePreset.yTitle,
    autoResize: options?.autoResize ?? true,
    initialWidth: HEATMAP_STAGE_WIDTH_PX,
    initialHeight: HEATMAP_STAGE_HEIGHT_PX,
    syncBus,
    syncSourceId: "spectral-heatmap-2d",
    createCanvas2DHeatmapRenderer:
      options?.createCanvas2DHeatmapRenderer ??
      ((opts: Canvas2DHeatmapRendererOptions): HeatmapRenderer =>
        new Canvas2DHeatmapRenderer(opts)),
    createWebGL2HeatmapRenderer:
      options?.createWebGL2HeatmapRenderer ??
      ((opts: WebGL2HeatmapRendererOptions): HeatmapRenderer =>
        new WebGL2HeatmapRenderer(opts)),
    onCellHover(event: HeatmapCellEvent | null) {
      if (event === null) {
        hud.hoverReadout.textContent = "—";
      } else {
        const valText = Number.isNaN(event.value) ? "NaN" : event.value.toFixed(3);
        hud.hoverReadout.textContent =
          `(${event.row},${event.col}) x=${event.xPhys.toFixed(2)} y=${event.yPhys.toFixed(2)} z=${valText}`;
      }
    },
    onSliceSelect(event: HeatmapSliceEvent | null) {
      if (event === null) {
        return;
      }
      activeSliceRow = event.row;
      activeSliceCol = event.col;
      extractActiveSlice();
    },
    onEngineChange() {
      updateEngineTelemetry();
    },
    onWebGL2Fallback() {
      updateEngineTelemetry();
    },
  });

  const unsubscribeSyncBus = syncBus.subscribeCrosshair((state: Readonly<CrosshairSyncState>) => {
    if (state.active && Number.isFinite(state.x)) {
      hud.syncX.textContent = `${state.x.toFixed(3)} (${state.sourceId})`;
    } else {
      hud.syncX.textContent = "—";
    }
  });

  function stopStream(): void {
    streamingActive = false;
    if (streamRafId !== null) {
      window.cancelAnimationFrame(streamRafId);
      streamRafId = null;
    }
    streamToggleBtn.textContent = "Start Stream";
    hud.fps.textContent = "idle";
  }

  function stepStream(now: number): void {
    if (!streamingActive) {
      streamRafId = null;
      return;
    }
    if (lastStreamTs > 0 && now > lastStreamTs) {
      const instFps = 1000 / (now - lastStreamTs);
      streamFpsEma = streamFpsEma === 0 ? instFps : streamFpsEma * 0.8 + instFps * 0.2;
      hud.fps.textContent = `${streamFpsEma.toFixed(1)} fps`;
    }
    lastStreamTs = now;

    if (activePresetId === "waterfall-live" && heatmapController !== null) {
      const p = activePreset.payload;
      waterfallFrame += 1;
      fillWaterfallRow(waterfallScratch, p.cols, p.xStart, p.xStep, waterfallFrame);
      appendMatrixRow(p, waterfallScratch);
      heatmapController.setPayload(p);
      heatmapController.renderNow();
      updateStatsAndDims();
      extractActiveSlice();
    }

    streamRafId = window.requestAnimationFrame(stepStream);
  }

  function startStream(): void {
    if (streamingActive) {
      return;
    }
    if (activePresetId !== "waterfall-live") {
      activePresetId = "waterfall-live";
      presetControl.select.value = "waterfall-live";
      applyPreset("waterfall-live");
    }
    streamingActive = true;
    lastStreamTs = 0;
    streamFpsEma = 0;
    streamToggleBtn.textContent = "Pause Stream";
    hud.fps.textContent = "starting…";
    streamRafId = window.requestAnimationFrame(stepStream);
  }

  function applyPreset(id: SpectralHeatmapPresetId): void {
    if (heatmapController === null) {
      return;
    }
    if (id !== "waterfall-live" && streamingActive) {
      stopStream();
    }
    activePresetId = id;
    activePreset = getPreset(id);
    activeSliceRow = activePreset.defaultSliceRow;
    activeSliceCol = activePreset.defaultSliceCol;
    heatmapController.setPayload(activePreset.payload);
    heatmapController.setColorScale(buildColorScale(activePreset));
    heatmapController.resetDomain();
    heatmapController.renderNow();
    updateEngineTelemetry();
    updateStatsAndDims();
    extractActiveSlice();
  }

  const onPresetChange = (): void => {
    const next = presetControl.select.value;
    if (isPresetId(next)) {
      applyPreset(next);
    }
  };

  const onEngineChange = (): void => {
    const next = engineControl.select.value;
    if (isEngineMode(next)) {
      heatmapController.setMode(next);
      heatmapController.renderNow();
      updateEngineTelemetry();
    }
  };

  const onPrecisionChange = (): void => {
    const next = precisionControl.select.value;
    if (isTexturePrecision(next)) {
      requestedPrecision = next;
      heatmapController.setTexturePrecision(next);
      heatmapController.renderNow();
      updateEngineTelemetry();
    }
  };

  const onInterpolationChange = (): void => {
    const next = interpolationControl.select.value;
    if (isInterpolationMode(next)) {
      heatmapController.setInterpolation(next);
      heatmapController.renderNow();
    }
  };

  const onColormapChange = (): void => {
    const next = colormapControl.select.value;
    if (isColorScalePresetId(next)) {
      activeColormap = next;
      heatmapController.setColorScale(buildColorScale(activePreset));
      heatmapController.renderNow();
    }
  };

  const onSliceAxisChange = (): void => {
    const next = sliceAxisControl.select.value;
    if (isSliceAxis(next)) {
      activeSliceAxis = next;
      heatmapController.setSliceAxis(next);
      heatmapController.renderNow();
      extractActiveSlice();
    }
  };

  const onStreamToggle = (): void => {
    if (streamingActive) {
      stopStream();
    } else {
      startStream();
    }
  };

  const onResetDomain = (): void => {
    heatmapController.resetDomain();
    heatmapController.renderNow();
  };

  const onRetryWebgl2 = (): void => {
    heatmapController.retryWebGL2();
    heatmapController.renderNow();
    updateEngineTelemetry();
  };

  presetControl.select.addEventListener("change", onPresetChange);
  engineControl.select.addEventListener("change", onEngineChange);
  precisionControl.select.addEventListener("change", onPrecisionChange);
  interpolationControl.select.addEventListener("change", onInterpolationChange);
  colormapControl.select.addEventListener("change", onColormapChange);
  sliceAxisControl.select.addEventListener("change", onSliceAxisChange);
  streamToggleBtn.addEventListener("click", onStreamToggle);
  resetDomainBtn.addEventListener("click", onResetDomain);
  retryWebgl2Btn.addEventListener("click", onRetryWebgl2);

  // Initial render & telemetry population
  heatmapController.renderNow();
  updateEngineTelemetry();
  updateStatsAndDims();
  extractActiveSlice();

  let tornDown = false;
  return () => {
    if (tornDown) {
      return;
    }
    tornDown = true;

    stopStream();
    unsubscribeSyncBus();

    presetControl.select.removeEventListener("change", onPresetChange);
    engineControl.select.removeEventListener("change", onEngineChange);
    precisionControl.select.removeEventListener("change", onPrecisionChange);
    interpolationControl.select.removeEventListener("change", onInterpolationChange);
    colormapControl.select.removeEventListener("change", onColormapChange);
    sliceAxisControl.select.removeEventListener("change", onSliceAxisChange);
    streamToggleBtn.removeEventListener("click", onStreamToggle);
    resetDomainBtn.removeEventListener("click", onResetDomain);
    retryWebgl2Btn.removeEventListener("click", onRetryWebgl2);

    heatmapController.dispose();
    spectrumController.dispose();
    root.remove();
  };
}

export function mount(host: ViewHost): Promise<ViewTeardown> {
  return mountSpectralHeatmap(host);
}
