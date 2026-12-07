# Capability: keyboard-viewport-control

> Focus-scoped keyboard viewport pan (`Arrow*` = 10%, `Shift+Arrow*` = 2% fine step), center-anchored zoom (`+`/`=` = 0.8x, `-`/`_` = 1.25x), home reset (`Home`/`0`), and gesture cancel (`Escape`) integrated directly into `ViewportInteractionController` via `keyboardTarget?: EventTarget | null`, emitting `"keyboard"` as an explicit `ViewportMutationReason`, protected by modifier and interactive-descendant safety guards, with deterministic listener teardown.

## Requirements

### Requirement: Focus-Scoped Keyboard Target Configuration on `ViewportInteractionController`
`ViewportInteractionControllerOptions` MUST accept:
- `keyboard?: boolean` (default `true`): enables or disables focus-scoped keyboard viewport navigation.
- `keyboardTarget?: EventTarget | null` (default `options.controller.container` when omitted): the DOM `EventTarget` on which the persistent focus-scoped `keydown` listener is registered. When `keyboardTarget` is explicitly `null`, no keyboard listener is attached.

Adapters (`@nmdevs/trace-kit-vue`, `@nmdevs/trace-kit-react`) MUST pass the outer `[data-trace-kit-viewer]` element as `keyboardTarget` so keyboard events work while `[data-trace-kit-surface]` remains `aria-hidden="true"` and non-focusable. Headless/vanilla consumers omitting `keyboardTarget` MUST continue to receive keyboard control directly on `controller.container`.

#### Scenario: Custom keyboardTarget receives keyboard navigation while pointer surface stays aria-hidden
- **GIVEN**: an outer `viewerEl` (`tabIndex = 0`) wrapping an inner `surfaceEl` (`aria-hidden="true"`), with `createViewportInteractionController({ controller, keyboardTarget: viewerEl })` where `controller.container === surfaceEl`
- **WHEN**: a `KeyboardEvent("keydown", { key: "ArrowRight", cancelable: true })` is dispatched on `viewerEl`
- **THEN**: `controller.domain` pans right by `10%` of the X span and `event.defaultPrevented === true`, even though `surfaceEl` never receives the `keydown` event

#### Scenario: Omitting keyboardTarget defaults cleanly to controller.container
- **GIVEN**: `createViewportInteractionController({ controller })` without specifying `keyboardTarget`
- **WHEN**: a `KeyboardEvent("keydown", { key: "ArrowLeft", cancelable: true })` is dispatched on `controller.container`
- **THEN**: `controller.domain` pans left by `10%` of the X span and `event.defaultPrevented === true`

### Requirement: Precision-Instrument Keyboard Navigation Key Map (`Shift+Arrow*` = 2% Fine Step)
While `enabled === true`, `keyboard === true`, and `!disposed`, `ViewportInteractionController` MUST dispatch the following key map on `keyboardTarget`:
- `ArrowLeft`: pan X by `-0.10` (`-10%` of current visible X span); with `shiftKey === true`: fine pan X by `-0.02` (`-2%`).
- `ArrowRight`: pan X by `+0.10` (`+10%` of current visible X span); with `shiftKey === true`: fine pan X by `+0.02` (`+2%`).
- `ArrowUp`: pan Y by `+0.10` (`+10%` of current visible Y span); with `shiftKey === true`: fine pan Y by `+0.02` (`+2%`).
- `ArrowDown`: pan Y by `-0.10` (`-10%` of current visible Y span); with `shiftKey === true`: fine pan Y by `-0.02` (`-2%`).
- `+` or `=`: zoom in on X and Y by factor `0.8` anchored at viewport center `(0.5, 0.5)`.
- `-` or `_`: zoom out on X and Y by factor `1.25` anchored at viewport center `(0.5, 0.5)`.
- `Home` or `0`: restore `homeDomain` via `resetDomain()`.
- `Escape`: cancel any active pointer/box-zoom gesture via `cancelGesture()`.

