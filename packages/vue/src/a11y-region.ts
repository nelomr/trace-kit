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
  defineComponent,
  h,
  onBeforeUnmount,
  shallowRef,
  watch,
  type PropType,
  type VNodeChild,
} from "vue";
import { domainsEqual, unwrapOptional } from "./domain-sync.js";
import type { SpectrumA11yOptions, SpectrumEngineHandle } from "./types.js";

const DEFAULT_DEBOUNCE_MS = 300;
const KEYBOARD_HINT =
  " Use arrow keys to pan, Shift+arrow for fine pan, plus and minus to zoom, Home or 0 to reset.";

/**
 * Module-level frozen visually-hidden (`sr-only`) inline style object.
 * Requires zero external CSS imports while remaining exposed to assistive technologies.
 */
const SR_ONLY_STYLE = /*#__PURE__*/ Object.freeze({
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

/** Non-reactive status bus shared between `TraceSpectrumViewer` callbacks and `A11yRegion`. */
export interface A11yStatusRef {
  reason: ViewportMutationReason | undefined;
  contextRestored: boolean;
}

interface A11yViewSnapshot {
  readonly projection: A11yTableProjection;
  readonly liveAnnouncement: string;
}

function defaultSetTimeout(callback: () => void, ms: number): number {
  return Number(globalThis.setTimeout(callback, ms));
}

function defaultClearTimeout(handle: number): void {
  globalThis.clearTimeout(handle);
}

function resolveDebounceMs(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) {
    return DEFAULT_DEBOUNCE_MS;
  }
  return Math.max(0, Math.floor(raw));
}

function resolveSource(
  data: SpectrumDataPayload | null | undefined,
  traces: TraceCollection | null | undefined,
): A11yTableSource | null {
  const rawTraces = unwrapOptional(traces);
  if (rawTraces !== undefined) return rawTraces;
  const rawData = unwrapOptional(data);
  if (rawData !== undefined) return rawData;
  return null;
}

function buildTableOptions(options: SpectrumA11yOptions | undefined): A11yTableOptions {
  if (options === undefined) return {};
  return {
    ...(options.maxRows !== undefined ? { maxRows: options.maxRows } : {}),
    ...(options.xLabel !== undefined ? { xLabel: options.xLabel } : {}),
    ...(options.yLabel !== undefined ? { yLabel: options.yLabel } : {}),
    ...(options.xPrecision !== undefined ? { xPrecision: options.xPrecision } : {}),
    ...(options.yPrecision !== undefined ? { yPrecision: options.yPrecision } : {}),
  };
}

function formatYCell(row: A11yTableRow, heterogeneousYUnits: boolean): string {
  const unitTrimmed = row.yUnit.trim();
  const unitSuffix =
    !row.isGap && heterogeneousYUnits && unitTrimmed.length > 0 ? ` ${unitTrimmed}` : "";
  const noteSuffix = row.note.length > 0 ? ` (${row.note})` : "";
  return `${row.yText}${unitSuffix}${noteSuffix}`;
}

/**
 * Isolated internal Vue 3 accessibility subtree rendering `[data-trace-kit-a11y]`,
 * `[data-trace-kit-a11y-summary]`, debounced polite `[data-trace-kit-a11y-live]`, and
 * frozen inline `sr-only` `[data-trace-kit-a11y-table]`.
 *
 * Uses `shallowRef` and shallow watchers exclusively (no deep watchers, Vue 3.4+ compatible),
 * and stays frozen during 60 Hz Path A streaming and active gestures.
 */
export const A11yRegion = /*#__PURE__*/ defineComponent({
  name: "TraceKitA11yRegion",
  props: {
    handle: {
      type: Object as PropType<SpectrumEngineHandle>,
      required: true,
    },
    data: {
      type: Object as PropType<SpectrumDataPayload | null | undefined>,
      default: undefined,
    },
    traces: {
      type: Object as PropType<TraceCollection | null | undefined>,
      default: undefined,
    },
    revision: {
      type: Number as PropType<number | undefined>,
      default: undefined,
    },
    domain: {
      type: Object as PropType<ViewportDomain | undefined>,
      default: undefined,
    },
    options: {
      type: Object as PropType<SpectrumA11yOptions | undefined>,
      default: undefined,
    },
    summaryId: {
      type: String as PropType<string | undefined>,
      default: undefined,
    },
    keyboardActive: {
      type: Boolean,
      default: true,
    },
    lastStatusRef: {
      type: Object as PropType<A11yStatusRef>,
      required: true,
    },
  },
  setup(props) {
    const initialDomain = unwrapOptional(props.domain);
    let hasExplicitDomain = initialDomain !== undefined;

    function computeProjection(domainWindow: A11yDomainWindow | undefined): A11yTableProjection {
      const source = resolveSource(props.data, props.traces);
      return projectA11yTable(source, domainWindow, buildTableOptions(props.options));
    }

    // Synchronous deterministic initial projection with empty live text guarantees
    // byte-identical Node SSR output and zero-warning client hydration.
    const snapshotRef = shallowRef<A11yViewSnapshot>(
      Object.freeze({
        projection: computeProjection(initialDomain),
        liveAnnouncement: "",
      }),
    );

    let pendingTimerId: number | null = null;
    let activeClearTimeout: ((handle: number) => void) | null = null;
    let pendingRefresh = false;
    let pendingUrgent = false;
    let pendingIncludeLive = false;
    let disposed = false;

    function clearPendingTimer(): void {
      if (pendingTimerId === null) return;
      const id = pendingTimerId;
      const clearFn = activeClearTimeout ?? defaultClearTimeout;
      pendingTimerId = null;
      activeClearTimeout = null;
      clearFn(id);
    }

    function commitSnapshot(emitLive: boolean): void {
      const activeDomain = hasExplicitDomain
        ? (unwrapOptional(props.handle.domain.value) ?? unwrapOptional(props.domain))
        : unwrapOptional(props.domain);
      const projection = computeProjection(activeDomain);

      let liveAnnouncement = snapshotRef.value.liveAnnouncement;
      if (emitLive && props.options?.liveAnnouncements !== false) {
        const status: A11yLiveStatus = {
          activeKind: props.handle.activeKind.value,
          contextLost: props.handle.contextLost.value,
          contextRestored: props.lastStatusRef.contextRestored,
          webgl2Fallback: props.handle.webgl2Fallback.value,
          reason: props.lastStatusRef.reason,
        };
        liveAnnouncement = formatA11yDomainSummary(projection, status);
        props.lastStatusRef.contextRestored = false;
        props.lastStatusRef.reason = undefined;
      } else if (props.options?.liveAnnouncements === false) {
        liveAnnouncement = "";
        props.lastStatusRef.contextRestored = false;
        props.lastStatusRef.reason = undefined;
      }

      snapshotRef.value = Object.freeze({
        projection,
        liveAnnouncement,
      });
    }

    function scheduleRefresh(urgent: boolean, includeLive: boolean): void {
      if (disposed) return;

      pendingIncludeLive = pendingIncludeLive || includeLive;
      const effectiveUrgent = urgent || pendingUrgent;

      if (!effectiveUrgent && props.handle.gestureState.value !== "idle") {
        pendingRefresh = true;
        clearPendingTimer();
        return;
      }

      clearPendingTimer();
      pendingRefresh = false;
      pendingUrgent = effectiveUrgent;

      const delay = effectiveUrgent ? 0 : resolveDebounceMs(props.options?.debounceMs);
      const setTimer = props.options?.setTimeout ?? defaultSetTimeout;
      const clearTimer = props.options?.clearTimeout ?? defaultClearTimeout;
      const onTimer = (): void => {
        pendingTimerId = null;
        activeClearTimeout = null;
        if (disposed) return;
        if (!effectiveUrgent && props.handle.gestureState.value !== "idle") {
          pendingRefresh = true;
          return;
        }
        const shouldEmitLive = pendingIncludeLive;
        pendingIncludeLive = false;
        pendingUrgent = false;
        commitSnapshot(shouldEmitLive);
      };

      activeClearTimeout = clearTimer;
      pendingTimerId = setTimer(onTimer, delay);
    }

    // Shallow watcher 1: engine/interaction reactive metadata (excludes sampleCount so
    // continuous 60 Hz Path A streaming triggers 0 refreshes and 0 DOM mutations).
    watch(
      [
        props.handle.isReady,
        props.handle.domain,
        props.handle.gestureState,
        props.handle.activeKind,
        props.handle.contextLost,
        props.handle.webgl2Fallback,
      ],
      (
        [nextReady, nextDomain, nextGesture, nextKind, nextContextLost, nextFallback],
        [prevReady, prevDomain, prevGesture, prevKind, prevContextLost, prevFallback],
      ) => {
        const domainChanged = !domainsEqual(nextDomain, prevDomain);
        const contextChanged = nextContextLost !== prevContextLost;
        const fallbackChanged = nextFallback !== prevFallback;
        const engineChanged = nextKind !== prevKind || fallbackChanged;

        // Guard initial !prevReady && nextReady mount transition (e.g. when useSpectrumEngine
        // populates initial trace/payload extent on onMounted for uncontrolled viewers):
        // refresh the table projection silently, only announcing when contextLost or
        // webgl2Fallback is active.
        if (!prevReady && nextReady) {
          if (unwrapOptional(props.domain) !== undefined) {
            hasExplicitDomain = true;
          }
          const urgentContext = nextContextLost || contextChanged;
          const includeLive = urgentContext || nextFallback;
          if (domainChanged || engineChanged || includeLive) {
            scheduleRefresh(urgentContext, includeLive);
          }
          return;
        }

        if (domainChanged) {
          hasExplicitDomain = true;
        }

        const includeLive = fallbackChanged || domainChanged || contextChanged;

        if (nextGesture !== "idle") {
          if (domainChanged || engineChanged) {
            pendingRefresh = true;
            pendingIncludeLive = pendingIncludeLive || includeLive;
          }
          if (contextChanged) {
            pendingUrgent = true;
            scheduleRefresh(true, true);
            return;
          }
          clearPendingTimer();
          return;
        }

        if (contextChanged) {
          scheduleRefresh(true, true);
          return;
        }

        const gestureJustSettled = prevGesture !== "idle" && nextGesture === "idle";
        if (domainChanged || engineChanged || (gestureJustSettled && (pendingRefresh || pendingUrgent))) {
          scheduleRefresh(pendingUrgent, includeLive);
        }
      },
    );

    // Shallow watcher 2: discrete prop changes (data, traces, revision, controlled domain,
    // and primitive projection options). Strictly shallow.
    watch(
      () =>
        [
          props.data,
          props.traces,
          props.revision,
          props.domain,
          props.options?.maxRows,
          props.options?.xLabel,
          props.options?.yLabel,
          props.options?.xPrecision,
          props.options?.yPrecision,
        ] as const,
      (
        [
          nextData,
          nextTraces,
          nextRevision,
          nextPropDomain,
          nextMaxRows,
          nextXLabel,
          nextYLabel,
          nextXPrecision,
          nextYPrecision,
        ],
        [
          prevData,
          prevTraces,
          prevRevision,
          prevPropDomain,
          prevMaxRows,
          prevXLabel,
          prevYLabel,
          prevXPrecision,
          prevYPrecision,
        ],
      ) => {
        const rawNextDomain = unwrapOptional(nextPropDomain);
        const rawPrevDomain = unwrapOptional(prevPropDomain);
        const domainChanged =
          rawNextDomain !== rawPrevDomain &&
          (rawNextDomain === undefined ||
            rawPrevDomain === undefined ||
            !domainsEqual(rawNextDomain, rawPrevDomain));

        const projectionInputsChanged =
          nextData !== prevData ||
          nextTraces !== prevTraces ||
          nextRevision !== prevRevision ||
          nextMaxRows !== prevMaxRows ||
          nextXLabel !== prevXLabel ||
          nextYLabel !== prevYLabel ||
          nextXPrecision !== prevXPrecision ||
          nextYPrecision !== prevYPrecision;

        if (domainChanged || projectionInputsChanged) {
          if (domainChanged && rawNextDomain !== undefined) {
            hasExplicitDomain = true;
          }
          scheduleRefresh(false, domainChanged);
        }
      },
    );

    onBeforeUnmount(() => {
      disposed = true;
      clearPendingTimer();
    });

    return () => {
      const snapshot = snapshotRef.value;
      const projection = snapshot.projection;
      const summaryText = props.keyboardActive
        ? `${projection.caption}${KEYBOARD_HINT}`
        : projection.caption;

      const children: VNodeChild[] = [
        h(
          "p",
          {
            "data-trace-kit-a11y-summary": "",
            ...(props.summaryId !== undefined ? { id: props.summaryId } : {}),
          },
          summaryText,
        ),
      ];

      if (props.options?.liveAnnouncements !== false) {
        children.push(
          h(
            "div",
            {
              "data-trace-kit-a11y-live": "",
              "aria-live": "polite",
              "aria-atomic": "true",
              style: SR_ONLY_STYLE,
            },
            snapshot.liveAnnouncement,
          ),
        );
      }

      if (props.options?.includeTable !== false) {
        const headerCells = projection.columns.map((col) => h("th", { scope: "col" }, col));
        const bodyRows = projection.rows.map((row) => {
          const cells: VNodeChild[] = [];
          if (projection.hasTraceColumn) {
            cells.push(h("td", null, row.traceId));
          }
          cells.push(h("td", null, row.xText));
          cells.push(h("td", null, formatYCell(row, projection.summary.heterogeneousYUnits)));
          return h("tr", null, cells);
        });

        children.push(
          h(
            "div",
            {
              "data-trace-kit-a11y-table": "",
              style: SR_ONLY_STYLE,
            },
            [
              h("table", null, [
                h("caption", null, projection.caption),
                h("thead", null, [h("tr", null, headerCells)]),
                h("tbody", null, bodyRows),
              ]),
            ],
          ),
        );
      }

      return h(
        "div",
        {
          "data-trace-kit-a11y": "",
          style: SR_ONLY_STYLE,
        },
        children,
      );
    };
  },
});
