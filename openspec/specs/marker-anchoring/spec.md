# Capability: marker-anchoring

> Changes: `analytical-measurement-markers` (initial, Roadmap Step 13.5 — pure frozen domain-pinned `MarkerAnchor` descriptors and zero-allocation authoritative single-payload and multi-trace `TraceCollection` evaluation in `@nmdevs/trace-kit-core`).

## Requirements

### Requirement: Pure Domain-Pinned `MarkerAnchor` Descriptor Model
`@nmdevs/trace-kit-core` MUST export `createMarkerAnchor(options: CreateMarkerAnchorOptions): MarkerAnchor` together with the TypeScript types `MarkerKind` (`"point" | "peak" | "valley" | "delta"`), `MarkerInterpolationMode` (`"linear" | "nearest"`), `MarkerAnchor`, and `CreateMarkerAnchorOptions`.
1. `MarkerAnchor` MUST store pure physical domain state with zero pixel, CSS, viewport, or DOM fields:
   - `readonly id: string`
   - `readonly x: number` (binary64 absolute physical X in `xOrigin + x[i]` space)
   - `readonly traceId: string | null` (`null` targets the single active payload or `entries[0]` of a `TraceCollection`)
   - `readonly kind: MarkerKind` (default `"point"`)
   - `readonly label: string` (default `options.id`)
   - `readonly referenceMarkerId: string | null` (default `null`)
2. `createMarkerAnchor` MUST validate that `options.id` is a non-empty string (`options.id.trim().length > 0`) and `Number.isFinite(options.x)` is `true`, throwing a `RangeError` synchronously on invalid inputs.
3. The returned `MarkerAnchor` MUST be frozen (`Object.freeze`) so callers cannot silently mutate anchored coordinates without creating or updating an anchor explicitly.

#### Scenario: `createMarkerAnchor` produces a frozen domain-only descriptor with defaults
- **GIVEN**: `CreateMarkerAnchorOptions` `{ id: "M1", x: 1550.125 }`
- **WHEN**: `const anchor = createMarkerAnchor({ id: "M1", x: 1550.125 })` is called
- **THEN**: `Object.isFrozen(anchor) === true`, `anchor.id === "M1"`, `anchor.x === 1550.125`, `anchor.traceId === null`, `anchor.kind === "point"`, `anchor.label === "M1"`, and `anchor.referenceMarkerId === null`

#### Scenario: Invalid anchor `id` or non-finite `x` throws `RangeError` synchronously
- **GIVEN**: invalid inputs `{ id: "", x: 1550 }`, `{ id: "   ", x: 1550 }`, `{ id: "M1", x: Number.NaN }`, and `{ id: "M1", x: Number.POSITIVE_INFINITY }`
- **WHEN**: `createMarkerAnchor` is called with each input
- **THEN**: every call throws a `RangeError` synchronously

### Requirement: Zero-Allocation Single-Payload Authoritative Marker Evaluation
`@nmdevs/trace-kit-core` MUST export `createEvaluatedMarker(): EvaluatedMarker` and `evaluateMarkerAnchor(anchor: MarkerAnchor, payload: SpectrumDataPayload, out: EvaluatedMarker, options?: EvaluateMarkerOptions): EvaluatedMarker`.
1. `EvaluatedMarker` MUST expose caller-owned mutable fields `id: string`, `traceId: string | null`, `kind: MarkerKind`, `label: string`, `referenceMarkerId: string | null`, `anchorX: number`, `x: number`, `y: number`, `found: boolean`, `inBounds: boolean`, `isGap: boolean`, `interpolated: boolean`, `leftIndex: number`, `rightIndex: number`, and `sourceRevision: number`.
2. `evaluateMarkerAnchor` MUST write directly into `out` and return `out` with `0` heap allocations on steady-state calls.
3. By default (`options?.interpolation ?? "linear"`), `evaluateMarkerAnchor` MUST resolve `y(anchor.x)` via `interpolateSampleAtX` (respecting `clampToBounds: false` by default and `NaN` gap-sentinel safety). When `options?.interpolation === "nearest"`, it MUST snap to the nearest authoritative sample in binary64 physical X (`resolveNearestSample` semantics, preserving `isGap: true` on `NaN` samples and setting `interpolated: false`).
4. `evaluateMarkerAnchor` MUST stamp `out.sourceRevision = payload.revision` so downstream overlays and consumers can verify evaluation freshness after `commitPayloadRevision`.

