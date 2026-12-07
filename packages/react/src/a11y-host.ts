import {
  formatA11yDomainSummary,
  projectA11yTable,
  type A11yDomainWindow,
  type A11yLiveStatus,
  type A11yTableOptions,
  type A11yTableProjection,
  type A11yTableRow,
  type A11yTableSource,
  type SpectrumDataPayload,
  type TraceCollection,
} from "@nmdevs/trace-kit-core";
import type { ViewportDomain, ViewportMutationReason } from "@nmdevs/trace-kit-renderers/controller";
import {
  createElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { domainsEqual } from "./domain-sync.js";
import type { SpectrumA11yOptions, SpectrumEngineSnapshot } from "./types.js";

/** Default outer container accessible label matching `@nmdevs/trace-kit-vue` 1:1. */
export const DEFAULT_A11Y_LABEL = "Spectrum chart";

/** Default outer container role description matching `@nmdevs/trace-kit-vue` 1:1. */
export const DEFAULT_A11Y_ROLE_DESCRIPTION = "interactive spectrum chart";

const DEFAULT_A11Y_DEBOUNCE_MS = 300;
const KEYBOARD_SUMMARY_HINT =
  " Use arrow keys to pan, Shift+arrow for fine pan, plus and minus to zoom, Home or 0 to reset.";

/**
 * Module-level frozen visually-hidden (`sr-only`) inline style object.
 * Requires zero external CSS imports while remaining exposed to assistive technology.
 */
export const SR_ONLY_STYLE: CSSProperties = /*#__PURE__*/ Object.freeze({
  position: "absolute",
  width: "1px",
  height: "1px",
  padding: "0",
  margin: "-1px",
  overflow: "hidden",
  clip: "rect(0, 0, 0, 0)",
  clipPath: "inset(50%)",
  whiteSpace: "nowrap",
  border: "0",
});

/** Mutable ref-backed runtime status forwarded from `TraceSpectrumViewer` without parent re-renders. */
export interface A11yRuntimeStatus {
  reason: ViewportMutationReason | undefined;
  contextRestored: boolean;
}

/** Lightweight callback bus notifying `<A11yHost>` of mutation reasons and context transitions. */
export interface A11yStatusBus {
  readonly latest: A11yRuntimeStatus;
  readonly notify: (urgent?: boolean) => void;
  readonly subscribe: (listener: (urgent: boolean) => void) => () => void;
}

/** Creates a lightweight non-reactive status bus owned by a viewer ref. */
export function createA11yStatusBus(): A11yStatusBus {
  const latest: A11yRuntimeStatus = {
    reason: undefined,
    contextRestored: false,
  };
  const listeners = new Set<(urgent: boolean) => void>();

  return {
    latest,
    notify(urgent = false): void {
      for (const listener of listeners) {
        listener(urgent);
      }
    },
    subscribe(listener: (urgent: boolean) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export interface A11yHostProps {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => SpectrumEngineSnapshot;
  readonly getServerSnapshot: () => SpectrumEngineSnapshot;
  readonly statusBus: A11yStatusBus;
  readonly data: SpectrumDataPayload | null | undefined;
  readonly traces: TraceCollection | null | undefined;
  readonly revision: number | undefined;
  readonly domain: ViewportDomain | undefined;
  readonly options: SpectrumA11yOptions | undefined;
  readonly summaryId: string | undefined;
  readonly keyboardEnabled: boolean;
}

interface A11yViewSnapshot {
  readonly projection: A11yTableProjection;
  readonly liveAnnouncement: string;
}

interface A11yStore {
  snapshot: A11yViewSnapshot;
  readonly serverSnapshot: A11yViewSnapshot;
  readonly listeners: Set<() => void>;
  latestProps: A11yHostProps;
  timerHandle: number | null;
  activeClearTimeout: ((handle: number) => void) | null;
  pendingIncludeLive: boolean;
  pendingContextRestored: boolean;
  dirtyDuringGesture: boolean;
  useLiveDomain: boolean;
  lastEngineSnap: SpectrumEngineSnapshot;
  lastCommittedDomain: ViewportDomain;
  mountedPropsInitialized: boolean;
  prevData: SpectrumDataPayload | null | undefined;
  prevTraces: TraceCollection | null | undefined;
  prevRevision: number | undefined;
  prevDomain: ViewportDomain | undefined;
  prevMaxRows: number | undefined;
  prevXLabel: string | undefined;
  prevYLabel: string | undefined;
  prevXPrecision: number | undefined;
  prevYPrecision: number | undefined;
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => A11yViewSnapshot;
  readonly getServerSnapshot: () => A11yViewSnapshot;
  readonly cancelTimer: () => void;
  readonly scheduleFlush: (urgent: boolean, includeLive: boolean) => void;
  readonly handleEngineUpdate: () => void;
  readonly handleStatusSignal: (urgent: boolean) => void;
}

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function defaultSetTimeout(callback: () => void, ms: number): number {
  return Number(globalThis.setTimeout(callback, ms));
}

function defaultClearTimeout(handle: number): void {
  globalThis.clearTimeout(handle);
}

function resolveA11ySource(
  data: SpectrumDataPayload | null | undefined,
  traces: TraceCollection | null | undefined,
): A11yTableSource | null {
  if (data !== null && data !== undefined) return data;
  if (traces !== null && traces !== undefined) return traces;
  return null;
}

function buildTableOptions(opts: SpectrumA11yOptions | undefined): A11yTableOptions {
  if (opts === undefined) return {};
  return {
    ...(opts.maxRows !== undefined ? { maxRows: opts.maxRows } : {}),
    ...(opts.xLabel !== undefined ? { xLabel: opts.xLabel } : {}),
    ...(opts.yLabel !== undefined ? { yLabel: opts.yLabel } : {}),
    ...(opts.xPrecision !== undefined ? { xPrecision: opts.xPrecision } : {}),
    ...(opts.yPrecision !== undefined ? { yPrecision: opts.yPrecision } : {}),
  };
}

function computeProjection(
  props: A11yHostProps,
  domainWindow: A11yDomainWindow | null,
): A11yTableProjection {
  return projectA11yTable(
    resolveA11ySource(props.data, props.traces),
    domainWindow,
    buildTableOptions(props.options),
  );
}

function formatYCell(row: A11yTableRow, heterogeneousYUnits: boolean): string {
  const trimmedUnit = row.yUnit.trim();
  const unitSuffix =
    !row.isGap && heterogeneousYUnits && trimmedUnit.length > 0 ? ` ${trimmedUnit}` : "";
  const noteSuffix = row.note.length > 0 ? ` (${row.note})` : "";
  return `${row.yText}${unitSuffix}${noteSuffix}`;
}

function resolveDebounceMs(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) {
    return DEFAULT_A11Y_DEBOUNCE_MS;
  }
  return Math.max(0, Math.floor(raw));
}

function createA11yStore(initialProps: A11yHostProps): A11yStore {
  const initialProjection = computeProjection(initialProps, initialProps.domain ?? null);
  const initialSnapshot: A11yViewSnapshot = Object.freeze({
    projection: initialProjection,
    liveAnnouncement: "",
  });

  const initialEngineSnap = initialProps.getServerSnapshot();
  const listeners = new Set<() => void>();

  const cancelTimer = (): void => {
    if (store.timerHandle !== null) {
      const clearFn = store.activeClearTimeout ?? defaultClearTimeout;
      const handle = store.timerHandle;
      store.timerHandle = null;
      store.activeClearTimeout = null;
      clearFn(handle);
    }
  };

  const commitFlush = (): void => {
    const p = store.latestProps;
    const snap = p.getSnapshot();
    const isUrgentContext =
      snap.contextLost || store.pendingContextRestored || p.statusBus.latest.contextRestored;

    if (!isUrgentContext && snap.gestureState !== "idle") {
      store.dirtyDuringGesture = true;
      return;
    }

    const domainWindow: A11yDomainWindow | null = store.useLiveDomain
      ? snap.domain
      : (p.domain ?? null);
    const nextProjection = computeProjection(p, domainWindow);

    let nextLiveAnnouncement = store.snapshot.liveAnnouncement;
    if (store.pendingIncludeLive && p.options?.liveAnnouncements !== false) {
      const contextRestored = store.pendingContextRestored || p.statusBus.latest.contextRestored;
      const reason = p.statusBus.latest.reason;
      const liveStatus: A11yLiveStatus = {
        activeKind: snap.activeKind,
        ...(snap.contextLost ? { contextLost: true } : {}),
        ...(contextRestored ? { contextRestored: true } : {}),
        ...(snap.webgl2Fallback ? { webgl2Fallback: true } : {}),
        ...(reason !== undefined ? { reason } : {}),
      };
      nextLiveAnnouncement = formatA11yDomainSummary(nextProjection, liveStatus);
      store.pendingContextRestored = false;
      p.statusBus.latest.contextRestored = false;
      p.statusBus.latest.reason = undefined;
    } else if (p.options?.liveAnnouncements === false) {
      store.pendingContextRestored = false;
      p.statusBus.latest.contextRestored = false;
      p.statusBus.latest.reason = undefined;
    }

    store.pendingIncludeLive = false;
    store.dirtyDuringGesture = false;
    store.lastCommittedDomain = snap.domain;

    store.snapshot = Object.freeze({
      projection: nextProjection,
      liveAnnouncement: nextLiveAnnouncement,
    });

    for (const listener of listeners) {
      listener();
    }
  };

  const scheduleFlush = (urgent: boolean, includeLive: boolean): void => {
    const p = store.latestProps;
    const snap = p.getSnapshot();

    if (!urgent && snap.gestureState !== "idle") {
      cancelTimer();
      store.dirtyDuringGesture = true;
      if (includeLive) {
        store.pendingIncludeLive = true;
      }
      return;
    }

    cancelTimer();
    if (includeLive) {
      store.pendingIncludeLive = true;
    }

    const setTimer = p.options?.setTimeout ?? defaultSetTimeout;
    const clearTimer = p.options?.clearTimeout ?? defaultClearTimeout;
    const delay = urgent ? 0 : resolveDebounceMs(p.options?.debounceMs);

    store.activeClearTimeout = clearTimer;
    store.timerHandle = setTimer(() => {
      store.timerHandle = null;
      store.activeClearTimeout = null;
      commitFlush();
    }, delay);
  };

  const handleEngineUpdate = (): void => {
    const prev = store.lastEngineSnap;
    const next = store.latestProps.getSnapshot();
    store.lastEngineSnap = next;

    // 1. Urgent WebGL2 context loss / recovery transitions
    if (next.contextLost !== prev.contextLost) {
      if (!next.contextLost) {
        store.pendingContextRestored = true;
      }
      scheduleFlush(true, true);
      return;
    }

    // 2. WebGL2 fallback transition
    if (!prev.webgl2Fallback && next.webgl2Fallback) {
      scheduleFlush(false, true);
      return;
    }

    // 3. Healthy initial mount readiness transition: sync baseline without initial chatter
    if (!prev.isReady && next.isReady) {
      store.lastCommittedDomain = next.domain;
      if (store.latestProps.domain !== undefined) {
        store.useLiveDomain = true;
      }
      return;
    }

    // 4. Active pointer/wheel/pinch gesture: defer until gesture returns to "idle"
    if (next.gestureState !== "idle") {
      if (store.timerHandle !== null) {
        store.dirtyDuringGesture = true;
      }
      cancelTimer();
      if (!domainsEqual(next.domain, prev.domain)) {
        store.useLiveDomain = true;
        store.dirtyDuringGesture = true;
      }
      if (next.activeKind !== prev.activeKind) {
        store.dirtyDuringGesture = true;
      }
      return;
    }

    // 5. Settled domain mutation or gesture settle
    const gestureSettled = prev.gestureState !== "idle" && next.gestureState === "idle";
    const domainChanged =
      !domainsEqual(next.domain, prev.domain) ||
      !domainsEqual(next.domain, store.lastCommittedDomain);

    if (domainChanged) {
      store.useLiveDomain = true;
      scheduleFlush(false, true);
      return;
    }

    if (gestureSettled && store.dirtyDuringGesture) {
      scheduleFlush(false, false);
      return;
    }

    // 6. Discrete engine kind transition (intentionally omits sampleCount so Path A
    // streaming with growing sampleCount remains frozen until pause/revision or settle)
    if (next.activeKind !== prev.activeKind) {
      scheduleFlush(false, false);
    }
  };

  const handleStatusSignal = (urgent: boolean): void => {
    const bus = store.latestProps.statusBus;
    if (urgent) {
      if (bus.latest.contextRestored) {
        store.pendingContextRestored = true;
      }
      scheduleFlush(true, true);
      return;
    }

    if (bus.latest.reason === "reset") {
      store.useLiveDomain = true;
      scheduleFlush(false, true);
    }
  };

  const store: A11yStore = {
    snapshot: initialSnapshot,
    serverSnapshot: initialSnapshot,
    listeners,
    latestProps: initialProps,
    timerHandle: null,
    activeClearTimeout: null,
    pendingIncludeLive: false,
    pendingContextRestored: false,
    dirtyDuringGesture: false,
    useLiveDomain: initialProps.domain !== undefined,
    lastEngineSnap: initialEngineSnap,
    lastCommittedDomain: initialEngineSnap.domain,
    mountedPropsInitialized: false,
    prevData: initialProps.data,
    prevTraces: initialProps.traces,
    prevRevision: initialProps.revision,
    prevDomain: initialProps.domain,
    prevMaxRows: initialProps.options?.maxRows,
    prevXLabel: initialProps.options?.xLabel,
    prevYLabel: initialProps.options?.yLabel,
    prevXPrecision: initialProps.options?.xPrecision,
    prevYPrecision: initialProps.options?.yPrecision,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot(): A11yViewSnapshot {
      return store.snapshot;
    },
    getServerSnapshot(): A11yViewSnapshot {
      return store.serverSnapshot;
    },
    cancelTimer,
    scheduleFlush,
    handleEngineUpdate,
    handleStatusSignal,
  };

  return store;
}

/**
 * Isolated accessibility host sibling rendered inside `[data-trace-kit-viewer]`.
 *
 * Subscribes exclusively via `useSyncExternalStore` over a ref-owned debounced external store
 * so 60 Hz Path A streaming and debounced table/live-region updates never re-render the outer
 * `<TraceSpectrumViewer />` or reconcile `[data-trace-kit-surface]`.
 */
export function A11yHost(props: A11yHostProps): ReactNode {
  const storeRef = useRef<A11yStore | null>(null);
  if (storeRef.current === null) {
    storeRef.current = createA11yStore(props);
  }
  const store = storeRef.current;

  const view = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );

  useIsomorphicLayoutEffect(() => {
    store.latestProps = props;
  });

  // Subscribe to engine metadata store & viewer status bus; tear down timers deterministically
  useEffect(() => {
    const snap = props.getSnapshot();
    const hadFallback = store.lastEngineSnap.webgl2Fallback;
    const hadContextLost = store.lastEngineSnap.contextLost;
    store.lastEngineSnap = snap;
    if (snap.isReady) {
      store.lastCommittedDomain = snap.domain;
    }

    if (snap.contextLost && !hadContextLost) {
      store.scheduleFlush(true, true);
    } else if (snap.webgl2Fallback && !hadFallback) {
      store.scheduleFlush(false, true);
    }

    const unsubEngine = props.subscribe(store.handleEngineUpdate);
    const unsubStatus = props.statusBus.subscribe(store.handleStatusSignal);

    return () => {
      unsubEngine();
      unsubStatus();
      store.cancelTimer();
    };
  }, [props.getSnapshot, props.statusBus, props.subscribe, store]);

  // Discrete prop updates (data, traces, revision, domain, table projection options)
  const maxRows = props.options?.maxRows;
  const xLabel = props.options?.xLabel;
  const yLabel = props.options?.yLabel;
  const xPrecision = props.options?.xPrecision;
  const yPrecision = props.options?.yPrecision;

  useEffect(() => {
    if (!store.mountedPropsInitialized) {
      store.mountedPropsInitialized = true;
      store.prevData = props.data;
      store.prevTraces = props.traces;
      store.prevRevision = props.revision;
      store.prevDomain = props.domain;
      store.prevMaxRows = maxRows;
      store.prevXLabel = xLabel;
      store.prevYLabel = yLabel;
      store.prevXPrecision = xPrecision;
      store.prevYPrecision = yPrecision;
      return;
    }

    const domainChanged =
      props.domain !== store.prevDomain &&
      (props.domain === undefined ||
        store.prevDomain === undefined ||
        !domainsEqual(props.domain, store.prevDomain));

    const projectionInputsChanged =
      props.data !== store.prevData ||
      props.traces !== store.prevTraces ||
      props.revision !== store.prevRevision ||
      maxRows !== store.prevMaxRows ||
      xLabel !== store.prevXLabel ||
      yLabel !== store.prevYLabel ||
      xPrecision !== store.prevXPrecision ||
      yPrecision !== store.prevYPrecision;

    store.prevData = props.data;
    store.prevTraces = props.traces;
    store.prevRevision = props.revision;
    store.prevDomain = props.domain;
    store.prevMaxRows = maxRows;
    store.prevXLabel = xLabel;
    store.prevYLabel = yLabel;
    store.prevXPrecision = xPrecision;
    store.prevYPrecision = yPrecision;

    if (domainChanged || projectionInputsChanged) {
      if (props.domain !== undefined) {
        store.useLiveDomain = true;
      }
      store.scheduleFlush(false, domainChanged);
    }
  }, [
    maxRows,
    props.data,
    props.domain,
    props.revision,
    props.traces,
    store,
    xLabel,
    xPrecision,
    yLabel,
    yPrecision,
  ]);

  const { projection, liveAnnouncement } = view;
  const summaryText = props.keyboardEnabled
    ? `${projection.caption}${KEYBOARD_SUMMARY_HINT}`
    : projection.caption;

  const summaryNode = createElement(
    "p",
    {
      key: "summary",
      "data-trace-kit-a11y-summary": "",
      ...(props.summaryId !== undefined ? { id: props.summaryId } : {}),
    },
    summaryText,
  );

  const liveNode =
    props.options?.liveAnnouncements !== false
      ? createElement(
          "div",
          {
            key: "live",
            "data-trace-kit-a11y-live": "",
            "aria-live": "polite",
            "aria-atomic": "true",
            style: SR_ONLY_STYLE,
          },
          liveAnnouncement,
        )
      : null;

  const includeTable = props.options?.includeTable !== false;
  let tableNode: ReactNode = null;
  if (includeTable) {
    const headerCells = projection.columns.map((col, idx) =>
      createElement("th", { key: idx, scope: "col" }, col),
    );
    const bodyRows = projection.rows.map((row, idx) => {
      const yCell = formatYCell(row, projection.summary.heterogeneousYUnits);
      const cells = projection.hasTraceColumn
        ? [
            createElement("td", { key: 0 }, row.traceId),
            createElement("td", { key: 1 }, row.xText),
            createElement("td", { key: 2 }, yCell),
          ]
        : [
            createElement("td", { key: 0 }, row.xText),
            createElement("td", { key: 1 }, yCell),
          ];
      return createElement("tr", { key: `${row.traceId}:${row.sampleIndex}:${idx}` }, cells);
    });

    tableNode = createElement(
      "div",
      {
        key: "table",
        "data-trace-kit-a11y-table": "",
        style: SR_ONLY_STYLE,
      },
      createElement(
        "table",
        null,
        createElement("caption", null, projection.caption),
        createElement("thead", null, createElement("tr", null, headerCells)),
        createElement("tbody", null, bodyRows),
      ),
    );
  }

  return createElement(
    "div",
    {
      "data-trace-kit-a11y": "",
      style: SR_ONLY_STYLE,
    },
    summaryNode,
    liveNode,
    tableNode,
  );
}
