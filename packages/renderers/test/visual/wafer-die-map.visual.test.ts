import {
  COLOR_SCALE_NORM_CATEGORICAL,
  COLOR_SCALE_NORM_LINEAR,
  DEFAULT_EXCLUDED_RGBA,
  DEFAULT_NAN_RGBA,
  WAFER_DIE_STATUS_EDGE_EXCLUDED,
  WAFER_DIE_STATUS_MISSING,
  WAFER_DIE_STATUS_VALID,
  commitWaferMapRevision,
  createColorScaleLut,
  createWaferGeometry,
  createWaferMapPayload,
  createWaferViewportTransform,
  fillColorScaleLut,
  generateWaferGridPayload,
  projectWaferMmToCss,
  type CategoricalBinColor,
  type RgbaTuple,
  type WaferMapPayload,
} from "@nmdevs/trace-kit-core";
import { afterEach, describe, expect, it } from "vitest";
import {
  Canvas2DWaferRenderer,
  WebGL2WaferRenderer,
  createWaferMapController,
  type WaferContextLostEvent,
  type WaferContextRestoredEvent,
  type WaferMapController,
  type WaferRenderState,
} from "../../src/wafer/index.js";

const WIDTH = 400;
const HEIGHT = 400;
const DPR = 1;
const EVENT_TIMEOUT_MS = 5_000;

const activeContainers: HTMLElement[] = [];

function createMountedContainer(w = WIDTH, h = HEIGHT): HTMLDivElement {
  const el = document.createElement("div");
  el.style.width = `${w}px`;
  el.style.height = `${h}px`;
  el.style.position = "relative";
  document.body.appendChild(el);
  activeContainers.push(el);
  return el;
}

function makeCanvas(w = WIDTH, h = HEIGHT): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
  return c;
}

function captureCanvas(canvas: HTMLCanvasElement): ImageData {
  const scratch = document.createElement("canvas");
  scratch.width = canvas.width;
  scratch.height = canvas.height;
  const ctx = scratch.getContext("2d");
  if (ctx === null) {
    throw new Error("Failed to acquire 2d context on scratch canvas");
  }
  ctx.drawImage(canvas, 0, 0);
  return ctx.getImageData(0, 0, scratch.width, scratch.height);
}

function captureComposited(controller: WaferMapController, renderFirst: boolean): ImageData {
  const canvases = controller.canvases;
  expect(canvases.length).toBeGreaterThan(0);
  const first = canvases[0]!;
  const scratch = document.createElement("canvas");
  scratch.width = first.width;
  scratch.height = first.height;
  const ctx = scratch.getContext("2d");
  if (ctx === null) {
    throw new Error("Failed to acquire 2d context on scratch canvas");
  }
  if (renderFirst) {
    controller.renderNow();
  }
  for (let i = 0; i < canvases.length; i += 1) {
    ctx.drawImage(canvases[i]!, 0, 0);
  }
  return ctx.getImageData(0, 0, scratch.width, scratch.height);
}

function samplePixel(image: ImageData, cssX: number, cssY: number): [number, number, number, number] {
  const x = Math.min(image.width - 1, Math.max(0, Math.round(cssX)));
  const y = Math.min(image.height - 1, Math.max(0, Math.round(cssY)));
  const idx = (y * image.width + x) * 4;
  return [image.data[idx]!, image.data[idx + 1]!, image.data[idx + 2]!, image.data[idx + 3]!];
}

function expectRgbClose(
  actual: readonly [number, number, number, number],
  expected: readonly [number, number, number, number],
  tolerance = 4,
): void {
  expect(Math.abs(actual[0] - expected[0])).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(actual[1] - expected[1])).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(actual[2] - expected[2])).toBeLessThanOrEqual(tolerance);
}

function countMismatchedPixels(a: ImageData, b: ImageData): number {
  expect(a.width).toBe(b.width);
  expect(a.height).toBe(b.height);
  const da = a.data;
  const db = b.data;
  let mismatches = 0;
  for (let i = 0; i < da.length; i += 4) {
    if (
      da[i] !== db[i] ||
      da[i + 1] !== db[i + 1] ||
      da[i + 2] !== db[i + 2] ||
      da[i + 3] !== db[i + 3]
    ) {
      mismatches += 1;
    }
  }
  return mismatches;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timerId = setTimeout(
      () => reject(new Error(`Timed out waiting for ${label}`)),
      EVENT_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timerId !== undefined) clearTimeout(timerId);
  }
}

