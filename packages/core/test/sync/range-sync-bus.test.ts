import { describe, expect, it, vi } from "vitest";
import {
  createCrosshairSyncBus,
  snapshotCrosshairState,
  snapshotRangeState,
  type CrosshairSyncState,
  type RangeSyncState,
} from "../../src/sync/sync-bus.js";
import {
  attachBroadcastSync,
  type BroadcastChannelLike,
  type BroadcastMessageEventLike,
  type CrosshairWireEnvelope,
  type RangeWireEnvelope,
  type SyncWireEnvelope,
} from "../../src/sync/broadcast-bridge.js";

interface MockChannelPair {
  readonly chanA: BroadcastChannelLike & {
    readonly posted: unknown[];
    readonly listenerCount: () => number;
    readonly closeCalls: () => number;
    readonly deliverRaw: (data: unknown) => void;
  };
  readonly chanB: BroadcastChannelLike & {
    readonly posted: unknown[];
    readonly listenerCount: () => number;
    readonly closeCalls: () => number;
    readonly deliverRaw: (data: unknown) => void;
  };
}

function createPairedChannels(options?: { readonly echoToSender?: boolean }): MockChannelPair {
  const echoToSender = options?.echoToSender === true;

  function makeSide(getPeerListeners: () => Set<(event: BroadcastMessageEventLike) => void>) {
    const listeners = new Set<(event: BroadcastMessageEventLike) => void>();
    const posted: unknown[] = [];
    let closed = 0;

    const channel = {
      posted,
      listenerCount: () => listeners.size,
      closeCalls: () => closed,
      deliverRaw: (data: unknown) => {
        const event: BroadcastMessageEventLike = { data };
        for (const fn of [...listeners]) {
          fn(event);
        }
      },
      postMessage(message: unknown): void {
        posted.push(message);
        const event: BroadcastMessageEventLike = { data: message };
        for (const fn of [...getPeerListeners()]) {
          fn(event);
        }
        if (echoToSender) {
          for (const fn of [...listeners]) {
            fn(event);
          }
        }
      },
      addEventListener(
        _type: "message",
        listener: (event: BroadcastMessageEventLike) => void,
      ): void {
        listeners.add(listener);
      },
      removeEventListener(
        _type: "message",
        listener: (event: BroadcastMessageEventLike) => void,
      ): void {
        listeners.delete(listener);
      },
      close(): void {
        closed += 1;
      },
    };

    return { channel, listeners };
  }

  let bListeners = new Set<(event: BroadcastMessageEventLike) => void>();
  const sideA = makeSide(() => bListeners);
  const sideB = makeSide(() => sideA.listeners);
  bListeners = sideB.listeners;

  return { chanA: sideA.channel, chanB: sideB.channel };
}

