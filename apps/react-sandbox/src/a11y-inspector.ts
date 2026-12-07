import type { ViewportDomain } from "@nmdevs/trace-kit-renderers/controller";
import {
  createElement,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

export interface A11yDomSnapshot {
  readonly liveText: string;
  readonly caption: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly gapRowCount: number;
}

export interface A11yAnnouncementEntry {
  readonly id: number;
  readonly reason: string;
  readonly text: string;
}

export interface A11yInspectorProps {
  readonly viewerHostRef: RefObject<HTMLElement | null>;
  readonly lastReason: string;
  readonly revision: number;
  readonly domain: ViewportDomain;
  readonly onFocusChart: () => void;
  readonly historyLimit?: number;
}

const KEYBOARD_SHORTCUTS: readonly (readonly [string, string])[] = Object.freeze([
  ["Arrow*", "Pan 10%"],
  ["Shift+Arrow*", "Fine pan 2%"],
  ["+ / =", "Zoom in 0.8x"],
  ["- / _", "Zoom out 1.25x"],
  ["Home / 0", "Reset view"],
  ["Esc", "Cancel drag"],
]);

const EMPTY_SNAPSHOT: A11yDomSnapshot = Object.freeze({
  liveText: "",
  caption: "",
  columns: Object.freeze([]),
  rows: Object.freeze([]),
  gapRowCount: 0,
});

function readPrimaryViewerA11yDom(host: HTMLElement | null): A11yDomSnapshot {
  if (host === null) return EMPTY_SNAPSHOT;
  const viewer = host.querySelector<HTMLElement>("[data-trace-kit-viewer]");
  if (viewer === null) return EMPTY_SNAPSHOT;

  const liveEl = viewer.querySelector<HTMLElement>("[data-trace-kit-a11y-live]");
  const tableWrap = viewer.querySelector<HTMLElement>("[data-trace-kit-a11y-table]");

  const liveText = (liveEl?.textContent ?? "").trim();
  const caption = (tableWrap?.querySelector("caption")?.textContent ?? "").trim();

  const columns = Array.from(tableWrap?.querySelectorAll("thead th") ?? []).map((th) =>
    (th.textContent ?? "").trim(),
  );

  let gapRowCount = 0;
  const rows = Array.from(tableWrap?.querySelectorAll("tbody tr") ?? []).map((tr) => {
    const cells = Array.from(tr.querySelectorAll("td")).map((td) => (td.textContent ?? "").trim());
    if (
      cells.some((cell) => cell === "Gap" || cell.includes("gap") || cell.includes("missing"))
    ) {
      gapRowCount += 1;
    }
    return cells;
  });

  return {
    liveText,
    caption,
    columns,
    rows,
    gapRowCount,
  };
}

function snapshotsEqual(a: A11yDomSnapshot, b: A11yDomSnapshot): boolean {
  if (
    a.liveText !== b.liveText ||
    a.caption !== b.caption ||
    a.gapRowCount !== b.gapRowCount ||
    a.columns.length !== b.columns.length ||
    a.rows.length !== b.rows.length
  ) {
    return false;
  }
  for (let i = 0; i < a.columns.length; i += 1) {
    if (a.columns[i] !== b.columns[i]) return false;
  }
  for (let r = 0; r < a.rows.length; r += 1) {
    const rowA = a.rows[r]!;
    const rowB = b.rows[r]!;
    if (rowA.length !== rowB.length) return false;
    for (let c = 0; c < rowA.length; c += 1) {
      if (rowA[c] !== rowB[c]) return false;
    }
  }
  return true;
}

/**
 * Pure-TypeScript React 19 Accessibility & Keyboard Inspector panel.
 * Observes the primary `<TraceSpectrumViewer>`'s `[data-trace-kit-a11y-live]` and
 * `[data-trace-kit-a11y-table]` DOM nodes via `MutationObserver` and renders a live
 * visible mirror alongside the keyboard shortcut legend and a Focus Chart action.
 */
export function A11yInspector(props: A11yInspectorProps): ReactNode {
  const { viewerHostRef, lastReason, revision, domain, onFocusChart, historyLimit = 4 } = props;

  const [snapshot, setSnapshot] = useState<A11yDomSnapshot>(EMPTY_SNAPSHOT);
  const [history, setHistory] = useState<readonly A11yAnnouncementEntry[]>([]);
  const lastLiveTextRef = useRef<string>("");
  const lastReasonRef = useRef<string>(lastReason);
  const historySeqRef = useRef<number>(0);

  lastReasonRef.current = lastReason;

  useEffect(() => {
    const syncFromDom = (): void => {
      const next = readPrimaryViewerA11yDom(viewerHostRef.current);
      setSnapshot((prev) => (snapshotsEqual(prev, next) ? prev : next));

      if (next.liveText.length > 0 && next.liveText !== lastLiveTextRef.current) {
        lastLiveTextRef.current = next.liveText;
        historySeqRef.current += 1;
        const entry: A11yAnnouncementEntry = {
          id: historySeqRef.current,
          reason: lastReasonRef.current,
          text: next.liveText,
        };
        setHistory((prev) => [entry, ...prev].slice(0, historyLimit));
      }
    };

    syncFromDom();

    const host = viewerHostRef.current;
    if (host === null || typeof MutationObserver === "undefined") {
      return;
    }

    const observer = new MutationObserver(() => {
      syncFromDom();
    });
    observer.observe(host, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    return () => {
      observer.disconnect();
    };
  }, [viewerHostRef, revision, domain.xMin, domain.xMax, domain.yMin, domain.yMax, historyLimit]);

  const recentHistory = history.slice(1);

  return createElement(
    "div",
    {
      className: "a11y-inspector",
      "data-a11y-inspector": "",
    },
    createElement(
      "div",
      { className: "a11y-inspector-actions" },
      createElement(
        "button",
        {
          type: "button",
          className: "tk-btn tk-btn-accent",
          "data-a11y-focus-chart": "",
          onClick: onFocusChart,
        },
        "Focus Chart (Test Keyboard)",
      ),
      createElement(
        "span",
        {
          className: "a11y-reason-badge",
          "data-a11y-inspector-reason": "",
          title: "Last viewport mutation reason",
        },
        lastReason,
      ),
    ),

    // Live polite announcement box mirroring [data-trace-kit-a11y-live]
    createElement(
      "div",
      { className: "a11y-live-box" },
      createElement(
        "div",
        { className: "a11y-live-head" },
        createElement("span", { className: "tk-control-label" }, 'aria-live="polite"'),
        createElement(
          "span",
          { className: "rack-spec-tag" },
          `${snapshot.rows.length} rows`,
        ),
      ),
      createElement(
        "p",
        {
          className: "a11y-live-text",
          "data-a11y-inspector-live": "",
        },
        snapshot.liveText.length > 0
          ? snapshot.liveText
          : "Awaiting settled keyboard, pan/zoom, or GPU event…",
      ),
      recentHistory.length > 0
        ? createElement(
            "ul",
            {
              className: "a11y-history-list",
              "aria-label": "Recent polite announcements",
            },
            recentHistory.map((item) =>
              createElement(
                "li",
                { key: item.id, className: "a11y-history-item" },
                `[${item.reason}] ${item.text}`,
              ),
            ),
          )
        : null,
    ),

    // Keyboard shortcut legend
    createElement(
      "div",
      { className: "tk-control-row" },
      createElement("span", { className: "tk-control-label" }, "Keyboard Navigation Shortcuts"),
      createElement(
        "div",
        { className: "a11y-kbd-grid" },
        KEYBOARD_SHORTCUTS.map(([keys, desc]) =>
          createElement(
            "div",
            { key: keys, className: "a11y-kbd-row" },
            createElement("kbd", { className: "a11y-kbd-key" }, keys),
            createElement("span", { className: "a11y-kbd-desc" }, desc),
          ),
        ),
      ),
    ),

    // Synchronized sr-only table preview mirroring [data-trace-kit-a11y-table]
    createElement(
      "div",
      { className: "tk-control-row" },
      createElement(
        "div",
        { className: "a11y-live-head" },
        createElement("span", { className: "tk-control-label" }, "sr-only Table Mirror"),
        snapshot.gapRowCount > 0
          ? createElement(
              "span",
              { className: "a11y-gap-badge" },
              `${snapshot.gapRowCount} gap ${snapshot.gapRowCount === 1 ? "row" : "rows"}`,
            )
          : null,
      ),
      createElement(
        "div",
        { className: "a11y-table-wrap" },
        createElement(
          "div",
          {
            className: "a11y-table-caption",
            "data-a11y-inspector-caption": "",
          },
          snapshot.caption.length > 0 ? snapshot.caption : "No active projection.",
        ),
        createElement(
          "div",
          { className: "a11y-table-scroll" },
          createElement(
            "table",
            {
              className: "a11y-table-preview",
              "data-a11y-inspector-table": "",
            },
            createElement(
              "thead",
              null,
              createElement(
                "tr",
                null,
                snapshot.columns.map((col, idx) =>
                  createElement("th", { key: idx, scope: "col" }, col),
                ),
              ),
            ),
            createElement(
              "tbody",
              null,
              snapshot.rows.map((cells, rIdx) =>
                createElement(
                  "tr",
                  { key: rIdx },
                  cells.map((cell, cIdx) => createElement("td", { key: cIdx }, cell)),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}
