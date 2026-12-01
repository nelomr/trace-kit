# Capability: crosshair-sync-bus

> Changes: `crosshair-sync-bus` (initial, Roadmap Step 13 — pure ES2022, zero-DOM, zero-GC domain-space synchronization bus in `@trace-kit/core` with channel-ready extensibility for Step 13.3 and structural `BroadcastChannelLike` cross-tab bridge).

## Requirements

### Requirement: Pure ES2022 Zero-DOM `CrosshairSyncBus` Factory and Channel-Ready Extensibility Seam
`@trace-kit/core` MUST export `createCrosshairSyncBus(options?: CrosshairSyncBusOptions): CrosshairSyncBus`, `snapshotCrosshairState(state: Readonly<CrosshairSyncState>): CrosshairSyncState`, and `allocateSourceId(): string` from `packages/core/src/sync/` (re-exported via `packages/core/src/index.ts`), together with the TypeScript types `SyncChannelKind`, `CrosshairSyncState`, `CrosshairSyncListener`, `CrosshairSyncBusOptions`, and `CrosshairSyncBus`.

All modules under `packages/core/src/sync/**` MUST compile under `packages/core/tsconfig.json` (`"lib": ["ES2022"], "types": []`) with zero references to DOM or browser globals (`EventTarget`, `CustomEvent`, `BroadcastChannel`, `window`, `document`, `HTMLElement`, `PointerEvent`) and zero Node builtins.

`CrosshairSyncBus` MUST expose:
- `readonly groupId: string` (explicit `options.groupId` when provided, or a deterministic non-empty default such as `"default"`).
- `readonly disposed: boolean` (initially `false`, `true` after `dispose()`).
- `readonly listenerCount: number` (current count of registered crosshair listeners).
- `getCrosshairState(): Readonly<CrosshairSyncState>` returning the bus-owned reusable state view `{ active, sourceId, x, y, hasY, seq }`.
- `publishCrosshair(sourceId: string, x: number, y?: number, hasY?: boolean): void`.
- `clearCrosshair(sourceId?: string): void`.
- `subscribeCrosshair(listener: CrosshairSyncListener): () => void`.
- `dispose(): void`.

The bus surface and wire envelope MUST use channel-scoped method names (`publishCrosshair` / `clearCrosshair` / `subscribeCrosshair` / `getCrosshairState`) and a discriminated channel tag (`kind: "crosshair"` typed via `SyncChannelKind`) over a shared `sourceId` and `groupId` namespace so Step 13.3 (`range-selection-events`) can add `publishRange` / `clearRange` / `subscribeRange` / `getRangeState` additively on the exact same bus instance without breaking Step 13 callers.

#### Scenario: Core sync modules compile under isolated ES2022 zero-DOM TypeScript gate
- **GIVEN**: `packages/core/src/sync/*.ts` compiled with `packages/core/tsconfig.json` (`"lib": ["ES2022"], "types": []`)
- **WHEN**: `tsc --noEmit -p packages/core/tsconfig.json` and `scripts/verify-package-exports.mjs` run
- **THEN**: compilation succeeds with zero errors and zero DOM/Node global type dependencies

#### Scenario: Newly created bus initializes inactive state and monotonic deterministic source IDs
- **GIVEN**: `const bus = createCrosshairSyncBus({ groupId: "photonic-bench" })` and two calls to `allocateSourceId()`
- **WHEN**: `bus.getCrosshairState()`, `bus.groupId`, `bus.disposed`, `bus.listenerCount`, and the returned source IDs are inspected
- **THEN**: `bus.groupId === "photonic-bench"`, `bus.disposed === false`, `bus.listenerCount === 0`, `getCrosshairState()` reports `{ active: false, sourceId: null, x: Number.NaN, y: Number.NaN, hasY: false, seq: 0 }`, and the two `allocateSourceId()` calls return distinct deterministic non-empty strings without touching `crypto` or DOM APIs

### Requirement: Zero-GC Reusable Cursor View, Copy-on-Write Dispatch, and `snapshotCrosshairState()`
`CrosshairSyncBus` MUST store crosshair coordinates in a single preallocated bus-owned mutable record exposed as `Readonly<CrosshairSyncState>` and MUST store subscribers in a copy-on-write flat array:
1. Cold operations (`subscribeCrosshair` and its returned `unsubscribe` function) MUST allocate a replacement listener array copy so subscribing or unsubscribing mid-dispatch NEVER skips listeners or corrupts an in-flight iteration.
2. Hot operations (`publishCrosshair` and `clearCrosshair`) MUST mutate the preallocated bus-owned state record in place, increment `seq` monotonically, and dispatch synchronously across the current listener array snapshot using an index-based `for` loop (`for (let i = 0; i < listeners.length; i += 1)`) with **zero heap allocations** (no fresh event object, no array clone, no closure, no `Set` iterator).
3. `publishCrosshair(sourceId, x, y, hasY)` MUST reject non-finite `x` (`!Number.isFinite(x)`) or empty `sourceId` as a safe no-op without mutating state or notifying listeners. When `hasY` is omitted, `hasY` MUST default to `y !== undefined && Number.isFinite(y)`. When `hasY` is `false` or `y` is non-finite, `state.y` MUST be set to `Number.NaN` and `state.hasY` to `false`.
4. `snapshotCrosshairState(state)` MUST return a fresh plain object `{ active, sourceId, x, y, hasY, seq }` detached from the bus's reusable view so cold-path callers needing retained history are immune to subsequent `publishCrosshair` mutations.

