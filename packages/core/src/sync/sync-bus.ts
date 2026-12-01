/**
 * Pure ES2022, zero-DOM, zero-GC domain-space crosshair and range synchronization bus.
 *
 * Uses copy-on-write flat listener arrays (allocating only on cold subscribe/unsubscribe) and
 * preallocated bus-owned `CrosshairSyncState` and `RangeSyncState` records mutated in place so
 * hot-path `publishCrosshair`, `clearCrosshair`, `publishRange`, and `clearRange` calls execute
 * with zero heap allocations and zero GC.
 */

/** Extensible sync channel discriminant (Step 13: "crosshair"; Step 13.3: "range"). */
export type SyncChannelKind = "crosshair" | "range";

/** Live crosshair state view owned by a `CrosshairSyncBus`. */
export interface CrosshairSyncState {
  readonly active: boolean;
  readonly sourceId: string | null;
  readonly x: number;
  readonly y: number;
  readonly hasY: boolean;
  readonly seq: number;
}

export type CrosshairSyncListener = (state: Readonly<CrosshairSyncState>) => void;

/** Lifecycle phase of a synchronized domain range selection. */
export type RangeSyncPhase = "idle" | "brushing" | "committed";

/** Live range selection state view owned by a `CrosshairSyncBus`. */
export interface RangeSyncState {
  readonly active: boolean;
  readonly phase: RangeSyncPhase;
  readonly sourceId: string | null;
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly hasY: boolean;
  readonly seq: number;
}

export type RangeSyncListener = (state: Readonly<RangeSyncState>) => void;

export interface CrosshairSyncBusOptions {
  /** Optional logical sync group identifier. Default: `"default"`. */
  readonly groupId?: string;
}

export interface CrosshairSyncBus {
  readonly groupId: string;
  readonly disposed: boolean;
  readonly listenerCount: number;
  readonly rangeListenerCount: number;
  /** Returns the bus-owned live crosshair state view (zero-allocation; use `snapshotCrosshairState` to retain). */
  getCrosshairState(): Readonly<CrosshairSyncState>;
  /** Publishes an active cursor in binary64 physical X (and optional Y). No-op if disposed, empty `sourceId`, or `!Number.isFinite(x)`. */
  publishCrosshair(sourceId: string, x: number, y?: number, hasY?: boolean): void;
  /**
   * Clears active crosshair state.
   * - When `sourceId` is provided: clears ONLY if `state.active && state.sourceId === sourceId`.
   * - When `sourceId` is omitted: unconditionally clears if `state.active`.
   */
  clearCrosshair(sourceId?: string): void;
  /** Subscribes to crosshair updates. Duplicate registration of the same listener is a no-op; returns idempotent unsubscribe. */
  subscribeCrosshair(listener: CrosshairSyncListener): () => void;
  /** Returns the bus-owned live range state view (zero-allocation; use `snapshotRangeState` to retain). */
  getRangeState(): Readonly<RangeSyncState>;
  /**
   * Publishes a normalized binary64 physical range `[xMin, xMax]` (and optional `[yMin, yMax]`).
   * Auto-normalizes inverted bounds so `xMin < xMax` (and `yMin < yMax` when `hasY`).
   * No-op if disposed, empty `sourceId`, non-finite X bounds, or degenerate `xMin === xMax`.
   */
  publishRange(
    sourceId: string,
    xMin: number,
    xMax: number,
    yMin?: number,
    yMax?: number,
    hasY?: boolean,
    phase?: Exclude<RangeSyncPhase, "idle">,
  ): void;
  /**
   * Clears active range state.
   * - When `sourceId` is provided: clears ONLY if `rangeState.active && rangeState.sourceId === sourceId`.
   * - When `sourceId` is omitted: unconditionally clears if `rangeState.active`.
   */
  clearRange(sourceId?: string): void;
  /** Subscribes to range updates. Duplicate registration of the same listener is a no-op; returns idempotent unsubscribe. */
  subscribeRange(listener: RangeSyncListener): () => void;
  /** Clears active crosshair and range states (notifying active subscribers once per channel), drops all listeners, and marks disposed. Idempotent. */
  dispose(): void;
}

interface MutableCrosshairSyncState {
  active: boolean;
  sourceId: string | null;
  x: number;
  y: number;
  hasY: boolean;
  seq: number;
}

interface MutableRangeSyncState {
  active: boolean;
  phase: RangeSyncPhase;
  sourceId: string | null;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  hasY: boolean;
  seq: number;
}

const EMPTY_LISTENERS: readonly CrosshairSyncListener[] = [];
const EMPTY_RANGE_LISTENERS: readonly RangeSyncListener[] = [];

let nextSourceCounter = 0;

function noopUnsubscribe(): void {
  // Intentionally empty; returned after bus disposal without allocating a closure.
}

function findListenerIndex<T>(list: readonly T[], target: T): number {
  for (let i = 0; i < list.length; i += 1) {
    if (list[i] === target) {
      return i;
    }
  }
  return -1;
}

