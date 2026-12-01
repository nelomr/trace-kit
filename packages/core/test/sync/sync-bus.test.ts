import { describe, expect, it, vi } from "vitest";
import {
  allocateSourceId,
  createCrosshairSyncBus,
  snapshotCrosshairState,
  type CrosshairSyncState,
} from "../../src/sync/sync-bus.js";
import {
  attachBroadcastSync,
  type BroadcastChannelLike,
  type BroadcastMessageEventLike,
  type CrosshairWireEnvelope,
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

describe("createCrosshairSyncBus", () => {
  it("initializes inactive state with sourceId null and deterministic SSR-safe allocateSourceId()", () => {
    const defaultBus = createCrosshairSyncBus();
    expect(defaultBus.groupId).toBe("default");
    expect(defaultBus.disposed).toBe(false);
    expect(defaultBus.listenerCount).toBe(0);

    const bus = createCrosshairSyncBus({ groupId: "photonic-bench" });
    expect(bus.groupId).toBe("photonic-bench");
    expect(bus.disposed).toBe(false);
    expect(bus.listenerCount).toBe(0);

    const initial = bus.getCrosshairState();
    expect(initial.active).toBe(false);
    expect(initial.sourceId).toBeNull();
    expect(Number.isNaN(initial.x)).toBe(true);
    expect(Number.isNaN(initial.y)).toBe(true);
    expect(initial.hasY).toBe(false);
    expect(initial.seq).toBe(0);

    const id1 = allocateSourceId();
    const id2 = allocateSourceId();
    expect(id1.length).toBeGreaterThan(0);
    expect(id2.length).toBeGreaterThan(0);
    expect(id1).not.toBe(id2);
    expect(id1.startsWith("tk-sync-")).toBe(true);
    expect(id2.startsWith("tk-sync-")).toBe(true);
  });

  it("dispatches synchronously in registration order with reusable state identity and detached snapshots", () => {
    const bus = createCrosshairSyncBus();
    const order: string[] = [];
    const seenRefs: Readonly<CrosshairSyncState>[] = [];
    const snapshots: CrosshairSyncState[] = [];

    for (const label of ["L1", "L2", "L3", "L4"]) {
      bus.subscribeCrosshair((state) => {
        order.push(label);
        seenRefs.push(state);
        if (label === "L1") {
          snapshots.push(snapshotCrosshairState(state));
        }
      });
    }
    expect(bus.listenerCount).toBe(4);

    bus.publishCrosshair("chart-a", 1550.25, -42.5, true);
    expect(order).toEqual(["L1", "L2", "L3", "L4"]);
    expect(bus.getCrosshairState().seq).toBe(1);

    order.length = 0;
    bus.publishCrosshair("chart-a", 1551.0, -38.0, true);
    expect(order).toEqual(["L1", "L2", "L3", "L4"]);
    expect(bus.getCrosshairState().seq).toBe(2);

    // Reusable state view identity across every listener and every publish
    const liveView = bus.getCrosshairState();
    expect(seenRefs.length).toBe(8);
    for (const ref of seenRefs) {
      expect(ref).toBe(liveView);
    }

    // Detached snapshot from publish 1 is immune to publish 2's mutation
    expect(snapshots[0]).toEqual({
      active: true,
      sourceId: "chart-a",
      x: 1550.25,
      y: -42.5,
      hasY: true,
      seq: 1,
    });
    expect(snapshots[1]).toEqual({
      active: true,
      sourceId: "chart-a",
      x: 1551.0,
      y: -38.0,
      hasY: true,
      seq: 2,
    });
    expect(snapshots[0]).not.toBe(liveView);
  });

  it("handles re-entrant subscribe and unsubscribe during dispatch without skipping or double-notifying", () => {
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
        bus.subscribeCrosshair(l4);
      }
    };
    const l2 = () => {
      calls.push("L2");
    };
    const l3 = () => {
      calls.push("L3");
    };

    bus.subscribeCrosshair(l1);
    unsubL2 = bus.subscribeCrosshair(l2);
    bus.subscribeCrosshair(l3);

    bus.publishCrosshair("chart-a", 1550.0);
    expect(calls).toEqual(["L1", "L2", "L3"]);

    calls.length = 0;
    bus.publishCrosshair("chart-a", 1550.5);
    expect(calls).toEqual(["L1", "L3", "L4"]);
    expect(bus.listenerCount).toBe(3);

    // Duplicate registration is a no-op and unsubscribe is idempotent
    const unsubDup = bus.subscribeCrosshair(l3);
    expect(bus.listenerCount).toBe(3);
    unsubDup();
    unsubDup();
    expect(bus.listenerCount).toBe(2);
  });

  it("rejects non-finite x and empty sourceId without mutating state or notifying listeners", () => {
    const bus = createCrosshairSyncBus();
    const spy = vi.fn();
    bus.subscribeCrosshair(spy);

    bus.publishCrosshair("chart-a", 1550.0, -10, true);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockClear();

    bus.publishCrosshair("chart-a", Number.NaN, -10, true);
    bus.publishCrosshair("chart-a", Number.POSITIVE_INFINITY, -10, true);
    bus.publishCrosshair("chart-a", Number.NEGATIVE_INFINITY, -10, true);
    bus.publishCrosshair("", 1555.0, -10, true);

    expect(spy).toHaveBeenCalledTimes(0);
    const state = bus.getCrosshairState();
    expect(state.active).toBe(true);
    expect(state.sourceId).toBe("chart-a");
    expect(state.x).toBe(1550.0);
    expect(state.y).toBe(-10);
    expect(state.hasY).toBe(true);
    expect(state.seq).toBe(1);
  });

  it("normalizes hasY when omitted, false, or when y is non-finite", () => {
    const bus = createCrosshairSyncBus();

    // Omitted y & hasY
    bus.publishCrosshair("chart-a", 1550.0);
    expect(bus.getCrosshairState().hasY).toBe(false);
    expect(Number.isNaN(bus.getCrosshairState().y)).toBe(true);

    // Finite y with omitted hasY -> defaults to true
    bus.publishCrosshair("chart-a", 1551.0, -25.5);
    expect(bus.getCrosshairState().hasY).toBe(true);
    expect(bus.getCrosshairState().y).toBe(-25.5);

    // Explicit hasY: false overrides finite y
    bus.publishCrosshair("chart-a", 1552.0, -25.5, false);
    expect(bus.getCrosshairState().hasY).toBe(false);
    expect(Number.isNaN(bus.getCrosshairState().y)).toBe(true);

    // Non-finite y with explicit hasY: true -> normalized to NaN & false
    bus.publishCrosshair("chart-a", 1553.0, Number.NaN, true);
    expect(bus.getCrosshairState().hasY).toBe(false);
    expect(Number.isNaN(bus.getCrosshairState().y)).toBe(true);

    bus.publishCrosshair("chart-a", 1554.0, Number.POSITIVE_INFINITY, true);
    expect(bus.getCrosshairState().hasY).toBe(false);
    expect(Number.isNaN(bus.getCrosshairState().y)).toBe(true);
  });

  it("enforces sourceId ownership on clearCrosshair(sourceId?) and unconditional clearCrosshair()", () => {
    const bus = createCrosshairSyncBus();
    const spy = vi.fn();
    bus.subscribeCrosshair(spy);

    // Clearing while already inactive is a no-op
    bus.clearCrosshair();
    bus.clearCrosshair("chart-a");
    expect(spy).toHaveBeenCalledTimes(0);

    bus.publishCrosshair("chart-a", 1550.0, -30, true);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockClear();

    // Peer Chart B cannot clear Chart A's active hover
    bus.clearCrosshair("chart-b");
    expect(spy).toHaveBeenCalledTimes(0);
    expect(bus.getCrosshairState().active).toBe(true);
    expect(bus.getCrosshairState().sourceId).toBe("chart-a");
    expect(bus.getCrosshairState().x).toBe(1550.0);

    // Owner Chart A clears cleanly
    bus.clearCrosshair("chart-a");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(bus.getCrosshairState().active).toBe(false);
    expect(bus.getCrosshairState().sourceId).toBeNull();
    expect(Number.isNaN(bus.getCrosshairState().x)).toBe(true);
    expect(Number.isNaN(bus.getCrosshairState().y)).toBe(true);
    expect(bus.getCrosshairState().hasY).toBe(false);

    // Second clear is a no-op
    bus.clearCrosshair("chart-a");
    expect(spy).toHaveBeenCalledTimes(1);

    // Unconditional clearCrosshair() clears regardless of owner
    bus.publishCrosshair("chart-a", 1555.0);
    spy.mockClear();
    bus.clearCrosshair();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(bus.getCrosshairState().active).toBe(false);
    expect(bus.getCrosshairState().sourceId).toBeNull();
  });

  it("notifies active listeners once on dispose(), clears listeners, and becomes a no-op", () => {
    const bus = createCrosshairSyncBus();
    const states1: CrosshairSyncState[] = [];
    const states2: CrosshairSyncState[] = [];
    bus.subscribeCrosshair((s) => states1.push(snapshotCrosshairState(s)));
    bus.subscribeCrosshair((s) => states2.push(snapshotCrosshairState(s)));

    bus.publishCrosshair("chart-a", 1550.0, -20, true);
    states1.length = 0;
    states2.length = 0;

    bus.dispose();
    expect(bus.disposed).toBe(true);
    expect(bus.listenerCount).toBe(0);
    expect(states1).toHaveLength(1);
    expect(states2).toHaveLength(1);
    expect(states1[0]?.active).toBe(false);
    expect(states1[0]?.sourceId).toBeNull();

    // Second dispose emits 0 notifications
    bus.dispose();
    expect(states1).toHaveLength(1);
    expect(states2).toHaveLength(1);

    // Subsequent publish / clear / subscribe are safe no-ops
    const lateListener = vi.fn();
    const lateUnsub = bus.subscribeCrosshair(lateListener);
    expect(bus.listenerCount).toBe(0);
    bus.publishCrosshair("chart-a", 1555.0);
    bus.clearCrosshair();
    lateUnsub();
    expect(lateListener).toHaveBeenCalledTimes(0);

    // Disposing an already-inactive bus emits 0 notifications
    const idleBus = createCrosshairSyncBus();
    const idleSpy = vi.fn();
    idleBus.subscribeCrosshair(idleSpy);
    idleBus.dispose();
    expect(idleSpy).toHaveBeenCalledTimes(0);
    expect(idleBus.disposed).toBe(true);
    expect(idleBus.listenerCount).toBe(0);
  });
});

