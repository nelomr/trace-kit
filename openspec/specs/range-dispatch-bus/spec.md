# Capability: range-dispatch-bus

> Changes: `range-selection-events` (initial, Roadmap Step 13.3 — additive zero-GC `"range"` channel on `CrosshairSyncBus`, reusable `RangeSyncState` view, `snapshotRangeState()`, deterministic `sourceId` ownership, and `RangeWireEnvelope` cross-tab sync with independent coalescing in `attachBroadcastSync`).

## Requirements

### Requirement: Additive Pure-ES2022 Range Channel on `CrosshairSyncBus` and `snapshotRangeState()`
`@nmdevs/trace-kit-core` MUST extend `packages/core/src/sync/sync-bus.ts` (re-exported via `packages/core/src/sync/index.ts` and `packages/core/src/index.ts`) under pure ES2022 (`"lib": ["ES2022"], "types": []`, zero DOM/Node globals, `"sideEffects": false`) with:
- Extended `SyncChannelKind = "crosshair" | "range"`.
- Types `RangeSyncPhase = "idle" | "brushing" | "committed"`, `RangeSyncState` (`{ readonly active: boolean; readonly phase: RangeSyncPhase; readonly sourceId: string | null; readonly xMin: number; readonly xMax: number; readonly yMin: number; readonly yMax: number; readonly hasY: boolean; readonly seq: number }`), and `RangeSyncListener = (state: Readonly<RangeSyncState>) => void`.
- Runtime helper `snapshotRangeState(state: Readonly<RangeSyncState>): RangeSyncState` returning a fresh plain object detached from the bus's reusable state record.
- Additive members on `CrosshairSyncBus`:
  - `readonly rangeListenerCount: number` (current count of registered range listeners; `listenerCount` MUST continue returning the crosshair listener count for 100% backwards compatibility).
  - `getRangeState(): Readonly<RangeSyncState>` returning the single preallocated bus-owned mutable record initialized to `{ active: false, phase: "idle", sourceId: null, xMin: Number.NaN, xMax: Number.NaN, yMin: Number.NaN, yMax: Number.NaN, hasY: false, seq: 0 }`.
  - `publishRange(sourceId: string, xMin: number, xMax: number, yMin?: number, yMax?: number, hasY?: boolean, phase?: Exclude<RangeSyncPhase, "idle">): void`.
  - `clearRange(sourceId?: string): void`.
  - `subscribeRange(listener: RangeSyncListener): () => void`.

#### Scenario: Newly created bus initializes inactive range state and independent listener counts
- **GIVEN**: `const bus = createCrosshairSyncBus({ groupId: "photonic" })`
- **WHEN**: `bus.getRangeState()`, `bus.rangeListenerCount`, and `bus.listenerCount` are inspected, and one crosshair listener plus two range listeners are subscribed
- **THEN**: initial range state equals `{ active: false, phase: "idle", sourceId: null, xMin: NaN, xMax: NaN, yMin: NaN, yMax: NaN, hasY: false, seq: 0 }`, `bus.listenerCount === 1`, and `bus.rangeListenerCount === 2`

### Requirement: Zero-GC Positional-Scalar `publishRange`, Auto-Normalization, and Copy-on-Write Dispatch
`CrosshairSyncBus` MUST store range state in a single preallocated mutable record and store range subscribers in an independent copy-on-write flat array:
1. `publishRange(sourceId, xMin, xMax, yMin, yMax, hasY, phase)` MUST accept positional scalars only and execute with **zero heap allocations** (mutating the preallocated record in place, incrementing `rangeState.seq` monotonically, and iterating the current flat `rangeListeners` snapshot via an index-based `for` loop).
2. Invalid calls — `disposed === true`, empty `sourceId`, `!Number.isFinite(xMin)`, `!Number.isFinite(xMax)`, or degenerate `xMin === xMax` — MUST be safe no-ops leaving state and `seq` unchanged and invoking `0` listeners.
3. Auto-normalization MUST guarantee `state.xMin < state.xMax`: if `xMin > xMax`, the bus MUST store `(xMax, xMin)` so every subscriber receives binary64 absolute physical bounds directly consumable by `resolveSampleWindow`, `exportCsv`, and `exportNpy`.
4. Y-range resolution: when `hasY` is omitted, `effectiveHasY` MUST default to `yMin !== undefined && yMax !== undefined && Number.isFinite(yMin) && Number.isFinite(yMax) && yMin !== yMax`; when `hasY === true`, both `yMin` and `yMax` MUST be finite and unequal or else `effectiveHasY` falls back to `false`. When `effectiveHasY` is `true`, `state.yMin < state.yMax` MUST be normalized; when `false`, `state.yMin = Number.NaN`, `state.yMax = Number.NaN`, and `state.hasY = false`.
5. `phase` MUST default to `"committed"` when omitted (accepting `"brushing"` or `"committed"`).
6. Cold operations (`subscribeRange` and its idempotent unsubscribe closure) MUST copy-on-write the flat `rangeListeners` array and deduplicate identical listener references so mid-dispatch subscribe/unsubscribe NEVER skips or double-notifies listeners.
7. Crosshair subscribers MUST NOT be notified by `publishRange`/`clearRange`, and range subscribers MUST NOT be notified by `publishCrosshair`/`clearCrosshair`.

