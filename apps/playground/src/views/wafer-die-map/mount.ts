import {
  COLOR_SCALE_NORM_CATEGORICAL,
  COLOR_SCALE_NORM_LINEAR,
  COLOR_SCALE_NORM_SYMMETRIC,
  COLOR_SCALE_PRESET_IDS,
  DEFAULT_EXCLUDED_RGBA,
  WAFER_DIE_STATUS_EDGE_EXCLUDED,
  WAFER_DIE_STATUS_FAIL,
  WAFER_DIE_STATUS_MISSING,
  WAFER_DIE_STATUS_REFERENCE,
  WAFER_DIE_STATUS_VALID,
  commitPayloadRevision,
  commitWaferMapRevision,
  computeWaferDelta,
  computeWaferRadialProfile,
  computeWaferYieldSummary,
  createColorScaleLut,
  createSpectrumDataPayload,
  createWaferDeltaStats,
  createWaferGeometry,
  createWaferRadialProfile,
  createWaferYieldSummary,
  fillCategoricalBinLut,
  generateWaferGridPayload,
  isColorScalePresetId,
  type CategoricalBinColor,
  type ColorScalePresetId,
  type SpectrumDataPayload,
  type WaferDeltaStats,
  type WaferDieStatus,
  type WaferGeometry,
  type WaferMapPayload,
  type WaferRadialProfile,
  type WaferYieldSummary,
} from "@nmdevs/trace-kit-core";
import {
  Canvas2DRenderer,
  type AxisLayout,
  type Canvas2DRendererOptions,
  type FigureRenderer,
  type FigureStyle,
} from "@nmdevs/trace-kit-renderers";
import {
  createSpectrumEngineController,
  type SpectrumEngineController,
  type SpectrumEngineControllerOptions,
} from "@nmdevs/trace-kit-renderers/controller";
import { ensureDefaultFont } from "@nmdevs/trace-kit-renderers/font";
import {
  Canvas2DWaferRenderer,
  WebGL2WaferRenderer,
  createWaferMapController,
  type Canvas2DWaferRendererOptions,
  type WaferColorScaleConfig,
  type WaferDieEvent,
  type WaferEngineMode,
  type WaferMapController,
  type WaferMapControllerOptions,
  type WaferRenderer,
  type WaferSelectionEvent,
  type WebGL2WaferRendererOptions,
} from "@nmdevs/trace-kit-renderers/wafer";
import {
  WebGL2FigureRenderer,
  type WebGL2FigureRendererOptions,
} from "@nmdevs/trace-kit-renderers/webgl2";
import type { ViewHost, ViewTeardown } from "../../shell/view.js";

const WAFER_STAGE_WIDTH_PX = 520;
const WAFER_STAGE_HEIGHT_PX = 460;
const SPECTRUM_STAGE_WIDTH_PX = 460;
const SPECTRUM_STAGE_HEIGHT_PX = 460;
const LABEL_GUTTER_CSS = 56;
const SPECTRUM_SAMPLES = 2048;
const RADIAL_RING_COUNT = 5;
const WAFER_VALUE_ORIGIN_NM = 1550.0;
const SPECTRUM_HALF_SPAN_NM = 2.0;

export type WaferPresetId =
  | "wafer-200mm-photonics"
  | "wafer-300mm-production"
  | "wafer-300mm-stress";

export type WaferViewDisplayMode = "continuous" | "categorical" | "delta";

interface WaferPresetSpec {
  readonly id: WaferPresetId;
  readonly label: string;
  readonly diameterMm: number;
  readonly dieWidthMm: number;
  readonly dieHeightMm: number;
  readonly scribeXMm: number;
  readonly scribeYMm: number;
  readonly edgeExclusionMm: number;
  readonly radialRolloffNm: number;
  readonly defectShiftNm: number;
}

interface CachedPresetBundle {
  readonly geometry: WaferGeometry;
  readonly source: WaferMapPayload;
  readonly reference: WaferMapPayload;
  readonly delta: WaferMapPayload;
  readonly deltaStats: WaferDeltaStats;
}

export interface WaferDieMapViewOptions {
  readonly createCanvas2DWaferRenderer?: WaferMapControllerOptions["createCanvas2DWaferRenderer"];
  readonly createWebGL2WaferRenderer?: WaferMapControllerOptions["createWebGL2WaferRenderer"];
  readonly createSpectrumCanvas2DRenderer?: SpectrumEngineControllerOptions["createCanvas2DRenderer"];
  readonly createSpectrumWebGL2Renderer?: SpectrumEngineControllerOptions["createWebGL2Renderer"];
  readonly autoResize?: boolean;
  readonly ensureFont?: () => Promise<void>;
}

