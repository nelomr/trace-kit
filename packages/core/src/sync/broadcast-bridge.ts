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

/** Discriminated wire protocol union extensible by Step 13.3 (`| RangeWireEnvelope`). */
export type SyncWireEnvelope = CrosshairWireEnvelope;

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

/**
 * Connects a `CrosshairSyncBus` to any structural `BroadcastChannelLike` transport with `originId`
 * echo filtering, re-entrancy guarding, and optional coalesced outbound flushing.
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

  let dirty = false;
  let pendingHandle: number | null = null;
  let pendingActive = false;
  let pendingSourceId: string | null = null;
  let pendingX = Number.NaN;
  let pendingY = Number.NaN;
  let pendingHasY = false;

  function flushOutbound(): void {
    pendingHandle = null;
    if (disposed || !dirty) {
      dirty = false;
      return;
    }
    dirty = false;
    const envelope: CrosshairWireEnvelope = {
      kind: "crosshair",
      originId,
      groupId: bus.groupId,
      active: pendingActive,
      sourceId: pendingSourceId,
      x: pendingX,
      y: pendingY,
      hasY: pendingHasY,
    };
    channel.postMessage(envelope);
  }

  function handleBusUpdate(state: Readonly<CrosshairSyncState>): void {
    if (disposed || applyingRemote) {
      return;
    }
    pendingActive = state.active;
    pendingSourceId = state.sourceId;
    pendingX = state.x;
    pendingY = state.y;
    pendingHasY = state.hasY;
    dirty = true;

    if (scheduleFlush !== undefined) {
      if (pendingHandle === null) {
        pendingHandle = scheduleFlush(flushOutbound);
      }
      return;
    }
    flushOutbound();
  }

  function handleMessage(event: BroadcastMessageEventLike): void {
    if (disposed) {
      return;
    }
    const raw = event.data;
    if (!isCrosshairWireEnvelope(raw)) {
      return;
    }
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
  }

  const unsubscribeBus = bus.subscribeCrosshair(handleBusUpdate);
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
      dirty = false;
      if (pendingHandle !== null) {
        const handle = pendingHandle;
        pendingHandle = null;
        if (cancelFlush !== undefined) {
          cancelFlush(handle);
        }
      }
      unsubscribeBus();
      channel.removeEventListener("message", handleMessage);
      if (closeOnDispose && channel.close !== undefined) {
        channel.close();
      }
    },
  };
}
