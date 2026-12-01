---
"@trace-kit/core": patch
"@trace-kit/renderers": patch
"@trace-kit/vue": patch
"@trace-kit/react": patch
---

Implement zero-GC multi-chart crosshair synchronization, pre-decimation nearest-sample lookup, compositor overlay controller, and 1:1 Vue/React opt-in integration (Step 13: `crosshair-sync-bus`):

- **`@trace-kit/core` zero-GC sync bus, BroadcastChannelLike bridge, and $O(\log N)$ f64 nearest-sample lookup**: Added `createCrosshairSyncBus`, `snapshotCrosshairState`, `allocateSourceId`, and `attachBroadcastSync` (pure structural `BroadcastChannelLike` with `originId` echo suppression and coalesced outbound flush) alongside `projectAbsoluteX`, `createSampleReadout`, `createTraceSampleReadout`, `resolveNearestSample`, and `resolveTraceCollectionReadout` (binary64 `xOrigin + x[i]` precision, deterministic lower-index tie-breaking, and `NaN` gap-sentinel preservation without cross-gap interpolation). Extended ESLint hot-path rules and `PerformanceObserver` zero-GC gates to cover `packages/core/src/sync/**/*.ts`.
- **`@trace-kit/renderers/controller` compositor crosshair overlay, controller, and authoritative access seam**: Exposed readonly `data`, `traces`, `yAxes`, and `subscribeLayoutChange` on `SpectrumEngineController` (keeping `FigureRenderer` frozen at 11 members); added `createCrosshairOverlay`, `DEFAULT_CROSSHAIR_STYLE`, `createCrosshairController`, and lazy `createBrowserBroadcastBridge` driving plot-clipped `translate3d(...)` hairlines and pooled snap dots with zero canvas repaints, reflow-free cached `DOMRect`, `hideDuringGesture` suppression, and Canvas2D <-> WebGL2 engine-swap survival.
- **`@trace-kit/vue` and `@trace-kit/react` 1:1 opt-in integration**: Added opt-in `syncBus`, `crosshair`, `syncId`, and `onCrosshairChange` / `@crosshairChange` across `useSpectrumEngine` and `<TraceSpectrumViewer>` with zero hover/sync component re-renders, strict `crosshair -> interaction -> controller` teardown order, React `<StrictMode>` idempotency, SSR/hydration safety, and unchanged 3-symbol runtime export surfaces (`["TraceSpectrumViewer", "snapshotDomain", "useSpectrumEngine"]`).
