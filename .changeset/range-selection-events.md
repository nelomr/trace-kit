---
"@trace-kit/core": patch
"@trace-kit/renderers": patch
"@trace-kit/vue": patch
"@trace-kit/react": patch
---

Implement zero-GC range selection events, 5-state brush controller, compositor selection overlay, and 1:1 Vue/React opt-in integration (Step 13.3: `range-selection-events`):

- **`@trace-kit/core` additive zero-GC `"range"` channel and `RangeWireEnvelope`**: Extended `CrosshairSyncBus` with independent range-selection state (`rangeListenerCount`, `getRangeState`, `publishRange`, `clearRange`, `subscribeRange`, `snapshotRangeState`, and dual-channel `dispose()`) preserving positional-scalar zero-GC guarantees (`0` GC events across `200,000` steady-state calls) and automatic `xMin < xMax` / `yMin < yMax` normalization; extended `attachBroadcastSync` with `RangeWireEnvelope` (`kind: "range"`) and independent `crosshairDirty`/`rangeDirty` coalesced flush without channel starvation.
- **`@trace-kit/renderers/controller` 5-state `BrushState` machine, gesture arbitration, and compositor selection overlay**: Added `InteractionDragMode = "brush"` and `yieldAltDrag` arbitration on `ViewportInteractionController`; added `createRangeSelectionOverlay`, `DEFAULT_RANGE_SELECTION_STYLE` (`zIndex: 15`, `translate3d` positioning, zero canvas repaints), and `createRangeSelectionController` implementing the explicit 5-state `BrushState` machine (`idle`, `armed`, `brushing`, `selected`, `cancelled`), all 9 `BrushCancelReason` codes, `computeBoxZoomDomain` linear/log10 unprojection, deep-zoom domain pre-clamping, and Canvas2D <-> WebGL2 engine-swap survival (`30` runtime exports / `51` public types).
- **`@trace-kit/vue` and `@trace-kit/react` 1:1 opt-in integration**: Added opt-in `rangeSelection`, `onRangeChange` / `@rangeChange`, and `TraceRangeSelectionOptions` across `useSpectrumEngine` and `<TraceSpectrumViewer>` with zero `pointermove`/sync component re-renders, strict 4-stage `rangeSelection -> crosshair -> interaction -> controller` teardown order, React `<StrictMode>` idempotency, SSR/hydration safety, and unchanged 3-symbol runtime export surfaces (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`).
