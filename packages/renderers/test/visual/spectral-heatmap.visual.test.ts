import {
  COLOR_SCALE_OVERFLOW_CLIP,
  allocateMatrixBuffer,
  appendMatrixRow,
  createColorScaleLut,
  createMatrixDataPayload,
  createViewportTransform,
  fillColorScaleLut,
  projectAbsoluteX,
  projectY,
  type RgbaTuple,
} from "@nmdevs/trace-kit-core";
import { afterEach, describe, expect, it } from "vitest";
import {
  Canvas2DHeatmapRenderer,
  WebGL2HeatmapRenderer,
  createHeatmapController,
  type HeatmapContextLostEvent,
  type HeatmapContextRestoredEvent,
  type HeatmapController,
  type HeatmapRenderState,
} from "../../src/heatmap/index.js";

const WIDTH = 400;
const HEIGHT = 300;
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

function samplePixel(
  image: ImageData,
  cssX: number,
  cssY: number,
): [number, number, number, number] {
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
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function makeTransform(xMin: number, xMax: number, yMin: number, yMax: number) {
  return createViewportTransform({
    cssWidth: WIDTH,
    cssHeight: HEIGHT,
    dpr: DPR,
    insetLeft: 40,
    insetRight: 40,
    insetTop: 20,
    insetBottom: 20,
    xDomainMin: xMin,
    xDomainMax: xMax,
    yDomainMin: yMin,
    yDomainMax: yMax,
    xOrigin: 0,
  });
}

afterEach(() => {
  while (activeContainers.length > 0) {
    activeContainers.pop()?.remove();
  }
});

describe("Spectral heatmap real Chromium visual & GPU fidelity probes", () => {
  it("Probe 1: R32F WebGL2 and Canvas2D viridis interior cell centers match CPU LUT and each other within +-4 RGB", () => {
    const rows = 2;
    const cols = 4;
    const values = allocateMatrixBuffer(rows * cols);
    const cellVals = [0.0, 0.25, 0.5, 1.0, 0.1, 0.4, 0.75, 0.9];
    for (let i = 0; i < cellVals.length; i += 1) {
      values[i] = cellVals[i]!;
    }
    const payload = createMatrixDataPayload({
      rows,
      cols,
      values,
      xStart: 0.5,
      xStep: 1,
      yStart: 0.5,
      yStep: 1,
    });
    const transform = makeTransform(0, cols, 0, rows);
    const viridis = fillColorScaleLut("viridis", createColorScaleLut());

    const c2dCanvas = makeCanvas();
    const c2d = new Canvas2DHeatmapRenderer({ surface: c2dCanvas });
    c2d.resize(WIDTH, HEIGHT, DPR);

    const underlay = makeCanvas();
    const plot = makeCanvas();
    const overlay = makeCanvas();
    const gl2 = new WebGL2HeatmapRenderer({
      surfaces: { underlay, plot, overlay },
      texturePrecision: "f32",
    });
    gl2.resize(WIDTH, HEIGHT, DPR);

    try {
      const state: HeatmapRenderState = {
        payload,
        transform,
        colorScale: { preset: "viridis", domainMin: 0, domainMax: 1 },
        interpolation: "nearest",
        colorBar: { visible: false },
      };
      c2d.render(state);
      gl2.render(state);

      expect(gl2.activeTexturePrecision).toBe("r32f");

      const c2dImg = captureCanvas(c2dCanvas);
      const glImg = captureCanvas(plot);

      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const px = projectAbsoluteX(transform, 0.5 + c);
          const py = projectY(transform, 0.5 + r);
          const c2dPx = samplePixel(c2dImg, px, py);
          const glPx = samplePixel(glImg, px, py);
          const v = cellVals[r * cols + c]!;
          const lutIdx = Math.round(v * 255) * 4;
          const expected: RgbaTuple = [
            viridis[lutIdx]!,
            viridis[lutIdx + 1]!,
            viridis[lutIdx + 2]!,
            255,
          ];
          expectRgbClose(c2dPx, expected, 4);
          expectRgbClose(glPx, expected, 4);
          expectRgbClose(c2dPx, glPx, 4);
        }
      }
    } finally {
      c2d.dispose();
      gl2.dispose();
    }
  });

  it("Probe 2: Forced RG8 ('u8') parity & NaN/underflow/overflow sentinel colors match within +-4 RGB", () => {
    const values = allocateMatrixBuffer(4);
    values[0] = 0.5;
    values[1] = Number.NaN;
    values[2] = -5.0;
    values[3] = 5.0;
    const payload = createMatrixDataPayload({
      rows: 1,
      cols: 4,
      values,
      xStart: 0.5,
      xStep: 1,
      yStart: 0.5,
      yStep: 1,
    });
    const transform = makeTransform(0, 4, 0, 1);

    const viridis = fillColorScaleLut("viridis", createColorScaleLut());
    const midIdx = Math.round(0.5 * 255) * 4;
    const expectedValid: RgbaTuple = [viridis[midIdx]!, viridis[midIdx + 1]!, viridis[midIdx + 2]!, 255];
    const nanColor: RgbaTuple = [180, 40, 200, 255];
    const underflowColor: RgbaTuple = [20, 60, 220, 255];
    const overflowColor: RgbaTuple = [235, 50, 30, 255];

    const underlay = makeCanvas();
    const plot = makeCanvas();
    const overlay = makeCanvas();
    const gl2 = new WebGL2HeatmapRenderer({
      surfaces: { underlay, plot, overlay },
      texturePrecision: "u8",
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
          overflowMode: COLOR_SCALE_OVERFLOW_CLIP,
          nanRgba: nanColor,
          underflowRgba: underflowColor,
          overflowRgba: overflowColor,
        },
        interpolation: "nearest",
        colorBar: { visible: false },
      });

      expect(gl2.activeTexturePrecision).toBe("rg8");
      const glImg = captureCanvas(plot);
      const expectedColors: readonly RgbaTuple[] = [
        expectedValid,
        nanColor,
        underflowColor,
        overflowColor,
      ];
      const py = projectY(transform, 0.5);
      for (let c = 0; c < 4; c += 1) {
        const px = projectAbsoluteX(transform, 0.5 + c);
        expectRgbClose(samplePixel(glImg, px, py), expectedColors[c]!, 4);
      }
    } finally {
      gl2.dispose();
    }
  });

  it("Probe 3: 4-tap bilinear interpolation preserves valid luminance with zero NaN bleed", () => {
    const values = allocateMatrixBuffer(4);
    // Row 0: [1.0, NaN], Row 1: [1.0, 1.0]
    values[0] = 1.0;
    values[1] = Number.NaN;
    values[2] = 1.0;
    values[3] = 1.0;
    const payload = createMatrixDataPayload({
      rows: 2,
      cols: 2,
      values,
      xStart: 0.5,
      xStep: 1,
      yStart: 0.5,
      yStep: 1,
    });
    const transform = makeTransform(0, 2, 0, 2);

    const nanColor: RgbaTuple = [220, 20, 200, 255];
    const viridis = fillColorScaleLut("viridis", createColorScaleLut());
    const hiIdx = 255 * 4;
    const expectedHigh: RgbaTuple = [viridis[hiIdx]!, viridis[hiIdx + 1]!, viridis[hiIdx + 2]!, 255];

    const underlay = makeCanvas();
    const plot = makeCanvas();
    const overlay = makeCanvas();
    const gl2 = new WebGL2HeatmapRenderer({
      surfaces: { underlay, plot, overlay },
      texturePrecision: "f32",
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
          nanRgba: nanColor,
        },
        interpolation: "bilinear",
        colorBar: { visible: false },
      });

      const glImg = captureCanvas(plot);
      // Valid side right next to the NaN boundary (x = 0.85, y = 0.5) must stay bright yellow (zero magenta NaN bleed!)
      const validNearBoundary = samplePixel(
        glImg,
        projectAbsoluteX(transform, 0.85),
        projectY(transform, 0.5),
      );
      expectRgbClose(validNearBoundary, expectedHigh, 6);

      // Center of the NaN cell (x = 1.5, y = 0.5) must paint nanColor
      const nanCenter = samplePixel(
        glImg,
        projectAbsoluteX(transform, 1.5),
        projectY(transform, 0.5),
      );
      expectRgbClose(nanCenter, nanColor, 4);
    } finally {
      gl2.dispose();
    }
  });

  it("Probe 4: texSubImage2D partial-row streaming mutates only the appended row pixels", () => {
    const rows = 4;
    const cols = 4;
    const values = allocateMatrixBuffer(rows * cols);
    values.fill(0.0);
    const payload = createMatrixDataPayload({
      rows,
      cols,
      values,
      xStart: 0.5,
      xStep: 1,
      yStart: 0.5,
      yStep: 1,
      rowHead: 2,
    });
    const transform = makeTransform(0, cols, 0, rows);

    const underlay = makeCanvas();
    const plot = makeCanvas();
    const overlay = makeCanvas();
    const gl2 = new WebGL2HeatmapRenderer({
      surfaces: { underlay, plot, overlay },
      texturePrecision: "f32",
    });
    gl2.resize(WIDTH, HEIGHT, DPR);

    try {
      const state: HeatmapRenderState = {
        payload,
        transform,
        colorScale: { preset: "viridis", domainMin: 0, domainMax: 1 },
        interpolation: "nearest",
        colorBar: { visible: false },
      };
      gl2.render(state);
      const beforeImg = captureCanvas(plot);

      // Append row 2 with value 1.0 (bright yellow)
      const hotRow = new Float32Array(cols).fill(1.0);
      appendMatrixRow(payload, hotRow);

      gl2.render(state);
      const afterImg = captureCanvas(plot);

      const centerX = projectAbsoluteX(transform, 1.5);
      // Row 2 changed from low (purple) to high (yellow)
      const row2Before = samplePixel(beforeImg, centerX, projectY(transform, 2.5));
      const row2After = samplePixel(afterImg, centerX, projectY(transform, 2.5));
      expect(row2After[0] - row2Before[0]).toBeGreaterThan(150);

      // Unmodified rows 0, 1, 3 remain identical
      for (const r of [0, 1, 3]) {
        const py = projectY(transform, r + 0.5);
        expectRgbClose(samplePixel(afterImg, centerX, py), samplePixel(beforeImg, centerX, py), 0);
      }
    } finally {
      gl2.dispose();
    }
  });

  it("Probe 5: genuine WEBGL_lose_context recovery preserves plot canvas identity and restores 0-mismatch pixels", async () => {
    const rows = 4;
    const cols = 4;
    const values = allocateMatrixBuffer(rows * cols);
    for (let i = 0; i < values.length; i += 1) {
      values[i] = i / (values.length - 1);
    }
    const payload = createMatrixDataPayload({
      rows,
      cols,
      values,
      xStart: 0.5,
      xStep: 1,
      yStart: 0.5,
      yStep: 1,
    });

    const container = createMountedContainer();
    const lostDeferred = createDeferred<HeatmapContextLostEvent>();
    const restoredDeferred = createDeferred<HeatmapContextRestoredEvent>();
    let syncPostPlot: ImageData | null = null;
    let controller: HeatmapController | null = null;

    controller = createHeatmapController({
      container,
      mode: "webgl2",
      payload,
      autoResize: false,
      initialWidth: WIDTH,
      initialHeight: HEIGHT,
      initialDpr: DPR,
      colorScale: { preset: "viridis", domainMin: 0, domainMax: 1 },
      onContextLost: (ev) => lostDeferred.resolve(ev),
      onContextRestored: (ev) => {
        if (controller !== null) {
          syncPostPlot = captureCanvas(controller.canvases[1]!);
        }
        restoredDeferred.resolve(ev);
      },
    });

    try {
      expect(controller.activeKind).toBe("webgl2");
      expect(controller.contextLost).toBe(false);
      controller.renderNow();

      const prePlotCanvas = controller.canvases[1]!;
      const prePlotImage = captureCanvas(prePlotCanvas);

      const gl = prePlotCanvas.getContext("webgl2");
      expect(gl).not.toBeNull();
      const ext = gl!.getExtension("WEBGL_lose_context");
      expect(ext).not.toBeNull();

      ext!.loseContext();
      await withTimeout(lostDeferred.promise, "heatmap onContextLost");
      await nextMacrotask();
      expect(controller.contextLost).toBe(true);

      ext!.restoreContext();
      const restored = await withTimeout(restoredDeferred.promise, "heatmap onContextRestored");
      expect(controller.contextLost).toBe(false);
      expect(controller.canvases[1]).toBe(prePlotCanvas);
      expect(restored.restoreCount).toBe(1);
      expect(restored.rehydrated).toBe(true);
      expect(syncPostPlot).not.toBeNull();
      expect(countMismatchedPixels(syncPostPlot!, prePlotImage)).toBe(0);
    } finally {
      controller.dispose();
    }
  });
});
