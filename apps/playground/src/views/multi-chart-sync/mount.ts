import {
  AXIS_SIDE_LEFT,
  Y_SCALE_KIND_LINEAR,
  Y_SCALE_KIND_LOG,
  commitPayloadRevision,
  createCrosshairSyncBus,
  createSampleReadout,
  createSampleSpan,
  createSpectrumDataPayload,
  createTraceCollection,
  createTraceSampleReadout,
  exportCsv,
  resolveNearestSample,
  resolveSampleWindow,
  resolveTraceCollectionReadout,
  type BroadcastSyncBridge,
  type CrosshairSyncBus,
  type SpectrumDataPayload,
  type TraceCollection,
  type YAxisRegistration,
} from "@nmdevs/trace-kit-core";
import {
  Canvas2DRenderer,
  type AxisLayout,
  type Canvas2DRendererOptions,
  type FigureRenderer,
  type FigureStyle,
} from "@nmdevs/trace-kit-renderers";
import {
  createBrowserBroadcastBridge,
  createCrosshairController,
  createRangeSelectionController,
  createSpectrumEngineController,
  createViewportInteractionController,
  type BrushMode,
  type BrushStateChangeEvent,
  type CrosshairController,
  type CrosshairReadoutEvent,
  type CrosshairSyncMode,
  type EngineKind,
  type InteractionDragMode,
  type RangeSelectionController,
  type RangeSelectionEvent,
  type SpectrumEngineController,
  type SpectrumEngineControllerOptions,
  type ViewportDomain,
  type ViewportInteractionController,
} from "@nmdevs/trace-kit-renderers/controller";
import { ensureDefaultFont } from "@nmdevs/trace-kit-renderers/font";
import {
  WebGL2FigureRenderer,
  type WebGL2FigureRendererOptions,
} from "@nmdevs/trace-kit-renderers/webgl2";
import { withBindingScope } from "../../shell/binding-scope.js";
import type { ViewHost, ViewTeardown } from "../../shell/view.js";

const X_ORIGIN_NM = 1550;
const FULL_OFFSET_MIN = 0;
const FULL_OFFSET_MAX = 40;
const CHART_1_SAMPLES = 25_000;
const CHART_2_SAMPLES = 80_000;
const CHART_3_PHASE_SAMPLES = 12_000;
const CHART_3_DISP_SAMPLES = 8_000;
const CHART_4_SAMPLES = 10_000;
const GAP_START_OFFSET = 18; // 1568 nm
const GAP_END_OFFSET = 20; // 1570 nm
const CHART_4_DOMAIN_MIN = X_ORIGIN_NM + 5; // 1555 nm
const CHART_4_DOMAIN_MAX = X_ORIGIN_NM + 15; // 1565 nm
const BENCH_ITERATIONS = 1_000;
const STAGE_HEIGHT_PX = 240;
const LABEL_GUTTER_CSS = 56;
const BROADCAST_CHANNEL_NAME = "trace-kit-playground-sync";

export interface MultiChartSyncViewOptions {
  /** Injectable shared sync bus for deterministic testing. */
  readonly bus?: CrosshairSyncBus;
  /** Injectable Canvas2D renderer factory for deterministic happy-dom view tests. */
  readonly createCanvas2DRenderer?: SpectrumEngineControllerOptions["createCanvas2DRenderer"];
  /** Injectable WebGL2 renderer factory for deterministic happy-dom view tests. */
  readonly createWebGL2Renderer?: SpectrumEngineControllerOptions["createWebGL2Renderer"];
  /** Disable ResizeObserver in headless DOM tests when false. Default: true. */
  readonly autoResize?: boolean;
  /** Injectable font loader hook for tests. Default: `ensureDefaultFont`. */
  readonly ensureFont?: () => Promise<void>;
}