describe("CrosshairSyncBus range channel", () => {
  it("initializes inactive range state and maintains independent listenerCount vs rangeListenerCount", () => {
    const bus = createCrosshairSyncBus({ groupId: "photonic" });

    const initial = bus.getRangeState();
    expect(initial.active).toBe(false);
    expect(initial.phase).toBe("idle");
    expect(initial.sourceId).toBeNull();
    expect(Number.isNaN(initial.xMin)).toBe(true);
    expect(Number.isNaN(initial.xMax)).toBe(true);
    expect(Number.isNaN(initial.yMin)).toBe(true);
    expect(Number.isNaN(initial.yMax)).toBe(true);
    expect(initial.hasY).toBe(false);
    expect(initial.seq).toBe(0);
    expect(bus.listenerCount).toBe(0);
    expect(bus.rangeListenerCount).toBe(0);

    const unsubCrosshair = bus.subscribeCrosshair(() => {});
    const unsubRange1 = bus.subscribeRange(() => {});
    const unsubRange2 = bus.subscribeRange(() => {});

    expect(bus.listenerCount).toBe(1);
    expect(bus.rangeListenerCount).toBe(2);

    unsubRange1();
    expect(bus.listenerCount).toBe(1);
    expect(bus.rangeListenerCount).toBe(1);

    unsubCrosshair();
    expect(bus.listenerCount).toBe(0);
    expect(bus.rangeListenerCount).toBe(1);

    unsubRange2();
    expect(bus.rangeListenerCount).toBe(0);
  });

  it("auto-normalizes inverted X/Y, delivers reusable live view, isolates channels, and keeps snapshotRangeState detached", () => {
    const bus = createCrosshairSyncBus({ groupId: "photonic" });
    const crosshairSpy = vi.fn();
    const rangeSpy = vi.fn();
    const seenRefs: Readonly<RangeSyncState>[] = [];
    const snapshots: RangeSyncState[] = [];

    bus.subscribeCrosshair(crosshairSpy);
    bus.subscribeRange((state) => {
      seenRefs.push(state);
      snapshots.push(snapshotRangeState(state));
    });
    bus.subscribeRange((state) => {
      seenRefs.push(state);
      rangeSpy(state.seq);
    });

    // Inverted X and inverted Y with explicit phase "brushing"
    bus.publishRange("chart-1", 1570, 1555, -10, -45, true, "brushing");
    expect(crosshairSpy).toHaveBeenCalledTimes(0);
    expect(rangeSpy).toHaveBeenCalledTimes(1);

    // Second publish with omitted Y, hasY: false, explicit "committed"
    bus.publishRange("chart-1", 1560, 1565, undefined, undefined, false, "committed");
    expect(crosshairSpy).toHaveBeenCalledTimes(0);
    expect(rangeSpy).toHaveBeenCalledTimes(2);

    const liveView = bus.getRangeState();
    expect(seenRefs).toHaveLength(4);
    for (const ref of seenRefs) {
      expect(ref).toBe(liveView);
    }

    // Snapshot 1 retains brushing normalized state detached from live view
    expect(snapshots[0]).toEqual({
      active: true,
      phase: "brushing",
      sourceId: "chart-1",
      xMin: 1555,
      xMax: 1570,
      yMin: -45,
      yMax: -10,
      hasY: true,
      seq: 1,
    });
    expect(snapshots[0]).not.toBe(liveView);

    // Live view after publish 2
    expect(liveView.active).toBe(true);
    expect(liveView.phase).toBe("committed");
    expect(liveView.sourceId).toBe("chart-1");
    expect(liveView.xMin).toBe(1560);
    expect(liveView.xMax).toBe(1565);
    expect(Number.isNaN(liveView.yMin)).toBe(true);
    expect(Number.isNaN(liveView.yMax)).toBe(true);
    expect(liveView.hasY).toBe(false);
    expect(liveView.seq).toBe(2);

    // Crosshair updates never trigger range listeners
    rangeSpy.mockClear();
    bus.publishCrosshair("chart-1", 1562, -20, true);
    bus.clearCrosshair("chart-1");
    expect(crosshairSpy).toHaveBeenCalledTimes(2);
    expect(rangeSpy).toHaveBeenCalledTimes(0);
  });

  it("defaults phase to 'committed' and normalizes Y fallback when omitted, non-finite, or degenerate", () => {
    const bus = createCrosshairSyncBus();

    // Omitted Y, hasY, phase -> phase defaults to "committed", hasY: false
    bus.publishRange("chart-a", 1550, 1560);
    expect(bus.getRangeState().phase).toBe("committed");
    expect(bus.getRangeState().hasY).toBe(false);
    expect(Number.isNaN(bus.getRangeState().yMin)).toBe(true);
    expect(Number.isNaN(bus.getRangeState().yMax)).toBe(true);

    // Valid finite unequal Y with omitted hasY -> defaults to hasY: true, normalized
    bus.publishRange("chart-a", 1550, 1560, -5, -40);
    expect(bus.getRangeState().hasY).toBe(true);
    expect(bus.getRangeState().yMin).toBe(-40);
    expect(bus.getRangeState().yMax).toBe(-5);
    expect(bus.getRangeState().phase).toBe("committed");

    // Explicit hasY: false overrides finite Y
    bus.publishRange("chart-a", 1550, 1560, -40, -5, false);
    expect(bus.getRangeState().hasY).toBe(false);
    expect(Number.isNaN(bus.getRangeState().yMin)).toBe(true);
    expect(Number.isNaN(bus.getRangeState().yMax)).toBe(true);

    // Degenerate yMin === yMax with hasY: true falls back to hasY: false / NaN
    bus.publishRange("chart-a", 1550, 1560, -20, -20, true);
    expect(bus.getRangeState().hasY).toBe(false);
    expect(Number.isNaN(bus.getRangeState().yMin)).toBe(true);
    expect(Number.isNaN(bus.getRangeState().yMax)).toBe(true);

    // Non-finite Y with hasY: true falls back to hasY: false / NaN
    bus.publishRange("chart-a", 1550, 1560, Number.NaN, -10, true);
    expect(bus.getRangeState().hasY).toBe(false);
    expect(Number.isNaN(bus.getRangeState().yMin)).toBe(true);
    expect(Number.isNaN(bus.getRangeState().yMax)).toBe(true);

    bus.publishRange("chart-a", 1550, 1560, -40, Number.POSITIVE_INFINITY, true);
    expect(bus.getRangeState().hasY).toBe(false);
    expect(Number.isNaN(bus.getRangeState().yMin)).toBe(true);
    expect(Number.isNaN(bus.getRangeState().yMax)).toBe(true);
  });

  it("rejects empty sourceId, non-finite xMin/xMax, and degenerate xMin === xMax as safe no-ops", () => {
    const bus = createCrosshairSyncBus();
    const spy = vi.fn();
    bus.subscribeRange(spy);

    bus.publishRange("chart-1", 1550, 1560);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockClear();

    bus.publishRange("chart-1", 1555, 1555);
    bus.publishRange("chart-1", Number.NaN, 1560);
    bus.publishRange("chart-1", 1550, Number.POSITIVE_INFINITY);
    bus.publishRange("chart-1", Number.NEGATIVE_INFINITY, 1560);
    bus.publishRange("", 1550, 1560);

    expect(spy).toHaveBeenCalledTimes(0);
    const state = bus.getRangeState();
    expect(state.active).toBe(true);
    expect(state.xMin).toBe(1550);
    expect(state.xMax).toBe(1560);
    expect(state.seq).toBe(1);
  });

  it("handles copy-on-write re-entrant subscribe/unsubscribe during range dispatch without skipping or double-notifying", () => {
    const bus = createCrosshairSyncBus();
    const calls: string[] = [];
    let unsubL2: (() => void) | undefined = undefined;
    let didMutate = false;

    const l4 = () => {
      calls.push("L4");
    };
    const l1 = () => {
      calls.push("L1");
      if (!didMutate) {
        didMutate = true;
        unsubL2?.();
        unsubL2 = undefined;
        bus.subscribeRange(l4);
      }
    };
    const l2 = () => {
      calls.push("L2");
    };
    const l3 = () => {
      calls.push("L3");
    };

    bus.subscribeRange(l1);
    unsubL2 = bus.subscribeRange(l2);
    bus.subscribeRange(l3);

    bus.publishRange("chart-a", 1550, 1560);
    expect(calls).toEqual(["L1", "L2", "L3"]);

    calls.length = 0;
    bus.publishRange("chart-a", 1551, 1561);
    expect(calls).toEqual(["L1", "L3", "L4"]);
    expect(bus.rangeListenerCount).toBe(3);

    // Duplicate registration is a no-op and unsubscribe is idempotent
    const unsubDup = bus.subscribeRange(l3);
    expect(bus.rangeListenerCount).toBe(3);
    unsubDup();
    unsubDup();
    expect(bus.rangeListenerCount).toBe(2);
  });

  it("enforces deterministic sourceId ownership on clearRange(sourceId?) and unconditional clearRange()", () => {
    const bus = createCrosshairSyncBus();
    const spy = vi.fn();
    bus.subscribeRange(spy);

    // Clearing while inactive is a no-op
    bus.clearRange();
    bus.clearRange("chart-a");
    expect(spy).toHaveBeenCalledTimes(0);

    bus.publishRange("chart-a", 1550, 1560, -30, -10, true, "committed");
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockClear();

    // Non-owner peer cannot clear chart-a's range
    bus.clearRange("chart-b");
    expect(spy).toHaveBeenCalledTimes(0);
    expect(bus.getRangeState().active).toBe(true);
    expect(bus.getRangeState().xMin).toBe(1550);
    expect(bus.getRangeState().xMax).toBe(1560);

    // Owner chart-a clears cleanly
    bus.clearRange("chart-a");
    expect(spy).toHaveBeenCalledTimes(1);
    const cleared = bus.getRangeState();
    expect(cleared.active).toBe(false);
    expect(cleared.phase).toBe("idle");
    expect(cleared.sourceId).toBeNull();
    expect(Number.isNaN(cleared.xMin)).toBe(true);
    expect(Number.isNaN(cleared.xMax)).toBe(true);
    expect(Number.isNaN(cleared.yMin)).toBe(true);
    expect(Number.isNaN(cleared.yMax)).toBe(true);
    expect(cleared.hasY).toBe(false);

    // Second clear is a no-op
    bus.clearRange("chart-a");
    expect(spy).toHaveBeenCalledTimes(1);

    // Unscoped clearRange() clears unconditionally regardless of owner
    bus.publishRange("chart-a", 1550, 1560, undefined, undefined, false, "committed");
    spy.mockClear();
    bus.clearRange();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(bus.getRangeState().active).toBe(false);
    expect(bus.getRangeState().phase).toBe("idle");
    expect(bus.getRangeState().sourceId).toBeNull();
  });

  it("notifies active crosshair and active range subscribers once each on dual-channel dispose() and renders late calls safe no-ops", () => {
    const bus = createCrosshairSyncBus();
    const crosshairEvents: CrosshairSyncState[] = [];
    const rangeEvents1: RangeSyncState[] = [];
    const rangeEvents2: RangeSyncState[] = [];

    bus.subscribeCrosshair((s) => crosshairEvents.push(snapshotCrosshairState(s)));
    bus.subscribeRange((s) => rangeEvents1.push(snapshotRangeState(s)));
    bus.subscribeRange((s) => rangeEvents2.push(snapshotRangeState(s)));

    bus.publishCrosshair("chart-a", 1555, -20, true);
    bus.publishRange("chart-a", 1550, 1560, -30, -10, true, "committed");
    crosshairEvents.length = 0;
    rangeEvents1.length = 0;
    rangeEvents2.length = 0;

    bus.dispose();
    expect(bus.disposed).toBe(true);
    expect(bus.listenerCount).toBe(0);
    expect(bus.rangeListenerCount).toBe(0);

    expect(crosshairEvents).toHaveLength(1);
    expect(crosshairEvents[0]?.active).toBe(false);
    expect(crosshairEvents[0]?.sourceId).toBeNull();

    expect(rangeEvents1).toHaveLength(1);
    expect(rangeEvents2).toHaveLength(1);
    expect(rangeEvents1[0]?.active).toBe(false);
    expect(rangeEvents1[0]?.phase).toBe("idle");
    expect(rangeEvents1[0]?.sourceId).toBeNull();
    expect(Number.isNaN(rangeEvents1[0]?.xMin ?? 0)).toBe(true);

    // Second dispose is idempotent
    bus.dispose();
    expect(crosshairEvents).toHaveLength(1);
    expect(rangeEvents1).toHaveLength(1);
    expect(rangeEvents2).toHaveLength(1);

    // Late calls are safe no-ops
    const lateListener = vi.fn();
    const lateUnsub = bus.subscribeRange(lateListener);
    expect(bus.rangeListenerCount).toBe(0);
    bus.publishRange("chart-a", 1550, 1560);
    bus.clearRange();
    lateUnsub();
    expect(lateListener).toHaveBeenCalledTimes(0);

    // Disposing an already-inactive bus emits 0 notifications
    const idleBus = createCrosshairSyncBus();
    const idleSpy = vi.fn();
    idleBus.subscribeRange(idleSpy);
    idleBus.dispose();
    expect(idleSpy).toHaveBeenCalledTimes(0);
    expect(idleBus.rangeListenerCount).toBe(0);
  });
});