All keyboard pan and zoom calculations MUST reuse the existing `computePanDomain` and `computeZoomDomain` clamping pipelines (respecting `constraints` and log-Y positivity guards) and call `controller.requestRender()`.

#### Scenario: Standard Arrow keys pan 10% and Shift+Arrow keys pan 2% along X and Y
- **GIVEN**: a mounted `ViewportInteractionController` with linear domain `{ xMin: 100, xMax: 200, yMin: -80, yMax: 20 }` (X span `100`, Y span `100`)
- **WHEN**: `ArrowRight`, then `Shift+ArrowLeft`, then `ArrowUp`, then `Shift+ArrowDown` are dispatched on `keyboardTarget`
- **THEN**: after `ArrowRight` X is `[110, 210]`; after `Shift+ArrowLeft` X is `[108, 208]`; after `ArrowUp` Y is `[-70, 30]`; after `Shift+ArrowDown` Y is `[-72, 28]`

#### Scenario: Plus/Equals zoom in by 0.8x and Minus/Underscore zoom out by 1.25x around viewport center
- **GIVEN**: a mounted `ViewportInteractionController` with linear domain `{ xMin: 0, xMax: 100, yMin: 0, yMax: 100 }` (center `(50, 50)`)
- **WHEN**: `"+"` (or `"="`) is dispatched, followed by `"-"` (or `"_"`)
- **THEN**: after `"+"` the domain is `[10, 90] x [10, 90]` (span `80`, center `(50, 50)`); after `"-"` the domain returns to `[0, 100] x [0, 100]` (within floating-point tolerance `1e-9`)

#### Scenario: Home and 0 restore homeDomain and Escape cancels active gestures
- **GIVEN**: a mounted `ViewportInteractionController` whose `homeDomain` is `{ xMin: 1530, xMax: 1565, yMin: -80, yMax: 0 }`, currently zoomed to `{ xMin: 1545, xMax: 1555, yMin: -60, yMax: -10 }`
- **WHEN**: `"Home"` (or `"0"`) is dispatched on `keyboardTarget`, and separately an active drag/box-zoom gesture receives `"Escape"`
- **THEN**: `"Home"`/`"0"` restores `{ xMin: 1530, xMax: 1565, yMin: -80, yMax: 0 }`, and `"Escape"` transitions `interaction.state` to `"idle"` and `controller.gestureActive` to `false`

### Requirement: Explicit `"keyboard"` `ViewportMutationReason` and Settled Invalidation Pipeline
`ViewportMutationReason` MUST include `"keyboard"` as an explicit union member.
- Every keyboard pan (`Arrow*` / `Shift+Arrow*`) and keyboard zoom (`+`/`=`/`-`/`_`) mutation that changes the domain MUST invoke `onDomainChange(domain, "keyboard")` and emit a settled invalidation `onInvalidate({ phase: "settled", domain, seq, reason: "keyboard" })` with strictly monotonic `seq` so Worker decimation and a11y projections refresh identically to pointer/wheel settlements.
- Keyboard `Home` and `0` MUST invoke `resetDomain()`, emitting `reason: "reset"` on `onDomainChange` and `onInvalidate({ phase: "settled", ... })`.
- Programmatic `panByFraction(...)` and `zoomByFactor(...)` API calls MUST continue emitting `reason: "programmatic"`.

#### Scenario: Keyboard pan and zoom emit reason "keyboard" on both onDomainChange and settled onInvalidate
- **GIVEN**: a `ViewportInteractionController` with spies attached to `onDomainChange` and `onInvalidate`
- **WHEN**: `ArrowRight` and then `"+"` are dispatched on `keyboardTarget`
- **THEN**: both callbacks fire twice with `reason === "keyboard"`, `onInvalidate` fires with `phase === "settled"` and strictly increasing `seq`, and direct `interaction.panByFraction(0.1, 0)` still emits `reason === "programmatic"`