function nextUint32(state: number): number {
  let t = (state + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

function populateTransmissionDbm(payload: SpectrumDataPayload): void {
  const count = payload.capacity;
  const denom = count - 1;
  let prng = 0x1357_9bdf;
  for (let i = 0; i < count; i += 1) {
    const offset = FULL_OFFSET_MIN + (i / denom) * (FULL_OFFSET_MAX - FULL_OFFSET_MIN);
    payload.x[i] = offset;
    prng = nextUint32(prng);
    const noise = (prng / 4_294_967_296 - 0.5) * 1.8;
    const local = offset % 4.0;
    const d1 = local - 1.2;
    const d2 = local - 2.9;
    const dip1 = 44 / (1 + (d1 / 0.14) * (d1 / 0.14));
    const dip2 = 26 / (1 + (d2 / 0.22) * (d2 / 0.22));
    payload.y[i] = -12 - dip1 - dip2 + 1.5 * Math.sin(offset * 0.7) + noise;
  }
  commitPayloadRevision(payload, count);
}

function populateLogPowerMw(payload: SpectrumDataPayload): void {
  const count = payload.capacity;
  const denom = count - 1;
  let prng = 0x2468_ace1;
  for (let i = 0; i < count; i += 1) {
    const offset = FULL_OFFSET_MIN + (i / denom) * (FULL_OFFSET_MAX - FULL_OFFSET_MIN);
    payload.x[i] = offset;
    prng = nextUint32(prng);
    const noise = (prng / 4_294_967_296 - 0.5) * 0.12;
    const local = offset % 4.0;
    const d1 = local - 1.2;
    const peak = 4.2 / (1 + (d1 / 0.18) * (d1 / 0.18));
    const exp = Math.max(-3.8, Math.min(1.8, -3.2 + peak + 0.35 * Math.cos(offset * 0.5) + noise));
    payload.y[i] = 10 ** exp;
  }
  commitPayloadRevision(payload, count);
}

function populatePhaseAndDispersion(
  phasePayload: SpectrumDataPayload,
  dispPayload: SpectrumDataPayload,
): void {
  const phaseCount = phasePayload.capacity;
  const phaseDenom = phaseCount - 1;
  for (let i = 0; i < phaseCount; i += 1) {
    const offset = FULL_OFFSET_MIN + (i / phaseDenom) * (FULL_OFFSET_MAX - FULL_OFFSET_MIN);
    phasePayload.x[i] = offset;
    if (offset >= GAP_START_OFFSET && offset <= GAP_END_OFFSET) {
      phasePayload.y[i] = Number.NaN;
    } else {
      phasePayload.y[i] = 2.6 * Math.sin(offset * 0.55) + 0.5 * Math.cos(offset * 1.9);
    }
  }
  commitPayloadRevision(phasePayload, phaseCount);

  const dispCount = dispPayload.capacity;
  const dispDenom = dispCount - 1;
  for (let i = 0; i < dispCount; i += 1) {
    const offset = FULL_OFFSET_MIN + (i / dispDenom) * (FULL_OFFSET_MAX - FULL_OFFSET_MIN);
    dispPayload.x[i] = offset;
    if (offset >= GAP_START_OFFSET && offset <= GAP_END_OFFSET) {
      dispPayload.y[i] = Number.NaN;
    } else {
      dispPayload.y[i] = 16 * Math.cos(offset * 0.32) - 4 * Math.sin(offset * 1.1);
    }
  }
  commitPayloadRevision(dispPayload, dispCount);
}

function populateGroupDelayPs(payload: SpectrumDataPayload): void {
  const count = payload.capacity;
  const denom = count - 1;
  for (let i = 0; i < count; i += 1) {
    const offset = FULL_OFFSET_MIN + (i / denom) * (FULL_OFFSET_MAX - FULL_OFFSET_MIN);
    payload.x[i] = offset;
    const d = offset - 10.0;
    const resonance = 24 / (1 + (d / 0.85) * (d / 0.85));
    payload.y[i] = 8 + resonance + 2.2 * Math.sin(offset * 1.3);
  }
  commitPayloadRevision(payload, count);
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

interface SyncHudFields {
  readonly sourceId: HTMLElement;
  readonly activeX: HTMLElement;
  readonly chart1Y: HTMLElement;
  readonly chart2Y: HTMLElement;
  readonly chart3Y: HTMLElement;
  readonly chart4Y: HTMLElement;
  readonly rangeWindow: HTMLElement;
  readonly brushState: HTMLElement;
  readonly rangeSamples: HTMLElement;
  readonly csvExportStatus: HTMLElement;
  readonly hoverRepaints: HTMLElement;
  readonly crossTabStatus: HTMLElement;
  readonly benchLatency: HTMLElement;
  readonly benchDeliveries: HTMLElement;
}

function createSyncHud(parent: HTMLElement): SyncHudFields {
  const hud = document.createElement("div");
  hud.setAttribute("data-role", "sync-hud");
  hud.style.cssText =
    "display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:0.5rem;" +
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

  const fields: SyncHudFields = {
    sourceId: metric("Source", "source-id", "—"),
    activeX: metric("Wavelength (nm)", "active-x", "—"),
    chart1Y: metric("Ch1 Transmission", "chart-1-y", "—"),
    chart2Y: metric("Ch2 Power (log10)", "chart-2-y", "—"),
    chart3Y: metric("Ch3 Phase / Disp", "chart-3-y", "—"),
    chart4Y: metric("Ch4 Group Delay", "chart-4-y", "—"),
    rangeWindow: metric("Range Window", "range-window", "—"),
    brushState: metric("Brush State", "brush-state", "idle"),
    rangeSamples: metric("Range Samples", "range-samples", "—"),
    csvExportStatus: metric("CSV Export", "csv-export-status", "—"),
    hoverRepaints: metric("Hover Repaints", "hover-repaints", "0"),
    crossTabStatus: metric("Cross-Tab Sync", "cross-tab-status", "off"),
    benchLatency: metric("Bench Latency", "bench-latency", "—"),
    benchDeliveries: metric("Bench Deliveries", "bench-deliveries", "0"),
  };

  parent.appendChild(hud);
  return fields;
}

function makeCheckbox(
  label: string,
  action: string,
  checked: boolean,
): { readonly wrapper: HTMLLabelElement; readonly input: HTMLInputElement } {
  const wrapper = document.createElement("label");
  wrapper.style.cssText =
    "display:inline-flex;align-items:center;gap:0.35rem;font-size:12px;" +
    "color:var(--tk-color-text,#e6edf5);cursor:pointer";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = checked;
  input.setAttribute("data-action", action);
  const text = document.createElement("span");
  text.textContent = label;
  wrapper.append(input, text);
  return { wrapper, input };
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

function makeChartCard(
  title: string,
  chartId: string,
): { readonly card: HTMLDivElement; readonly stage: HTMLDivElement; readonly badge: HTMLSpanElement } {
  const card = document.createElement("div");
  card.setAttribute("data-chart-id", chartId);
  card.style.cssText =
    "display:flex;flex-direction:column;gap:0.35rem;padding:0.5rem;" +
    "border:1px solid var(--tk-color-border,#1c2530);border-radius:6px;" +
    "background:var(--tk-color-surface,#10161d)";

  const header = document.createElement("div");
  header.style.cssText =
    "display:flex;justify-content:space-between;align-items:center;font-size:12px;" +
    "color:var(--tk-color-text,#e6edf5);font-weight:600";
  const titleEl = document.createElement("span");
  titleEl.textContent = title;
  const badge = document.createElement("span");
  badge.setAttribute("data-role", "chart-engine-badge");
  badge.style.cssText =
    "font-family:ui-monospace,monospace;font-size:11px;color:var(--tk-color-text-muted,#8a97a8)";
  header.append(titleEl, badge);

  const stage = document.createElement("div");
  stage.setAttribute("data-role", "sync-chart-stage");
  stage.setAttribute("data-chart-id", chartId);
  stage.style.cssText =
    `position:relative;width:100%;height:${STAGE_HEIGHT_PX}px;` +
    "border:1px solid var(--tk-color-border,#1c2530);border-radius:4px;overflow:hidden";

  card.append(header, stage);
  return { card, stage, badge };
}

function isSyncMode(value: string): value is CrosshairSyncMode {
  return value === "x" || value === "xy";
}

function isDragMode(value: string): value is InteractionDragMode {
  return value === "pan" || value === "box-zoom" || value === "brush";
}

function isBrushMode(value: string): value is BrushMode {
  return value === "x" || value === "xy";
}

function formatReadoutValue(
  event: CrosshairReadoutEvent,
  unit: string,
  exponential: boolean,
): string {
  if (!event.active || event.entryCount === 0) {
    return "—";
  }
  const primary = event.entries[0];
  if (primary === undefined || !primary.found) {
    return "—";
  }
  if (!primary.inBounds) {
    return "Out of Window";
  }
  if (primary.isGap || !Number.isFinite(primary.y)) {
    return "GAP / NaN";
  }
  const formatted = exponential ? primary.y.toExponential(3) : primary.y.toFixed(2);
  return `${formatted} ${unit}`;
}

function formatMultiTraceReadout(event: CrosshairReadoutEvent): string {
  if (!event.active || event.entryCount === 0) {
    return "—";
  }
  const e0 = event.entries[0];
  const e1 = event.entries[1];
  const part0 =
    e0 === undefined || !e0.found
      ? "—"
      : e0.isGap || !Number.isFinite(e0.y)
        ? "GAP / NaN"
        : `${e0.y.toFixed(2)} rad`;
  const part1 =
    e1 === undefined || !e1.found
      ? "—"
      : e1.isGap || !Number.isFinite(e1.y)
        ? "GAP / NaN"
        : `${e1.y.toFixed(1)} ps/nm`;
  return `${part0} | ${part1}`;
}

export async function mountMultiChartSync(
  host: ViewHost,
  options?: MultiChartSyncViewOptions,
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
  root.setAttribute("data-view", "multi-chart-sync");
  root.style.cssText =
    "display:flex;flex-direction:column;gap:0.75rem;padding:0.75rem;" +
    "font-family:var(--tk-font-family,system-ui,sans-serif)";

  const hud = createSyncHud(root);

  const controlsBar = document.createElement("div");
  controlsBar.style.cssText = "display:flex;flex-wrap:wrap;gap:0.65rem;align-items:center";

  const syncModeSelect = document.createElement("select");
  syncModeSelect.setAttribute("data-action", "sync-mode-select");
  syncModeSelect.setAttribute("aria-label", "Crosshair sync mode");
  syncModeSelect.style.cssText =
    "padding:0.3rem 0.5rem;border:1px solid var(--tk-color-border,#1c2530);border-radius:4px;" +
    "background:var(--tk-color-surface-raised,#161e27);color:var(--tk-color-text,#e6edf5);" +
    "font-size:12px";
  for (const [value, label] of [
    ["x", "Sync Mode: X"],
    ["xy", "Sync Mode: XY"],
  ] as const) {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = label;
    syncModeSelect.appendChild(opt);
  }

  const dragModeSelect = document.createElement("select");
  dragModeSelect.setAttribute("data-action", "drag-mode-select");
  dragModeSelect.setAttribute("aria-label", "Interaction drag mode");
  dragModeSelect.style.cssText =
    "padding:0.3rem 0.5rem;border:1px solid var(--tk-color-border,#1c2530);border-radius:4px;" +
    "background:var(--tk-color-surface-raised,#161e27);color:var(--tk-color-text,#e6edf5);" +
    "font-size:12px";
  for (const [value, label] of [
    ["pan", "Drag: Pan"],
    ["box-zoom", "Drag: Box-Zoom"],
    ["brush", "Drag: Brush"],
  ] as const) {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = label;
    dragModeSelect.appendChild(opt);
  }

  const brushModeSelect = document.createElement("select");
  brushModeSelect.setAttribute("data-action", "brush-mode-select");
  brushModeSelect.setAttribute("aria-label", "Brush geometry mode");
  brushModeSelect.style.cssText =
    "padding:0.3rem 0.5rem;border:1px solid var(--tk-color-border,#1c2530);border-radius:4px;" +
    "background:var(--tk-color-surface-raised,#161e27);color:var(--tk-color-text,#e6edf5);" +
    "font-size:12px";
  for (const [value, label] of [
    ["x", "Brush: X Range"],
    ["xy", "Brush: XY Box"],
  ] as const) {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = label;
    brushModeSelect.appendChild(opt);
  }

  const clearSelectionBtn = makeButton("Clear Selection", "clear-selection");
  const exportRangeCsvBtn = makeButton("Export Range CSV", "export-range-csv");
  const snapControl = makeCheckbox("Snap to Sample", "snap-to-sample-toggle", true);
  const horizControl = makeCheckbox("Show Horizontal", "show-horizontal-toggle", true);
  const hideGestureControl = makeCheckbox("Hide During Gesture", "hide-during-gesture-toggle", true);
  const crossTabControl = makeCheckbox("Cross-Tab Broadcast", "cross-tab-toggle", false);
  const swapEngineBtn = makeButton("Swap Ch2 Engine (Canvas2D ↔ WebGL2)", "swap-engine");
  const benchmarkBtn = makeButton(`Run ${BENCH_ITERATIONS}-Iter Sync Benchmark`, "run-benchmark");

  controlsBar.append(
    syncModeSelect,
    dragModeSelect,
    brushModeSelect,
    clearSelectionBtn,
    exportRangeCsvBtn,
    snapControl.wrapper,
    horizControl.wrapper,
    hideGestureControl.wrapper,
    crossTabControl.wrapper,
    swapEngineBtn,
    benchmarkBtn,
  );
  root.appendChild(controlsBar);

  const grid = document.createElement("div");
  grid.setAttribute("data-role", "sync-chart-grid");
  grid.style.cssText =
    "display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:0.75rem";

  const card1 = makeChartCard("1. Optical Transmission (dBm · Canvas2D · Linear)", "chart-1");
  const card2 = makeChartCard("2. Optical Power (mW · WebGL2 80k · Log10 Y)", "chart-2");
  const card3 = makeChartCard("3. Phase & Dispersion (TraceCollection · NaN Gap 1568–1570 nm)", "chart-3");
  const card4 = makeChartCard("4. Group Delay (ps · Zoomed Window 1555–1565 nm)", "chart-4");
  grid.append(card1.card, card2.card, card3.card, card4.card);
  root.appendChild(grid);

  host.container.appendChild(root);

  // Authoritative payloads & multi-trace collection
  const payload1 = createSpectrumDataPayload({
    capacity: CHART_1_SAMPLES,
    xOrigin: X_ORIGIN_NM,
    xUnit: "nm",
    yUnit: "dBm",
  });
  populateTransmissionDbm(payload1);

  const payload2 = createSpectrumDataPayload({
    capacity: CHART_2_SAMPLES,
    xOrigin: X_ORIGIN_NM,
    xUnit: "nm",
    yUnit: "mW",
  });
  populateLogPowerMw(payload2);

  const payload3Phase = createSpectrumDataPayload({
    capacity: CHART_3_PHASE_SAMPLES,
    xOrigin: X_ORIGIN_NM,
    xUnit: "nm",
    yUnit: "rad",
  });
  const payload3Disp = createSpectrumDataPayload({
    capacity: CHART_3_DISP_SAMPLES,
    xOrigin: X_ORIGIN_NM,
    xUnit: "nm",
    yUnit: "ps/nm",
  });
  populatePhaseAndDispersion(payload3Phase, payload3Disp);

  const chart2Axes: readonly YAxisRegistration[] = [
    {
      id: "power-mw",
      scaleKind: Y_SCALE_KIND_LOG,
      domainMin: 1e-4,
      domainMax: 1e2,
      side: AXIS_SIDE_LEFT,
    },
  ];

  const chart3Axes: readonly YAxisRegistration[] = [
    {
      id: "phase",
      scaleKind: Y_SCALE_KIND_LINEAR,
      domainMin: -3.5,
      domainMax: 3.5,
      side: AXIS_SIDE_LEFT,
    },
    {
      id: "dispersion",
      scaleKind: Y_SCALE_KIND_LINEAR,
      domainMin: -25,
      domainMax: 25,
      side: AXIS_SIDE_LEFT,
    },
  ];

  const traces3: TraceCollection = createTraceCollection(
    [
      {
        id: "phase",
        payload: payload3Phase,
        yAxisId: "phase",
        style: { color: "#3fb6ff" },
      },
      {
        id: "dispersion",
        payload: payload3Disp,
        yAxisId: "dispersion",
        style: { color: "#f59e0b" },
      },
    ],
    chart3Axes,
    X_ORIGIN_NM + FULL_OFFSET_MIN,
    X_ORIGIN_NM + FULL_OFFSET_MAX,
  );

  const payload4 = createSpectrumDataPayload({
    capacity: CHART_4_SAMPLES,
    xOrigin: X_ORIGIN_NM,
    xUnit: "nm",
    yUnit: "ps",
  });
  populateGroupDelayPs(payload4);

  // Track canvas repaints outside explicit setup/control/gesture renders
  let expectedRenderDepth = 0;
  let hoverRepaints = 0;

  function withExpectedRender<T>(fn: () => T): T {
    expectedRenderDepth += 1;
    try {
      return fn();
    } finally {
      expectedRenderDepth -= 1;
    }
  }

  function instrumentRenderer(renderer: FigureRenderer): FigureRenderer {
    const originalRender = renderer.render.bind(renderer);
    renderer.render = () => {
      if (expectedRenderDepth === 0) {
        hoverRepaints += 1;
        hud.hoverRepaints.textContent = String(hoverRepaints);
      }
      originalRender();
    };
    return renderer;
  }

  const baseCreateCanvas2D =
    options?.createCanvas2DRenderer ??
    ((c2dOptions: Canvas2DRendererOptions): FigureRenderer => new Canvas2DRenderer(c2dOptions));
  const baseCreateWebGL2 =
    options?.createWebGL2Renderer ??
    ((glOptions: WebGL2FigureRendererOptions): FigureRenderer =>
      new WebGL2FigureRenderer(glOptions));

  const createCanvas2D: NonNullable<SpectrumEngineControllerOptions["createCanvas2DRenderer"]> = (
    c2dOptions,
  ) => instrumentRenderer(baseCreateCanvas2D(c2dOptions));
  const createWebGL2: NonNullable<SpectrumEngineControllerOptions["createWebGL2Renderer"]> = (
    glOptions,
  ) => instrumentRenderer(baseCreateWebGL2(glOptions));

  const { style, axes } = readFigureTokensFromCss();
  const autoResize = options?.autoResize ?? true;
  const bus: CrosshairSyncBus =
    options?.bus ?? createCrosshairSyncBus({ groupId: "playground-multi-chart-sync" });

  let disposed = false;
  let broadcastBridge: BroadcastSyncBridge | null = null;
  let chart2Mode: EngineKind = "webgl2";

  const controllers: SpectrumEngineController[] = [];
  const interactions: ViewportInteractionController[] = [];
  const crosshairs: CrosshairController[] = [];
  const rangeSelections: RangeSelectionController[] = [];
  const sampleSpan = createSampleSpan();

  function updateRangeHud(event: RangeSelectionEvent): void {
    if (!event.active) {
      hud.rangeWindow.textContent = "—";
      hud.rangeSamples.textContent = "—";
      return;
    }
    const xSummary = `${event.xMin.toFixed(4)} – ${event.xMax.toFixed(4)} nm (${event.phase})`;
    hud.rangeWindow.textContent = event.hasY
      ? `${xSummary} | Y: ${event.yMin.toFixed(2)} – ${event.yMax.toFixed(2)}`
      : xSummary;

    resolveSampleWindow(payload1, event.xMin, event.xMax, sampleSpan);
    const ch1Count = sampleSpan.end - sampleSpan.start;
    resolveSampleWindow(payload2, event.xMin, event.xMax, sampleSpan);
    const ch2Count = sampleSpan.end - sampleSpan.start;
    resolveSampleWindow(payload4, event.xMin, event.xMax, sampleSpan);
    const ch4Count = sampleSpan.end - sampleSpan.start;
    hud.rangeSamples.textContent = `Ch1: ${String(ch1Count)} | Ch2: ${String(ch2Count)} | Ch4: ${String(ch4Count)}`;
  }

  function handleBrushStateChange(event: BrushStateChangeEvent): void {
    if (event.state === "cancelled" && event.cancelReason !== null) {
      hud.brushState.textContent = `cancelled (${event.cancelReason})`;
      return;
    }
    hud.brushState.textContent = event.state;
  }

  const home1: ViewportDomain = {
    xMin: X_ORIGIN_NM + FULL_OFFSET_MIN,
    xMax: X_ORIGIN_NM + FULL_OFFSET_MAX,
    yMin: -80,
    yMax: 0,
  };
  const home2: ViewportDomain = {
    xMin: X_ORIGIN_NM + FULL_OFFSET_MIN,
    xMax: X_ORIGIN_NM + FULL_OFFSET_MAX,
    yMin: 1e-4,
    yMax: 1e2,
  };
  const home3: ViewportDomain = {
    xMin: X_ORIGIN_NM + FULL_OFFSET_MIN,
    xMax: X_ORIGIN_NM + FULL_OFFSET_MAX,
    yMin: -3.5,
    yMax: 3.5,
  };
  const home4: ViewportDomain = {
    xMin: CHART_4_DOMAIN_MIN,
    xMax: CHART_4_DOMAIN_MAX,
    yMin: 0,
    yMax: 40,
  };

  const chartSpecs = [
    {
      id: "chart-1",
      stage: card1.stage,
      badge: card1.badge,
      mode: "canvas2d" as const,
      home: home1,
      yAxes: undefined,
      applyData: (ctrl: SpectrumEngineController) => ctrl.setData(payload1),
      onReadout: (event: CrosshairReadoutEvent) => {
        if (event.active) {
          hud.sourceId.textContent = event.sourceId ?? "—";
          hud.activeX.textContent = Number.isFinite(event.x) ? `${event.x.toFixed(4)} nm` : "—";
        } else {
          hud.sourceId.textContent = "—";
          hud.activeX.textContent = "—";
        }
        hud.chart1Y.textContent = formatReadoutValue(event, "dBm", false);
      },
    },
    {
      id: "chart-2",
      stage: card2.stage,
      badge: card2.badge,
      mode: "webgl2" as const,
      home: home2,
      yAxes: chart2Axes,
      applyData: (ctrl: SpectrumEngineController) => ctrl.setData(payload2),
      onReadout: (event: CrosshairReadoutEvent) => {
        hud.chart2Y.textContent = formatReadoutValue(event, "mW", true);
      },
    },
    {
      id: "chart-3",
      stage: card3.stage,
      badge: card3.badge,
      mode: "canvas2d" as const,
      home: home3,
      yAxes: chart3Axes,
      applyData: (ctrl: SpectrumEngineController) => ctrl.setTraces(traces3),
      onReadout: (event: CrosshairReadoutEvent) => {
        hud.chart3Y.textContent = formatMultiTraceReadout(event);
      },
    },
    {
      id: "chart-4",
      stage: card4.stage,
      badge: card4.badge,
      mode: "canvas2d" as const,
      home: home4,
      yAxes: undefined,
      applyData: (ctrl: SpectrumEngineController) => ctrl.setData(payload4),
      onReadout: (event: CrosshairReadoutEvent) => {
        hud.chart4Y.textContent = formatReadoutValue(event, "ps", false);
      },
    },
  ];

  withExpectedRender(() => {
    for (const spec of chartSpecs) {
      const ctrl = createSpectrumEngineController({
        container: spec.stage,
        mode: spec.mode,
        style,
        axes,
        ...(spec.yAxes !== undefined ? { yAxes: spec.yAxes } : {}),
        autoResize,
        initialWidth: 600,
        initialHeight: STAGE_HEIGHT_PX,
        createCanvas2DRenderer: createCanvas2D,
        createWebGL2Renderer: createWebGL2,
        onEngineChange(event) {
          spec.badge.textContent = event.activeKind;
        },
      });
      spec.applyData(ctrl);
      ctrl.setDomain(spec.home.xMin, spec.home.xMax, spec.home.yMin, spec.home.yMax);
      ctrl.render();
      spec.badge.textContent = ctrl.activeKind;
      controllers.push(ctrl);

      const inter = createViewportInteractionController({
        controller: ctrl,
        homeDomain: spec.home,
        onDomainChange() {
          withExpectedRender(() => {
            ctrl.render();
          });
        },
      });
      interactions.push(inter);

      const xh = createCrosshairController({
        controller: ctrl,
        bus,
        sourceId: spec.id,
        syncMode: "x",
        snapToSample: true,
        showHorizontal: true,
        hideDuringGesture: true,
        onReadout: spec.onReadout,
      });
      crosshairs.push(xh);

      const rs = createRangeSelectionController({
        controller: ctrl,
        bus,
        sourceId: spec.id,
        mode: "x",
        syncMode: "x",
        trigger: "alt",
        liveSync: true,
        ...(spec.id === "chart-1" ? { onRangeChange: updateRangeHud } : {}),
        onStateChange: handleBrushStateChange,
      });
      rangeSelections.push(rs);
    }
  });

  // Control state mirrored between DOM bar and shared Tweakpane
  const paneState = {
    syncMode: "x" as CrosshairSyncMode,
    dragMode: "pan" as InteractionDragMode,
    brushMode: "x" as BrushMode,
    snapToSample: true,
    showHorizontal: true,
    hideDuringGesture: true,
    crossTab: false,
  };

  function applyCrosshairOptions(): void {
    for (const xh of crosshairs) {
      xh.setSyncMode(paneState.syncMode);
      xh.setOptions({
        snapToSample: paneState.snapToSample,
        showHorizontal: paneState.showHorizontal,
        hideDuringGesture: paneState.hideDuringGesture,
      });
    }
    for (const rs of rangeSelections) {
      rs.setSyncMode(paneState.syncMode);
    }
  }

  function applyDragMode(mode: InteractionDragMode): void {
    paneState.dragMode = mode;
    dragModeSelect.value = mode;
    const trigger = mode === "brush" ? "primary" : "alt";
    for (const inter of interactions) {
      inter.setDragMode(mode);
    }
    for (const rs of rangeSelections) {
      rs.setTrigger(trigger);
    }
  }

  function applyBrushMode(mode: BrushMode): void {
    paneState.brushMode = mode;
    brushModeSelect.value = mode;
    for (const rs of rangeSelections) {
      rs.setMode(mode);
    }
  }

  function clearSelection(): void {
    if (disposed) return;
    bus.clearRange();
    hud.csvExportStatus.textContent = "—";
  }

  function exportRangeCsv(): void {
    if (disposed) return;
    const range = bus.getRangeState();
    if (!range.active || range.phase !== "committed") {
      hud.csvExportStatus.textContent = "No range selected";
      return;
    }

    let rows = 0;
    let bytes = 0;
    const chunks: string[] = [];
    let isHeader = true;
    for (const chunk of exportCsv(
      {
        entries: [
          { id: "transmission", payload: payload1 },
          { id: "power", payload: payload2 },
          { id: "phase", payload: payload3Phase },
          { id: "dispersion", payload: payload3Disp },
          { id: "group-delay", payload: payload4 },
        ],
      },
      range.xMin,
      range.xMax,
    )) {
      chunks.push(chunk);
      bytes += chunk.length;
      if (isHeader) {
        isHeader = false;
      } else {
        for (let i = 0; i < chunk.length; i += 1) {
          if (chunk.charCodeAt(i) === 10) {
            rows += 1;
          }
        }
      }
    }

    const kb = (bytes / 1024).toFixed(1);
    hud.csvExportStatus.textContent = `${String(rows)} rows (${kb} KB)`;

    if (typeof Blob !== "undefined" && typeof URL.createObjectURL === "function") {
      try {
        const blob = new Blob(chunks, { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `trace-kit-range-${range.xMin.toFixed(2)}-${range.xMax.toFixed(2)}nm.csv`;
        link.click();
        URL.revokeObjectURL(url);
      } catch {
        // Headless DOM environments may not implement object URLs; HUD status is still authoritative.
      }
    }
  }

  function applyCrossTabToggle(enabled: boolean): void {
    paneState.crossTab = enabled;
    crossTabControl.input.checked = enabled;
    if (enabled) {
      if (broadcastBridge === null) {
        broadcastBridge = createBrowserBroadcastBridge(bus, BROADCAST_CHANNEL_NAME);
      }
      hud.crossTabStatus.textContent =
        broadcastBridge !== null ? `active (${BROADCAST_CHANNEL_NAME})` : "unavailable";
    } else {
      if (broadcastBridge !== null) {
        broadcastBridge.dispose();
        broadcastBridge = null;
      }
      hud.crossTabStatus.textContent = "off";
    }
  }

  function swapChart2Engine(): void {
    const ctrl2 = controllers[1];
    if (disposed || ctrl2 === undefined) return;
    chart2Mode = chart2Mode === "webgl2" ? "canvas2d" : "webgl2";
    withExpectedRender(() => {
      ctrl2.setMode(chart2Mode);
      ctrl2.render();
    });
    card2.badge.textContent = ctrl2.activeKind;
  }

  function runBatchedBenchmark(): void {
    if (disposed) return;
    const benchBus = createCrosshairSyncBus({ groupId: "playground-bench" });
    const s1 = createSampleReadout();
    const s2 = createSampleReadout();
    const s3 = [createTraceSampleReadout(), createTraceSampleReadout()];
    const s4 = createSampleReadout();
    let deliveries = 0;

    const unsubs = [
      benchBus.subscribeCrosshair((state) => {
        if (!state.active) return;
        resolveNearestSample(payload1, state.x, s1);
        deliveries += 1;
      }),
      benchBus.subscribeCrosshair((state) => {
        if (!state.active) return;
        resolveNearestSample(payload2, state.x, s2);
        deliveries += 1;
      }),
      benchBus.subscribeCrosshair((state) => {
        if (!state.active) return;
        resolveTraceCollectionReadout(traces3, state.x, s3);
        deliveries += 1;
      }),
      benchBus.subscribeCrosshair((state) => {
        if (!state.active) return;
        resolveNearestSample(payload4, state.x, s4);
        deliveries += 1;
      }),
    ];

    const t0 = performance.now();
    for (let i = 0; i < BENCH_ITERATIONS; i += 1) {
      const x = X_ORIGIN_NM + (i / BENCH_ITERATIONS) * FULL_OFFSET_MAX;
      benchBus.publishCrosshair("bench", x, -40, true);
    }
    const elapsedMs = performance.now() - t0;

    for (const unsub of unsubs) {
      unsub();
    }
    benchBus.dispose();

    const perIterUs = (elapsedMs * 1_000) / BENCH_ITERATIONS;
    hud.benchLatency.textContent = `${perIterUs.toFixed(2)} µs/iter (${elapsedMs.toFixed(2)} ms)`;
    hud.benchDeliveries.textContent = String(deliveries);
  }

  // Tweakpane bindings via binding scope
  const bindingScope = withBindingScope(host.panel);
  const syncModeBinding = bindingScope.addBinding(paneState, "syncMode", {
    label: "Sync Mode",
    options: { X: "x", XY: "xy" },
  });
  syncModeBinding.on("change", (ev) => {
    if (disposed || !isSyncMode(String(ev.value))) return;
    syncModeSelect.value = ev.value;
    applyCrosshairOptions();
  });

  const dragModeBinding = bindingScope.addBinding(paneState, "dragMode", {
    label: "Drag Mode",
    options: { Pan: "pan", "Box-Zoom": "box-zoom", Brush: "brush" },
  });
  dragModeBinding.on("change", (ev) => {
    if (disposed || !isDragMode(String(ev.value))) return;
    applyDragMode(ev.value);
  });

  const brushModeBinding = bindingScope.addBinding(paneState, "brushMode", {
    label: "Brush Mode",
    options: { "X Range": "x", "XY Box": "xy" },
  });
  brushModeBinding.on("change", (ev) => {
    if (disposed || !isBrushMode(String(ev.value))) return;
    applyBrushMode(ev.value);
  });

  const snapBinding = bindingScope.addBinding(paneState, "snapToSample", {
    label: "Snap to Sample",
  });
  snapBinding.on("change", (ev) => {
    if (disposed) return;
    snapControl.input.checked = Boolean(ev.value);
    applyCrosshairOptions();
  });

  const horizBinding = bindingScope.addBinding(paneState, "showHorizontal", {
    label: "Show Horizontal",
  });
  horizBinding.on("change", (ev) => {
    if (disposed) return;
    horizControl.input.checked = Boolean(ev.value);
    applyCrosshairOptions();
  });

  const hideBinding = bindingScope.addBinding(paneState, "hideDuringGesture", {
    label: "Hide on Gesture",
  });
  hideBinding.on("change", (ev) => {
    if (disposed) return;
    hideGestureControl.input.checked = Boolean(ev.value);
    applyCrosshairOptions();
  });

  const crossTabBinding = bindingScope.addBinding(paneState, "crossTab", {
    label: "Cross-Tab Sync",
  });
  crossTabBinding.on("change", (ev) => {
    if (disposed) return;
    applyCrossTabToggle(Boolean(ev.value));
  });

  // DOM listeners
  const onSyncModeChange = (): void => {
    if (disposed || !isSyncMode(syncModeSelect.value)) return;
    paneState.syncMode = syncModeSelect.value;
    applyCrosshairOptions();
  };
  const onDragModeChange = (): void => {
    if (disposed || !isDragMode(dragModeSelect.value)) return;
    applyDragMode(dragModeSelect.value);
  };
  const onBrushModeChange = (): void => {
    if (disposed || !isBrushMode(brushModeSelect.value)) return;
    applyBrushMode(brushModeSelect.value);
  };
  const onClearSelectionClick = (): void => {
    clearSelection();
  };
  const onExportRangeCsvClick = (): void => {
    exportRangeCsv();
  };
  const onSnapChange = (): void => {
    if (disposed) return;
    paneState.snapToSample = snapControl.input.checked;
    applyCrosshairOptions();
  };
  const onHorizChange = (): void => {
    if (disposed) return;
    paneState.showHorizontal = horizControl.input.checked;
    applyCrosshairOptions();
  };
  const onHideGestureChange = (): void => {
    if (disposed) return;
    paneState.hideDuringGesture = hideGestureControl.input.checked;
    applyCrosshairOptions();
  };
  const onCrossTabChange = (): void => {
    if (disposed) return;
    applyCrossTabToggle(crossTabControl.input.checked);
  };
  const onSwapEngineClick = (): void => {
    swapChart2Engine();
  };
  const onBenchmarkClick = (): void => {
    runBatchedBenchmark();
  };

  syncModeSelect.addEventListener("change", onSyncModeChange);
  dragModeSelect.addEventListener("change", onDragModeChange);
  brushModeSelect.addEventListener("change", onBrushModeChange);
  clearSelectionBtn.addEventListener("click", onClearSelectionClick);
  exportRangeCsvBtn.addEventListener("click", onExportRangeCsvClick);
  snapControl.input.addEventListener("change", onSnapChange);
  horizControl.input.addEventListener("change", onHorizChange);
  hideGestureControl.input.addEventListener("change", onHideGestureChange);
  crossTabControl.input.addEventListener("change", onCrossTabChange);
  swapEngineBtn.addEventListener("click", onSwapEngineClick);
  benchmarkBtn.addEventListener("click", onBenchmarkClick);

  return () => {
    if (disposed) return;
    disposed = true;

    // 1. Dispose any active BroadcastSyncBridge
    if (broadcastBridge !== null) {
      broadcastBridge.dispose();
      broadcastBridge = null;
    }

    // 2. Dispose all four RangeSelectionController instances
    for (const rs of rangeSelections) {
      rs.dispose();
    }
    rangeSelections.length = 0;

    // 3. Dispose all four CrosshairController instances
    for (const xh of crosshairs) {
      xh.dispose();
    }
    crosshairs.length = 0;

    // 4. Dispose all four ViewportInteractionController instances
    for (const inter of interactions) {
      inter.dispose();
    }
    interactions.length = 0;

    // 5. Dispose all four SpectrumEngineController instances
    for (const ctrl of controllers) {
      ctrl.dispose();
    }
    controllers.length = 0;

    // 6. Dispose the shared CrosshairSyncBus
    bus.dispose();

    // 7. Dispose Tweakpane bindings, detach all view DOM listeners, and clear DOM
    bindingScope.disposeAll();
    syncModeSelect.removeEventListener("change", onSyncModeChange);
    dragModeSelect.removeEventListener("change", onDragModeChange);
    brushModeSelect.removeEventListener("change", onBrushModeChange);
    clearSelectionBtn.removeEventListener("click", onClearSelectionClick);
    exportRangeCsvBtn.removeEventListener("click", onExportRangeCsvClick);
    snapControl.input.removeEventListener("change", onSnapChange);
    horizControl.input.removeEventListener("change", onHorizChange);
    hideGestureControl.input.removeEventListener("change", onHideGestureChange);
    crossTabControl.input.removeEventListener("change", onCrossTabChange);
    swapEngineBtn.removeEventListener("click", onSwapEngineClick);
    benchmarkBtn.removeEventListener("click", onBenchmarkClick);

    root.remove();
  };
}

export async function mount(host: ViewHost): Promise<ViewTeardown> {
  return mountMultiChartSync(host);
}