#### Scenario: Synchronous dispatch delivers the reusable state view in registration order with exact listener pass count
- **GIVEN**: a `CrosshairSyncBus` with `4` registered listeners (`L1`, `L2`, `L3`, `L4`) recording received `state` references and `snapshotCrosshairState(state)` copies
- **WHEN**: `bus.publishCrosshair("chart-a", 1550.25, -42.5, true)` is followed by `bus.publishCrosshair("chart-a", 1551.0, -38.0, true)`
- **THEN**: each publish invokes every listener exactly once in order `L1 -> L2 -> L3 -> L4` (total `4` calls per publish, zero echo re-emissions), all calls receive the exact same reusable `state` object identity (`ref1 === ref2 === bus.getCrosshairState()`), `seq` increments `1` then `2`, and the `snapshotCrosshairState` copy from publish 1 retains `x === 1550.25, y === -42.5, seq === 1` after publish 2 mutates the live view

#### Scenario: Unsubscribing or subscribing inside a listener does not skip or double-notify listeners in the active pass
- **GIVEN**: a `CrosshairSyncBus` with listeners `L1`, `L2`, `L3` where `L1` unsubscribes `L2` and subscribes `L4` during dispatch
- **WHEN**: `bus.publishCrosshair("chart-a", 1550.0)` runs, followed by a second `bus.publishCrosshair("chart-a", 1550.5)`
- **THEN**: during the first publish `L1`, `L2`, and `L3` run once (`L4` does not run yet); during the second publish `L1`, `L3`, and `L4` run once (`L2` does not run)

#### Scenario: Non-finite X coordinates are ignored without corrupting bus state
- **GIVEN**: a `CrosshairSyncBus` with an active cursor at `x = 1550.0` (`seq = 1`) and a spy listener
- **WHEN**: `bus.publishCrosshair("chart-a", Number.NaN, -10, true)` and `bus.publishCrosshair("chart-a", Number.POSITIVE_INFINITY, -10, true)` are called
- **THEN**: the spy listener fires `0` times and `bus.getCrosshairState()` remains unchanged at `active: true, x: 1550.0, seq: 1`

### Requirement: Deterministic `sourceId` Ownership, Echo Prevention, and Idempotent `dispose()`
`CrosshairSyncBus` MUST enforce deterministic `sourceId` ownership and terminal lifecycle semantics:
1. Every `publishCrosshair(sourceId, ...)` MUST record `sourceId` as the active cursor owner (`state.sourceId === sourceId`). Subscribers MUST inspect `state.sourceId` to distinguish local vs remote emissions without re-publishing back onto the bus.
2. `clearCrosshair(sourceId)` when called with a non-empty `sourceId` MUST clear the bus (`active = false`, `sourceId = null`, `x = NaN`, `y = NaN`, `hasY = false`, incrementing `seq` and notifying listeners) **if and only if** `state.active === true && state.sourceId === sourceId`. If another chart currently owns the active cursor (`state.sourceId !== sourceId`) or the bus is already inactive, `clearCrosshair(sourceId)` MUST be a no-op emitting zero notifications.
3. `clearCrosshair()` when called with `undefined` MUST unconditionally clear the bus if `state.active === true` (and be a no-op if already inactive).
4. `dispose()` MUST be idempotent: if the bus is active on the first `dispose()`, it MUST clear active crosshair state and notify current subscribers once with `active: false` before clearing the listener list, setting `disposed = true`, and setting `listenerCount = 0`. After `dispose()`, `publishCrosshair`, `clearCrosshair`, and `subscribeCrosshair` MUST be safe no-ops (`subscribeCrosshair` returns a no-op unsubscribe function and does not retain the listener).

#### Scenario: Peer chart pointerleave cannot clear another chart's active hover ownership
- **GIVEN**: a `CrosshairSyncBus` where Chart A published `bus.publishCrosshair("chart-a", 1550.0, -30, true)` and a spy listener tracks notifications
- **WHEN**: Chart B calls `bus.clearCrosshair("chart-b")`
- **THEN**: the spy listener fires `0` times and `bus.getCrosshairState()` remains `active: true, sourceId: "chart-a", x: 1550.0`
- **WHEN**: Chart A subsequently calls `bus.clearCrosshair("chart-a")`
- **THEN**: the spy listener fires once with `active: false, sourceId: null` and a second `bus.clearCrosshair("chart-a")` fires `0` times