async function nextMacrotask(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

function buildProbePayload(): WaferMapPayload {
  const geom = createWaferGeometry({
    diameterMm: 200,
    dieWidthMm: 18,
    dieHeightMm: 18,
    scribeXMm: 4,
    scribeYMm: 4,
    edgeExclusionMm: 0,
    fiducialKind: "notch",
  });
  const payload = createWaferMapPayload({
    geometry: geom,
    capacity: 5,
    metricName: "Probe",
    metricUnit: "a.u.",
  });

  // 5 well-separated dies: low (0.0), mid (0.5), high (1.0), NaN, EDGE_EXCLUDED
  const specs: Array<{
    row: number;
    col: number;
    val: number;
    bin: number;
    status: number;
  }> = [
    { row: 0, col: -2, val: 0.0, bin: 1, status: WAFER_DIE_STATUS_VALID },
    { row: 0, col: -1, val: 0.5, bin: 2, status: WAFER_DIE_STATUS_VALID },
    { row: 0, col: 0, val: 1.0, bin: 3, status: WAFER_DIE_STATUS_VALID },
    { row: 0, col: 1, val: Number.NaN, bin: 4, status: WAFER_DIE_STATUS_MISSING },
    { row: 0, col: 2, val: 0.25, bin: 5, status: WAFER_DIE_STATUS_EDGE_EXCLUDED },
  ];

  for (let i = 0; i < specs.length; i += 1) {
    const s = specs[i]!;
    payload.rows[i] = s.row;
    payload.cols[i] = s.col;
    payload.xMm[i] = s.col * geom.pitchXMm;
    payload.yMm[i] = s.row * geom.pitchYMm;
    payload.values[i] = s.val;
    payload.bins[i] = s.bin;
    payload.status[i] = s.status;
  }
  commitWaferMapRevision(payload, specs.length);
  return payload;
}

afterEach(() => {
  while (activeContainers.length > 0) {
    activeContainers.pop()?.remove();
  }
});

describe("Wafer die map real Chromium visual & GPU fidelity probes", () => {
  it("matches CPU viridis LUT, categorical GL_NEAREST bins, NaN, and EDGE_EXCLUDED colors within +-4 on both Canvas2D and WebGL2", () => {
    const payload = buildProbePayload();
    const transform = createWaferViewportTransform({
      diameterMm: 200,
      cssWidth: WIDTH,
      cssHeight: HEIGHT,
      dpr: DPR,
    });
    const viridisLut = fillColorScaleLut("viridis", createColorScaleLut());
    const expectedLow: RgbaTuple = [viridisLut[0]!, viridisLut[1]!, viridisLut[2]!, 255];
    const midIdx = Math.round(0.5 * 255) * 4;
    const expectedMid: RgbaTuple = [
      viridisLut[midIdx]!,
      viridisLut[midIdx + 1]!,
      viridisLut[midIdx + 2]!,
      255,
    ];
    const highIdx = 255 * 4;
    const expectedHigh: RgbaTuple = [
      viridisLut[highIdx]!,
      viridisLut[highIdx + 1]!,
      viridisLut[highIdx + 2]!,
      255,
    ];
    const opaqueExcluded: RgbaTuple = [90, 100, 120, 255];
    const opaqueNan: RgbaTuple = [DEFAULT_NAN_RGBA[0], DEFAULT_NAN_RGBA[1], DEFAULT_NAN_RGBA[2], 255];

    const c2dSurface = makeCanvas();
    const c2d = new Canvas2DWaferRenderer({ surface: c2dSurface });
    c2d.resize(WIDTH, HEIGHT, DPR);

    const underlay = makeCanvas();
    const plot = makeCanvas();
    const overlay = makeCanvas();
    const gl2 = new WebGL2WaferRenderer({ surfaces: { underlay, plot, overlay } });
    gl2.resize(WIDTH, HEIGHT, DPR);

    try {
      const continuousState: WaferRenderState = {
        payload,
        transform,
        colorScale: {
          displayMode: "continuous",
          preset: "viridis",
          normMode: COLOR_SCALE_NORM_LINEAR,
          domainMin: 0,
          domainMax: 1,
          nanRgba: opaqueNan,
          excludedRgba: opaqueExcluded,
        },
        hoveredDieIndex: -1,
        focusedDieIndex: -1,
        selectedDieIndices: new Set(),
        style: { showBorders: false },
        colorBar: { visible: false },
      };

      c2d.render(continuousState);
      gl2.render(continuousState);

      const c2dImg = captureCanvas(c2dSurface);
      const glPlotImg = captureCanvas(plot);

      const expectedContinuous: readonly RgbaTuple[] = [
        expectedLow,
        expectedMid,
        expectedHigh,
        opaqueNan,
        opaqueExcluded,
      ];
      const pt = { x: 0, y: 0 };
      for (let i = 0; i < expectedContinuous.length; i += 1) {
        projectWaferMmToCss(transform, payload.xMm[i]!, payload.yMm[i]!, pt);
        const c2dPx = samplePixel(c2dImg, pt.x, pt.y);
        const glPx = samplePixel(glPlotImg, pt.x, pt.y);
        expectRgbClose(c2dPx, expectedContinuous[i]!, 4);
        expectRgbClose(glPx, expectedContinuous[i]!, 4);
        // Explicitly prove non-mipmap 256x1 LUT never sampled opaque black (0,0,0)
        expect(glPx[0] + glPx[1] + glPx[2]).toBeGreaterThan(20);
      }

      // Categorical bin mode (GL_NEAREST)
      const catBins: readonly CategoricalBinColor[] = [
        { bin: 1, rgba: [20, 210, 90, 255] },
        { bin: 2, rgba: [230, 50, 60, 255] },
        { bin: 3, rgba: [40, 140, 245, 255] },
      ];
      const categoricalState: WaferRenderState = {
        payload,
        transform,
        colorScale: {
          displayMode: "categorical",
          normMode: COLOR_SCALE_NORM_CATEGORICAL,
          categoricalBins: catBins,
          categoricalFallbackRgba: DEFAULT_EXCLUDED_RGBA,
          nanRgba: opaqueNan,
          excludedRgba: opaqueExcluded,
        },
        hoveredDieIndex: -1,
        focusedDieIndex: -1,
        selectedDieIndices: new Set(),
        style: { showBorders: false },
        colorBar: { visible: false },
      };

      c2d.render(categoricalState);
      gl2.render(categoricalState);

      const c2dCatImg = captureCanvas(c2dSurface);
      const glCatImg = captureCanvas(plot);
      for (let i = 0; i < 3; i += 1) {
        projectWaferMmToCss(transform, payload.xMm[i]!, payload.yMm[i]!, pt);
        expectRgbClose(samplePixel(c2dCatImg, pt.x, pt.y), catBins[i]!.rgba, 4);
        expectRgbClose(samplePixel(glCatImg, pt.x, pt.y), catBins[i]!.rgba, 4);
      }
    } finally {
      c2d.dispose();
      gl2.dispose();
    }
  });

  it("preserves bright LUT fill luminance without moiré border washout on high-density < 4 dev px wafers", () => {
    const geom = createWaferGeometry({
      diameterMm: 300,
      dieWidthMm: 2.3,
      dieHeightMm: 2.3,
      scribeXMm: 0.1,
      scribeYMm: 0.1,
      edgeExclusionMm: 0,
    });
    const payload = generateWaferGridPayload(geom);
    expect(payload.dieCount).toBeGreaterThan(10_000);
    for (let i = 0; i < payload.dieCount; i += 1) {
      payload.values[i] = 1.0;
    }
    commitWaferMapRevision(payload);

    // At 400x400, fitPxPerMm = 352 / 300 = 1.173 => die size = 2.3 * 1.173 = 2.70 dev px (< 3 px)
    const transform = createWaferViewportTransform({
      diameterMm: 300,
      cssWidth: WIDTH,
      cssHeight: HEIGHT,
      dpr: DPR,
    });
    expect(geom.dieWidthMm * transform.pxPerMm * DPR).toBeLessThan(3);

    const underlay = makeCanvas();
    const plot = makeCanvas();
    const overlay = makeCanvas();
    const gl2 = new WebGL2WaferRenderer({
      surfaces: { underlay, plot, overlay },
      style: { showBorders: true, dieBorderStroke: "#000000", dieBorderWidthPx: 1 },
    });
    gl2.resize(WIDTH, HEIGHT, DPR);

    try {
      gl2.render({
        payload,
        transform,
        colorScale: {
          preset: "viridis",
          domainMin: 0,
          domainMax: 1,
        },
        hoveredDieIndex: -1,
        focusedDieIndex: -1,
        selectedDieIndices: new Set(),
        colorBar: { visible: false },
      });

      const plotImg = captureCanvas(plot);
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let sampleCount = 0;
      for (let dy = -30; dy <= 30; dy += 2) {
        for (let dx = -30; dx <= 30; dx += 2) {
          const px = samplePixel(plotImg, WIDTH * 0.5 + dx, HEIGHT * 0.5 + dy);
          if (px[3] > 200) {
            rSum += px[0];
            gSum += px[1];
            bSum += px[2];
            sampleCount += 1;
          }
        }
      }
      expect(sampleCount).toBeGreaterThan(200);
      const meanR = rSum / sampleCount;
      const meanG = gSum / sampleCount;
      const meanB = bSum / sampleCount;
      // Viridis yellow endpoint is [253, 231, 37]: anti-moiré fade must preserve bright yellow
      expect(meanR).toBeGreaterThan(220);
      expect(meanG).toBeGreaterThan(200);
      expect(meanB).toBeLessThan(70);
    } finally {
      gl2.dispose();
    }
  });

  it("recovers pixel-identically after real Chromium WEBGL_lose_context and falls back cleanly to Canvas2D when WebGL2 is unavailable", async () => {
    const payload = buildProbePayload();

    // 1. Real Chromium WEBGL_lose_context -> restoreContext() recovery
    const containerA = createMountedContainer();
    const lostDeferred = createDeferred<WaferContextLostEvent>();
    const restoredDeferred = createDeferred<WaferContextRestoredEvent>();
    let syncPostPlot: ImageData | null = null;
    let controllerA: WaferMapController | null = null;

    controllerA = createWaferMapController({
      container: containerA,
      mode: "webgl2",
      payload,
      autoResize: false,
      initialWidth: WIDTH,
      initialHeight: HEIGHT,
      initialDpr: DPR,
      colorScale: { preset: "viridis", domainMin: 0, domainMax: 1 },
      onContextLost: (e) => lostDeferred.resolve(e),
      onContextRestored: (e) => {
        if (controllerA !== null) {
          syncPostPlot = captureCanvas(controllerA.canvases[1]!);
        }
        restoredDeferred.resolve(e);
      },
    });

    try {
      expect(controllerA.activeKind).toBe("webgl2");
      expect(controllerA.contextLost).toBe(false);
      controllerA.renderNow();

      const prePlotCanvas = controllerA.canvases[1]!;
      const prePlotImage = captureCanvas(prePlotCanvas);
      const preComposite = captureComposited(controllerA, true);

      const gl = prePlotCanvas.getContext("webgl2");
      expect(gl).not.toBeNull();
      const ext = gl!.getExtension("WEBGL_lose_context");
      expect(ext).not.toBeNull();

      ext!.loseContext();
      await withTimeout(lostDeferred.promise, "wafer onContextLost");
      await nextMacrotask();
      expect(controllerA.contextLost).toBe(true);

      ext!.restoreContext();
      const restored = await withTimeout(restoredDeferred.promise, "wafer onContextRestored");
      expect(controllerA.contextLost).toBe(false);
      expect(controllerA.canvases[1]).toBe(prePlotCanvas);
      expect(restored.restoreCount).toBe(1);
      expect(restored.rehydrated).toBe(true);
      expect(syncPostPlot).not.toBeNull();
      expect(countMismatchedPixels(syncPostPlot!, prePlotImage)).toBe(0);

      const postComposite = captureComposited(controllerA, true);
      expect(countMismatchedPixels(postComposite, preComposite)).toBe(0);
    } finally {
      controllerA.dispose();
    }

    // 2. WebGL2 unavailability deterministic Canvas2D fallback
    const containerB = createMountedContainer();
    const controllerB = createWaferMapController({
      container: containerB,
      mode: "webgl2",
      payload,
      autoResize: false,
      initialWidth: WIDTH,
      initialHeight: HEIGHT,
      initialDpr: DPR,
      colorScale: { preset: "viridis", domainMin: 0, domainMax: 1 },
      createCanvas: () => {
        const c = document.createElement("canvas");
        const origGetContext = c.getContext.bind(c);
        c.getContext = ((kind: string, attrs?: unknown) => {
          if (kind === "webgl2") {
            return null;
          }
          return origGetContext(kind as "2d", attrs as CanvasRenderingContext2DSettings);
        }) as typeof c.getContext;
        return c;
      },
    });

    try {
      expect(controllerB.activeKind).toBe("canvas2d");
      expect(controllerB.webgl2Fallback).toBe(true);
      const img = captureComposited(controllerB, true);
      const pt = { x: 0, y: 0 };
      projectWaferMmToCss(controllerB.getTransform()!, payload.xMm[2]!, payload.yMm[2]!, pt);
      const highPx = samplePixel(img, pt.x, pt.y);
      // Die 2 has value 1.0 (viridis yellow ~ [253, 231, 37]) — clearly non-background
      expect(highPx[0]).toBeGreaterThan(220);
      expect(highPx[1]).toBeGreaterThan(200);
    } finally {
      controllerB.dispose();
    }
  });
});