describe("attachBroadcastSync dual-channel range sync", () => {
  it("synchronizes brushing -> committed -> idle RangeWireEnvelope bidirectionally with zero echo loops and filters malformed/foreign frames", () => {
    const busA = createCrosshairSyncBus({ groupId: "bench" });
    const busB = createCrosshairSyncBus({ groupId: "bench" });
    const { chanA, chanB } = createPairedChannels({ echoToSender: true });

    const bridgeA = attachBroadcastSync(busA, chanA);
    const bridgeB = attachBroadcastSync(busB, chanB);

    // 1. Brushing preview A -> B
    busA.publishRange("c1", 1552, 1562, -40, -10, true, "brushing");
    expect(chanA.posted).toHaveLength(1);
    expect(chanB.posted).toHaveLength(0);
    const wire1 = chanA.posted[0] as RangeWireEnvelope;
    expect(wire1).toEqual({
      kind: "range",
      originId: bridgeA.originId,
      groupId: "bench",
      active: true,
      phase: "brushing",
      sourceId: "c1",
      xMin: 1552,
      xMax: 1562,
      yMin: -40,
      yMax: -10,
      hasY: true,
    });
    expect(busB.getRangeState().active).toBe(true);
    expect(busB.getRangeState().phase).toBe("brushing");
    expect(busB.getRangeState().xMin).toBe(1552);
    expect(busB.getRangeState().xMax).toBe(1562);

    // 2. Committed range A -> B
    busA.publishRange("c1", 1552, 1564, -40, -10, true, "committed");
    expect(chanA.posted).toHaveLength(2);
    expect(chanB.posted).toHaveLength(0);
    expect(busB.getRangeState().phase).toBe("committed");
    expect(busB.getRangeState().xMin).toBe(1552);
    expect(busB.getRangeState().xMax).toBe(1564);
    expect(busB.getRangeState().yMin).toBe(-40);
    expect(busB.getRangeState().yMax).toBe(-10);
    expect(busB.getRangeState().hasY).toBe(true);

    // 3. Clear A -> B
    busA.clearRange("c1");
    expect(chanA.posted).toHaveLength(3);
    expect(chanB.posted).toHaveLength(0);
    expect(busB.getRangeState().active).toBe(false);
    expect(busB.getRangeState().phase).toBe("idle");
    expect(busB.getRangeState().sourceId).toBeNull();

    // Reverse direction B -> A also works with zero echo loops
    busB.publishRange("c2", 1570, 1580, undefined, undefined, false, "committed");
    expect(chanB.posted).toHaveLength(1);
    expect(chanA.posted).toHaveLength(3);
    expect(busA.getRangeState().active).toBe(true);
    expect(busA.getRangeState().sourceId).toBe("c2");
    expect(busA.getRangeState().xMin).toBe(1570);
    expect(busA.getRangeState().xMax).toBe(1580);
    expect(busA.getRangeState().hasY).toBe(false);

    // Malformed, foreign-group, and self-origin range frames are silently ignored
    const spyA = vi.fn();
    busA.subscribeRange(spyA);
    chanA.deliverRaw({
      kind: "range",
      originId: bridgeA.originId,
      groupId: "bench",
      active: true,
      phase: "committed",
      sourceId: "c-self",
      xMin: 1500,
      xMax: 1510,
      yMin: Number.NaN,
      yMax: Number.NaN,
      hasY: false,
    });
    chanA.deliverRaw({
      kind: "range",
      originId: "other-origin",
      groupId: "other-group",
      active: true,
      phase: "committed",
      sourceId: "c-foreign",
      xMin: 1500,
      xMax: 1510,
      yMin: Number.NaN,
      yMax: Number.NaN,
      hasY: false,
    });
    // Degenerate xMin === xMax
    chanA.deliverRaw({
      kind: "range",
      originId: "other-origin",
      groupId: "bench",
      active: true,
      phase: "committed",
      sourceId: "c-bad",
      xMin: 1550,
      xMax: 1550,
      yMin: Number.NaN,
      yMax: Number.NaN,
      hasY: false,
    });
    // Invalid phase for active range ("idle")
    chanA.deliverRaw({
      kind: "range",
      originId: "other-origin",
      groupId: "bench",
      active: true,
      phase: "idle",
      sourceId: "c-bad",
      xMin: 1550,
      xMax: 1560,
      yMin: Number.NaN,
      yMax: Number.NaN,
      hasY: false,
    });
    // Non-finite xMin
    chanA.deliverRaw({
      kind: "range",
      originId: "other-origin",
      groupId: "bench",
      active: true,
      phase: "brushing",
      sourceId: "c-bad",
      xMin: Number.NaN,
      xMax: 1560,
      yMin: Number.NaN,
      yMax: Number.NaN,
      hasY: false,
    });
    expect(spyA).toHaveBeenCalledTimes(0);

    bridgeA.dispose();
    bridgeB.dispose();
    expect(busA.listenerCount).toBe(0);
    expect(busA.rangeListenerCount).toBe(1); // only spyA remains
    expect(busB.listenerCount).toBe(0);
    expect(busB.rangeListenerCount).toBe(0);
    expect(chanA.listenerCount()).toBe(0);
    expect(chanB.listenerCount()).toBe(0);
  });

  it("coalesces crosshair and range independently on one scheduleFlush handle without channel starvation", () => {
    const bus = createCrosshairSyncBus({ groupId: "lab" });
    const { chanA } = createPairedChannels();

    const scheduled: Array<{ id: number; fn: () => void }> = [];
    let nextHandle = 1;
    const cancelled: number[] = [];

    const scheduleFlush = vi.fn((flush: () => void): number => {
      const id = nextHandle;
      nextHandle += 1;
      scheduled.push({ id, fn: flush });
      return id;
    });
    const cancelFlush = vi.fn((handle: number): void => {
      cancelled.push(handle);
    });

    const bridge = attachBroadcastSync(bus, chanA, {
      originId: "tab-1",
      scheduleFlush,
      cancelFlush,
    });

    expect(bus.listenerCount).toBe(1);
    expect(bus.rangeListenerCount).toBe(1);

    // Same-frame rapid updates on BOTH channels
    for (let i = 0; i < 50; i += 1) {
      bus.publishCrosshair("c1", 1500 + i, -20, true);
    }
    for (let i = 0; i < 9; i += 1) {
      bus.publishRange("c1", 1550, 1551 + i, undefined, undefined, false, "brushing");
    }
    bus.publishRange("c1", 1550, 1560, undefined, undefined, false, "committed");

    expect(scheduleFlush).toHaveBeenCalledTimes(1);
    expect(chanA.posted).toHaveLength(0);

    // Flush posts BOTH a CrosshairWireEnvelope and a RangeWireEnvelope
    scheduled[0]!.fn();
    expect(chanA.posted).toHaveLength(2);

    const posted = chanA.posted as SyncWireEnvelope[];
    const crosshairFrame = posted.find(
      (f): f is CrosshairWireEnvelope => f.kind === "crosshair",
    );
    const rangeFrame = posted.find((f): f is RangeWireEnvelope => f.kind === "range");

    expect(crosshairFrame).toEqual({
      kind: "crosshair",
      originId: "tab-1",
      groupId: "lab",
      active: true,
      sourceId: "c1",
      x: 1549,
      y: -20,
      hasY: true,
    });
    expect(rangeFrame).toEqual({
      kind: "range",
      originId: "tab-1",
      groupId: "lab",
      active: true,
      phase: "committed",
      sourceId: "c1",
      xMin: 1550,
      xMax: 1560,
      yMin: Number.NaN,
      yMax: Number.NaN,
      hasY: false,
    });

    // Pending range flush cancelled cleanly on dispose
    bus.publishRange("c1", 1565, 1575);
    expect(scheduleFlush).toHaveBeenCalledTimes(2);
    expect(chanA.posted).toHaveLength(2);

    bridge.dispose();
    expect(cancelFlush).toHaveBeenCalledTimes(1);
    expect(cancelled).toEqual([2]);
    expect(bus.listenerCount).toBe(0);
    expect(bus.rangeListenerCount).toBe(0);
    expect(chanA.listenerCount()).toBe(0);
  });
});