#### Scenario: Inverted X and Y inputs normalize automatically and deliver reusable view while snapshotRangeState stays detached
- **GIVEN**: a `CrosshairSyncBus` with `2` range listeners recording received `state` references and `snapshotRangeState(state)` copies, plus `1` crosshair listener
- **WHEN**: `bus.publishRange("chart-1", 1570, 1555, -10, -45, true, "brushing")` is followed by `bus.publishRange("chart-1", 1560, 1565, undefined, undefined, false, "committed")`
- **THEN**: the crosshair listener fires `0` times; both range listeners receive the exact same live object reference (`ref1 === ref2 === bus.getRangeState()`); snapshot 1 retains `{ active: true, phase: "brushing", xMin: 1555, xMax: 1570, yMin: -45, yMax: -10, hasY: true, seq: 1 }`; live state after publish 2 equals `{ active: true, phase: "committed", xMin: 1560, xMax: 1565, yMin: NaN, yMax: NaN, hasY: false, seq: 2 }`

#### Scenario: Non-finite or zero-extent X inputs are rejected as safe no-ops
- **GIVEN**: a `CrosshairSyncBus` with an active range `[1550, 1560]` (`seq === 1`) and a spy range listener
- **WHEN**: `bus.publishRange("chart-1", 1555, 1555)`, `bus.publishRange("chart-1", Number.NaN, 1560)`, `bus.publishRange("chart-1", 1550, Number.POSITIVE_INFINITY)`, and `bus.publishRange("", 1550, 1560)` are called
- **THEN**: the spy listener fires `0` times and `bus.getRangeState()` remains unchanged at `[1550, 1560]` with `seq === 1`

### Requirement: Deterministic `sourceId` Ownership on `clearRange` and Dual-Channel `dispose()`
`CrosshairSyncBus` MUST enforce deterministic ownership on the range channel matching the crosshair channel:
1. `clearRange(sourceId)` with a non-empty `sourceId` MUST clear the range (`active = false`, `phase = "idle"`, `sourceId = null`, `xMin = NaN`, `xMax = NaN`, `yMin = NaN`, `yMax = NaN`, `hasY = false`, incrementing `seq` and notifying `rangeListeners`) **if and only if** `rangeState.active === true && rangeState.sourceId === sourceId`. Otherwise it MUST be a zero-notification no-op.
2. `clearRange()` with `undefined` MUST unconditionally clear the range whenever `rangeState.active === true` (enabling explicit cross-chart dismissal from any peer or toolbar button).
3. `dispose()` MUST clear BOTH any active crosshair state (notifying crosshair subscribers once) AND any active range state (notifying range subscribers once) before clearing both listener arrays, setting `disposed = true`, `listenerCount === 0`, and `rangeListenerCount === 0`. Subsequent `publishRange`, `clearRange`, and `subscribeRange` calls MUST be safe no-ops.