const WAFER_PRESETS: Record<WaferPresetId, WaferPresetSpec> = {
  "wafer-200mm-photonics": {
    id: "wafer-200mm-photonics",
    label: "200 mm SiPh R&D (~1,200 dies · Canvas2D)",
    diameterMm: 200,
    dieWidthMm: 4.8,
    dieHeightMm: 4.8,
    scribeXMm: 0.2,
    scribeYMm: 0.2,
    edgeExclusionMm: 3,
    radialRolloffNm: -0.38,
    defectShiftNm: -0.68,
  },
  "wafer-300mm-production": {
    id: "wafer-300mm-production",
    label: "300 mm SiPh Production (~10k dies · WebGL2)",
    diameterMm: 300,
    dieWidthMm: 2.55,
    dieHeightMm: 2.55,
    scribeXMm: 0.1,
    scribeYMm: 0.1,
    edgeExclusionMm: 3,
    radialRolloffNm: -0.42,
    defectShiftNm: -0.74,
  },
  "wafer-300mm-stress": {
    id: "wafer-300mm-stress",
    label: "300 mm High-Density Stress (~50k dies · WebGL2)",
    diameterMm: 300,
    dieWidthMm: 1.13,
    dieHeightMm: 1.13,
    scribeXMm: 0.05,
    scribeYMm: 0.05,
    edgeExclusionMm: 3,
    radialRolloffNm: -0.45,
    defectShiftNm: -0.78,
  },
};

const CATEGORICAL_BIN_COLORS: readonly CategoricalBinColor[] = [
  { bin: 1, rgba: [34, 197, 94, 255] }, // Pass — Nominal (Emerald)
  { bin: 2, rgba: [250, 204, 21, 255] }, // Soft Bin — Edge Roll-Off (Amber)
  { bin: 3, rgba: [239, 68, 68, 255] }, // Hard Fail — Defect Cluster / OOS (Red)
  { bin: 4, rgba: [148, 163, 184, 255] }, // Missing / Unmeasured (Slate)
  { bin: 5, rgba: [56, 189, 248, 255] }, // Reference PCM Die (Sky)
];

function isWaferPresetId(value: string): value is WaferPresetId {
  return (
    value === "wafer-200mm-photonics" ||
    value === "wafer-300mm-production" ||
    value === "wafer-300mm-stress"
  );
}

function isWaferViewDisplayMode(value: string): value is WaferViewDisplayMode {
  return value === "continuous" || value === "categorical" || value === "delta";
}

function isWaferEngineMode(value: string): value is WaferEngineMode {
  return value === "auto" || value === "canvas2d" || value === "webgl2";
}

function formatDieStatus(status: WaferDieStatus): string {
  switch (status) {
    case WAFER_DIE_STATUS_VALID:
      return "PASS";
    case WAFER_DIE_STATUS_FAIL:
      return "FAIL";
    case WAFER_DIE_STATUS_EDGE_EXCLUDED:
      return "EXCLUDED";
    case WAFER_DIE_STATUS_MISSING:
      return "MISSING";
    case WAFER_DIE_STATUS_REFERENCE:
      return "PCM REF";
  }
}