describe("attachBroadcastSync", () => {
  it("synchronizes two buses bidirectionally with zero echo loops and filters malformed/foreign frames", () => {
    const busA = createCrosshairSyncBus({ groupId: "osa" });
    const busB = createCrosshairSyncBus({ groupId: "osa" });
    const { chanA, chanB } = createPairedChannels({ echoToSender: true });

    const bridgeA = attachBroadcastSync(busA, chanA);
    const bridgeB = attachBroadcastSync(busB, chanB);
    expect(bridgeA.originId).not.toBe(bridgeB.originId);
    expect(bridgeA.disposed).toBe(false);
    expect(bridgeB.disposed).toBe(false);

    busA.publishCrosshair("chart-1", 1552.4, -22.0, true);
    expect(chanA.posted).toHaveLength(1);
    expect(chanB.posted).toHaveLength(0);

    const wire1 = chanA.posted[0] as CrosshairWireEnvelope;
    expect(wire1).toEqual({
      kind: "crosshair",
      originId: bridgeA.originId,
      groupId: "osa",
      active: true,
      sourceId: "chart-1",
      x: 1552.4,
      y: -22.0,
      hasY: true,
    });

    expect(busB.getCrosshairState().active).toBe(true);
    expect(busB.getCrosshairState().sourceId).toBe("chart-1");
    expect(busB.getCrosshairState().x).toBe(1552.4);
    expect(busB.getCrosshairState().y).toBe(-22.0);
    expect(busB.getCrosshairState().hasY).toBe(true);

    busA.clearCrosshair("chart-1");
    expect(chanA.posted).toHaveLength(2);
    expect(chanB.posted).toHaveLength(0);
    expect(busB.getCrosshairState().active).toBe(false);
    expect(busB.getCrosshairState().sourceId).toBeNull();

    // Reverse direction B -> A also works with zero echo back to A
    busB.publishCrosshair("chart-2", 1560.0, -15.0, true);
    expect(chanB.posted).toHaveLength(1);
    expect(chanA.posted).toHaveLength(2);
    expect(busA.getCrosshairState().active).toBe(true);
    expect(busA.getCrosshairState().x).toBe(1560.0);

    // Foreign groupId and malformed frames are ignored without throwing
    const spyA = vi.fn();
    busA.subscribeCrosshair(spyA);
    chanA.deliverRaw(null);
    chanA.deliverRaw("garbage");
    chanA.deliverRaw({ kind: "range", originId: "other", groupId: "osa" });
    chanA.deliverRaw({
      kind: "crosshair",
      originId: "other",
      groupId: "other-group",
      active: true,
      sourceId: "chart-x",
      x: 1500,
      y: 0,
      hasY: false,
    });
    chanA.deliverRaw({
      kind: "crosshair",
      originId: "other",
      groupId: "osa",
      active: true,
      sourceId: "chart-x",
      x: Number.NaN,
      y: 0,
      hasY: false,
    });
    expect(spyA).toHaveBeenCalledTimes(0);

    // Default closeOnDispose is false
    bridgeA.dispose();
    bridgeB.dispose();
    expect(bridgeA.disposed).toBe(true);
    expect(chanA.closeCalls()).toBe(0);
    expect(chanB.closeCalls()).toBe(0);
    expect(chanA.listenerCount()).toBe(0);
    expect(chanB.listenerCount()).toBe(0);
  });

  it("coalesces rapid publishes via scheduleFlush / cancelFlush and respects closeOnDispose", () => {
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
      originId: "tab-custom",
      closeOnDispose: true,
      scheduleFlush,
      cancelFlush,
    });
    expect(bridge.originId).toBe("tab-custom");

    for (let i = 0; i < 100; i += 1) {
      bus.publishCrosshair("chart-1", 1500 + i, -30, true);
    }

    expect(scheduleFlush).toHaveBeenCalledTimes(1);
    expect(chanA.posted).toHaveLength(0);

    // Flush delivers exactly 1 frame carrying the latest state (x === 1599)
    scheduled[0]!.fn();
    expect(chanA.posted).toHaveLength(1);
    const frame = chanA.posted[0] as CrosshairWireEnvelope;
    expect(frame.x).toBe(1599);
    expect(frame.originId).toBe("tab-custom");
    expect(frame.groupId).toBe("lab");

    // Schedule another flush, then dispose before it fires
    bus.publishCrosshair("chart-1", 1605);
    expect(scheduleFlush).toHaveBeenCalledTimes(2);
    expect(chanA.posted).toHaveLength(1);

    bridge.dispose();
    expect(bridge.disposed).toBe(true);
    expect(cancelFlush).toHaveBeenCalledTimes(1);
    expect(cancelled).toEqual([2]);
    expect(chanA.listenerCount()).toBe(0);
    expect(chanA.closeCalls()).toBe(1);
    expect(bus.listenerCount).toBe(0);

    // Idempotent second dispose
    bridge.dispose();
    expect(chanA.closeCalls()).toBe(1);
  });
});