#### Scenario: Calling dispose() notifies active subscribers once, clears listeners, and makes subsequent calls no-ops
- **GIVEN**: a `CrosshairSyncBus` with `active: true` and `2` subscribers
- **WHEN**: `bus.dispose()` is called twice, followed by `bus.publishCrosshair("chart-a", 1550.0)` and `bus.subscribeCrosshair(lateListener)`
- **THEN**: the first `dispose()` emits exactly one `active: false` notification to the `2` existing subscribers, `bus.disposed === true`, `bus.listenerCount === 0`, the second `dispose()` emits `0` notifications, and subsequent publish/subscribe calls neither throw nor invoke `lateListener`

### Requirement: Structural `BroadcastChannelLike` Cross-Tab Bridge With `originId` Echo Prevention and Coalesced Outbound Dispatch
`@trace-kit/core` MUST export `attachBroadcastSync(bus: CrosshairSyncBus, channel: BroadcastChannelLike, options?: BroadcastSyncOptions): BroadcastSyncBridge` along with the structural types `BroadcastChannelLike`, `BroadcastMessageEventLike`, `CrosshairWireEnvelope`, `SyncWireEnvelope` (a discriminated union alias starting with `CrosshairWireEnvelope`, extensible by Step 13.3 range envelopes), `BroadcastSyncOptions`, and `BroadcastSyncBridge`.

The bridge MUST obey every cross-tab safety and echo-prevention invariant:
1. **Zero DOM dependency**: `BroadcastChannelLike` MUST be a pure structural TypeScript interface (`{ postMessage(message: unknown): void; addEventListener(type: "message", listener: (event: BroadcastMessageEventLike) => void): void; removeEventListener(type: "message", listener: (event: BroadcastMessageEventLike) => void): void; close?(): void }`). `attachBroadcastSync` MUST NEVER touch global `BroadcastChannel` or `globalThis`.
2. **Discriminated wire envelope & `originId` tagging**: Every outbound frame MUST carry `{ kind: "crosshair", originId, groupId: bus.groupId, active, sourceId, x, y, hasY }`, where `originId` is `options.originId` or an auto-allocated unique bridge ID.
3. **Zero echo loops**:
   - Inbound messages whose `data` is not a valid `CrosshairWireEnvelope`, whose `kind !== "crosshair"`, whose `groupId !== bus.groupId`, or whose `originId === bridge.originId` MUST be silently ignored.
   - When a valid remote frame arrives from another tab (`originId !== bridge.originId`), the bridge MUST apply it to `bus` (`publishCrosshair` when `active === true`, or `clearCrosshair` when `active === false`) using a re-entrancy guard so the resulting local bus notification MUST NOT be re-posted back to `channel.postMessage`.
4. **Outbound coalescing**: When `options.scheduleFlush` / `options.cancelFlush` are provided (such as `requestAnimationFrame` / `cancelAnimationFrame` wired by `@trace-kit/renderers/controller`), multiple local bus updates before the flush runs MUST coalesce into at most **1** `channel.postMessage(...)` carrying the latest state. When no `scheduleFlush` is provided, outbound frames MUST post synchronously.
5. **Idempotent `dispose()`**: `bridge.dispose()` MUST cancel any pending coalesced flush, unsubscribe from `bus`, detach the `"message"` listener from `channel`, call `channel.close?.()` only when `options.closeOnDispose === true`, and set `bridge.disposed = true`.

#### Scenario: Two buses connected via an in-memory BroadcastChannelLike pair synchronize bidirectionally with zero echo loops
- **GIVEN**: two `CrosshairSyncBus` instances (`busA`, `busB`) with matching `groupId: "osa"` linked via two paired in-memory `BroadcastChannelLike` mocks (`chanA`, `chanB`) where `postMessage` delivers to the peer channel (and even echoes back to sender if a transport loops back)
- **WHEN**: `busA.publishCrosshair("chart-1", 1552.4, -22.0, true)` is called, followed by `busA.clearCrosshair("chart-1")`
- **THEN**: `chanA.postMessage` is called once per local transition (total `2`), `chanB.postMessage` is called `0` times (zero echo re-broadcasts), `busB.getCrosshairState()` tracks `{ active: true, x: 1552.4, y: -22.0, hasY: true }` then `{ active: false }`, and frames with a mismatched `groupId` or malformed payload are ignored without throwing

#### Scenario: Coalesced outbound flush collapses 100 rapid publishes into a single postMessage
- **GIVEN**: a `CrosshairSyncBus` attached to a mock `BroadcastChannelLike` via `attachBroadcastSync` with an injectable manual `scheduleFlush` / `cancelFlush` queue
- **WHEN**: `bus.publishCrosshair("chart-1", 1500 + i)` is called `100` times before flushing the single scheduled callback
- **THEN**: `scheduleFlush` was called once, `channel.postMessage` is called `0` times before flush and exactly `1` time on flush with `x === 1599`, and calling `bridge.dispose()` while a flush is pending invokes `cancelFlush` and detaches the `"message"` listener
