# Multi-Chart Sync & Measurement Markers

Complex laboratory dashboards frequently correlate multiple synchronized spectral views (e.g., transmission vs. reflection, live vs. reference sweep, or multi-tab instrument windows) alongside precision domain-anchored measurement cursors.

## Synchronized Crosshair Bus (`createCrosshairSyncBus`)

`@nmdevs/trace-kit-core` provides a framework-agnostic, zero-allocation synchronization bus (`createCrosshairSyncBus`) paired with `@nmdevs/trace-kit-renderers/controller` overlays (`createCrosshairController`, `createCrosshairOverlay`):

- **Deterministic Source Attribution**: Each chart allocates a unique identifier via `allocateSourceId()` so echo events originating from the same chart are skipped cleanly.
- **Exact Nearest-Sample Readout**: `resolveNearestSample` and `resolveTraceCollectionReadout` evaluate full-resolution payloads into reusable `createSampleReadout()` / `createTraceSampleReadout()` structs, reporting exact `(x, y)` coordinates across all linked charts.
- **Cross-Tab Synchronization**: Pair `attachBroadcastSync` (`@nmdevs/trace-kit-core`) with `createBrowserBroadcastBridge` (`@nmdevs/trace-kit-renderers/controller`) to mirror crosshair position and range selections across separate browser tabs over `BroadcastChannel`.

```ts
import { createCrosshairSyncBus, attachBroadcastSync } from "@nmdevs/trace-kit-core";
import {
  createBrowserBroadcastBridge,
  createCrosshairController,
} from "@nmdevs/trace-kit-renderers/controller";

const syncBus = createCrosshairSyncBus();
const bridge = createBrowserBroadcastBridge("trace-kit-osa-channel");
const detachBroadcast = attachBroadcastSync(syncBus, bridge);

const crosshairA = createCrosshairController({
  controller: controllerA,
  container: containerA,
  syncBus,
  syncMode: "bidirectional",
});
const crosshairB = createCrosshairController({
  controller: controllerB,
  container: containerB,
  syncBus,
  syncMode: "bidirectional",
});
```

## Range Selection Brushing (`createRangeSelectionController`)

`createRangeSelectionController` (and its compositor layer `createRangeSelectionOverlay`, styled via `DEFAULT_RANGE_SELECTION_STYLE`) enables interactive X-axis interval brushing synchronized through the same `CrosshairSyncBus`:

- Supports configurable `BrushTrigger` (`alt-drag`, `shift-drag`, or `drag`) and `BrushMode`.
- Emits `RangeSelectionEvent` and `BrushStateChangeEvent` (`snapshotRangeState`) for downstream statistical windows, integration bounds, or synchronized zoom regions.
- Cancels cleanly on `Escape` with structured `BrushCancelReason`.

## Analytical Measurement Markers (`createMeasurementMarkerController`)

`createMeasurementMarkerController` anchors measurement cursors directly in the **physical signal domain** (`MarkerAnchor` created via `createMarkerAnchor`), not in CSS pixel coordinates — markers track their exact wavelength/frequency across pan, zoom, window resize, and live sweep revisions.

### Delta Measurements (`computeMarkerDelta`)

Between any two markers `(M1, M2)`, `computeMarkerDelta` computes:

- **Spectral Delta (`Δλ` / `Δν`)**: Exact wavelength difference and optical frequency conversion (`convertSpectralDelta`, `SPEED_OF_LIGHT_M_S`).
- **Log / dB-Aware Amplitude Delta (`Δy`)**: Automatically detects `dBm` / `dB` vs. linear `mW` / `W` units (`classifyYUnit`, `resolveDbFactor`) and computes exact power ratio and dB difference into a reusable `createMarkerDeltaResult()` struct.

### Automated Peak Detection & Optical Metrology

```ts
import {
  createSpectrumEngineController,
  createMeasurementMarkerController,
} from "@nmdevs/trace-kit-renderers/controller";

const controller = createSpectrumEngineController({
  container,
  mode: "auto",
  autoResize: true,
});

const markers = createMeasurementMarkerController({
  controller,
  placementTrigger: "mod-click",
  keyboardTarget: container,
});

// Detect prominent notches on the full-resolution payload
const valleys = markers.detectPeaks({ polarity: "valley", minProminence: 6 });
if (valleys.count > 0) {
  const m1 = markers.addMarker({
    id: "notch-1",
    x: valleys.refinedX[0]!,
    kind: "valley",
  });

  // Exact -3.0103 dB (half-power) FWHM and loaded Q-factor
  const fwhm = markers.extractFwhm(m1.anchor.id);
  const qFactor = markers.extractQFactor(m1.anchor.id);
  console.log({
    fwhmNm: fwhm.fwhm,
    qFactor: qFactor.qFactor,
    bandwidthHz: qFactor.fwhmHz,
  });
}
```

When two adjacent resonant peaks or notches are marked, `markers.extractFsr(idA, idB)` computes Free Spectral Range (`FSR`) in both wavelength and optical frequency units along with cavity finesse (`F = FSR / Δλ`). All marker visuals, delta bars (`MeasurementOverlayDeltaBar`), and FWHM brackets (`MeasurementOverlayFwhmBar`) render on a dedicated compositor overlay (`createMeasurementMarkerOverlay`, `DEFAULT_MEASUREMENT_MARKER_STYLE`) without invalidating the underlying WebGL2 trace VBOs.