#### Scenario: Peer chart cannot clear another chart's range with scoped sourceId, while unscoped clearRange clears unconditionally
- **GIVEN**: a `CrosshairSyncBus` where `"chart-a"` published `[1550, 1560]` (`phase: "committed"`)
- **WHEN**: `bus.clearRange("chart-b")` is called, followed by `bus.clearRange()`
- **THEN**: `bus.clearRange("chart-b")` emits `0` notifications and leaves `[1550, 1560]` active; `bus.clearRange()` emits `1` notification with `active: false, phase: "idle", sourceId: null`

#### Scenario: dispose() notifies active crosshair and active range subscribers once each and drops both channels
- **GIVEN**: a `CrosshairSyncBus` with both an active crosshair (`1` listener) and an active range (`2` listeners)
- **WHEN**: `bus.dispose()` is called twice, followed by `bus.publishRange("chart-a", 1550, 1560)` and `bus.subscribeRange(lateListener)`
- **THEN**: the first `dispose()` emits `1` inactive crosshair notification and `1` inactive range notification per listener, `bus.disposed === true`, `bus.listenerCount === 0`, `bus.rangeListenerCount === 0`, the second `dispose()` emits `0` notifications, and late calls are safe no-ops

### Requirement: `RangeWireEnvelope` Cross-Tab Sync With Independent Coalescing Flags in `attachBroadcastSync`
`@nmdevs/trace-kit-core` MUST extend `packages/core/src/sync/broadcast-bridge.ts` (still pure ES2022 with zero DOM globals) with:
- `RangeWireEnvelope`: `{ readonly kind: "range"; readonly originId: string; readonly groupId: string; readonly active: boolean; readonly phase: RangeSyncPhase; readonly sourceId: string | null; readonly xMin: number; readonly xMax: number; readonly yMin: number; readonly yMax: number; readonly hasY: boolean }`.
- Extended `SyncWireEnvelope = CrosshairWireEnvelope | RangeWireEnvelope`.
- `attachBroadcastSync(bus, channel, options)` MUST subscribe to BOTH `bus.subscribeCrosshair` and `bus.subscribeRange`, maintain **independent** `crosshairDirty` and `rangeDirty` outbound flags sharing the single coalesced flush handle, and post a `RangeWireEnvelope` when `rangeDirty` flushes and a `CrosshairWireEnvelope` when `crosshairDirty` flushes so simultaneous same-frame crosshair and range updates NEVER overwrite or starve each other.
- Inbound `RangeWireEnvelope` validation MUST verify `kind === "range"`, matching `groupId === bus.groupId`, `originId !== bridge.originId`, valid `phase` (`"idle" | "brushing" | "committed"`), and finite non-degenerate bounds when `active === true`, applying via `bus.publishRange(...)` or `bus.clearRange()` under the `applyingRemote` re-entrancy guard (zero echo loops). Malformed envelopes MUST be silently ignored without throwing.

#### Scenario: Bidirectional cross-tab range sync delivers brushing and committed envelopes with zero echo loops
- **GIVEN**: two `CrosshairSyncBus` instances (`busA`, `busB`) with matching `groupId: "bench"` linked via paired in-memory `BroadcastChannelLike` mocks (`chanA`, `chanB`)
- **WHEN**: `busA.publishRange("c1", 1552, 1562, -40, -10, true, "brushing")`, `busA.publishRange("c1", 1552, 1564, -40, -10, true, "committed")`, and `busA.clearRange("c1")` run
- **THEN**: `chanA.postMessage` is called `3` times with `kind: "range"`, `chanB.postMessage` is called `0` times (zero echo loops), and `busB.getRangeState()` mirrors `"brushing"`, `"committed"` (`[1552, 1564] × [-40, -10]`), and `"idle"` respectively

#### Scenario: Same-frame crosshair publish and range commit flush both envelopes independently without channel starvation
- **GIVEN**: `attachBroadcastSync(bus, channel, { scheduleFlush, cancelFlush })` with a manual flush queue
- **WHEN**: `bus.publishRange("c1", 1550, 1560, undefined, undefined, false, "committed")` and `bus.publishCrosshair("c1", 1555, -20, true)` both execute before the single scheduled flush fires
- **THEN**: `scheduleFlush` was invoked once, and flushing posts BOTH a `CrosshairWireEnvelope` (`x: 1555`) AND a `RangeWireEnvelope` (`xMin: 1550, xMax: 1560, phase: "committed"`)