function buildPresetBundle(spec: WaferPresetSpec): CachedPresetBundle {
  const geometry = createWaferGeometry({
    diameterMm: spec.diameterMm,
    dieWidthMm: spec.dieWidthMm,
    dieHeightMm: spec.dieHeightMm,
    scribeXMm: spec.scribeXMm,
    scribeYMm: spec.scribeYMm,
    edgeExclusionMm: spec.edgeExclusionMm,
    fiducialKind: "notch",
    orientation: "bottom",
  });

  const source = generateWaferGridPayload(geometry, {
    valueOrigin: WAFER_VALUE_ORIGIN_NM,
    metricName: "Resonance Shift",
    metricUnit: "nm",
    includeEdgeExcluded: true,
  });

  const reference = generateWaferGridPayload(geometry, {
    valueOrigin: WAFER_VALUE_ORIGIN_NM,
    metricName: "Reference Resonance",
    metricUnit: "nm",
    includeEdgeExcluded: true,
  });

  const delta = generateWaferGridPayload(geometry, {
    valueOrigin: 0,
    metricName: "Δ Resonance",
    metricUnit: "nm",
    includeEdgeExcluded: true,
  });

  const usableR = Math.max(1, geometry.usableRadiusMm);
  const invUsableR = 1 / usableR;
  const clusterCx = 0.34 * usableR;
  const clusterCy = 0.24 * usableR;
  const clusterRSq = (0.14 * usableR) * (0.14 * usableR);
  const missingCx = -0.32 * usableR;
  const missingCy = -0.22 * usableR;
  const missingRSq = (0.065 * usableR) * (0.065 * usableR);
  const pcmStride = spec.diameterMm === 200 ? 7 : spec.dieWidthMm > 2 ? 17 : 37;

  const count = source.dieCount;
  for (let i = 0; i < count; i += 1) {
    const st = source.status[i]!;
    if (st === WAFER_DIE_STATUS_EDGE_EXCLUDED) {
      source.values[i] = Number.NaN;
      source.bins[i] = 0;
      reference.values[i] = Number.NaN;
      reference.bins[i] = 0;
      delta.status[i] = WAFER_DIE_STATUS_EDGE_EXCLUDED;
      delta.bins[i] = 0;
      continue;
    }

    const x = source.xMm[i]!;
    const y = source.yMm[i]!;
    const row = source.rows[i]!;
    const col = source.cols[i]!;
    const rNormSq = (x * x + y * y) * invUsableR * invUsableR;

    const tilt = 0.09 * x * invUsableR - 0.06 * y * invUsableR;
    const ripple = 0.025 * Math.sin(row * 1.37 + col * 2.11);
    const refVal = -0.22 * rNormSq - 0.04 * x * invUsableR + 0.05 * y * invUsableR + 0.01 * ripple;
    reference.values[i] = refVal;
    reference.status[i] = WAFER_DIE_STATUS_VALID;
    reference.bins[i] = 1;

    // Sparse PCM reference dies
    const isPcm = (row === 0 && col === 0) || (row % pcmStride === 0 && col % pcmStride === 0);
    if (isPcm && rNormSq <= 0.72) {
      source.values[i] = 0.02 + 0.01 * ripple;
      source.status[i] = WAFER_DIE_STATUS_REFERENCE;
      source.bins[i] = 5;
      delta.status[i] = WAFER_DIE_STATUS_REFERENCE;
      delta.bins[i] = 5;
      continue;
    }

    // Small unmeasured NaN pocket
    const dmx = x - missingCx;
    const dmy = y - missingCy;
    if (dmx * dmx + dmy * dmy <= missingRSq) {
      source.values[i] = Number.NaN;
      source.status[i] = WAFER_DIE_STATUS_MISSING;
      source.bins[i] = 4;
      delta.status[i] = WAFER_DIE_STATUS_MISSING;
      delta.bins[i] = 4;
      continue;
    }

    let val = spec.radialRolloffNm * rNormSq + tilt + ripple;
    const dcx = x - clusterCx;
    const dcy = y - clusterCy;
    const inCluster = dcx * dcx + dcy * dcy <= clusterRSq;
    if (inCluster) {
      val += spec.defectShiftNm;
    }

    source.values[i] = val;
    if (inCluster || val < -0.52 || val > 0.45) {
      source.status[i] = WAFER_DIE_STATUS_FAIL;
      source.bins[i] = 3;
      delta.status[i] = WAFER_DIE_STATUS_FAIL;
      delta.bins[i] = 3;
    } else if (val < -0.26 || val > 0.24) {
      source.status[i] = WAFER_DIE_STATUS_VALID;
      source.bins[i] = 2;
      delta.status[i] = WAFER_DIE_STATUS_VALID;
      delta.bins[i] = 2;
    } else {
      source.status[i] = WAFER_DIE_STATUS_VALID;
      source.bins[i] = 1;
      delta.status[i] = WAFER_DIE_STATUS_VALID;
      delta.bins[i] = 1;
    }
  }

  commitWaferMapRevision(source, count);
  commitWaferMapRevision(reference, count);

  const deltaStats = createWaferDeltaStats();
  computeWaferDelta(source, reference, delta.values, deltaStats);
  commitWaferMapRevision(delta, count);

  return { geometry, source, reference, delta, deltaStats };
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

  const fontSize = token("--tk-figure-label-font-size", "12px");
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

interface TelemetryFields {
  readonly activeEngine: HTMLElement;
  readonly dieCount: HTMLElement;
  readonly yieldPercent: HTMLElement;
  readonly passFailCounts: HTMLElement;
  readonly metricMeanStd: HTMLElement;
  readonly radialEdgeRolloff: HTMLElement;
  readonly frameTimeMs: HTMLElement;
  readonly hoveredDie: HTMLElement;
  readonly selectedDies: HTMLElement;
  readonly linkedDieSpectrum: HTMLElement;
}

function createTelemetryHud(parent: HTMLElement): TelemetryFields {
  const hud = document.createElement("div");
  hud.setAttribute("data-role", "wafer-hud");
  hud.style.cssText =
    "display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:0.5rem;" +
    "padding:0.75rem;border:1px solid var(--tk-color-border,#1c2530);border-radius:6px;" +
    "background:var(--tk-color-surface,#10161d);font-family:ui-monospace,monospace;font-size:12px";

  function metric(label: string, field: string, initial: string): HTMLElement {
    const cell = document.createElement("div");
    cell.style.cssText = "display:flex;justify-content:space-between;gap:0.5rem";
    const nameEl = document.createElement("span");
    nameEl.style.color = "var(--tk-color-text-muted,#8a97a8)";
    nameEl.textContent = label;
    const valueEl = document.createElement("strong");
    valueEl.setAttribute("data-field", field);
    valueEl.style.color = "var(--tk-color-text,#e6edf5)";
    valueEl.textContent = initial;
    cell.append(nameEl, valueEl);
    hud.appendChild(cell);
    return valueEl;
  }

  const fields: TelemetryFields = {
    activeEngine: metric("Active Engine", "active-engine", "canvas2d"),
    dieCount: metric("Die Count", "die-count", "0"),
    yieldPercent: metric("Yield", "yield-percent", "—"),
    passFailCounts: metric("Pass / Fail", "pass-fail-counts", "—"),
    metricMeanStd: metric("Mean ± σ", "metric-mean-std", "—"),
    radialEdgeRolloff: metric("Radial Roll-Off", "radial-edge-rolloff", "—"),
    frameTimeMs: metric("Frame Time", "frame-time-ms", "0.00 ms"),
    hoveredDie: metric("Hovered Die", "hovered-die", "None"),
    selectedDies: metric("Selected Dies", "selected-dies", "0 selected"),
    linkedDieSpectrum: metric("Linked Spectrum", "linked-die-spectrum", "—"),
  };

  parent.appendChild(hud);
  return fields;
}

function makeSelect(
  label: string,
  action: string,
  options: readonly { readonly value: string; readonly label: string }[],
): { readonly wrapper: HTMLLabelElement; readonly select: HTMLSelectElement } {
  const wrapper = document.createElement("label");
  wrapper.style.cssText =
    "display:inline-flex;align-items:center;gap:0.4rem;font-size:12px;" +
    "color:var(--tk-color-text-muted,#8a97a8)";
  const text = document.createElement("span");
  text.textContent = label;
  const select = document.createElement("select");
  select.setAttribute("data-action", action);
  select.setAttribute("aria-label", label);
  select.style.cssText =
    "padding:0.3rem 0.5rem;border:1px solid var(--tk-color-border,#1c2530);border-radius:4px;" +
    "background:var(--tk-color-surface-raised,#161e27);color:var(--tk-color-text,#e6edf5);" +
    "font-size:12px";

  for (const item of options) {
    const opt = document.createElement("option");
    opt.value = item.value;
    opt.textContent = item.label;
    select.appendChild(opt);
  }

  wrapper.append(text, select);
  return { wrapper, select };
}

function makeButton(label: string, action: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.setAttribute("data-action", action);
  button.style.cssText =
    "padding:0.35rem 0.65rem;border:1px solid var(--tk-color-border,#1c2530);border-radius:4px;" +
    "background:var(--tk-color-surface-raised,#161e27);color:var(--tk-color-text,#e6edf5);" +
    "font-size:12px;cursor:pointer";
  return button;
}

function synthesizeDieRingResonatorSpectrum(
  payload: SpectrumDataPayload,
  lambda0Nm: number,
  status: WaferDieStatus,
): { readonly extinctionDb: number; readonly fwhmNm: number; readonly qEstimate: number } {
  let extinctionRatio = 0.985; // ~ -18.2 dB
  let fwhmNm = 0.036;
  if (status === WAFER_DIE_STATUS_FAIL) {
    extinctionRatio = 0.78; // ~ -6.6 dB degraded ring
    fwhmNm = 0.095;
  } else if (status === WAFER_DIE_STATUS_REFERENCE) {
    extinctionRatio = 0.994; // ~ -22.2 dB golden PCM
    fwhmNm = 0.028;
  } else if (status === WAFER_DIE_STATUS_MISSING || status === WAFER_DIE_STATUS_EDGE_EXCLUDED) {
    extinctionRatio = 0.15; // shallow / unmeasured
    fwhmNm = 0.2;
  }

  const halfWidth = fwhmNm * 0.5;
  const fsrNm = 1.6;
  const count = payload.capacity;
  const denom = count - 1;
  const xStart = lambda0Nm - SPECTRUM_HALF_SPAN_NM;
  const span = SPECTRUM_HALF_SPAN_NM * 2;
  const origin = payload.xOrigin;

  for (let i = 0; i < count; i += 1) {
    const wl = xStart + (i / denom) * span;
    payload.x[i] = wl - origin;
    const d0 = (wl - lambda0Nm) / halfWidth;
    const dLeft = (wl - (lambda0Nm - fsrNm)) / halfWidth;
    const dRight = (wl - (lambda0Nm + fsrNm)) / halfWidth;
    const lorentz =
      extinctionRatio / (1 + d0 * d0) +
      0.88 * extinctionRatio / (1 + dLeft * dLeft) +
      0.88 * extinctionRatio / (1 + dRight * dRight);
    const transmission = Math.max(1e-3, 1 - Math.min(0.999, lorentz));
    payload.y[i] = 10 * Math.log10(transmission);
  }

  commitPayloadRevision(payload, count);
  const extinctionDb = 10 * Math.log10(Math.max(1e-3, 1 - extinctionRatio));
  const qEstimate = lambda0Nm / fwhmNm;
  return { extinctionDb, fwhmNm, qEstimate };
}

function findNominalCenterDieIndex(payload: WaferMapPayload): number {
  let bestIdx = 0;
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < payload.dieCount; i += 1) {
    const st = payload.status[i]!;
    if (st === WAFER_DIE_STATUS_EDGE_EXCLUDED || st === WAFER_DIE_STATUS_MISSING) {
      continue;
    }
    const x = payload.xMm[i]!;
    const y = payload.yMm[i]!;
    const dSq = x * x + y * y;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export async function mountWaferDieMap(
  host: ViewHost,
  options?: WaferDieMapViewOptions,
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
  root.setAttribute("data-view", "wafer-die-map");
  root.style.cssText =
    "display:flex;flex-direction:column;gap:0.75rem;padding:0.75rem;" +
    "font-family:var(--tk-font-family,system-ui,sans-serif)";

  const hud = createTelemetryHud(root);

  const controlsBar = document.createElement("div");
  controlsBar.style.cssText = "display:flex;flex-wrap:wrap;gap:0.6rem;align-items:center";

  const presetControl = makeSelect("Wafer Preset", "select-wafer-preset", [
    { value: "wafer-200mm-photonics", label: WAFER_PRESETS["wafer-200mm-photonics"].label },
    { value: "wafer-300mm-production", label: WAFER_PRESETS["wafer-300mm-production"].label },
    { value: "wafer-300mm-stress", label: WAFER_PRESETS["wafer-300mm-stress"].label },
  ]);

  const displayModeControl = makeSelect("Display Mode", "select-display-mode", [
    { value: "continuous", label: "Continuous" },
    { value: "categorical", label: "Categorical Bins" },
    { value: "delta", label: "Wafer Delta (vs Ref)" },
  ]);

  const colorScaleControl = makeSelect(
    "Color Scale",
    "select-color-scale",
    COLOR_SCALE_PRESET_IDS.map((id) => ({ value: id, label: id })),
  );

  const engineModeControl = makeSelect("Engine", "select-engine-mode", [
    { value: "auto", label: "Auto (Hysteresis)" },
    { value: "canvas2d", label: "Canvas2D" },
    { value: "webgl2", label: "WebGL2" },
  ]);

  const resetViewportBtn = makeButton("Reset Viewport", "reset-viewport");
  const clearSelectionBtn = makeButton("Clear Selection", "clear-selection");
  const retryWebgl2Btn = makeButton("Retry WebGL2", "retry-webgl2");

  controlsBar.append(
    presetControl.wrapper,
    displayModeControl.wrapper,
    colorScaleControl.wrapper,
    engineModeControl.wrapper,
    resetViewportBtn,
    clearSelectionBtn,
    retryWebgl2Btn,
  );
  root.appendChild(controlsBar);

  const stagesGrid = document.createElement("div");
  stagesGrid.style.cssText =
    "display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:0.75rem;align-items:stretch";

  const waferStage = document.createElement("div");
  waferStage.setAttribute("data-role", "wafer-map-stage");
  waferStage.style.cssText =
    `position:relative;width:100%;height:${WAFER_STAGE_HEIGHT_PX}px;` +
    "border:1px solid var(--tk-color-border,#1c2530);border-radius:6px;overflow:hidden;" +
    "background:var(--tk-color-bg,#0b0f14)";

  const spectrumStage = document.createElement("div");
  spectrumStage.setAttribute("data-role", "wafer-linked-spectrum-stage");
  spectrumStage.style.cssText =
    `position:relative;width:100%;height:${SPECTRUM_STAGE_HEIGHT_PX}px;` +
    "border:1px solid var(--tk-color-border,#1c2530);border-radius:6px;overflow:hidden;" +
    "background:var(--tk-color-bg,#0b0f14)";

  stagesGrid.append(waferStage, spectrumStage);
  root.appendChild(stagesGrid);
  host.container.appendChild(root);

  const presetCache = new Map<WaferPresetId, CachedPresetBundle>();
  function getPresetBundle(id: WaferPresetId): CachedPresetBundle {
    const cached = presetCache.get(id);
    if (cached !== undefined) {
      return cached;
    }
    const created = buildPresetBundle(WAFER_PRESETS[id]);
    presetCache.set(id, created);
    return created;
  }

  const categoricalLut = createColorScaleLut();
  fillCategoricalBinLut(CATEGORICAL_BIN_COLORS, DEFAULT_EXCLUDED_RGBA, categoricalLut);

  const yieldSummary: WaferYieldSummary = createWaferYieldSummary();
  const radialProfile: WaferRadialProfile = createWaferRadialProfile(RADIAL_RING_COUNT);
  const spectrumPayload: SpectrumDataPayload = createSpectrumDataPayload({
    capacity: SPECTRUM_SAMPLES,
    xOrigin: WAFER_VALUE_ORIGIN_NM,
    xUnit: "nm",
    yUnit: "dB",
  });

  let disposed = false;
  let activePresetId: WaferPresetId = "wafer-200mm-photonics";
  let activeDisplayMode: WaferViewDisplayMode = "continuous";
  let activeColorScale: ColorScalePresetId = "viridis";
  let activeBundle: CachedPresetBundle = getPresetBundle(activePresetId);
  let lastFrameTimeMs = 0;

  function instrumentWaferRenderer(renderer: WaferRenderer): WaferRenderer {
    const originalRender = renderer.render.bind(renderer);
    renderer.render = (state) => {
      const t0 = performance.now();
      originalRender(state);
      lastFrameTimeMs = Math.max(0, performance.now() - t0);
      if (!disposed) {
        hud.frameTimeMs.textContent = `${lastFrameTimeMs.toFixed(2)} ms`;
      }
    };
    return renderer;
  }

  const baseCreateWaferCanvas2D =
    options?.createCanvas2DWaferRenderer ??
    ((c2dOptions: Canvas2DWaferRendererOptions): WaferRenderer =>
      new Canvas2DWaferRenderer(c2dOptions));
  const baseCreateWaferWebGL2 =
    options?.createWebGL2WaferRenderer ??
    ((glOptions: WebGL2WaferRendererOptions): WaferRenderer => new WebGL2WaferRenderer(glOptions));

  const createSpectrumCanvas2D =
    options?.createSpectrumCanvas2DRenderer ??
    ((c2dOptions: Canvas2DRendererOptions): FigureRenderer => new Canvas2DRenderer(c2dOptions));
  const createSpectrumWebGL2 =
    options?.createSpectrumWebGL2Renderer ??
    ((glOptions: WebGL2FigureRendererOptions): FigureRenderer =>
      new WebGL2FigureRenderer(glOptions));

  const { style: figureStyle, axes: figureAxes } = readFigureTokensFromCss();
  const autoResize = options?.autoResize ?? true;

  function buildColorScaleConfig(): WaferColorScaleConfig {
    if (activeDisplayMode === "categorical") {
      return {
        displayMode: "categorical",
        categoricalBins: CATEGORICAL_BIN_COLORS,
        categoricalFallbackRgba: DEFAULT_EXCLUDED_RGBA,
        lut: categoricalLut,
        normMode: COLOR_SCALE_NORM_CATEGORICAL,
      };
    }
    if (activeDisplayMode === "delta") {
      return {
        displayMode: "continuous",
        preset: activeColorScale,
        normMode: COLOR_SCALE_NORM_SYMMETRIC,
        center: 0,
      };
    }
    return {
      displayMode: "continuous",
      preset: activeColorScale,
      normMode: COLOR_SCALE_NORM_LINEAR,
    };
  }

  function updateLinkedSpectrumForDie(dieIndex: number, labelPrefix: string): void {
    if (disposed) return;
    const source = activeBundle.source;
    if (dieIndex < 0 || dieIndex >= source.dieCount) {
      return;
    }
    const row = source.rows[dieIndex]!;
    const col = source.cols[dieIndex]!;
    const status = source.status[dieIndex]! as WaferDieStatus;
    const rawOffset = source.values[dieIndex]!;
    const lambda0Nm = Number.isFinite(rawOffset)
      ? source.valueOrigin + rawOffset
      : source.valueOrigin;

    const metrics = synthesizeDieRingResonatorSpectrum(spectrumPayload, lambda0Nm, status);
    spectrumController.setData(spectrumPayload);
    spectrumController.setDomain(
      lambda0Nm - SPECTRUM_HALF_SPAN_NM,
      lambda0Nm + SPECTRUM_HALF_SPAN_NM,
      -26,
      2,
    );
    spectrumController.render();

    hud.linkedDieSpectrum.textContent =
      `${labelPrefix} (${row}, ${col}) · λ₀ = ${lambda0Nm.toFixed(4)} nm · ` +
      `ER = ${metrics.extinctionDb.toFixed(1)} dB · Q ≈ ${Math.round(metrics.qEstimate)}`;
  }

  function refreshAnalyticsHud(): void {
    if (disposed) return;
    const source = activeBundle.source;
    computeWaferYieldSummary(source, yieldSummary);
    computeWaferRadialProfile(source, radialProfile);

    hud.activeEngine.textContent = waferController.activeKind;
    hud.dieCount.textContent = String(source.dieCount);
    hud.yieldPercent.textContent = Number.isFinite(yieldSummary.yieldPercent)
      ? `${yieldSummary.yieldPercent.toFixed(1)}%`
      : "—";
    hud.passFailCounts.textContent =
      `Pass ${yieldSummary.pass} · Fail ${yieldSummary.fail} · ` +
      `Miss ${yieldSummary.missing} · Excl ${yieldSummary.edgeExcluded}`;

    if (activeDisplayMode === "delta") {
      const ds = activeBundle.deltaStats;
      hud.metricMeanStd.textContent = Number.isFinite(ds.meanDelta)
        ? `Δ ${ds.meanDelta.toFixed(4)} ± ${ds.stdDevDelta.toFixed(4)} nm`
        : "—";
    } else {
      hud.metricMeanStd.textContent = Number.isFinite(yieldSummary.mean)
        ? `${yieldSummary.mean.toFixed(4)} ± ${yieldSummary.stdDev.toFixed(4)} nm`
        : "—";
    }

    const innerMean = radialProfile.means[0] ?? Number.NaN;
    const outerMean = radialProfile.means[radialProfile.ringCount - 1] ?? Number.NaN;
    if (Number.isFinite(innerMean) && Number.isFinite(outerMean)) {
      const diff = outerMean - innerMean;
      hud.radialEdgeRolloff.textContent =
        `Inner ${innerMean.toFixed(3)} → Outer ${outerMean.toFixed(3)} nm (Δ ${diff.toFixed(3)})`;
    } else {
      hud.radialEdgeRolloff.textContent = "—";
    }

    hud.frameTimeMs.textContent = `${lastFrameTimeMs.toFixed(2)} ms`;
  }

  function handleDieHover(event: WaferDieEvent | null): void {
    if (disposed) return;
    if (event === null) {
      hud.hoveredDie.textContent = "None";
      return;
    }
    const valText = Number.isFinite(event.value) ? `${event.value.toFixed(4)} nm` : "NaN";
    hud.hoveredDie.textContent =
      `(${event.row}, ${event.col}) · (${event.xMm.toFixed(1)}, ${event.yMm.toFixed(1)}) mm · ` +
      `${valText} · bin ${event.bin} · ${formatDieStatus(event.status)}`;
  }

  function handleDieSelect(event: WaferSelectionEvent): void {
    if (disposed) return;
    const count = event.selectedIndices.length;
    if (count === 0 || event.primaryDie === null) {
      hud.selectedDies.textContent = "0 selected";
      return;
    }
    const die = event.primaryDie;
    const valText = Number.isFinite(die.value) ? `${die.value.toFixed(4)} nm` : "NaN";
    hud.selectedDies.textContent =
      `${count} selected · primary (${die.row}, ${die.col}) ${valText}`;
    updateLinkedSpectrumForDie(die.dieIndex, "Die");
  }

  const spectrumController: SpectrumEngineController = createSpectrumEngineController({
    container: spectrumStage,
    mode: "canvas2d",
    style: figureStyle,
    axes: figureAxes,
    autoResize,
    initialWidth: SPECTRUM_STAGE_WIDTH_PX,
    initialHeight: SPECTRUM_STAGE_HEIGHT_PX,
    createCanvas2DRenderer: createSpectrumCanvas2D,
    createWebGL2Renderer: createSpectrumWebGL2,
  });

  const waferController: WaferMapController = createWaferMapController({
    container: waferStage,
    payload: activeBundle.source,
    mode: "auto",
    colorScale: buildColorScaleConfig(),
    autoResize,
    initialWidth: WAFER_STAGE_WIDTH_PX,
    initialHeight: WAFER_STAGE_HEIGHT_PX,
    ariaLabel: "Silicon-photonics wafer die map",
    createCanvas2DWaferRenderer: (opts) => instrumentWaferRenderer(baseCreateWaferCanvas2D(opts)),
    createWebGL2WaferRenderer: (opts) => instrumentWaferRenderer(baseCreateWaferWebGL2(opts)),
    onDieHover: handleDieHover,
    onDieSelect: handleDieSelect,
    onEngineChange(event) {
      if (!disposed) {
        hud.activeEngine.textContent = event.activeKind;
      }
    },
    onWebGL2Fallback() {
      if (!disposed) {
        hud.activeEngine.textContent = waferController.activeKind;
      }
    },
  });

  function applyActivePayloadAndScale(): void {
    if (disposed) return;
    const displayPayload =
      activeDisplayMode === "delta" ? activeBundle.delta : activeBundle.source;
    waferController.setPayload(displayPayload);
    waferController.setColorScale(buildColorScaleConfig());
    waferController.renderNow();
    refreshAnalyticsHud();
  }

  // Initial synchronous render & center-die linked spectrum preview
  waferController.renderNow();
  refreshAnalyticsHud();
  updateLinkedSpectrumForDie(findNominalCenterDieIndex(activeBundle.source), "Center Die");

  // Event listeners
  function onPresetChange(): void {
    if (disposed) return;
    const next = presetControl.select.value;
    if (!isWaferPresetId(next)) return;
    activePresetId = next;
    activeBundle = getPresetBundle(next);
    waferController.clearSelection();
    applyActivePayloadAndScale();
    updateLinkedSpectrumForDie(findNominalCenterDieIndex(activeBundle.source), "Center Die");
  }

  function onDisplayModeChange(): void {
    if (disposed) return;
    const next = displayModeControl.select.value;
    if (!isWaferViewDisplayMode(next)) return;
    activeDisplayMode = next;
    if (next === "delta" && activeColorScale !== "rdbu" && activeColorScale !== "coolwarm") {
      activeColorScale = "rdbu";
      colorScaleControl.select.value = activeColorScale;
    }
    applyActivePayloadAndScale();
  }

  function onColorScaleChange(): void {
    if (disposed) return;
    const next = colorScaleControl.select.value;
    if (!isColorScalePresetId(next)) return;
    activeColorScale = next;
    waferController.setColorScale(buildColorScaleConfig());
    waferController.renderNow();
    refreshAnalyticsHud();
  }

  function onEngineModeChange(): void {
    if (disposed) return;
    const next = engineModeControl.select.value;
    if (!isWaferEngineMode(next)) return;
    waferController.setMode(next);
    waferController.renderNow();
    refreshAnalyticsHud();
  }

  function onResetViewport(): void {
    if (disposed) return;
    waferController.resetViewport();
    waferController.renderNow();
    refreshAnalyticsHud();
  }

  function onClearSelection(): void {
    if (disposed) return;
    waferController.clearSelection();
    hud.selectedDies.textContent = "0 selected";
  }

  function onRetryWebgl2(): void {
    if (disposed) return;
    waferController.retryWebGL2();
    waferController.renderNow();
    refreshAnalyticsHud();
  }

  presetControl.select.addEventListener("change", onPresetChange);
  displayModeControl.select.addEventListener("change", onDisplayModeChange);
  colorScaleControl.select.addEventListener("change", onColorScaleChange);
  engineModeControl.select.addEventListener("change", onEngineModeChange);
  resetViewportBtn.addEventListener("click", onResetViewport);
  clearSelectionBtn.addEventListener("click", onClearSelection);
  retryWebgl2Btn.addEventListener("click", onRetryWebgl2);

  return () => {
    if (disposed) return;
    disposed = true;

    presetControl.select.removeEventListener("change", onPresetChange);
    displayModeControl.select.removeEventListener("change", onDisplayModeChange);
    colorScaleControl.select.removeEventListener("change", onColorScaleChange);
    engineModeControl.select.removeEventListener("change", onEngineModeChange);
    resetViewportBtn.removeEventListener("click", onResetViewport);
    clearSelectionBtn.removeEventListener("click", onClearSelection);
    retryWebgl2Btn.removeEventListener("click", onRetryWebgl2);

    waferController.dispose();
    spectrumController.dispose();
    root.remove();
  };
}

export async function mount(host: ViewHost): Promise<ViewTeardown> {
  return mountWaferDieMap(host);
}