/**
 * Allocates a deterministic, monotonic, SSR-safe sync source identifier without touching `crypto`
 * or browser globals.
 */
export function allocateSourceId(): string {
  nextSourceCounter += 1;
  return "tk-sync-" + String(nextSourceCounter);
}

/**
 * Returns a fresh plain object copy detached from the bus's reusable `CrosshairSyncState` view.
 * Cold-path helper for callers that retain state across subsequent `publishCrosshair` calls.
 */
export function snapshotCrosshairState(
  state: Readonly<CrosshairSyncState>,
): CrosshairSyncState {
  return {
    active: state.active,
    sourceId: state.sourceId,
    x: state.x,
    y: state.y,
    hasY: state.hasY,
    seq: state.seq,
  };
}

/**
 * Returns a fresh plain object copy detached from the bus's reusable `RangeSyncState` view.
 * Cold-path helper for callers that retain range state across subsequent `publishRange` calls.
 */
export function snapshotRangeState(state: Readonly<RangeSyncState>): RangeSyncState {
  return {
    active: state.active,
    phase: state.phase,
    sourceId: state.sourceId,
    xMin: state.xMin,
    xMax: state.xMax,
    yMin: state.yMin,
    yMax: state.yMax,
    hasY: state.hasY,
    seq: state.seq,
  };
}

/**
 * Creates a pure ES2022, zero-DOM, zero-GC domain-space `CrosshairSyncBus` supporting both
 * crosshair and range channels.
 */
