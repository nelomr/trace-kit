import {
  StatCounter,
  TransportHealth,
  createTransportStatsView,
  createWorkerDecimationPort,
  detectTransportCapabilities,
  exportCsv,
  exportNpy,
  type CsvTraceSource,
  type DecimationPort,
  type DecimationSelection,
  type Lease,
  type NpyArrayKind,
  type SettlementSink,
  type SpectrumDataPayload,
  type TraceCollection,
  type YAxisRegistration,
} from "@nmdevs/trace-kit-core";
import type { AxisLayout } from "@nmdevs/trace-kit-renderers";
import {
  DEFAULT_HYSTERESIS_CONFIG,
  classifyHysteresisBand,
  type EngineChangeEvent,
  type EngineKind,
  type EngineSelectionMode,
  type InteractionDragMode,
  type SpectrumEngineController,
  type ViewportDomain,
  type ViewportInteractionController,
  type ViewportMutationReason,
} from "@nmdevs/trace-kit-renderers/controller";
import { TRACEKIT_INTER_EMBEDDED_FONT, ensureDefaultFont } from "@nmdevs/trace-kit-renderers/font";
import { exportToSvg } from "@nmdevs/trace-kit-renderers/svg";
import {
  TraceSpectrumViewer,
  snapshotDomain,
  type SpectrumA11yOptions,
  type SpectrumEnginePlatformOptions,
  type SpectrumEngineReadyEvent,
  type SpectrumEngineSnapshot,
} from "@nmdevs/trace-kit-react";
import {
  createElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ChangeEvent,
  type ReactNode,
} from "react";
import { A11yInspector } from "./a11y-inspector.ts";
import {
  MAX_SAMPLES,
  MIN_SAMPLES,
  SAMPLE_PRESETS,
  SAMPLE_STEP,
  SCENARIOS,
  SCENARIO_ORDER,
  buildDwdmCollection,
  computeWindowOpticalMetrics,
  createSignalPool,
  populateFbgScenario,
  populateLiveGridX,
  populateLogPowerScenario,
  scenarioHomeDomain,
  scenarioYAxes,
  scenarioYUnit,
  stepLiveSpectrum,
  type ScenarioId,
  type SignalPool,
  type YScaleMode,
} from "./signals.ts";
import {
  createThemeController,
  figureStyleForScheme,
  type ThemeController,
  type ThemePreference,
} from "./theme.ts";

type DecimationChoice = "native" | "lttb" | "min-max";

type SliderStyle = CSSProperties &
  Record<"--attr-min" | "--attr-max" | "--control-value", string>;

export interface AppProps {
  readonly platform?: SpectrumEnginePlatformOptions;
  readonly initialSplitCompare?: boolean;
  readonly a11yDebounceMs?: number;
  readonly a11ySetTimeout?: (callback: () => void, ms: number) => number;
  readonly a11yClearTimeout?: (handle: number) => void;
  readonly onTestDomainSync?: (pane: "primary" | "secondary", domain: ViewportDomain) => void;
}

const DECIMATION_MAP: Readonly<Record<DecimationChoice, DecimationSelection | undefined>> =
  Object.freeze({
    native: undefined,
    lttb: Object.freeze({ algorithm: "lttb" as const }),
    "min-max": Object.freeze({ algorithm: "min-max" as const }),
  });

const SANDBOX_AXES_LAYOUT: Partial<AxisLayout> = Object.freeze({
  labelGutter: 56,
  tickLength: 4,
  targetTickCount: 6,
});

const WORKER_HEALTH_NAMES: readonly string[] = [
  "Ready",
  "Saturated",
  "Stalled",
  "Recovering",
  "Degraded",
];

function formatWavelength(nm: number, spanNm: number): string {
  if (!Number.isFinite(nm)) return "--";
  if (spanNm < 0.002) return nm.toFixed(6);
  if (spanNm < 0.05) return nm.toFixed(4);
  if (spanNm < 2) return nm.toFixed(3);
  return nm.toFixed(2);
}

function formatSpanNm(spanNm: number): string {
  if (!Number.isFinite(spanNm) || spanNm <= 0) return "--";
  if (spanNm < 0.001) return `${(spanNm * 1_000_000).toFixed(1)} fm`;
  if (spanNm < 0.1) return `${(spanNm * 1_000).toFixed(2)} pm`;
  return `${spanNm.toFixed(3)} nm`;
}

function formatYValue(value: number, isLog: boolean): string {
  if (!Number.isFinite(value)) return "--";
  if (isLog) {
    if (value >= 0.1 && value < 1000) return value.toFixed(2);
    return value.toExponential(1);
  }
  return value.toFixed(1);
}

function formatSampleText(count: number): string {
  const band = classifyHysteresisBand(count, DEFAULT_HYSTERESIS_CONFIG);
  const formatted = count.toLocaleString("en-US");
  if (band === "above-up") return `${formatted} samples (above WebGL2 threshold)`;
  if (band === "below-down") return `${formatted} samples (below Canvas2D threshold)`;
  return `${formatted} samples (inside 64k to 80k hysteresis deadband)`;
}

function formatPresetChip(count: number): string {
  return `${Math.round(count / 1_000)}k`;
}

const NARROW_VIEWPORT_QUERY = "(max-width: 1023px)";

function detectNarrowViewport(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    return window.matchMedia(NARROW_VIEWPORT_QUERY).matches;
  }
  return window.innerWidth < 1024;
}

function detectWorkerBacking(): "Shared" | "Transfer" {
  const caps = detectTransportCapabilities();
  if (caps.sharedMemory && caps.crossOriginIsolated && typeof Atomics !== "undefined") {
    return "Shared";
  }
  return "Transfer";
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

/**
 * Installs roving-tabindex keyboard navigation for all `[role="toolbar"]` containers
 * when native `focusGroup` is not supported by the browser.
 */
function attachToolbarRovingFallback(root: HTMLElement): () => void {
  if (typeof HTMLElement !== "undefined" && "focusGroup" in HTMLElement.prototype) {
    return () => {};
  }

  const getToolbarItems = (toolbar: HTMLElement): HTMLElement[] =>
    Array.from(toolbar.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]"));

  const syncTabIndices = (): void => {
    const toolbars = Array.from(root.querySelectorAll<HTMLElement>('[role="toolbar"]'));
    for (const toolbar of toolbars) {
      const items = getToolbarItems(toolbar);
      if (items.length === 0) continue;
      let activeIdx = items.findIndex(
        (el) => el.getAttribute("aria-pressed") === "true" || el.tabIndex === 0,
      );
      if (activeIdx < 0) activeIdx = 0;
      for (let i = 0; i < items.length; i += 1) {
        items[i]!.tabIndex = i === activeIdx ? 0 : -1;
      }
    }
  };

  syncTabIndices();

  const onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const toolbar = target.closest<HTMLElement>('[role="toolbar"]');
    if (toolbar === null) return;

    const items = getToolbarItems(toolbar);
    const idx = items.indexOf(target);
    if (idx < 0 || items.length < 2) return;

    const rtl = getComputedStyle(toolbar).direction === "rtl";
    const vertical = toolbar.getAttribute("aria-orientation") === "vertical";

    let nextIdx = -1;
    if (vertical) {
      if (event.key === "ArrowDown") {
        nextIdx = (idx + 1) % items.length;
      } else if (event.key === "ArrowUp") {
        nextIdx = (idx - 1 + items.length) % items.length;
      }
    } else if (event.key === "ArrowRight") {
      nextIdx = (idx + (rtl ? -1 : 1) + items.length) % items.length;
    } else if (event.key === "ArrowLeft") {
      nextIdx = (idx + (rtl ? 1 : -1) + items.length) % items.length;
    }

    if (event.key === "Home") {
      nextIdx = 0;
    } else if (event.key === "End") {
      nextIdx = items.length - 1;
    }

    if (nextIdx >= 0) {
      event.preventDefault();
      for (let i = 0; i < items.length; i += 1) {
        items[i]!.tabIndex = i === nextIdx ? 0 : -1;
      }
      items[nextIdx]!.focus();
    }
  };

  const onFocusIn = (event: FocusEvent): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const toolbar = target.closest<HTMLElement>('[role="toolbar"]');
    if (toolbar === null) return;
    const items = getToolbarItems(toolbar);
    if (!items.includes(target)) return;
    for (const item of items) {
      item.tabIndex = item === target ? 0 : -1;
    }
  };

  root.addEventListener("keydown", onKeyDown);
  root.addEventListener("focusin", onFocusIn);

  return () => {
    root.removeEventListener("keydown", onKeyDown);
    root.removeEventListener("focusin", onFocusIn);
  };
}

