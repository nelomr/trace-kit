import {
  attachBroadcastSync,
  type BroadcastSyncBridge,
  type BroadcastSyncOptions,
  type CrosshairSyncBus,
} from "@nmdevs/trace-kit-core";

/**
 * Connects a `CrosshairSyncBus` to a browser `BroadcastChannel` for cross-tab synchronization.
 *
 * Checks `typeof BroadcastChannel !== "undefined"` strictly at call time (zero module-scope
 * global access, safe under Node SSR) and returns `null` when unavailable. Defaults to
 * `closeOnDispose: true` and `requestAnimationFrame` / `cancelAnimationFrame` outbound coalescing.
 */
export function createBrowserBroadcastBridge(
  bus: CrosshairSyncBus,
  channelName?: string,
  options?: BroadcastSyncOptions,
): BroadcastSyncBridge | null {
  if (typeof BroadcastChannel === "undefined") {
    return null;
  }

  const resolvedName =
    channelName !== undefined && channelName.length > 0
      ? channelName
      : "trace-kit:sync:" + bus.groupId;

  const channel = new BroadcastChannel(resolvedName);

  const hasCustomScheduler = options?.scheduleFlush !== undefined;
  const hasRaf = typeof globalThis.requestAnimationFrame === "function";
  const hasCancelRaf = typeof globalThis.cancelAnimationFrame === "function";

  const scheduleFlush = hasCustomScheduler
    ? options.scheduleFlush
    : hasRaf
      ? (flush: () => void): number =>
          globalThis.requestAnimationFrame(() => {
            flush();
          })
      : undefined;

  const cancelFlush = hasCustomScheduler
    ? options.cancelFlush
    : hasRaf && hasCancelRaf
      ? (handle: number): void => {
          globalThis.cancelAnimationFrame(handle);
        }
      : undefined;

  return attachBroadcastSync(bus, channel, {
    ...(options?.originId !== undefined ? { originId: options.originId } : {}),
    closeOnDispose: options?.closeOnDispose ?? true,
    ...(scheduleFlush !== undefined ? { scheduleFlush } : {}),
    ...(cancelFlush !== undefined ? { cancelFlush } : {}),
  });
}