#### Scenario: Authoritative marker evaluation interpolates between samples and stamps `sourceRevision`
- **GIVEN**: a `MarkerAnchor` at `x = 1550.25`, a `SpectrumDataPayload` (`xOrigin = 1550`, `x = [0, 0.5, 1.0]`, `y = [-20, -10, -30]`, `revision = 4`), and `out = createEvaluatedMarker()`
- **WHEN**: `evaluateMarkerAnchor(anchor, payload, out)` is called
- **THEN**: `out.found === true`, `out.inBounds === true`, `out.isGap === false`, `out.interpolated === true`, `out.anchorX === 1550.25`, `out.x === 1550.25`, `out.y === -15`, `out.leftIndex === 0`, `out.rightIndex === 1`, and `out.sourceRevision === 4`

#### Scenario: Nearest interpolation mode snaps to the closest authoritative sample
- **GIVEN**: a `MarkerAnchor` at `x = 1550.12` on the same payload (`x = [0, 0.5, 1.0]`, `y = [-20, -10, -30]`)
- **WHEN**: `evaluateMarkerAnchor(anchor, payload, out, { interpolation: "nearest" })` is called
- **THEN**: `out.found === true`, `out.interpolated === false`, `out.leftIndex === 0`, `out.rightIndex === 0`, `out.x === 1550.0`, `out.y === -20`, and `out.anchorX === 1550.12`

#### Scenario: In-place `commitPayloadRevision` updates re-evaluated marker `y` and `sourceRevision`
- **GIVEN**: a `MarkerAnchor` pinned at `x = 1550.25` evaluated against `payload` (`revision = 1`, `y = -15`)
- **WHEN**: `payload.y` is mutated in place to `[-40, -20, -60]`, `commitPayloadRevision(payload, 3)` increments `payload.revision` to `2`, and `evaluateMarkerAnchor(anchor, payload, out)` runs again
- **THEN**: `out.anchorX === 1550.25`, `out.y === -30`, and `out.sourceRevision === 2`

### Requirement: Multi-Trace `TraceCollection` Authoritative Marker Evaluation
`@nmdevs/trace-kit-core` MUST export `evaluateMarkerAnchorOnCollection(anchor: MarkerAnchor, collection: TraceCollection, out: EvaluatedMarker, options?: EvaluateMarkerOptions): EvaluatedMarker`.
1. Target trace lookup MUST use an indexed `for` loop over `collection.entries` (zero `Map` or closure allocations):
   - When `anchor.traceId !== null`, it MUST match the entry whose `entry.id === anchor.traceId`.
   - When `anchor.traceId === null`, it MUST target `collection.entries[0]` when the collection is non-empty.
2. When a matching trace entry is found, `evaluateMarkerAnchorOnCollection` MUST evaluate against `entry.payload` using that trace's own `xOrigin + x[i]`, stamp `out.traceId = entry.id`, and stamp `out.sourceRevision = entry.payload.revision`.
3. When `collection.entries.length === 0` or `anchor.traceId` does not match any entry, `evaluateMarkerAnchorOnCollection` MUST NOT throw; it MUST write `found = false`, `inBounds = false`, `isGap = false`, `interpolated = false`, `x = anchor.x`, `y = Number.NaN`, `leftIndex = -1`, `rightIndex = -1`, and `sourceRevision = -1`.

#### Scenario: Multi-trace anchor evaluates against the targeted trace's own `xOrigin` and payload revision
- **GIVEN**: a `TraceCollection` with trace `"ch1"` (`xOrigin = 1550`, `revision = 2`, `y(1550.5) = -12`) and trace `"ch2"` (`xOrigin = 1550`, `revision = 7`, `y(1550.5) = -34`)
- **WHEN**: `evaluateMarkerAnchorOnCollection` is called with `anchor = createMarkerAnchor({ id: "M2", x: 1550.5, traceId: "ch2" })`
- **THEN**: `out.found === true`, `out.traceId === "ch2"`, `out.y === -34`, and `out.sourceRevision === 7`

#### Scenario: Missing `traceId` or empty `TraceCollection` returns `found: false` and `sourceRevision: -1`
- **GIVEN**: a `TraceCollection` containing only trace `"ch1"` and `anchor = createMarkerAnchor({ id: "M3", x: 1550.5, traceId: "missing" })`
- **WHEN**: `evaluateMarkerAnchorOnCollection(anchor, collection, out)` is called
- **THEN**: `out.found === false`, `out.inBounds === false`, `Number.isNaN(out.y) === true`, `out.leftIndex === -1`, `out.rightIndex === -1`, and `out.sourceRevision === -1`
