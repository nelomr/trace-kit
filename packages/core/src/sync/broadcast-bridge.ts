/**
 * Pure ES2022, zero-DOM structural `BroadcastChannelLike` cross-tab bridge for `CrosshairSyncBus`.
 *
 * Enforces `originId` echo prevention, re-entrancy guarding, strict runtime validation of inbound
 * wire frames, and optional frame-coalesced outbound dispatch via `scheduleFlush` / `cancelFlush`.
 * Never accesses global `BroadcastChannel` or `globalThis`.
 */
import {
  allocateSourceId,
  type CrosshairSyncBus,
  type CrosshairSyncState,
  type RangeSyncPhase,
  type RangeSyncState,
} from "./sync-bus.js";

export interface BroadcastMessageEventLike {
  readonly data: unknown;
}

export interface BroadcastChannelLike {
  postMessage(message: unknown): void;
  addEventListener(
    type: "message",
    listener: (event: BroadcastMessageEventLike) => void,
  ): void;
  removeEventListener(
    type: "message",
    listener: (event: BroadcastMessageEventLike) => void,
  ): void;
  close?(): void;
}

export interface CrosshairWireEnvelope {
  readonly kind: "crosshair";
  readonly originId: string;
  readonly groupId: string;
  readonly active: boolean;
  readonly sourceId: string | null;
  readonly x: number;
  readonly y: number;
  readonly hasY: boolean;
}

export interface RangeWireEnvelope {
  readonly kind: "range";
  readonly originId: string;
  readonly groupId: string;
  readonly active: boolean;
  readonly phase: RangeSyncPhase;
  readonly sourceId: string | null;
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly hasY: boolean;
}

/** Discriminated wire protocol union for cross-tab crosshair and range synchronization. */
export type SyncWireEnvelope = CrosshairWireEnvelope | RangeWireEnvelope;

export interface BroadcastSyncOptions {
  /** Unique bridge origin identifier for echo filtering. Defaults to `allocateSourceId()`. */
  readonly originId?: string;
  /** Call `channel.close?.()` during `dispose()`. Default: `false` (caller retains channel ownership). */
  readonly closeOnDispose?: boolean;
  /** Coalescing scheduler for outbound `postMessage` (e.g. `requestAnimationFrame`). When omitted, flushes synchronously. */
  readonly scheduleFlush?: (flush: () => void) => number;
  /** Cancels a scheduled flush handle on `dispose()`. */
  readonly cancelFlush?: (handle: number) => void;
}

export interface BroadcastSyncBridge {
  readonly originId: string;
  readonly disposed: boolean;
  dispose(): void;
}

function isCrosshairWireEnvelope(data: unknown): data is CrosshairWireEnvelope {
  if (
    typeof data !== "object" ||
    data === null ||
    !("kind" in data) ||
    data.kind !== "crosshair" ||
    !("originId" in data) ||
    typeof data.originId !== "string" ||
    data.originId.length === 0 ||
    !("groupId" in data) ||
    typeof data.groupId !== "string" ||
    !("active" in data) ||
    typeof data.active !== "boolean" ||
    !("sourceId" in data) ||
    !("x" in data) ||
    typeof data.x !== "number" ||
    !("y" in data) ||
    typeof data.y !== "number" ||
    !("hasY" in data) ||
    typeof data.hasY !== "boolean"
  ) {
    return false;
  }

  if (data.active) {
    return (
      typeof data.sourceId === "string" &&
      data.sourceId.length > 0 &&
      Number.isFinite(data.x)
    );
  }
  return data.sourceId === null || typeof data.sourceId === "string";
}

function isRangeWireEnvelope(data: unknown): data is RangeWireEnvelope {
  if (
    typeof data !== "object" ||
    data === null ||
    !("kind" in data) ||
    data.kind !== "range" ||
    !("originId" in data) ||
    typeof data.originId !== "string" ||
    data.originId.length === 0 ||
    !("groupId" in data) ||
    typeof data.groupId !== "string" ||
    !("active" in data) ||
    typeof data.active !== "boolean" ||
    !("phase" in data) ||
    (data.phase !== "idle" && data.phase !== "brushing" && data.phase !== "committed") ||
    !("sourceId" in data) ||
    !("xMin" in data) ||
    typeof data.xMin !== "number" ||
    !("xMax" in data) ||
    typeof data.xMax !== "number" ||
    !("yMin" in data) ||
    typeof data.yMin !== "number" ||
    !("yMax" in data) ||
    typeof data.yMax !== "number" ||
    !("hasY" in data) ||
    typeof data.hasY !== "boolean"
  ) {
    return false;
  }

  if (data.active) {
    return (
      typeof data.sourceId === "string" &&
      data.sourceId.length > 0 &&
      (data.phase === "brushing" || data.phase === "committed") &&
      Number.isFinite(data.xMin) &&
      Number.isFinite(data.xMax) &&
      data.xMin !== data.xMax
    );
  }
  return data.sourceId === null || typeof data.sourceId === "string";
}

/**
 * Connects a `CrosshairSyncBus` to any structural `BroadcastChannelLike` transport with `originId`
 * echo filtering, re-entrancy guarding, and independent dual-channel coalesced outbound flushing.
 */