export function createCrosshairSyncBus(options?: CrosshairSyncBusOptions): CrosshairSyncBus {
  const groupId =
    options !== undefined && options.groupId !== undefined && options.groupId.length > 0
      ? options.groupId
      : "default";

  const state: MutableCrosshairSyncState = {
    active: false,
    sourceId: null,
    x: Number.NaN,
    y: Number.NaN,
    hasY: false,
    seq: 0,
  };

  const rangeState: MutableRangeSyncState = {
    active: false,
    phase: "idle",
    sourceId: null,
    xMin: Number.NaN,
    xMax: Number.NaN,
    yMin: Number.NaN,
    yMax: Number.NaN,
    hasY: false,
    seq: 0,
  };

  let listeners: readonly CrosshairSyncListener[] = EMPTY_LISTENERS;
  let rangeListeners: readonly RangeSyncListener[] = EMPTY_RANGE_LISTENERS;
  let disposed = false;

  function removeListener(target: CrosshairSyncListener): void {
    if (disposed) {
      return;
    }
    const idx = findListenerIndex(listeners, target);
    if (idx === -1) {
      return;
    }
    const len = listeners.length;
    if (len === 1) {
      listeners = EMPTY_LISTENERS;
      return;
    }
    const next = new Array<CrosshairSyncListener>(len - 1);
    for (let i = 0; i < idx; i += 1) {
      next[i] = listeners[i]!;
    }
    for (let i = idx + 1; i < len; i += 1) {
      next[i - 1] = listeners[i]!;
    }
    listeners = next;
  }

  function removeRangeListener(target: RangeSyncListener): void {
    if (disposed) {
      return;
    }
    const idx = findListenerIndex(rangeListeners, target);
    if (idx === -1) {
      return;
    }
    const len = rangeListeners.length;
    if (len === 1) {
      rangeListeners = EMPTY_RANGE_LISTENERS;
      return;
    }
    const next = new Array<RangeSyncListener>(len - 1);
    for (let i = 0; i < idx; i += 1) {
      next[i] = rangeListeners[i]!;
    }
    for (let i = idx + 1; i < len; i += 1) {
      next[i - 1] = rangeListeners[i]!;
    }
    rangeListeners = next;
  }

  return {
    get groupId(): string {
      return groupId;
    },
    get disposed(): boolean {
      return disposed;
    },
    get listenerCount(): number {
      return listeners.length;
    },
    get rangeListenerCount(): number {
      return rangeListeners.length;
    },
    getCrosshairState(): Readonly<CrosshairSyncState> {
      return state;
    },
    publishCrosshair(sourceId: string, x: number, y?: number, hasY?: boolean): void {
      if (disposed || sourceId.length === 0 || !Number.isFinite(x)) {
        return;
      }
      const yIsFinite = y !== undefined && Number.isFinite(y);
      const effectiveHasY = hasY === undefined ? yIsFinite : hasY && yIsFinite;
      state.active = true;
      state.sourceId = sourceId;
      state.x = x;
      state.y = effectiveHasY ? (y as number) : Number.NaN;
      state.hasY = effectiveHasY;
      state.seq += 1;

      const current = listeners;
      for (let i = 0; i < current.length; i += 1) {
        current[i]!(state);
      }
    },
    clearCrosshair(sourceId?: string): void {
      if (disposed || !state.active) {
        return;
      }
      if (sourceId !== undefined && state.sourceId !== sourceId) {
        return;
      }
      state.active = false;
      state.sourceId = null;
      state.x = Number.NaN;
      state.y = Number.NaN;
      state.hasY = false;
      state.seq += 1;

      const current = listeners;
      for (let i = 0; i < current.length; i += 1) {
        current[i]!(state);
      }
    },
    subscribeCrosshair(listener: CrosshairSyncListener): () => void {
      if (disposed) {
        return noopUnsubscribe;
      }
      if (findListenerIndex(listeners, listener) === -1) {
        const len = listeners.length;
        const next = new Array<CrosshairSyncListener>(len + 1);
        for (let i = 0; i < len; i += 1) {
          next[i] = listeners[i]!;
        }
        next[len] = listener;
        listeners = next;
      }
      let active = true;
      return () => {
        if (!active) {
          return;
        }
        active = false;
        removeListener(listener);
      };
    },
    getRangeState(): Readonly<RangeSyncState> {
      return rangeState;
    },
    publishRange(
      sourceId: string,
      xMin: number,
      xMax: number,
      yMin?: number,
      yMax?: number,
      hasY?: boolean,
      phase?: Exclude<RangeSyncPhase, "idle">,
    ): void {
      if (
        disposed ||
        sourceId.length === 0 ||
        !Number.isFinite(xMin) ||
        !Number.isFinite(xMax) ||
        xMin === xMax
      ) {
        return;
      }
      const loX = xMin < xMax ? xMin : xMax;
      const hiX = xMin < xMax ? xMax : xMin;
      const yValid =
        yMin !== undefined &&
        yMax !== undefined &&
        Number.isFinite(yMin) &&
        Number.isFinite(yMax) &&
        yMin !== yMax;
      const effectiveHasY = hasY === undefined ? yValid : hasY && yValid;
      const effectivePhase: Exclude<RangeSyncPhase, "idle"> =
        phase === "brushing" ? "brushing" : "committed";

      rangeState.active = true;
      rangeState.phase = effectivePhase;
      rangeState.sourceId = sourceId;
      rangeState.xMin = loX;
      rangeState.xMax = hiX;
      if (effectiveHasY) {
        const y0 = yMin as number;
        const y1 = yMax as number;
        rangeState.yMin = y0 < y1 ? y0 : y1;
        rangeState.yMax = y0 < y1 ? y1 : y0;
      } else {
        rangeState.yMin = Number.NaN;
        rangeState.yMax = Number.NaN;
      }
      rangeState.hasY = effectiveHasY;
      rangeState.seq += 1;

      const current = rangeListeners;
      for (let i = 0; i < current.length; i += 1) {
        current[i]!(rangeState);
      }
    },
    clearRange(sourceId?: string): void {
      if (disposed || !rangeState.active) {
        return;
      }
      if (sourceId !== undefined && rangeState.sourceId !== sourceId) {
        return;
      }
      rangeState.active = false;
      rangeState.phase = "idle";
      rangeState.sourceId = null;
      rangeState.xMin = Number.NaN;
      rangeState.xMax = Number.NaN;
      rangeState.yMin = Number.NaN;
      rangeState.yMax = Number.NaN;
      rangeState.hasY = false;
      rangeState.seq += 1;

      const current = rangeListeners;
      for (let i = 0; i < current.length; i += 1) {
        current[i]!(rangeState);
      }
    },
    subscribeRange(listener: RangeSyncListener): () => void {
      if (disposed) {
        return noopUnsubscribe;
      }
      if (findListenerIndex(rangeListeners, listener) === -1) {
        const len = rangeListeners.length;
        const next = new Array<RangeSyncListener>(len + 1);
        for (let i = 0; i < len; i += 1) {
          next[i] = rangeListeners[i]!;
        }
        next[len] = listener;
        rangeListeners = next;
      }
      let active = true;
      return () => {
        if (!active) {
          return;
        }
        active = false;
        removeRangeListener(listener);
      };
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      const wasCrosshairActive = state.active;
      const currentCrosshair = listeners;
      const wasRangeActive = rangeState.active;
      const currentRange = rangeListeners;
      disposed = true;
      listeners = EMPTY_LISTENERS;
      rangeListeners = EMPTY_RANGE_LISTENERS;
      if (wasCrosshairActive) {
        state.active = false;
        state.sourceId = null;
        state.x = Number.NaN;
        state.y = Number.NaN;
        state.hasY = false;
        state.seq += 1;
        for (let i = 0; i < currentCrosshair.length; i += 1) {
          currentCrosshair[i]!(state);
        }
      }
      if (wasRangeActive) {
        rangeState.active = false;
        rangeState.phase = "idle";
        rangeState.sourceId = null;
        rangeState.xMin = Number.NaN;
        rangeState.xMax = Number.NaN;
        rangeState.yMin = Number.NaN;
        rangeState.yMax = Number.NaN;
        rangeState.hasY = false;
        rangeState.seq += 1;
        for (let i = 0; i < currentRange.length; i += 1) {
          currentRange[i]!(rangeState);
        }
      }
    },
  };
}
