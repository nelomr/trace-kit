/**
 * Pure ES2022, zero-DOM, zero-GC domain-space crosshair synchronization bus.
 *
 * Uses a copy-on-write flat listener array (allocating only on cold subscribe/unsubscribe) and a
 * single preallocated bus-owned `CrosshairSyncState` record mutated in place so hot-path
 * `publishCrosshair` and `clearCrosshair` calls execute with zero heap allocations and zero GC.
 *
 * Method names and `SyncChannelKind` are channel-scoped so Step 13.3 (`range-selection-events`)
 * can add `publishRange` / `clearRange` / `subscribeRange` / `getRangeState` additively on the
 * exact same bus instance without breaking Step 13 callers.
 */

/** Extensible sync channel discriminant (Step 13: "crosshair"; Step 13.3 adds "range"). */
export type SyncChannelKind = "crosshair";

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

export interface CrosshairSyncBusOptions {
  /** Optional logical sync group identifier. Default: `"default"`. */
  readonly groupId?: string;
}

export interface CrosshairSyncBus {
  readonly groupId: string;
  readonly disposed: boolean;
  readonly listenerCount: number;
  /** Returns the bus-owned live state view (zero-allocation; use `snapshotCrosshairState` to retain). */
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
  /** Clears active state (notifying active subscribers once), drops all listeners, and marks disposed. Idempotent. */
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

const EMPTY_LISTENERS: readonly CrosshairSyncListener[] = [];

let nextSourceCounter = 0;

function noopUnsubscribe(): void {
  // Intentionally empty; returned after bus disposal without allocating a closure.
}

function findListenerIndex(
  list: readonly CrosshairSyncListener[],
  target: CrosshairSyncListener,
): number {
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
 * Creates a pure ES2022, zero-DOM, zero-GC domain-space `CrosshairSyncBus`.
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

  let listeners: readonly CrosshairSyncListener[] = EMPTY_LISTENERS;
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
    dispose(): void {
      if (disposed) {
        return;
      }
      const wasActive = state.active;
      const current = listeners;
      disposed = true;
      listeners = EMPTY_LISTENERS;
      if (wasActive) {
        state.active = false;
        state.sourceId = null;
        state.x = Number.NaN;
        state.y = Number.NaN;
        state.hasY = false;
        state.seq += 1;
        for (let i = 0; i < current.length; i += 1) {
          current[i]!(state);
        }
      }
    },
  };
}