export function attachBroadcastSync(
  bus: CrosshairSyncBus,
  channel: BroadcastChannelLike,
  options?: BroadcastSyncOptions,
): BroadcastSyncBridge {
  const originId =
    options !== undefined && options.originId !== undefined && options.originId.length > 0
      ? options.originId
      : allocateSourceId();
  const closeOnDispose = options?.closeOnDispose === true;
  const scheduleFlush = options?.scheduleFlush;
  const cancelFlush = options?.cancelFlush;

  let disposed = false;
  let applyingRemote = false;

  let pendingHandle: number | null = null;

  let crosshairDirty = false;
  let pendingCrosshairActive = false;
  let pendingCrosshairSourceId: string | null = null;
  let pendingX = Number.NaN;
  let pendingY = Number.NaN;
  let pendingHasY = false;

  let rangeDirty = false;
  let pendingRangeActive = false;
  let pendingRangePhase: RangeSyncPhase = "idle";
  let pendingRangeSourceId: string | null = null;
  let pendingXMin = Number.NaN;
  let pendingXMax = Number.NaN;
  let pendingYMin = Number.NaN;
  let pendingYMax = Number.NaN;
  let pendingRangeHasY = false;

  function flushOutbound(): void {
    pendingHandle = null;
    if (disposed) {
      crosshairDirty = false;
      rangeDirty = false;
      return;
    }
    if (crosshairDirty) {
      crosshairDirty = false;
      const envelope: CrosshairWireEnvelope = {
        kind: "crosshair",
        originId,
        groupId: bus.groupId,
        active: pendingCrosshairActive,
        sourceId: pendingCrosshairSourceId,
        x: pendingX,
        y: pendingY,
        hasY: pendingHasY,
      };
      channel.postMessage(envelope);
    }
    if (rangeDirty) {
      rangeDirty = false;
      const envelope: RangeWireEnvelope = {
        kind: "range",
        originId,
        groupId: bus.groupId,
        active: pendingRangeActive,
        phase: pendingRangePhase,
        sourceId: pendingRangeSourceId,
        xMin: pendingXMin,
        xMax: pendingXMax,
        yMin: pendingYMin,
        yMax: pendingYMax,
        hasY: pendingRangeHasY,
      };
      channel.postMessage(envelope);
    }
  }

  function scheduleOrFlush(): void {
    if (scheduleFlush !== undefined) {
      if (pendingHandle === null) {
        pendingHandle = scheduleFlush(flushOutbound);
      }
      return;
    }
    flushOutbound();
  }

  function handleCrosshairUpdate(state: Readonly<CrosshairSyncState>): void {
    if (disposed || applyingRemote) {
      return;
    }
    pendingCrosshairActive = state.active;
    pendingCrosshairSourceId = state.sourceId;
    pendingX = state.x;
    pendingY = state.y;
    pendingHasY = state.hasY;
    crosshairDirty = true;
    scheduleOrFlush();
  }

  function handleRangeUpdate(state: Readonly<RangeSyncState>): void {
    if (disposed || applyingRemote) {
      return;
    }
    pendingRangeActive = state.active;
    pendingRangePhase = state.phase;
    pendingRangeSourceId = state.sourceId;
    pendingXMin = state.xMin;
    pendingXMax = state.xMax;
    pendingYMin = state.yMin;
    pendingYMax = state.yMax;
    pendingRangeHasY = state.hasY;
    rangeDirty = true;
    scheduleOrFlush();
  }

  function handleMessage(event: BroadcastMessageEventLike): void {
    if (disposed) {
      return;
    }
    const raw = event.data;
    if (isCrosshairWireEnvelope(raw)) {
      if (raw.originId === originId || raw.groupId !== bus.groupId) {
        return;
      }
      applyingRemote = true;
      try {
        if (raw.active) {
          // `isCrosshairWireEnvelope` already proved `raw.sourceId` is a non-empty string when active.
          bus.publishCrosshair(raw.sourceId as string, raw.x, raw.y, raw.hasY);
        } else if (raw.sourceId !== null && raw.sourceId.length > 0) {
          bus.clearCrosshair(raw.sourceId);
        } else {
          bus.clearCrosshair();
        }
      } finally {
        applyingRemote = false;
      }
      return;
    }

    if (isRangeWireEnvelope(raw)) {
      if (raw.originId === originId || raw.groupId !== bus.groupId) {
        return;
      }
      applyingRemote = true;
      try {
        if (raw.active) {
          // `isRangeWireEnvelope` already proved `raw.sourceId` is non-empty and `raw.phase` is non-idle.
          bus.publishRange(
            raw.sourceId as string,
            raw.xMin,
            raw.xMax,
            raw.yMin,
            raw.yMax,
            raw.hasY,
            raw.phase as Exclude<RangeSyncPhase, "idle">,
          );
        } else if (raw.sourceId !== null && raw.sourceId.length > 0) {
          bus.clearRange(raw.sourceId);
        } else {
          bus.clearRange();
        }
      } finally {
        applyingRemote = false;
      }
    }
  }

  const unsubscribeCrosshair = bus.subscribeCrosshair(handleCrosshairUpdate);
  const unsubscribeRange = bus.subscribeRange(handleRangeUpdate);
  channel.addEventListener("message", handleMessage);

  return {
    get originId(): string {
      return originId;
    },
    get disposed(): boolean {
      return disposed;
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      crosshairDirty = false;
      rangeDirty = false;
      if (pendingHandle !== null) {
        const handle = pendingHandle;
        pendingHandle = null;
        if (cancelFlush !== undefined) {
          cancelFlush(handle);
        }
      }
      unsubscribeCrosshair();
      unsubscribeRange();
      channel.removeEventListener("message", handleMessage);
      if (closeOnDispose && channel.close !== undefined) {
        channel.close();
      }
    },
  };
}