### Requirement: Modifier Guard, Interactive-Descendant Guard, and Selective `preventDefault()`
The `keyboardTarget` `keydown` handler MUST enforce three strict safety guards:
1. **Modifier guard**: If `event.ctrlKey || event.metaKey || event.altKey` is `true`, the handler MUST ignore the event completely and MUST NOT call `event.preventDefault()`, preserving browser zoom (`Cmd/Ctrl + +/-/0`) and OS/browser navigation shortcuts.
2. **Interactive-descendant guard**: If `event.target` is an element that is (or is contained within) an interactive control — `INPUT`, `TEXTAREA`, `SELECT`, `BUTTON`, `A[href]`, `[contenteditable]` (where `isContentEditable` or attribute is not `"false"`), or an element with an interactive ARIA widget role (`textbox`, `combobox`, `listbox`, `slider`, `spinbutton`, `button`, `menuitem`, `tab`, `checkbox`, `radio`, `switch`) — the handler MUST ignore the event completely and MUST NOT call `event.preventDefault()`.
3. **Selective `preventDefault()`**: The handler MUST call `event.preventDefault()` ONLY for matched viewport navigation keys (`ArrowLeft`, `ArrowRight`, `ArrowUp`, `ArrowDown`, `+`, `=`, `-`, `_`, `Home`, `0`, and `Escape` when an active gesture is cancelled). Unmatched keys (e.g., `Tab`, `Enter`, `Space`, letter keys) MUST NEVER have `preventDefault()` called.

#### Scenario: Ctrl/Meta/Alt shortcuts are never hijacked
- **GIVEN**: a mounted `ViewportInteractionController` with `keyboard: true`
- **WHEN**: cancelable `keydown` events are dispatched on `keyboardTarget` for `Ctrl++`, `Meta+-`, `Ctrl+0`, and `Alt+ArrowLeft`
- **THEN**: `controller.domain` is unchanged, `onDomainChange` is not called, and `event.defaultPrevented` is `false` for all four events

#### Scenario: Keystrokes inside interactive overlay controls are never swallowed
- **GIVEN**: a `viewerEl` (`keyboardTarget`) containing an overlay `<input type="text">`, `<button>`, `<select>`, and `<div contenteditable="true">`
- **WHEN**: cancelable `ArrowLeft`, `"+"`, `"0"`, and `"-"` `keydown` events are dispatched with `bubbles: true` on each of those interactive descendants
- **THEN**: `controller.domain` is unchanged and `event.defaultPrevented` is `false` for every event

#### Scenario: Unmatched keys like Tab pass through without preventDefault
- **GIVEN**: a mounted `ViewportInteractionController` with `keyboard: true`
- **WHEN**: cancelable `Tab`, `Enter`, and `"a"` `keydown` events are dispatched directly on `keyboardTarget`
- **THEN**: `event.defaultPrevented` is `false` and `controller.domain` is unchanged

### Requirement: Clean Lifecycle, Disablement, and Deterministic Teardown
- When `keyboard: false` is configured OR `setEnabled(false)` is active, `keyboardTarget` `keydown` events MUST NOT mutate the domain and MUST NOT call `event.preventDefault()`.
- The persistent `keyboardTarget` listener MUST remain cleanly decoupled from the active-gesture document-level `#escapeTarget` listener so `Escape` still cancels an in-progress pointer drag even when focus is outside `keyboardTarget`.
- Calling `dispose()` MUST remove the `keyboardTarget` `keydown` listener once (strictly balanced `addEventListener`/`removeEventListener`) and repeated `dispose()` calls MUST be idempotent no-ops.

#### Scenario: dispose() removes keyboardTarget listener cleanly and setEnabled(false) suppresses keyboard navigation
- **GIVEN**: a `keyboardTarget` with spied `addEventListener` and `removeEventListener`
- **WHEN**: `createViewportInteractionController({ controller, keyboardTarget })` is constructed, `setEnabled(false)` is called and `ArrowRight` is dispatched, `setEnabled(true)` is called, and then `dispose()` is called twice
- **THEN**: `ArrowRight` while disabled does not mutate domain or prevent default; after the first `dispose()`, `removeEventListener` matches `addEventListener` on `keyboardTarget` (`removeCount === addCount`), subsequent `ArrowRight` events are ignored, and the second `dispose()` performs zero additional removals