function renderBrandMark(): ReactNode {
  return createElement(
    "span",
    { className: "osa-brand-mark", "aria-hidden": "true" },
    createElement(
      "svg",
      {
        width: 14,
        height: 14,
        viewBox: "0 0 16 16",
        fill: "none",
      },
      createElement("path", {
        d: "M1.5 11.5H4.2L6 4.2L8.2 12.2L10.3 6.2L11.8 11.5H14.5",
        stroke: "currentColor",
        strokeWidth: 1.6,
        strokeLinecap: "square",
        strokeLinejoin: "miter",
      }),
    ),
  );
}

interface InitialDataState {
  readonly data: SpectrumDataPayload | undefined;
  readonly traces: TraceCollection | undefined;
}

export function App(props: AppProps): ReactNode {
  const {
    platform,
    initialSplitCompare = false,
    a11yDebounceMs,
    a11ySetTimeout,
    a11yClearTimeout,
    onTestDomainSync,
  } = props;

  const shellRef = useRef<HTMLDivElement | null>(null);
  const viewerHostRef = useRef<HTMLDivElement | null>(null);

  const themeControllerRef = useRef<ThemeController | null>(null);
  if (themeControllerRef.current === null) {
    themeControllerRef.current = createThemeController();
  }
  const themeController = themeControllerRef.current;

  const themeSnapshot = useSyncExternalStore(
    themeController.subscribe,
    themeController.getSnapshot,
    themeController.getSnapshot,
  );

  const signalPoolRef = useRef<SignalPool | null>(null);
  const initializedRef = useRef<boolean>(false);
  if (signalPoolRef.current === null) {
    signalPoolRef.current = createSignalPool();
  }
  const signalPool = signalPoolRef.current;

  if (!initializedRef.current) {
    initializedRef.current = true;
    populateFbgScenario(signalPool.fbgDbm, SCENARIOS["fbg-1550"].defaultSamples, "dbm");
  }

  const [scenarioId, setScenarioId] = useState<ScenarioId>("fbg-1550");
  const [yScaleMode, setYScaleModeState] = useState<YScaleMode>(
    SCENARIOS["fbg-1550"].defaultScaleMode,
  );
  const [splitCompare, setSplitCompare] = useState<boolean>(initialSplitCompare);
  const [sampleCount, setSampleCount] = useState<number>(SCENARIOS["fbg-1550"].defaultSamples);
  const [engineMode, setEngineMode] = useState<EngineSelectionMode>("auto");
  const [decimationChoice, setDecimationChoice] = useState<DecimationChoice>("native");
  const [dragMode, setDragMode] = useState<InteractionDragMode>("pan");
  const [isNarrowViewport, setIsNarrowViewport] = useState<boolean>(detectNarrowViewport);
  const [rackOpen, setRackOpen] = useState<boolean>(() => !detectNarrowViewport());
  const [liveStreaming, setLiveStreaming] = useState<boolean>(true);
  const [fontReady, setFontReady] = useState<boolean>(false);

  const [sourceState, setSourceState] = useState<InitialDataState>(() => ({
    data: signalPool.fbgDbm,
    traces: undefined,
  }));
  const [payloadRevision, setPayloadRevision] = useState<number>(1);
  const [domain, setDomain] = useState<ViewportDomain>(() =>
    snapshotDomain(scenarioHomeDomain(SCENARIOS["fbg-1550"], "dbm")),
  );

  // Live telemetry state
  const [activeEngineKind, setActiveEngineKind] = useState<EngineKind>("canvas2d");
  const [activeCanvasCount, setActiveCanvasCount] = useState<number>(1);
  const [engineSwitchCount, setEngineSwitchCount] = useState<number>(0);
  const [contextLostState, setContextLostState] = useState<boolean>(false);
  const [webgl2FallbackState, setWebgl2FallbackState] = useState<boolean>(false);
  const [measuredFps, setMeasuredFps] = useState<number | null>(null);
  const [measuredFrameMs, setMeasuredFrameMs] = useState<number | null>(null);
  const [statusAnnouncement, setStatusAnnouncement] = useState<string>("");
  const [lastA11yReason, setLastA11yReason] = useState<string>("idle");

  // Off-main-thread Web Worker decimation pipeline wired to <TraceSpectrumViewer decimationPort>
  const [workerEnabled, setWorkerEnabled] = useState<boolean>(false);
  const [workerPort, setWorkerPort] = useState<DecimationPort | null>(null);
  const [workerBacking, setWorkerBacking] = useState<"Shared" | "Transfer">(detectWorkerBacking);
  const [workerHealthLabel, setWorkerHealthLabel] = useState<string>("Off");
  const [workerOutCount, setWorkerOutCount] = useState<number>(0);

  // Non-reactive imperative handles (zero re-render cost on 60 Hz stream)
  const liveControllerRef = useRef<SpectrumEngineController | null>(null);
  const liveInteractionRef = useRef<ViewportInteractionController | null>(null);
  const secondaryControllerRef = useRef<SpectrumEngineController | null>(null);
  const activeLoseContextExtRef = useRef<WEBGL_lose_context | null>(null);
  const workerPortRef = useRef<DecimationPort | null>(null);
  const workerStatsViewRef = useRef(createTransportStatsView());

  const streamFrameCounterRef = useRef<number>(0);
  const rafStreamIdRef = useRef<number | null>(null);
  const suppressRemountSwitchRef = useRef<boolean>(false);
  const remountPreviousKindRef = useRef<EngineKind | null>(null);
  const activeEngineKindRef = useRef<EngineKind>("canvas2d");
  activeEngineKindRef.current = activeEngineKind;

  const scenarioIdRef = useRef<ScenarioId>(scenarioId);
  scenarioIdRef.current = scenarioId;
  const yScaleModeRef = useRef<YScaleMode>(yScaleMode);
  yScaleModeRef.current = yScaleMode;
  const sampleCountRef = useRef<number>(sampleCount);
  sampleCountRef.current = sampleCount;
  const liveStreamingRef = useRef<boolean>(liveStreaming);
  liveStreamingRef.current = liveStreaming;
  const onTestDomainSyncRef = useRef(onTestDomainSync);
  onTestDomainSyncRef.current = onTestDomainSync;

  const currentScenario = SCENARIOS[scenarioId];
  const currentHomeDomain = useMemo(
    () => scenarioHomeDomain(currentScenario, yScaleMode),
    [currentScenario, yScaleMode],
  );
  const currentYAxes = useMemo(
    () => scenarioYAxes(currentScenario, yScaleMode),
    [currentScenario, yScaleMode],
  );
  const currentYUnit = scenarioYUnit(yScaleMode);
  const isLogScale = yScaleMode === "mw-log";
  const currentFigureStyle = useMemo(
    () => figureStyleForScheme(themeSnapshot.resolvedScheme),
    [themeSnapshot.resolvedScheme],
  );
  const currentDecimation = DECIMATION_MAP[decimationChoice];
  const viewerKey = `${themeSnapshot.resolvedScheme}-${yScaleMode}-${scenarioId === "log-y-mw" ? "hi" : "std"}-${workerEnabled ? "w" : "m"}`;
  const hysteresisBand = classifyHysteresisBand(sampleCount, DEFAULT_HYSTERESIS_CONFIG);

  const activePrimaryPayload: SpectrumDataPayload = useMemo(() => {
    const isMw = yScaleMode === "mw-log";
    if (scenarioId === "dwdm-40ch") {
      return isMw ? signalPool.dwdmActiveMw : signalPool.dwdmActiveDbm;
    }
    if (scenarioId === "live-60hz") {
      return isMw ? signalPool.liveMw : signalPool.liveDbm;
    }
    if (scenarioId === "log-y-mw") {
      return isMw ? signalPool.logMw : signalPool.logDbm;
    }
    return isMw ? signalPool.fbgMw : signalPool.fbgDbm;
  }, [scenarioId, signalPool, yScaleMode]);

  const opticalMetrics = useMemo(() => {
    void payloadRevision;
    return computeWindowOpticalMetrics(activePrimaryPayload, domain.xMin, domain.xMax, isLogScale);
  }, [activePrimaryPayload, domain.xMax, domain.xMin, isLogScale, payloadRevision]);

  const primaryA11yOptions: SpectrumA11yOptions = useMemo(
    () => ({
      label: `OSA-1550 ${currentScenario.label} spectrum chart`,
      xLabel: "Wavelength",
      yLabel: "Power",
      maxRows: 32,
      ...(a11yDebounceMs !== undefined ? { debounceMs: a11yDebounceMs } : {}),
      ...(a11ySetTimeout !== undefined ? { setTimeout: a11ySetTimeout } : {}),
      ...(a11yClearTimeout !== undefined ? { clearTimeout: a11yClearTimeout } : {}),
    }),
    [a11yClearTimeout, a11yDebounceMs, a11ySetTimeout, currentScenario.label],
  );

  const secondaryA11yOptions: SpectrumA11yOptions = useMemo(
    () => ({
      label: `OSA-1550 ${currentScenario.label} Canvas2D LTTB comparison chart`,
      xLabel: "Wavelength",
      yLabel: "Power",
      maxRows: 32,
      ...(a11yDebounceMs !== undefined ? { debounceMs: a11yDebounceMs } : {}),
      ...(a11ySetTimeout !== undefined ? { setTimeout: a11ySetTimeout } : {}),
      ...(a11yClearTimeout !== undefined ? { clearTimeout: a11yClearTimeout } : {}),
    }),
    [a11yClearTimeout, a11yDebounceMs, a11ySetTimeout, currentScenario.label],
  );

  const workerSettlementSink: SettlementSink | undefined = useMemo(() => {
    if (!workerEnabled) return undefined;
    return {
      onSettled(_lease: Lease<"settled">, outCount: number): void {
        setWorkerOutCount(outCount);
        const port = workerPortRef.current;
        if (port !== null) {
          port.readStats(workerStatsViewRef.current);
          const hCode =
            workerStatsViewRef.current.counters[StatCounter.Health] ?? TransportHealth.Ready;
          setWorkerHealthLabel(WORKER_HEALTH_NAMES[hCode] ?? "Ready");
        }
      },
    };
  }, [workerEnabled]);

  const announce = useCallback((message: string): void => {
    setStatusAnnouncement(message);
  }, []);

  const stopLiveLoop = useCallback((): void => {
    if (rafStreamIdRef.current !== null) {
      window.cancelAnimationFrame(rafStreamIdRef.current);
      rafStreamIdRef.current = null;
    }
    setMeasuredFps(null);
    setMeasuredFrameMs(null);
  }, []);

  const startLiveLoop = useCallback((): void => {
    stopLiveLoop();
    if (scenarioIdRef.current !== "live-60hz" || !liveStreamingRef.current) return;

    const streamStartTimeMs = performance.now();
    let fpsSampleStartMs = streamStartTimeMs;
    let fpsFrameAcc = 0;
    let frameCostAccMs = 0;

    const tick = (nowMs: number): void => {
      if (scenarioIdRef.current !== "live-60hz" || !liveStreamingRef.current) {
        rafStreamIdRef.current = null;
        return;
      }
      const ctrl = liveControllerRef.current;
      if (ctrl !== null && !ctrl.disposed && !ctrl.contextLost) {
        const t0 = performance.now();
        streamFrameCounterRef.current += 1;
        const scale = yScaleModeRef.current;
        const liveTarget = scale === "mw-log" ? signalPool.liveMw : signalPool.liveDbm;
        stepLiveSpectrum(
          liveTarget,
          sampleCountRef.current,
          (nowMs - streamStartTimeMs) * 0.001,
          streamFrameCounterRef.current,
          scale,
        );
        ctrl.requestRender();
        const secCtrl = secondaryControllerRef.current;
        if (secCtrl !== null && !secCtrl.disposed && !secCtrl.contextLost) {
          secCtrl.requestRender();
        }
        const dt = performance.now() - t0;

        fpsFrameAcc += 1;
        frameCostAccMs += dt;
        const elapsedWindow = nowMs - fpsSampleStartMs;
        if (elapsedWindow >= 250) {
          setMeasuredFps(Math.round((fpsFrameAcc * 1000) / elapsedWindow));
          setMeasuredFrameMs(Number((frameCostAccMs / fpsFrameAcc).toFixed(2)));
          fpsSampleStartMs = nowMs;
          fpsFrameAcc = 0;
          frameCostAccMs = 0;
        }
      }
      rafStreamIdRef.current = window.requestAnimationFrame(tick);
    };

    rafStreamIdRef.current = window.requestAnimationFrame(tick);
  }, [signalPool, stopLiveLoop]);

  const applyScenarioData = useCallback(
    (
      id: ScenarioId,
      samples: number,
      scaleMode: YScaleMode,
      scheme: "dark" | "light",
      resetViewport: boolean,
    ): void => {
      const descriptor = SCENARIOS[id];
      const isMw = scaleMode === "mw-log";
      if (id === "fbg-1550") {
        const target = isMw ? signalPool.fbgMw : signalPool.fbgDbm;
        populateFbgScenario(target, samples, scaleMode);
        setSourceState({ data: target, traces: undefined });
      } else if (id === "dwdm-40ch") {
        const collection = buildDwdmCollection(signalPool, samples, scheme, scaleMode);
        setSourceState({ data: undefined, traces: collection });
      } else if (id === "live-60hz") {
        const target = isMw ? signalPool.liveMw : signalPool.liveDbm;
        populateLiveGridX(target, samples);
        stepLiveSpectrum(target, samples, 0, streamFrameCounterRef.current + 1, scaleMode);
        setSourceState({ data: target, traces: undefined });
      } else {
        const target = isMw ? signalPool.logMw : signalPool.logDbm;
        populateLogPowerScenario(target, samples, scaleMode);
        setSourceState({ data: target, traces: undefined });
      }

      if (resetViewport) {
        setDomain(snapshotDomain(scenarioHomeDomain(descriptor, scaleMode)));
      }
      setPayloadRevision((prev) => prev + 1);
    },
    [signalPool],
  );

  const selectScenario = useCallback(
    (nextId: ScenarioId): void => {
      if (nextId === scenarioId) return;
      stopLiveLoop();
      const nextSamples = SCENARIOS[nextId].defaultSamples;
      const nextScale = SCENARIOS[nextId].defaultScaleMode;
      scenarioIdRef.current = nextId;
      sampleCountRef.current = nextSamples;
      yScaleModeRef.current = nextScale;

      setScenarioId(nextId);
      setSampleCount(nextSamples);
      setYScaleModeState(nextScale);
      applyScenarioData(nextId, nextSamples, nextScale, themeSnapshot.resolvedScheme, true);
      if (nextId === "live-60hz") {
        liveStreamingRef.current = true;
        setLiveStreaming(true);
        startLiveLoop();
      }
      announce(
        `Loaded scenario ${SCENARIOS[nextId].label} (${nextSamples.toLocaleString("en-US")} samples, ${scenarioYUnit(nextScale)})`,
      );
    },
    [
      announce,
      applyScenarioData,
      scenarioId,
      startLiveLoop,
      stopLiveLoop,
      themeSnapshot.resolvedScheme,
    ],
  );

  const setYScaleMode = useCallback(
    (nextScale: YScaleMode): void => {
      if (nextScale === yScaleMode) return;
      yScaleModeRef.current = nextScale;
      setYScaleModeState(nextScale);
      const targetHome = scenarioHomeDomain(SCENARIOS[scenarioId], nextScale);
      setDomain((prev) =>
        snapshotDomain({
          xMin: prev.xMin,
          xMax: prev.xMax,
          yMin: targetHome.yMin,
          yMax: targetHome.yMax,
        }),
      );
      applyScenarioData(
        scenarioId,
        sampleCount,
        nextScale,
        themeSnapshot.resolvedScheme,
        false,
      );
      announce(
        nextScale === "mw-log"
          ? "Y scale switched to Log10 optical power (mW)"
          : "Y scale switched to linear logarithmic power (dBm)",
      );
    },
    [
      announce,
      applyScenarioData,
      sampleCount,
      scenarioId,
      themeSnapshot.resolvedScheme,
      yScaleMode,
    ],
  );

  const updateSampleCount = useCallback(
    (nextCount: number): void => {
      const clamped = Math.max(MIN_SAMPLES, Math.min(MAX_SAMPLES, Math.round(nextCount)));
      if (clamped === sampleCount) return;
      sampleCountRef.current = clamped;
      setSampleCount(clamped);
      applyScenarioData(scenarioId, clamped, yScaleMode, themeSnapshot.resolvedScheme, false);
    },
    [applyScenarioData, sampleCount, scenarioId, themeSnapshot.resolvedScheme, yScaleMode],
  );

  const toggleLiveStreaming = useCallback((): void => {
    const next = !liveStreaming;
    liveStreamingRef.current = next;
    setLiveStreaming(next);
    if (next) {
      startLiveLoop();
      announce("Live 60 Hz acquisition resumed");
    } else {
      stopLiveLoop();
      // Bump revision on pause so <A11yHost> refreshes the sr-only table cleanly
      setPayloadRevision((prev) => prev + 1);
      setLastA11yReason("stream-paused");
      announce("Live 60 Hz acquisition paused — a11y table refreshed");
    }
  }, [announce, liveStreaming, startLiveLoop, stopLiveLoop]);

  const zoomPrecision1550 = useCallback((): void => {
    const targetX = SCENARIOS["fbg-1550"].precisionZoomX;
    if (targetX === undefined) return;
    if (scenarioId !== "fbg-1550") {
      selectScenario("fbg-1550");
    }
    const home = scenarioHomeDomain(SCENARIOS["fbg-1550"], yScaleModeRef.current);
    setDomain(
      snapshotDomain({
        xMin: targetX[0],
        xMax: targetX[1],
        yMin: home.yMin,
        yMax: home.yMax,
      }),
    );
    setLastA11yReason("programmatic");
    announce("Zoomed to 4.0 pm pi-phase-shifted FBG notch at 1550.000100 nm (32 pm span)");
  }, [announce, scenarioId, selectScenario]);

  const resetView = useCallback((): void => {
    const interaction = liveInteractionRef.current;
    if (interaction !== null && !interaction.disposed) {
      interaction.resetDomain();
    } else {
      setDomain(snapshotDomain(currentHomeDomain));
    }
    setLastA11yReason("reset");
    announce("Viewport reset to home domain");
  }, [announce, currentHomeDomain]);

  const disposeWorkerPort = useCallback((): void => {
    const port = workerPortRef.current;
    if (port !== null) {
      port.dispose();
      workerPortRef.current = null;
    }
    setWorkerPort(null);
    setWorkerHealthLabel("Off");
    setWorkerOutCount(0);
  }, []);

  const setWorkerPipelineEnabled = useCallback(
    (enabled: boolean): void => {
      if (enabled === workerEnabled) return;
      if (!enabled) {
        setWorkerEnabled(false);
        disposeWorkerPort();
        announce("Worker decimation pipeline disabled");
        return;
      }
      if (typeof Worker === "undefined") {
        announce("Web Worker API is unavailable in this environment");
        return;
      }
      const backing = detectWorkerBacking();
      setWorkerBacking(backing);
      const port = createWorkerDecimationPort({
        workerFactory: () =>
          new Worker(new URL("./decimation.worker.ts", import.meta.url), {
            type: "module",
          }),
        poolPairs: 2,
        transitCapacitySamples: MAX_SAMPLES,
      });
      workerPortRef.current = port;
      setWorkerPort(port);
      setWorkerHealthLabel("Ready");
      setWorkerEnabled(true);
      announce(`Web Worker decimation pipeline enabled (${backing})`);
    },
    [announce, disposeWorkerPort, workerEnabled],
  );

  const toggleGlContextLoss = useCallback((): void => {
    const ctrl = liveControllerRef.current;
    if (ctrl === null || ctrl.disposed || ctrl.activeKind !== "webgl2") {
      announce("GPU context loss simulation requires active WebGL2 engine");
      return;
    }

    if (contextLostState) {
      const ext = activeLoseContextExtRef.current;
      if (ext === null) {
        announce("No active WEBGL_lose_context handle available to restore");
        return;
      }
      ext.restoreContext();
      announce("Restoring WebGL2 context");
      return;
    }

    const plotCanvas = ctrl.canvases[1];
    if (plotCanvas === undefined) {
      announce("WebGL2 plot canvas is unavailable");
      return;
    }
    const gl = plotCanvas.getContext("webgl2");
    if (gl === null) {
      announce("Unable to acquire WebGL2 context from plot canvas");
      return;
    }
    const ext = gl.getExtension("WEBGL_lose_context");
    if (ext === null) {
      announce("WEBGL_lose_context extension is not supported in this browser");
      return;
    }
    activeLoseContextExtRef.current = ext;
    ext.loseContext();
  }, [announce, contextLostState]);

  const handleExportSvg = useCallback((): void => {
    const ctrl = liveControllerRef.current;
    const activeSource = sourceState.traces ?? sourceState.data;
    if (ctrl === null || ctrl.disposed || activeSource === undefined) {
      announce("Cannot export SVG before renderer is ready");
      return;
    }

    const liveDom = ctrl.domain;
    const exportYAxes: readonly YAxisRegistration[] = currentYAxes.map((axis, idx) =>
      idx === 0
        ? {
            ...axis,
            domainMin: liveDom.yMin,
            domainMax: liveDom.yMax,
          }
        : axis,
    );

    const svgMarkup = exportToSvg(
      {
        traces: activeSource,
        domain: {
          xMin: liveDom.xMin,
          xMax: liveDom.xMax,
          yMin: liveDom.yMin,
          yMax: liveDom.yMax,
        },
        yAxes: exportYAxes,
        width: Math.max(320, Math.round(ctrl.width)),
        height: Math.max(200, Math.round(ctrl.height)),
        style: currentFigureStyle,
        axes: SANDBOX_AXES_LAYOUT,
      },
      {
        idPrefix: "tracekit-osa-react",
        embedFont: TRACEKIT_INTER_EMBEDDED_FONT,
      },
    );

    const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
    triggerBlobDownload(blob, `tracekit-${scenarioId}.svg`);
    announce(
      `Exported SVG (${sampleCount.toLocaleString("en-US")} samples, ${Math.round(svgMarkup.length / 1024)} KB)`,
    );
  }, [
    announce,
    currentFigureStyle,
    currentYAxes,
    sampleCount,
    scenarioId,
    sourceState.data,
    sourceState.traces,
  ]);

  const handleExportCsv = useCallback((): void => {
    const ctrl = liveControllerRef.current;
    const dom = ctrl !== null && !ctrl.disposed ? ctrl.domain : domain;
    const source: CsvTraceSource =
      sourceState.traces !== undefined
        ? sourceState.traces
        : { entries: [{ id: scenarioId, payload: activePrimaryPayload }] };

    const parts: string[] = [];
    let totalBytes = 0;
    for (const chunk of exportCsv(source, dom.xMin, dom.xMax)) {
      parts.push(chunk);
      totalBytes += chunk.length;
    }
    triggerBlobDownload(
      new Blob(parts, { type: "text/csv;charset=utf-8" }),
      `tracekit-${scenarioId}-raw.csv`,
    );
    announce(`Exported un-decimated CSV window (${Math.max(1, Math.round(totalBytes / 1024))} KB)`);
  }, [activePrimaryPayload, announce, domain, scenarioId, sourceState.traces]);

  const handleExportNpy = useCallback(
    (axis: NpyArrayKind): void => {
      const ctrl = liveControllerRef.current;
      const dom = ctrl !== null && !ctrl.disposed ? ctrl.domain : domain;
      const payload = activePrimaryPayload;

      const parts: Uint8Array<ArrayBuffer>[] = [];
      let totalBytes = 0;
      for (const chunk of exportNpy(payload, axis, dom.xMin, dom.xMax)) {
        const copy = chunk.slice();
        parts.push(copy);
        totalBytes += copy.byteLength;
      }
      triggerBlobDownload(
        new Blob(parts, { type: "application/octet-stream" }),
        `tracekit-${scenarioId}-${axis}.npy`,
      );
      announce(
        `Exported NumPy .npy ${axis.toUpperCase()} buffer (${Math.max(1, Math.round(totalBytes / 1024))} KB)`,
      );
    },
    [activePrimaryPayload, announce, domain, scenarioId],
  );

  const setThemePreference = useCallback(
    (next: ThemePreference): void => {
      themeController.setPreference(next);
      announce(`Color scheme set to ${next}`);
    },
    [announce, themeController],
  );

  const toggleRackOpen = useCallback((): void => {
    setRackOpen((prev) => {
      const next = !prev;
      announce(next ? "Instrument controls shown" : "Instrument controls hidden");
      return next;
    });
  }, [announce]);

  const handleFocusChart = useCallback((): void => {
    if (isNarrowViewport) {
      setRackOpen(false);
    }
    const host = viewerHostRef.current;
    if (host === null) return;
    const viewer = host.querySelector<HTMLElement>("[data-trace-kit-viewer]");
    viewer?.focus();
  }, [isNarrowViewport]);

  const handlePrimaryDomainChange = useCallback(
    (nextDomain: ViewportDomain, reason: ViewportMutationReason): void => {
      const snapped = snapshotDomain(nextDomain);
      setDomain(snapped);
      setLastA11yReason(reason);
      onTestDomainSyncRef.current?.("primary", snapped);
    },
    [],
  );

  const handleSecondaryDomainChange = useCallback(
    (nextDomain: ViewportDomain, reason: ViewportMutationReason): void => {
      const snapped = snapshotDomain(nextDomain);
      setDomain(snapped);
      setLastA11yReason(reason);
      onTestDomainSyncRef.current?.("secondary", snapped);
    },
    [],
  );

  const handleViewerReady = useCallback(
    (event: SpectrumEngineReadyEvent): void => {
      liveControllerRef.current = event.controller;
      liveInteractionRef.current = event.interaction;
      setActiveEngineKind(event.controller.activeKind);
      setActiveCanvasCount(event.controller.canvases.length);
      setWebgl2FallbackState(event.controller.webgl2Fallback);
      setContextLostState(event.controller.contextLost);
      if (scenarioIdRef.current === "live-60hz" && liveStreamingRef.current) {
        startLiveLoop();
      }
    },
    [startLiveLoop],
  );

  const handleSecondaryReady = useCallback((event: SpectrumEngineReadyEvent): void => {
    secondaryControllerRef.current = event.controller;
  }, []);

  const handleEngineChange = useCallback(
    (event: EngineChangeEvent): void => {
      setActiveEngineKind(event.activeKind);
      const ctrl = liveControllerRef.current;
      setActiveCanvasCount(
        ctrl !== null && !ctrl.disposed
          ? ctrl.canvases.length
          : event.activeKind === "webgl2"
            ? 3
            : 1,
      );
      if (event.previousKind !== null && event.previousKind !== event.activeKind) {
        if (
          suppressRemountSwitchRef.current &&
          event.activeKind === remountPreviousKindRef.current
        ) {
          suppressRemountSwitchRef.current = false;
          remountPreviousKindRef.current = null;
        } else {
          suppressRemountSwitchRef.current = false;
          remountPreviousKindRef.current = null;
          setEngineSwitchCount((prev) => prev + 1);
        }
        activeLoseContextExtRef.current = null;
        setContextLostState(false);
        announce(
          `Switched engine to ${event.activeKind.toUpperCase()} (${event.sampleCount.toLocaleString("en-US")} samples)`,
        );
      }
    },
    [announce],
  );

  const handleWebGL2Fallback = useCallback((): void => {
    setWebgl2FallbackState(true);
    setActiveEngineKind("canvas2d");
    setActiveCanvasCount(1);
    setLastA11yReason("webgl2-fallback");
    announce("WebGL2 unavailable — latched Canvas2D fallback");
  }, [announce]);

  const handleContextLost = useCallback((): void => {
    setContextLostState(true);
    setLastA11yReason("context-lost");
    announce("WebGL2 context lost — loop suspended");
  }, [announce]);

  const handleContextRestored = useCallback((): void => {
    setContextLostState(false);
    activeLoseContextExtRef.current = null;
    setLastA11yReason("context-restored");
    announce("WebGL2 context restored");
  }, [announce]);

  // Re-color DWDM traces cleanly when resolved theme switches
  useEffect(() => {
    if (scenarioIdRef.current === "dwdm-40ch") {
      const collection = buildDwdmCollection(
        signalPool,
        sampleCountRef.current,
        themeSnapshot.resolvedScheme,
        yScaleModeRef.current,
      );
      setSourceState({ data: undefined, traces: collection });
      setPayloadRevision((prev) => prev + 1);
    }
  }, [signalPool, themeSnapshot.resolvedScheme]);

  // Clear stale GL extension handle whenever viewer remounts via viewerKey change
  const prevViewerKeyRef = useRef<string>(viewerKey);
  if (prevViewerKeyRef.current !== viewerKey) {
    prevViewerKeyRef.current = viewerKey;
    suppressRemountSwitchRef.current = true;
    remountPreviousKindRef.current = activeEngineKindRef.current;
    activeLoseContextExtRef.current = null;
    liveControllerRef.current = null;
    liveInteractionRef.current = null;
    secondaryControllerRef.current = null;
  }

  useEffect(() => {
    if (!splitCompare) {
      secondaryControllerRef.current = null;
    }
  }, [splitCompare]);

  // Synchronize responsive drawer state when crossing the 1024px breakpoint
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia(NARROW_VIEWPORT_QUERY);
    const onChange = (event: MediaQueryListEvent): void => {
      setIsNarrowViewport(event.matches);
      setRackOpen(!event.matches);
    };
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", onChange);
      return () => {
        mql.removeEventListener("change", onChange);
      };
    }
    return undefined;
  }, []);

  // Close narrow overlay drawer on Escape
  useEffect(() => {
    if (!isNarrowViewport || !rackOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setRackOpen(false);
        announce("Instrument controls drawer closed");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [announce, isNarrowViewport, rackOpen]);

  // Mount roving tabindex fallback + embedded font preload + cleanup
  useEffect(() => {
    const shell = shellRef.current;
    const stopRoving = shell !== null ? attachToolbarRovingFallback(shell) : () => {};

    let cancelled = false;
    void ensureDefaultFont()
      .then((loaded) => {
        if (cancelled) return;
        setFontReady(loaded);
        const ctrl = liveControllerRef.current;
        if (ctrl !== null && !ctrl.disposed) {
          ctrl.requestRender();
        }
      })
      .catch(() => {
        if (!cancelled) setFontReady(false);
      });

    return () => {
      cancelled = true;
      stopRoving();
      stopLiveLoop();
      disposeWorkerPort();
      themeController.dispose();
    };
  }, [disposeWorkerPort, stopLiveLoop, themeController]);

  const renderPrimaryOverlay = useCallback(
    (snapshot: SpectrumEngineSnapshot): ReactNode => {
      const dom = snapshot.domain;
      const spanNm = Math.max(0, dom.xMax - dom.xMin);
      const bandLabel = splitCompare
        ? "PANE A · WEBGL2 · MIN-MAX ENVELOPE"
        : hysteresisBand === "above-up"
          ? "ABOVE-UP (>=80k)"
          : hysteresisBand === "below-down"
            ? "BELOW-DOWN (<=64k)"
            : "DEADBAND (64k-80k)";

      const peakLambdaStr = Number.isFinite(opticalMetrics.peakXNm)
        ? `${formatWavelength(opticalMetrics.peakXNm, spanNm)} nm`
        : "--";
      const peakPowerStr = Number.isFinite(opticalMetrics.peakY)
        ? `${formatYValue(opticalMetrics.peakY, isLogScale)} ${currentYUnit}`
        : "--";
      const dynRangeStr = Number.isFinite(opticalMetrics.dynamicRangeDb)
        ? `${opticalMetrics.dynamicRangeDb.toFixed(1)} dB`
        : "--";

      return createElement(
        "div",
        { className: "osa-overlay-hud" },
        createElement(
          "div",
          { className: "osa-overlay-row" },
          createElement(
            "div",
            { className: "osa-readout-block" },
            createElement(
              "div",
              { className: "osa-readout-line" },
              createElement("span", { className: "osa-readout-key" }, "λ"),
              createElement(
                "span",
                { className: "osa-readout-val" },
                `${formatWavelength(dom.xMin, spanNm)} — ${formatWavelength(dom.xMax, spanNm)} nm`,
              ),
            ),
            createElement(
              "div",
              { className: "osa-readout-line" },
              createElement("span", { className: "osa-readout-key" }, "Δλ"),
              createElement("span", { className: "osa-readout-val" }, formatSpanNm(spanNm)),
            ),
            createElement(
              "div",
              { className: "osa-readout-line" },
              createElement("span", { className: "osa-readout-key" }, "PK"),
              createElement(
                "span",
                { className: "osa-readout-val" },
                `${peakLambdaStr} · ${peakPowerStr}`,
              ),
            ),
            createElement(
              "div",
              { className: "osa-readout-line" },
              createElement("span", { className: "osa-readout-key" }, "DR"),
              createElement(
                "span",
                { className: "osa-readout-val" },
                `${dynRangeStr} · ${currentScenario.instrumentProfile}`,
              ),
            ),
          ),
          createElement(
            "div",
            { className: "osa-overlay-badges" },
            createElement("div", { className: "osa-band-pill", "data-band": hysteresisBand }, bandLabel),
            snapshot.contextLost
              ? createElement("div", { className: "osa-gl-alert" }, "GL CONTEXT LOST · LOOP SUSPENDED")
              : null,
          ),
        ),
        scenarioId === "dwdm-40ch"
          ? createElement(
              "div",
              { className: "osa-overlay-row" },
              createElement(
                "div",
                { className: "osa-legend-strip" },
                createElement(
                  "span",
                  { className: "osa-legend-item" },
                  createElement("span", { className: "osa-legend-swatch", "data-variant": "active" }),
                  "C-Band Active (Ch 34 −10 dB · Ch 48 +12 GHz)",
                ),
                createElement(
                  "span",
                  { className: "osa-legend-item" },
                  createElement("span", { className: "osa-legend-swatch", "data-variant": "ref" }),
                  "ITU-T G.694.1 Ref (100 GHz)",
                ),
              ),
            )
          : createElement("div", { className: "osa-overlay-row" }),
      );
    },
    [
      currentScenario.instrumentProfile,
      currentYUnit,
      hysteresisBand,
      isLogScale,
      opticalMetrics.dynamicRangeDb,
      opticalMetrics.peakXNm,
      opticalMetrics.peakY,
      scenarioId,
      splitCompare,
    ],
  );

  const renderSecondaryOverlay = useCallback(
    (): ReactNode =>
      createElement(
        "div",
        { className: "osa-overlay-hud" },
        createElement(
          "div",
          { className: "osa-overlay-row" },
          createElement("span"),
          createElement(
            "div",
            { className: "osa-overlay-badges" },
            createElement(
              "div",
              { className: "osa-band-pill", "data-band": "below-down" },
              "PANE B · CANVAS2D · LTTB (SYNCED CONTROLLED DOMAIN)",
            ),
          ),
        ),
      ),
    [],
  );

  const isWebGL2 = activeEngineKind === "webgl2";
  const engineBadgeText = isWebGL2
    ? `WEBGL2 · ${activeCanvasCount} CANVASES`
    : `CANVAS2D · ${activeCanvasCount} CANVAS`;
  const fpsBadgeText =
    scenarioId === "live-60hz" && measuredFps !== null && measuredFrameMs !== null
      ? `${measuredFps} FPS · ${measuredFrameMs.toFixed(2)} ms`
      : scenarioId === "live-60hz" && !liveStreaming
        ? "STREAM: PAUSED"
        : "IDLE · ON-DEMAND";

  const glStatusText = contextLostState
    ? "LOST"
    : webgl2FallbackState
      ? "FALLBACK"
      : isWebGL2
        ? "HEALTHY"
        : "STANDBY (2D)";

  const glStatusTone = contextLostState
    ? "danger"
    : webgl2FallbackState
      ? "warn"
      : isWebGL2
        ? "true"
        : "warn";

  const sliderStyle: SliderStyle = {
    "--attr-min": String(MIN_SAMPLES),
    "--attr-max": String(MAX_SAMPLES),
    "--control-value": String(sampleCount),
  };

  return createElement(
    "div",
    { ref: shellRef, className: "osa-shell" },

    // Top Instrument Bar (48px)
    createElement(
      "header",
      { className: "osa-topbar" },
      createElement(
        "div",
        { className: "osa-brand" },
        renderBrandMark(),
        createElement("span", { className: "osa-brand-name" }, "TRACEKIT"),
        createElement("span", { className: "osa-model-plate" }, "OSA-1550 // @nmdevs/trace-kit-react"),
      ),
      createElement(
        "div",
        { className: "osa-telemetry-strip", "aria-label": "Engine telemetry summary" },
        createElement(
          "span",
          { className: "osa-chip", "data-tone": activeEngineKind },
          createElement("span", { className: "osa-chip-dot", "aria-hidden": "true" }),
          engineBadgeText,
        ),
        createElement("span", { className: "osa-chip", "data-tone": "ok" }, "A11Y: WCAG 2.1 AA"),
        createElement("span", { className: "osa-chip" }, fpsBadgeText),
        createElement("span", { className: "osa-chip" }, `${sampleCount.toLocaleString("en-US")} PTS`),
      ),
      createElement(
        "div",
        { className: "osa-topbar-actions" },
        createElement(
          "div",
          {
            role: "toolbar",
            "aria-label": "Navigation and appearance",
          },
          createElement(
            "div",
            { role: "group", "aria-label": "Companion workspaces" },
            createElement("a", { className: "osa-lab-link", href: "../" }, "Vanilla Lab"),
            createElement("a", { className: "osa-lab-link", href: "../vue/" }, "Vue Lab"),
          ),
          createElement("span", { role: "separator", "aria-orientation": "vertical" }),
          createElement(
            "div",
            { role: "group", "aria-label": "Color scheme" },
            (
              [
                ["system", "Auto"],
                ["dark", "Dark"],
                ["light", "Light"],
              ] as const
            ).map(([pref, label]) =>
              createElement(
                "button",
                {
                  key: pref,
                  type: "button",
                  className: "tk-btn",
                  "aria-pressed": themeSnapshot.preference === pref,
                  onClick: () => {
                    setThemePreference(pref);
                  },
                },
                label,
              ),
            ),
          ),
        ),
        createElement(
          "button",
          {
            type: "button",
            className: "tk-btn osa-drawer-toggle",
            "data-controls-toggle": "",
            "aria-expanded": rackOpen,
            "aria-controls": "osa-inspector-rack",
            onClick: toggleRackOpen,
          },
          rackOpen ? "Hide Controls" : "Controls",
        ),
      ),
    ),

    // Main Workbench (Canvas Stage + Right Precision Rack)
    createElement(
      "div",
      { className: "osa-workbench" },
      createElement(
        "main",
        { className: "osa-stage-column", "aria-label": "Optical spectrum display" },
        createElement(
          "div",
          { ref: viewerHostRef, className: "osa-viewer-host" },
          splitCompare
            ? createElement(
                "div",
                { className: "osa-split-stage" },
                createElement(
                  "div",
                  { className: "osa-split-pane" },
                  createElement(TraceSpectrumViewer, {
                    key: `${viewerKey}-split-a`,
                    id: "osa-primary-viewer",
                    data: sourceState.data,
                    traces: sourceState.traces,
                    revision: payloadRevision,
                    domain,
                    homeDomain: currentHomeDomain,
                    mode: "webgl2",
                    decimation: DECIMATION_MAP["min-max"],
                    decimationPort: workerPort ?? undefined,
                    settlementSink: workerSettlementSink,
                    dragMode,
                    interactive: true,
                    autoResize: true,
                    figureStyle: currentFigureStyle,
                    axes: SANDBOX_AXES_LAYOUT,
                    yAxes: currentYAxes,
                    a11y: primaryA11yOptions,
                    platform,
                    onReady: handleViewerReady,
                    onDomainChange: handlePrimaryDomainChange,
                    onEngineChange: handleEngineChange,
                    onWebGL2Fallback: handleWebGL2Fallback,
                    onContextLost: handleContextLost,
                    onContextRestored: handleContextRestored,
                    renderOverlay: renderPrimaryOverlay,
                  }),
                ),
                createElement(
                  "div",
                  { className: "osa-split-pane" },
                  createElement(TraceSpectrumViewer, {
                    key: `${viewerKey}-split-b`,
                    id: "osa-secondary-viewer",
                    data: sourceState.data,
                    traces: sourceState.traces,
                    revision: payloadRevision,
                    domain,
                    homeDomain: currentHomeDomain,
                    mode: "canvas2d",
                    decimation: DECIMATION_MAP.lttb,
                    dragMode,
                    interactive: true,
                    autoResize: true,
                    figureStyle: currentFigureStyle,
                    axes: SANDBOX_AXES_LAYOUT,
                    yAxes: currentYAxes,
                    a11y: secondaryA11yOptions,
                    platform,
                    onReady: handleSecondaryReady,
                    onDomainChange: handleSecondaryDomainChange,
                    renderOverlay: renderSecondaryOverlay,
                  }),
                ),
              )
            : createElement(TraceSpectrumViewer, {
                key: viewerKey,
                id: "osa-primary-viewer",
                data: sourceState.data,
                traces: sourceState.traces,
                revision: payloadRevision,
                domain,
                homeDomain: currentHomeDomain,
                mode: engineMode,
                decimation: currentDecimation,
                decimationPort: workerPort ?? undefined,
                settlementSink: workerSettlementSink,
                dragMode,
                interactive: true,
                autoResize: true,
                figureStyle: currentFigureStyle,
                axes: SANDBOX_AXES_LAYOUT,
                yAxes: currentYAxes,
                a11y: primaryA11yOptions,
                platform,
                onReady: handleViewerReady,
                onDomainChange: handlePrimaryDomainChange,
                onEngineChange: handleEngineChange,
                onWebGL2Fallback: handleWebGL2Fallback,
                onContextLost: handleContextLost,
                onContextRestored: handleContextRestored,
                renderOverlay: renderPrimaryOverlay,
              }),
        ),
        createElement(
          "div",
          { className: "osa-gesture-bar" },
          createElement(
            "span",
            null,
            "Keys: Arrow* 10% · Shift+Arrow* 2% · +/- Zoom · Home/0 Reset · Drag: Pan · Shift+Drag: Box Zoom · Wheel: Zoom",
          ),
          createElement(
            "span",
            { className: "osa-gesture-state" },
            fontReady ? "FONT: TRACEKIT INTER" : "FONT: SYSTEM",
          ),
        ),
      ),

      // Narrow-viewport drawer dismissal backdrop (hidden on desktop)
      createElement("button", {
        type: "button",
        className: "osa-drawer-backdrop",
        "data-open": String(isNarrowViewport && rackOpen),
        "aria-label": "Close instrument controls",
        tabIndex: -1,
        onClick: () => {
          setRackOpen(false);
          announce("Instrument controls drawer closed");
        },
      }),

      // Right Precision Instrument Rack
      createElement(
        "aside",
        {
          id: "osa-inspector-rack",
          className: "osa-rack",
          "aria-label": "Instrument controls and accessibility inspector",
          "aria-hidden": !rackOpen,
          "data-open": String(rackOpen),
        },
        createElement(
          "div",
          { className: "rack-scroll" },

          // Section 1: Signal Scenario
          createElement(
            "section",
            { className: "rack-section" },
            createElement(
              "div",
              { className: "rack-section-head" },
              createElement("h2", { className: "rack-section-title" }, "1. Signal Scenario"),
              createElement("span", { className: "rack-section-meta" }, currentScenario.shortBadge),
            ),
            createElement(
              "div",
              {
                role: "toolbar",
                "aria-label": "Optical signal scenario",
                className: "tk-toolbar-grid-2",
              },
              SCENARIO_ORDER.map((id) => {
                const item = SCENARIOS[id];
                return createElement(
                  "button",
                  {
                    key: id,
                    type: "button",
                    className: "tk-btn tk-btn-scenario",
                    "aria-pressed": scenarioId === id,
                    onClick: () => {
                      selectScenario(id);
                    },
                  },
                  createElement("span", { className: "tk-btn-scenario-title" }, item.label),
                  createElement("span", { className: "tk-btn-scenario-sub" }, item.shortBadge),
                );
              }),
            ),
            createElement(
              "div",
              { className: "rack-spec-strip" },
              createElement("span", { className: "rack-spec-tag" }, currentScenario.standardRef),
              createElement("span", { className: "rack-spec-tag" }, currentScenario.instrumentProfile),
            ),
            createElement(
              "div",
              { className: "tk-control-row" },
              createElement("span", { className: "tk-control-label" }, "Y-Axis Power Unit (Same Spectrum)"),
              createElement(
                "div",
                {
                  role: "toolbar",
                  "aria-label": "Y-axis power scale unit",
                  className: "tk-toolbar-grid-2",
                },
                createElement(
                  "button",
                  {
                    type: "button",
                    className: "tk-btn",
                    "aria-pressed": yScaleMode === "dbm",
                    onClick: () => {
                      setYScaleMode("dbm");
                    },
                  },
                  "dBm (Linear)",
                ),
                createElement(
                  "button",
                  {
                    type: "button",
                    className: "tk-btn",
                    "aria-pressed": yScaleMode === "mw-log",
                    onClick: () => {
                      setYScaleMode("mw-log");
                    },
                  },
                  "mW (Log10)",
                ),
              ),
            ),
            createElement("p", { className: "rack-summary" }, currentScenario.summary),
            scenarioId === "fbg-1550"
              ? createElement(
                  "button",
                  {
                    type: "button",
                    className: "tk-btn tk-btn-accent",
                    onClick: zoomPrecision1550,
                  },
                  "Inspect 4.0 pm π-Notch (1550.0001 nm)",
                )
              : scenarioId === "live-60hz"
                ? createElement(
                    "button",
                    {
                      type: "button",
                      className: "tk-btn",
                      "aria-pressed": liveStreaming,
                      onClick: toggleLiveStreaming,
                    },
                    liveStreaming ? "Pause 60 Hz Acquisition" : "Resume 60 Hz Acquisition",
                  )
                : null,
          ),

          // Section 2: Sample Density & Hysteresis Deadband
          createElement(
            "section",
            { className: "rack-section" },
            createElement(
              "div",
              { className: "rack-section-head" },
              createElement(
                "label",
                { htmlFor: "osa-sample-slider", className: "rack-section-title" },
                "2. Sample Density",
              ),
              createElement(
                "span",
                { className: "rack-section-meta" },
                sampleCount.toLocaleString("en-US"),
              ),
            ),
            createElement(
              "div",
              { className: "tk-slider-wrap" },
              createElement("input", {
                id: "osa-sample-slider",
                type: "range",
                className: "tk-slider",
                min: MIN_SAMPLES,
                max: MAX_SAMPLES,
                step: SAMPLE_STEP,
                value: sampleCount,
                "aria-valuetext": formatSampleText(sampleCount),
                style: sliderStyle,
                onChange: (event: ChangeEvent<HTMLInputElement>) => {
                  updateSampleCount(Number(event.target.value));
                },
              }),
              createElement(
                "div",
                { className: "tk-deadband-scale", "aria-hidden": "true" },
                createElement(
                  "div",
                  { className: "tk-deadband-bar" },
                  createElement("div", { className: "tk-deadband-zone" }),
                ),
                createElement(
                  "div",
                  { className: "tk-deadband-ticks" },
                  createElement("span", null, "10k"),
                  createElement("span", { className: "tk-deadband-ticks-mid" }, "64k ⇄ 80k deadband"),
                  createElement("span", null, "250k"),
                ),
              ),
            ),
            createElement(
              "div",
              {
                role: "toolbar",
                "aria-label": "Sample count presets",
                className: "tk-toolbar-grid-6",
              },
              SAMPLE_PRESETS.map((preset) =>
                createElement(
                  "button",
                  {
                    key: preset,
                    type: "button",
                    className: "tk-btn",
                    "aria-pressed": sampleCount === preset,
                    onClick: () => {
                      updateSampleCount(preset);
                      announce(`Sample count set to ${preset.toLocaleString("en-US")}`);
                    },
                  },
                  formatPresetChip(preset),
                ),
              ),
            ),
          ),

          // Section 3: Engine, Decimation, Split Compare & Worker
          createElement(
            "section",
            { className: "rack-section" },
            createElement(
              "div",
              { className: "rack-section-head" },
              createElement("h2", { className: "rack-section-title" }, "3. Engine & Interaction"),
              createElement("span", { className: "rack-section-meta" }, activeEngineKind.toUpperCase()),
            ),
            createElement(
              "div",
              { className: "tk-control-row" },
              createElement(
                "span",
                { className: "tk-control-label" },
                splitCompare ? "Engine Mode (Pinned in Split)" : "Engine Mode",
              ),
              createElement(
                "div",
                {
                  role: "toolbar",
                  "aria-label": "Engine selection mode",
                  className: "tk-toolbar-grid-3",
                },
                (
                  [
                    ["auto", "Auto"],
                    ["canvas2d", "Canvas2D"],
                    ["webgl2", "WebGL2"],
                  ] as const
                ).map(([modeVal, label]) =>
                  createElement(
                    "button",
                    {
                      key: modeVal,
                      type: "button",
                      className: "tk-btn",
                      "aria-pressed": engineMode === modeVal,
                      onClick: () => {
                        setEngineMode(modeVal);
                        announce(
                          splitCompare
                            ? `Engine mode set to ${label} (applies in Single view)`
                            : `Engine mode set to ${label}`,
                        );
                      },
                    },
                    label,
                  ),
                ),
              ),
            ),
            createElement(
              "div",
              { className: "tk-control-row" },
              createElement(
                "span",
                { className: "tk-control-label" },
                splitCompare ? "Decimation Kernel (Pinned in Split)" : "Decimation Kernel",
              ),
              createElement(
                "div",
                {
                  role: "toolbar",
                  "aria-label": "Decimation algorithm",
                  className: "tk-toolbar-grid-3",
                },
                (
                  [
                    ["native", "Native"],
                    ["lttb", "LTTB"],
                    ["min-max", "Min-Max"],
                  ] as const
                ).map(([choice, label]) =>
                  createElement(
                    "button",
                    {
                      key: choice,
                      type: "button",
                      className: "tk-btn",
                      "aria-pressed": decimationChoice === choice,
                      onClick: () => {
                        setDecimationChoice(choice);
                        announce(
                          splitCompare
                            ? `Decimation kernel set to ${label} (applies in Single view)`
                            : `Decimation kernel set to ${label}`,
                        );
                      },
                    },
                    label,
                  ),
                ),
              ),
            ),
            createElement(
              "div",
              { className: "tk-control-row" },
              createElement("span", { className: "tk-control-label" }, "Primary Drag Tool"),
              createElement(
                "div",
                {
                  role: "toolbar",
                  "aria-label": "Pointer drag mode",
                  className: "tk-toolbar-grid-2",
                },
                (
                  [
                    ["pan", "Pan"],
                    ["box-zoom", "Box Zoom"],
                  ] as const
                ).map(([toolVal, label]) =>
                  createElement(
                    "button",
                    {
                      key: toolVal,
                      type: "button",
                      className: "tk-btn",
                      "aria-pressed": dragMode === toolVal,
                      onClick: () => {
                        setDragMode(toolVal);
                        announce(`Primary drag tool set to ${label}`);
                      },
                    },
                    label,
                  ),
                ),
              ),
            ),
            createElement(
              "div",
              { className: "tk-control-row" },
              createElement(
                "span",
                { className: "tk-control-label" },
                "Comparison View (Dual Echo Guard)",
              ),
              createElement(
                "div",
                {
                  role: "toolbar",
                  "aria-label": "Single or split comparison viewport",
                  className: "tk-toolbar-grid-2",
                },
                createElement(
                  "button",
                  {
                    type: "button",
                    className: "tk-btn",
                    "aria-pressed": !splitCompare,
                    onClick: () => {
                      setSplitCompare(false);
                      announce("Switched to single full-bleed viewport");
                    },
                  },
                  "Single",
                ),
                createElement(
                  "button",
                  {
                    type: "button",
                    className: "tk-btn",
                    "aria-pressed": splitCompare,
                    onClick: () => {
                      setSplitCompare(true);
                      announce("Switched to Split Compare: WebGL2 Min-Max vs Canvas2D LTTB synced");
                    },
                  },
                  "Split Compare",
                ),
              ),
            ),
            createElement(
              "div",
              { className: "tk-control-row" },
              createElement("span", { className: "tk-control-label" }, "Off-Main-Thread Worker"),
              createElement(
                "div",
                {
                  role: "toolbar",
                  "aria-label": "Web Worker decimation pipeline",
                  className: "tk-toolbar-grid-2",
                },
                createElement(
                  "button",
                  {
                    type: "button",
                    className: "tk-btn",
                    "aria-pressed": !workerEnabled,
                    onClick: () => {
                      setWorkerPipelineEnabled(false);
                    },
                  },
                  "Main Thread",
                ),
                createElement(
                  "button",
                  {
                    type: "button",
                    className: "tk-btn",
                    "aria-pressed": workerEnabled,
                    onClick: () => {
                      setWorkerPipelineEnabled(true);
                    },
                  },
                  "Web Worker",
                ),
              ),
            ),
          ),

          // Section 4: Accessibility & Keyboard Inspector
          createElement(
            "section",
            { className: "rack-section" },
            createElement(
              "div",
              { className: "rack-section-head" },
              createElement("h2", { className: "rack-section-title" }, "4. A11y & Keyboard Inspector"),
              createElement("span", { className: "rack-section-meta" }, "STEP 11.5"),
            ),
            createElement(A11yInspector, {
              viewerHostRef,
              lastReason: lastA11yReason,
              revision: payloadRevision,
              domain,
              onFocusChart: handleFocusChart,
            }),
          ),

          // Section 5: GPU Context Recovery & Publication / Raw Export
          createElement(
            "section",
            { className: "rack-section" },
            createElement(
              "div",
              { className: "rack-section-head" },
              createElement("h2", { className: "rack-section-title" }, "5. GPU Recovery & Export"),
              createElement("span", { className: "rack-section-meta" }, glStatusText),
            ),
            createElement(
              "div",
              {
                role: "toolbar",
                "aria-label": "GPU recovery and viewport actions",
                className: "tk-toolbar-grid-2",
              },
              createElement(
                "button",
                {
                  type: "button",
                  className: `tk-btn ${
                    contextLostState
                      ? "tk-btn-emerald"
                      : isWebGL2
                        ? "tk-btn-danger"
                        : "tk-btn-action"
                  }`,
                  "aria-disabled": !isWebGL2,
                  onClick: toggleGlContextLoss,
                },
                contextLostState ? "Restore GL Context" : "Lose GL Context",
              ),
              createElement(
                "button",
                {
                  type: "button",
                  className: "tk-btn tk-btn-action",
                  onClick: resetView,
                },
                "Reset View",
              ),
            ),
            createElement(
              "div",
              { className: "tk-control-row" },
              createElement(
                "span",
                { className: "tk-control-label" },
                "Visible Window Export (Raw & Vector)",
              ),
              createElement(
                "div",
                {
                  role: "toolbar",
                  "aria-label": "Export vector and raw data",
                  className: "tk-toolbar-grid-4",
                },
                createElement(
                  "button",
                  {
                    type: "button",
                    className: "tk-btn tk-btn-accent",
                    onClick: handleExportSvg,
                  },
                  "SVG",
                ),
                createElement(
                  "button",
                  {
                    type: "button",
                    className: "tk-btn tk-btn-action",
                    onClick: handleExportCsv,
                  },
                  "CSV",
                ),
                createElement(
                  "button",
                  {
                    type: "button",
                    className: "tk-btn tk-btn-action",
                    onClick: () => {
                      handleExportNpy("x");
                    },
                  },
                  ".npy X",
                ),
                createElement(
                  "button",
                  {
                    type: "button",
                    className: "tk-btn tk-btn-action",
                    onClick: () => {
                      handleExportNpy("y");
                    },
                  },
                  ".npy Y",
                ),
              ),
            ),
          ),

          // Section 6: React Engine & Worker Telemetry
          createElement(
            "section",
            { className: "rack-section" },
            createElement(
              "div",
              { className: "rack-section-head" },
              createElement("h2", { className: "rack-section-title" }, "6. Engine & Worker Probe"),
              createElement("span", { className: "rack-section-meta" }, "REACT 19"),
            ),
            createElement(
              "div",
              { className: "tk-diag-grid" },
              createElement(
                "div",
                { className: "tk-diag-cell" },
                createElement("span", { className: "tk-diag-key" }, "Active Canvases"),
                createElement("span", { className: "tk-diag-val" }, String(activeCanvasCount)),
              ),
              createElement(
                "div",
                { className: "tk-diag-cell" },
                createElement("span", { className: "tk-diag-key" }, "Engine Switches"),
                createElement("span", { className: "tk-diag-val" }, String(engineSwitchCount)),
              ),
              createElement(
                "div",
                { className: "tk-diag-cell" },
                createElement("span", { className: "tk-diag-key" }, "GL Context"),
                createElement("span", { className: "tk-diag-val", "data-ok": glStatusTone }, glStatusText),
              ),
              createElement(
                "div",
                { className: "tk-diag-cell" },
                createElement("span", { className: "tk-diag-key" }, "Worker Port"),
                createElement(
                  "span",
                  { className: "tk-diag-val", "data-ok": workerEnabled ? "true" : "warn" },
                  workerEnabled ? `${workerHealthLabel} · ${workerBacking}` : "OFF",
                ),
              ),
              createElement(
                "div",
                { className: "tk-diag-cell" },
                createElement("span", { className: "tk-diag-key" }, "Worker Out Pts"),
                createElement(
                  "span",
                  { className: "tk-diag-val" },
                  workerEnabled && workerOutCount > 0 ? String(workerOutCount) : "--",
                ),
              ),
              createElement(
                "div",
                { className: "tk-diag-cell" },
                createElement("span", { className: "tk-diag-key" }, "Hysteresis Band"),
                createElement("span", { className: "tk-diag-val" }, hysteresisBand),
              ),
            ),
          ),
        ),
      ),
    ),

    // Live announcement region outside toolbars for workbench control confirmations
    createElement("p", { role: "status", className: "sr-status" }, statusAnnouncement),
  );
}
