import {
  commitPayloadRevision,
  createCrosshairSyncBus,
  createSpectrumDataPayload,
  type CrosshairSyncBus,
  type EvaluatedMarker,
  type MarkerKind,
  type PeakPolarity,
  type SpectrumDataPayload,
} from "@nmdevs/trace-kit-core";
import {
  Canvas2DRenderer,
  type AxisLayout,
  type Canvas2DRendererOptions,
  type FigureRenderer,
  type FigureStyle,
} from "@nmdevs/trace-kit-renderers";
import {
  createCrosshairController,
  createMeasurementMarkerController,
  createRangeSelectionController,
  createSpectrumEngineController,
  createViewportInteractionController,
  type CrosshairController,
  type EngineKind,
  type MeasurementMarkerController,
  type RangeSelectionController,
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

const STAGE_WIDTH_PX = 760;
const STAGE_HEIGHT_PX = 360;
const LABEL_GUTTER_CSS = 56;

const RING_NOTCH_SAMPLES = 100_000;
const FP_COMB_SAMPLES = 20_000;
const FBG_GAP_SAMPLES = 50_000;

export type OpticalPresetId = "ring-notch" | "fp-comb" | "fbg-gap";

interface OpticalPresetConfig {
  readonly id: OpticalPresetId;
  readonly label: string;
  readonly polarity: PeakPolarity;
  readonly markerKind: MarkerKind;
  readonly xOrigin: number;
  readonly xSpan: number;
  readonly xUnit: string;
  readonly yUnit: string;
  readonly sampleCount: number;
  readonly domain: ViewportDomain;
  readonly initialM1X: number;
  readonly initialM2X: number;
  readonly defaultProminence: number;
  readonly prominenceMin: number;
  readonly prominenceMax: number;
  readonly prominenceStep: number;
  readonly populate: (payload: SpectrumDataPayload) => void;
}

export interface MeasurementMarkersViewOptions {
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

function populateRingNotchComb(payload: SpectrumDataPayload): void {
  const count = payload.capacity;
  const denom = count - 1;
  const span = 4.0;
  const fsr = 0.8;
  const halfWidth = 0.02; // gamma = 0.040 nm
  const extinction = 0.99; // -20 dB depth

  for (let i = 0; i < count; i += 1) {
    const offset = (i / denom) * span;
    payload.x[i] = offset;
    const nearestIdx = Math.max(0, Math.min(4, Math.round((offset - 0.4) / fsr)));
    const center = 0.4 + nearestIdx * fsr;
    const d = (offset - center) / halfWidth;
    const transmission = Math.max(1e-4, 1 - extinction / (1 + d * d));
    payload.y[i] = 10 * Math.log10(transmission);
  }
  commitPayloadRevision(payload, count);
}

function populateFabryPerotComb(payload: SpectrumDataPayload): void {
  const count = payload.capacity;
  const denom = count - 1;
  const span = 4.0;
  const fsr = 0.8;
  const finesseCoeff = 400;

  for (let i = 0; i < count; i += 1) {
    const offset = (i / denom) * span;
    payload.x[i] = offset;
    const phase = (Math.PI * (offset - 0.4)) / fsr;
    const s = Math.sin(phase);
    const envelope = 10.0 * (1 - 0.08 * offset);
    payload.y[i] = envelope / (1 + finesseCoeff * s * s);
  }
  commitPayloadRevision(payload, count);
}

function populateFbgGapResonance(payload: SpectrumDataPayload): void {
  const count = payload.capacity;
  const denom = count - 1;
  const span = 4.0;
  const halfWidth = 0.015; // gamma = 0.030 nm
  const floorLinear = 1e-4; // -40 dBm floor

  for (let i = 0; i < count; i += 1) {
    const offset = (i / denom) * span;
    payload.x[i] = offset;
    if (offset >= 1.8 && offset <= 2.2) {
      payload.y[i] = Number.NaN;
      continue;
    }
    const d1 = (offset - 0.6) / halfWidth;
    const d2 = (offset - 1.3) / halfWidth;
    const d3 = (offset - 2.7) / halfWidth;
    const d4 = (offset - 3.4) / halfWidth;
    const power =
      floorLinear +
      0.316 / (1 + d1 * d1) +
      0.2 / (1 + d2 * d2) +
      0.158 / (1 + d3 * d3) +
      0.251 / (1 + d4 * d4);
    payload.y[i] = 10 * Math.log10(power);
  }
  commitPayloadRevision(payload, count);
}

const PRESETS: Record<OpticalPresetId, OpticalPresetConfig> = {
  "ring-notch": {
    id: "ring-notch",
    label: "Ring Notch Comb (100k · dBm)",
    polarity: "valley",
    markerKind: "valley",
    xOrigin: 1550,
    xSpan: 4.0,
    xUnit: "nm",
    yUnit: "dBm",
    sampleCount: RING_NOTCH_SAMPLES,
    domain: { xMin: 1550, xMax: 1554, yMin: -24, yMax: 2 },
    initialM1X: 1550.4,
    initialM2X: 1551.2,
    defaultProminence: 3.0,
    prominenceMin: 0.5,
    prominenceMax: 15.0,
    prominenceStep: 0.5,
    populate: populateRingNotchComb,
  },
  "fp-comb": {
    id: "fp-comb",
    label: "DWDM Fabry-Pérot Comb (20k · mW)",
    polarity: "peak",
    markerKind: "peak",
    xOrigin: 1545,
    xSpan: 4.0,
    xUnit: "nm",
    yUnit: "mW",
    sampleCount: FP_COMB_SAMPLES,
    domain: { xMin: 1545, xMax: 1549, yMin: -0.5, yMax: 11.0 },
    initialM1X: 1545.4,
    initialM2X: 1546.2,
    defaultProminence: 1.0,
    prominenceMin: 0.2,
    prominenceMax: 8.0,
    prominenceStep: 0.2,
    populate: populateFabryPerotComb,
  },
  "fbg-gap": {
    id: "fbg-gap",
    label: "π-FBG Resonance + NaN Gap (50k · dBm)",
    polarity: "peak",
    markerKind: "peak",
    xOrigin: 1550,
    xSpan: 4.0,
    xUnit: "nm",
    yUnit: "dBm",
    sampleCount: FBG_GAP_SAMPLES,
    domain: { xMin: 1550, xMax: 1554, yMin: -44, yMax: 0 },
    initialM1X: 1550.6,
    initialM2X: 1552.7,
    defaultProminence: 5.0,
    prominenceMin: 1.0,
    prominenceMax: 25.0,
    prominenceStep: 1.0,
    populate: populateFbgGapResonance,
  },
};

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

interface TelemetryFields {
  readonly activeEngine: HTMLElement;
  readonly canvasRepaints: HTMLElement;
  readonly markerCount: HTMLElement;
  readonly m1Readout: HTMLElement;
  readonly m2Readout: HTMLElement;
  readonly deltaX: HTMLElement;
  readonly deltaFreq: HTMLElement;
  readonly deltaY: HTMLElement;
  readonly deltaDb: HTMLElement;
  readonly linearRatio: HTMLElement;
  readonly slope: HTMLElement;
  readonly fwhm: HTMLElement;
  readonly qFactor: HTMLElement;
  readonly fsr: HTMLElement;
  readonly fsrGhz: HTMLElement;
  readonly rangeSummary: HTMLElement;
}

function createTelemetryHud(parent: HTMLElement): TelemetryFields {
  const hud = document.createElement("div");
  hud.setAttribute("data-role", "markers-hud");
  hud.style.cssText =
    "display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:0.5rem;" +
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
    activeEngine: metric("Active Engine", "active-engine", "—"),
    canvasRepaints: metric("Canvas Repaints", "canvas-repaints", "0"),
    markerCount: metric("Markers", "marker-count", "0"),
    m1Readout: metric("M1 Readout", "m1-readout", "—"),
    m2Readout: metric("M2 Readout", "m2-readout", "—"),
    deltaX: metric("ΔX", "delta-x", "—"),
    deltaFreq: metric("Δν (GHz)", "delta-freq", "—"),
    deltaY: metric("ΔY", "delta-y", "—"),
    deltaDb: metric("Δ (dB)", "delta-db", "—"),
    linearRatio: metric("Linear Ratio", "linear-ratio", "—"),
    slope: metric("Slope", "slope", "—"),
    fwhm: metric("FWHM", "fwhm", "—"),
    qFactor: metric("Q-Factor", "q-factor", "—"),
    fsr: metric("FSR", "fsr", "—"),
    fsrGhz: metric("FSR (GHz)", "fsr-ghz", "—"),
    rangeSummary: metric("Brushed Range", "range-summary", "No range brushed"),
  };

  parent.appendChild(hud);
  return fields;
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

function formatMarkerReadout(
  marker: EvaluatedMarker | null,
  xUnit: string,
  yUnit: string,
): string {
  if (marker === null || !marker.found) {
    return "—";
  }
  if (marker.isGap || !Number.isFinite(marker.y)) {
    return `${marker.x.toFixed(4)} ${xUnit} · GAP / NaN`;
  }
  return `${marker.x.toFixed(4)} ${xUnit} · ${marker.y.toFixed(3)} ${yUnit}`;
}

function isOpticalPresetId(value: string): value is OpticalPresetId {
  return value === "ring-notch" || value === "fp-comb" || value === "fbg-gap";
}

export async function mountMeasurementMarkers(
  host: ViewHost,
  options?: MeasurementMarkersViewOptions,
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
  root.setAttribute("data-view", "measurement-markers");
  root.style.cssText =
    "display:flex;flex-direction:column;gap:0.75rem;padding:0.75rem;" +
    "font-family:var(--tk-font-family,system-ui,sans-serif)";

  const hud = createTelemetryHud(root);

  const controlsBar = document.createElement("div");
  controlsBar.style.cssText = "display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center";

  const presetRingBtn = makeButton("Ring Notch (100k dBm)", "preset-ring-notch");
  const presetFpBtn = makeButton("Fabry-Pérot (20k mW)", "preset-fp-comb");
  const presetFbgBtn = makeButton("π-FBG Gap (50k dBm)", "preset-fbg-gap");
  const toggleEngineBtn = makeButton("Toggle Engine (Canvas2D ↔ WebGL2)", "toggle-engine");
  const addMarkerBtn = makeButton("Add Marker", "add-marker");
  const clearMarkersBtn = makeButton("Clear Markers", "clear-markers");
  const detectPeaksBtn = makeButton("Detect Peaks", "detect-peaks");
  const detectRangeBtn = makeButton("Detect Peaks in Range", "detect-peaks-range");
  const prevPeakBtn = makeButton("◀ Prev Peak", "prev-peak");
  const nextPeakBtn = makeButton("Next Peak ▶", "next-peak");
  const prevNotchBtn = makeButton("◀ Prev Notch", "prev-notch");
  const nextNotchBtn = makeButton("Next Notch ▶", "next-notch");

  const sliderWrap = document.createElement("label");
  sliderWrap.style.cssText =
    "display:inline-flex;align-items:center;gap:0.4rem;font-size:12px;" +
    "color:var(--tk-color-text,#e6edf5)";
  const sliderLabel = document.createElement("span");
  sliderLabel.textContent = "Prominence";
  const prominenceSlider = document.createElement("input");
  prominenceSlider.type = "range";
  prominenceSlider.setAttribute("data-action", "prominence-slider");
  prominenceSlider.setAttribute("aria-label", "Minimum prominence threshold");
  const sliderValueEl = document.createElement("span");
  sliderValueEl.style.cssText = "font-family:ui-monospace,monospace;min-width:3rem";
  sliderWrap.append(sliderLabel, prominenceSlider, sliderValueEl);

  controlsBar.append(
    presetRingBtn,
    presetFpBtn,
    presetFbgBtn,
    toggleEngineBtn,
    addMarkerBtn,
    clearMarkersBtn,
    detectPeaksBtn,
    detectRangeBtn,
    prevPeakBtn,
    nextPeakBtn,
    prevNotchBtn,
    nextNotchBtn,
    sliderWrap,
  );
  root.appendChild(controlsBar);

  const stage = document.createElement("div");
  stage.setAttribute("data-role", "markers-chart-stage");
  stage.tabIndex = 0;
  stage.style.cssText =
    `position:relative;width:100%;height:${STAGE_HEIGHT_PX}px;` +
    "border:1px solid var(--tk-color-border,#1c2530);border-radius:6px;overflow:hidden;" +
    "background:var(--tk-color-bg,#0b0f14)";
  root.appendChild(stage);

  host.container.appendChild(root);

  // Track unexpected canvas repaints outside explicit setup/preset/swap/pan-zoom renders
  let expectedRenderDepth = 0;
  let canvasRepaints = 0;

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
        canvasRepaints += 1;
        hud.canvasRepaints.textContent = String(canvasRepaints);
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
  const ownsBus = options?.bus === undefined;
  const bus: CrosshairSyncBus =
    options?.bus ?? createCrosshairSyncBus({ groupId: "playground-measurement-markers" });

  let disposed = false;
  let activePreset: OpticalPresetConfig = PRESETS["ring-notch"];
  let minProminence = activePreset.defaultProminence;
  let nextCustomMarkerSeq = 3;

  const payloads = new Map<OpticalPresetId, SpectrumDataPayload>();
  function getPresetPayload(preset: OpticalPresetConfig): SpectrumDataPayload {
    const cached = payloads.get(preset.id);
    if (cached !== undefined) {
      return cached;
    }
    const created = createSpectrumDataPayload({
      capacity: preset.sampleCount,
      xOrigin: preset.xOrigin,
      xUnit: preset.xUnit,
      yUnit: preset.yUnit,
    });
    preset.populate(created);
    payloads.set(preset.id, created);
    return created;
  }

  function syncSliderBounds(preset: OpticalPresetConfig): void {
    prominenceSlider.min = String(preset.prominenceMin);
    prominenceSlider.max = String(preset.prominenceMax);
    prominenceSlider.step = String(preset.prominenceStep);
    prominenceSlider.value = String(minProminence);
    sliderValueEl.textContent = `${minProminence.toFixed(1)} ${preset.yUnit}`;
  }

  function refreshTelemetry(): void {
    if (disposed) return;

    const xUnit = activePreset.xUnit;
    const yUnit = activePreset.yUnit;
    const markers = markerController.getMarkers();

    hud.activeEngine.textContent = engineController.activeKind;
    hud.canvasRepaints.textContent = String(canvasRepaints);
    hud.markerCount.textContent = String(markers.length);

    const m1 = markerController.getMarker("m1") ?? markers[0] ?? null;
    const m2 = markerController.getMarker("m2") ?? markers[1] ?? null;
    hud.m1Readout.textContent = formatMarkerReadout(m1, xUnit, yUnit);
    hud.m2Readout.textContent = formatMarkerReadout(m2, xUnit, yUnit);

    const delta = markerController.getDelta({ xUnit, yUnit });
    if (delta !== null && delta.hasXDelta) {
      hud.deltaX.textContent = `${delta.dx.toFixed(4)} ${xUnit}`;
      hud.deltaFreq.textContent = Number.isFinite(delta.deltaFrequencyHz)
        ? `${(delta.deltaFrequencyHz / 1e9).toFixed(3)} GHz`
        : "—";
    } else {
      hud.deltaX.textContent = "—";
      hud.deltaFreq.textContent = "—";
    }

    if (delta !== null && delta.hasYDelta) {
      hud.deltaY.textContent = `${delta.dy.toFixed(3)} ${yUnit}`;
      hud.deltaDb.textContent = Number.isFinite(delta.deltaDb)
        ? `${delta.deltaDb.toFixed(3)} dB`
        : "—";
      hud.linearRatio.textContent = Number.isFinite(delta.linearRatio)
        ? `${delta.linearRatio.toFixed(4)}x`
        : "—";
      hud.slope.textContent = Number.isFinite(delta.slope)
        ? `${delta.slope.toFixed(3)} ${yUnit}/${xUnit}`
        : "—";
    } else {
      hud.deltaY.textContent = "—";
      hud.deltaDb.textContent = "—";
      hud.linearRatio.textContent = "—";
      hud.slope.textContent = "—";
    }

    const fsrRes = markerController.extractFsr({
      polarity: activePreset.polarity,
      minProminence,
      xUnit,
    });
    if (fsrRes.valid) {
      hud.fsr.textContent = `${fsrRes.meanFsr.toFixed(4)} ${xUnit}`;
      hud.fsrGhz.textContent = Number.isFinite(fsrRes.meanFsrHz)
        ? `${(fsrRes.meanFsrHz / 1e9).toFixed(2)} GHz`
        : "—";
    } else {
      hud.fsr.textContent = "—";
      hud.fsrGhz.textContent = "—";
    }

    const focusId = markerController.getSelectedMarkerId() ?? m1?.id ?? null;
    if (focusId !== null) {
      const fwhmRes = markerController.extractFwhm(focusId, {
        polarity: activePreset.polarity,
        showOverlayBar: true,
      });
      if (fwhmRes !== null && fwhmRes.valid) {
        hud.fwhm.textContent = `${fwhmRes.fwhm.toFixed(5)} ${xUnit}`;
        const qRes = markerController.extractQFactor(focusId, {
          polarity: activePreset.polarity,
          xUnit,
          ...(fsrRes.valid ? { fsr: fsrRes.meanFsr } : {}),
          showOverlayBar: true,
        });
        hud.qFactor.textContent =
          qRes !== null && qRes.valid ? qRes.qFactor.toFixed(1) : "—";
      } else {
        hud.fwhm.textContent = "—";
        hud.qFactor.textContent = "—";
      }
    } else {
      hud.fwhm.textContent = "—";
      hud.qFactor.textContent = "—";
    }
  }

  function applyPreset(presetId: OpticalPresetId): void {
    if (disposed) return;
    const preset = PRESETS[presetId];
    activePreset = preset;
    minProminence = preset.defaultProminence;
    nextCustomMarkerSeq = 3;
    syncSliderBounds(preset);

    const payload = getPresetPayload(preset);
    bus.clearRange();
    hud.rangeSummary.textContent = "No range brushed";

    withExpectedRender(() => {
      engineController.setMode("auto");
      engineController.setData(payload);
      engineController.setDomain(
        preset.domain.xMin,
        preset.domain.xMax,
        preset.domain.yMin,
        preset.domain.yMax,
      );
      engineController.render();
    });
    viewportInteraction.setHomeDomain(
      preset.domain.xMin,
      preset.domain.xMax,
      preset.domain.yMin,
      preset.domain.yMax,
    );

    markerController.clearMarkers();
    markerController.addMarker({
      id: "m1",
      x: preset.initialM1X,
      kind: preset.markerKind,
      label: "M1",
    });
    markerController.addMarker({
      id: "m2",
      x: preset.initialM2X,
      kind: preset.markerKind,
      label: "M2",
    });
    markerController.setDeltaPair("m1", "m2");
    markerController.selectMarker("m1");
    refreshTelemetry();
  }

  const engineController: SpectrumEngineController = withExpectedRender(() =>
    createSpectrumEngineController({
      container: stage,
      mode: "auto",
      style,
      axes,
      autoResize,
      initialWidth: STAGE_WIDTH_PX,
      initialHeight: STAGE_HEIGHT_PX,
      createCanvas2DRenderer: createCanvas2D,
      createWebGL2Renderer: createWebGL2,
      onEngineChange(event) {
        if (!disposed) {
          hud.activeEngine.textContent = event.activeKind;
        }
      },
    }),
  );

  const viewportInteraction: ViewportInteractionController = createViewportInteractionController({
    controller: engineController,
    homeDomain: activePreset.domain,
    onDomainChange() {
      withExpectedRender(() => {
        engineController.render();
      });
    },
  });

  const crosshairController: CrosshairController = createCrosshairController({
    controller: engineController,
    bus,
    sourceId: "measurement-markers",
    syncMode: "x",
    snapToSample: true,
    showHorizontal: true,
    hideDuringGesture: true,
  });

  const rangeController: RangeSelectionController = createRangeSelectionController({
    controller: engineController,
    bus,
    sourceId: "measurement-markers",
    mode: "x",
    syncMode: "x",
    trigger: "alt",
    liveSync: true,
    onRangeChange(event) {
      if (disposed) return;
      if (!event.active) {
        hud.rangeSummary.textContent = "No range brushed";
        return;
      }
      hud.rangeSummary.textContent =
        `${event.xMin.toFixed(4)} – ${event.xMax.toFixed(4)} ${activePreset.xUnit} (${event.phase})`;
    },
  });

  const MAX_MARKERS = 16;

  const markerController: MeasurementMarkerController = createMeasurementMarkerController({
    controller: engineController,
    bus,
    maxMarkers: MAX_MARKERS,
    placementTrigger: "mod-click",
    keyboardTarget: stage,
    onChange() {
      refreshTelemetry();
    },
  });

  applyPreset("ring-notch");

  function handleToggleEngine(): void {
    if (disposed) return;
    const nextKind: EngineKind = engineController.activeKind === "webgl2" ? "canvas2d" : "webgl2";
    withExpectedRender(() => {
      engineController.setMode(nextKind);
      engineController.render();
    });
    refreshTelemetry();
  }

  function handleAddMarker(): void {
    if (disposed) return;
    if (markerController.getMarkers().length >= MAX_MARKERS) return;
    const domain = engineController.domain;
    const span = domain.xMax - domain.xMin;
    const frac = 0.25 + ((nextCustomMarkerSeq - 3) % 5) * 0.12;
    const x = domain.xMin + span * frac;
    const id = `m${String(nextCustomMarkerSeq)}`;
    nextCustomMarkerSeq += 1;
    const label = `M${String(nextCustomMarkerSeq - 1)}`;
    markerController.addMarker({
      id,
      x,
      kind: activePreset.markerKind,
      label,
    });
    markerController.selectMarker(id);
    const markers = markerController.getMarkers();
    if (markers.length === 2) {
      markerController.setDeltaPair(markers[0]!.id, markers[1]!.id);
    }
    refreshTelemetry();
  }

  function handleClearMarkers(): void {
    if (disposed) return;
    markerController.clearMarkers();
    nextCustomMarkerSeq = 1;
    refreshTelemetry();
  }

  function handleDetectPeaks(): void {
    if (disposed) return;
    const result = markerController.detectPeaks({
      polarity: activePreset.polarity,
      minProminence,
    });
    if (result.count > 0) {
      markerController.clearMarkers();
      const first = result.peaks[0]!;
      markerController.addMarker({
        id: "m1",
        x: first.refinedX,
        kind: activePreset.markerKind,
        label: "M1",
      });
      if (result.count >= 2) {
        const second = result.peaks[1]!;
        markerController.addMarker({
          id: "m2",
          x: second.refinedX,
          kind: activePreset.markerKind,
          label: "M2",
        });
        markerController.setDeltaPair("m1", "m2");
      }
      markerController.selectMarker("m1");
      nextCustomMarkerSeq = Math.max(3, result.count >= 2 ? 3 : 2);
    }
    refreshTelemetry();
  }

  function handleDetectPeaksInRange(): void {
    if (disposed) return;
    const range = bus.getRangeState();
    if (!range.active) {
      hud.rangeSummary.textContent = "No range brushed";
      return;
    }
    const result = markerController.detectPeaksInRange({
      polarity: activePreset.polarity,
      minProminence,
    });
    const noun = activePreset.polarity === "valley" ? "notches" : "peaks";
    hud.rangeSummary.textContent =
      `${String(result.count)} ${noun} in ${range.xMin.toFixed(4)} – ${range.xMax.toFixed(4)} ${activePreset.xUnit}`;
  }

  function handleStep(direction: 1 | -1, polarity: PeakPolarity): void {
    if (disposed) return;
    const targetId =
      markerController.getSelectedMarkerId() ?? markerController.getMarkers()[0]?.id ?? null;
    if (targetId === null) return;
    markerController.stepMarker(targetId, direction, {
      polarity,
      minProminence,
    });
    refreshTelemetry();
  }

  function handleProminenceInput(): void {
    if (disposed) return;
    const next = Number(prominenceSlider.value);
    if (!Number.isFinite(next) || next < 0) return;
    minProminence = next;
    sliderValueEl.textContent = `${minProminence.toFixed(1)} ${activePreset.yUnit}`;
    paneState.minProminence = minProminence;
    refreshTelemetry();
  }

  // Tweakpane controls via binding scope
  const paneState = {
    preset: activePreset.id,
    minProminence,
  };
  const bindingScope = withBindingScope(host.panel);
  const presetBinding = bindingScope.addBinding(paneState, "preset", {
    label: "Optical Preset",
    options: {
      "Ring Notch (100k dBm)": "ring-notch",
      "Fabry-Pérot (20k mW)": "fp-comb",
      "π-FBG Gap (50k dBm)": "fbg-gap",
    },
  });
  presetBinding.on("change", (ev) => {
    if (disposed || !isOpticalPresetId(String(ev.value))) return;
    applyPreset(ev.value);
  });

  const prominenceBinding = bindingScope.addBinding(paneState, "minProminence", {
    label: "Min Prominence",
    min: 0.2,
    max: 25,
    step: 0.2,
  });
  prominenceBinding.on("change", (ev) => {
    if (disposed) return;
    const next = Number(ev.value);
    if (!Number.isFinite(next) || next < 0) return;
    minProminence = next;
    prominenceSlider.value = String(minProminence);
    sliderValueEl.textContent = `${minProminence.toFixed(1)} ${activePreset.yUnit}`;
    refreshTelemetry();
  });

  // DOM listeners
  const onPresetRing = (): void => {
    paneState.preset = "ring-notch";
    applyPreset("ring-notch");
  };
  const onPresetFp = (): void => {
    paneState.preset = "fp-comb";
    applyPreset("fp-comb");
  };
  const onPresetFbg = (): void => {
    paneState.preset = "fbg-gap";
    applyPreset("fbg-gap");
  };
  const onPrevPeak = (): void => {
    handleStep(-1, "peak");
  };
  const onNextPeak = (): void => {
    handleStep(1, "peak");
  };
  const onPrevNotch = (): void => {
    handleStep(-1, "valley");
  };
  const onNextNotch = (): void => {
    handleStep(1, "valley");
  };

  presetRingBtn.addEventListener("click", onPresetRing);
  presetFpBtn.addEventListener("click", onPresetFp);
  presetFbgBtn.addEventListener("click", onPresetFbg);
  toggleEngineBtn.addEventListener("click", handleToggleEngine);
  addMarkerBtn.addEventListener("click", handleAddMarker);
  clearMarkersBtn.addEventListener("click", handleClearMarkers);
  detectPeaksBtn.addEventListener("click", handleDetectPeaks);
  detectRangeBtn.addEventListener("click", handleDetectPeaksInRange);
  prevPeakBtn.addEventListener("click", onPrevPeak);
  nextPeakBtn.addEventListener("click", onNextPeak);
  prevNotchBtn.addEventListener("click", onPrevNotch);
  nextNotchBtn.addEventListener("click", onNextNotch);
  prominenceSlider.addEventListener("input", handleProminenceInput);

  return () => {
    if (disposed) return;
    disposed = true;

    markerController.dispose();
    rangeController.dispose();
    crosshairController.dispose();
    viewportInteraction.dispose();
    engineController.dispose();
    if (ownsBus) {
      bus.dispose();
    }
    bindingScope.disposeAll();

    presetRingBtn.removeEventListener("click", onPresetRing);
    presetFpBtn.removeEventListener("click", onPresetFp);
    presetFbgBtn.removeEventListener("click", onPresetFbg);
    toggleEngineBtn.removeEventListener("click", handleToggleEngine);
    addMarkerBtn.removeEventListener("click", handleAddMarker);
    clearMarkersBtn.removeEventListener("click", handleClearMarkers);
    detectPeaksBtn.removeEventListener("click", handleDetectPeaks);
    detectRangeBtn.removeEventListener("click", handleDetectPeaksInRange);
    prevPeakBtn.removeEventListener("click", onPrevPeak);
    nextPeakBtn.removeEventListener("click", onNextPeak);
    prevNotchBtn.removeEventListener("click", onPrevNotch);
    nextNotchBtn.removeEventListener("click", onNextNotch);
    prominenceSlider.removeEventListener("input", handleProminenceInput);

    root.remove();
  };
}

export async function mount(host: ViewHost): Promise<ViewTeardown> {
  return mountMeasurementMarkers(host);
}
