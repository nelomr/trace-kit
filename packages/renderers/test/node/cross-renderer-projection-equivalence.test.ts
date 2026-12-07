/** @vitest-environment node */
import {
  AXIS_SIDE_LEFT,
  commitPayloadRevision,
  createSpectrumDataPayload,
  createTraceCollection,
  Y_SCALE_KIND_LINEAR,
  Y_SCALE_KIND_LOG,
  type SpectrumDataPayload,
  type TraceCollection,
  type YAxisRegistration,
} from "@nmdevs/trace-kit-core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Canvas2DRenderer } from "../../src/canvas2d/canvas2d-renderer.js";
import { GUARD_BAND_PX } from "../../src/rules/guard-band.js";
import { exportToSvg } from "../../src/svg/export-to-svg.js";
import type { SvgScene } from "../../src/svg/scene.js";
import { LOG10_2 } from "../../src/webgl2/precision.js";
import { FakeSurface, asSurface } from "./support/fake-surface.js";
import {
  installRecordingPath2D,
  RecordingContext,
  RecordingPath2D,
} from "./support/recording-context.js";
import {
  FakeUniformLocation,
  type BufferUpload,
  type RecordingGl2Context,
} from "./support/recording-gl2-context.js";
import { createHarness } from "./support/webgl2-harness.js";

const CSS_WIDTH = 800;
const CSS_HEIGHT = 400;
const DPR = 2;
const MAX_PIXEL_DIFF = 0.01;

interface Point2D {
  readonly x: number;
  readonly y: number;
}

interface Segment2D {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

interface ExtractedTrace {
  readonly segments: readonly Segment2D[];
  readonly markers: readonly Point2D[];
}

interface GlDrawUniforms {
  readonly xOffsetMin: readonly [number, number];
  readonly one: number;
  readonly xScale: number;
  readonly plot: readonly [number, number, number, number];
  readonly device: readonly [number, number];
  readonly y: readonly [number, number, number, number];
  readonly yScaleKind: number;
}

const f32 = Math.fround;
const GUARD_BAND_F32 = f32(GUARD_BAND_PX);
const LOG10_2_F32 = f32(LOG10_2);

function clampF32(v: number, lo: number, hi: number): number {
  const fv = f32(v);
  const flo = f32(lo);
  const fhi = f32(hi);
  if (fv < flo) return flo;
  if (fv > fhi) return fhi;
  return fv;
}

/** Float32 emulation of `PROJECTION_GLSL`'s `projectXDevice`. */
function glProjectXDevice(offset: number, u: GlDrawUniforms): number {
  const hi = f32(u.xOffsetMin[0]);
  const lo = f32(u.xOffsetMin[1]);
  const one = f32(u.one);
  const scale = f32(u.xScale);
  const plotLeft = f32(u.plot[0]);
  const plotWidth = f32(u.plot[2]);
  const px = f32(f32(f32(f32(f32(offset) - hi) * one - lo) * scale) + plotLeft);
  return clampF32(px, f32(plotLeft - GUARD_BAND_F32), f32(f32(plotLeft + plotWidth) + GUARD_BAND_F32));
}

/** Float32 emulation of `PROJECTION_GLSL`'s `projectYDevice`. */
function glProjectYDevice(y: number, u: GlDrawUniforms): number {
  const plotTop = f32(u.plot[1]);
  const plotHeight = f32(u.plot[3]);
  const top = f32(plotTop - GUARD_BAND_F32);
  const bottom = f32(f32(plotTop + plotHeight) + GUARD_BAND_F32);
  const axisScale = u.yScaleKind === 1 ? f32(u.y[3]) : f32(u.y[1]);
  if (y === Infinity || y === -Infinity) {
    const positive = y > 0;
    return positive === (axisScale >= 0) ? top : bottom;
  }
  const py =
    u.yScaleKind === 1
      ? f32(f32(u.y[0]) - f32(f32(f32(f32(Math.log2(f32(y))) * LOG10_2_F32) - f32(u.y[2])) * f32(u.y[3])))
      : f32(f32(u.y[0]) - f32(f32(y) * f32(u.y[1])));
  return clampF32(py, top, bottom);
}

/** Float32 emulation of `PROJECTION_GLSL`'s `isUnrepresentable`. */
function glIsUnrepresentable(y0: number, y1: number, yScaleKind: number): boolean {
  return Number.isNaN(y0) || Number.isNaN(y1) || (yScaleKind === 1 && (y0 <= 0 || y1 <= 0));
}

/** Float32 emulation of `PROJECTION_GLSL`'s `toClip` followed by exact inverse clip-to-device. */
function glClipRoundTrip(xDev: number, yDev: number, u: GlDrawUniforms): Point2D {
  const devW = f32(u.device[0]);
  const devH = f32(u.device[1]);
  const clipX = f32(f32(f32(f32(xDev) / devW) * f32(2)) - f32(1));
  const clipY = f32(f32(1) - f32(f32(f32(yDev) / devH) * f32(2)));
  return {
    x: (clipX + 1) * 0.5 * u.device[0],
    y: (1 - clipY) * 0.5 * u.device[1],
  };
}

function makePayload(
  xOffsets: readonly number[],
  yValues: readonly number[],
  xOrigin = 0,
): SpectrumDataPayload {
  const payload = createSpectrumDataPayload({
    capacity: Math.max(1, xOffsets.length),
    xOrigin,
    xUnit: "nm",
    yUnit: "dBm",
  });
  for (let i = 0; i < xOffsets.length; i += 1) {
    payload.x[i] = xOffsets[i] ?? NaN;
    payload.y[i] = yValues[i] ?? NaN;
  }
  commitPayloadRevision(payload, xOffsets.length);
  return payload;
}

/** Extracts Canvas2D trace segments and isolated markers from a `RecordingContext` after `render()`. */
function extractCanvas2DTraces(ctx: RecordingContext): ExtractedTrace[] {
  const traces: ExtractedTrace[] = [];
  let current: { segments: Segment2D[]; markers: Point2D[] } | null = null;

  for (const call of ctx.calls) {
    if (call.name === "stroke" && call.args.length === 1 && call.args[0] instanceof RecordingPath2D) {
      const path = call.args[0];
      const segments: Segment2D[] = [];
      let curX = NaN;
      let curY = NaN;
      for (const op of path.ops) {
        if (op.name === "moveTo") {
          curX = Number(op.args[0]);
          curY = Number(op.args[1]);
        } else if (op.name === "lineTo") {
          const nextX = Number(op.args[0]);
          const nextY = Number(op.args[1]);
          segments.push({ x0: curX, y0: curY, x1: nextX, y1: nextY });
          curX = nextX;
          curY = nextY;
        }
      }
      current = { segments, markers: [] };
      traces.push(current);
    } else if (call.name === "fill" && call.args.length === 1 && call.args[0] instanceof RecordingPath2D) {
      const path = call.args[0];
      const markers: Point2D[] = [];
      for (const op of path.ops) {
        if (op.name === "rect") {
          const rx = Number(op.args[0]);
          const ry = Number(op.args[1]);
          const rw = Number(op.args[2]);
          const rh = Number(op.args[3]);
          markers.push({ x: rx + rw * 0.5, y: ry + rh * 0.5 });
        }
      }
      if (current === null) {
        current = { segments: [], markers };
        traces.push(current);
      } else {
        current.markers.push(...markers);
      }
    }
  }
  return traces;
}

/** Extracts SVG trace segments and isolated markers from `exportToSvg` output, scaled by `dpr`. */
function extractSvgTraces(svg: string, dpr: number): ExtractedTrace[] {
  const clipGroupStart = svg.indexOf('<g clip-path="url(#');
  expect(clipGroupStart).toBeGreaterThanOrEqual(0);
  const openEnd = svg.indexOf(">", clipGroupStart);
  const closeStart = svg.indexOf("</g>", openEnd);
  const body = svg.slice(openEnd + 1, closeStart);

  const traces: ExtractedTrace[] = [];
  let current: { segments: Segment2D[]; markers: Point2D[] } | null = null;

  const tokenRegex = /<path d="([^"]*)"[^>]*\/>|<rect x="([^"]*)" y="([^"]*)" width="([^"]*)" height="([^"]*)"[^>]*\/>/g;
  for (const match of body.matchAll(tokenRegex)) {
    const d = match[1];
    if (d !== undefined) {
      const segments: Segment2D[] = [];
      let curX = NaN;
      let curY = NaN;
      const cmdRegex = /([ML])(-?[\d.eE+-]+) (-?[\d.eE+-]+)/g;
      for (const cmd of d.matchAll(cmdRegex)) {
        const kind = cmd[1];
        const px = Number(cmd[2]) * dpr;
        const py = Number(cmd[3]) * dpr;
        if (kind === "M") {
          curX = px;
          curY = py;
        } else if (kind === "L") {
          segments.push({ x0: curX, y0: curY, x1: px, y1: py });
          curX = px;
          curY = py;
        }
      }
      current = { segments, markers: [] };
      traces.push(current);
    } else if (match[2] !== undefined) {
      const rx = Number(match[2]) * dpr;
      const ry = Number(match[3]) * dpr;
      const rw = Number(match[4]) * dpr;
      const rh = Number(match[5]) * dpr;
      const marker: Point2D = { x: rx + rw * 0.5, y: ry + rh * 0.5 };
      if (current === null) {
        current = { segments: [], markers: [marker] };
        traces.push(current);
      } else {
        current.markers.push(marker);
      }
    }
  }
  return traces;
}

/**
 * Extracts WebGL2 trace segments and isolated markers directly from the recorded GL calls
 * (uploaded VBO snapshots + uploaded uniforms per draw call) evaluated through `PROJECTION_GLSL`.
 */
function extractWebGl2Traces(gl: RecordingGl2Context): ExtractedTrace[] {
  const uploadsByBuffer = new Map<unknown, BufferUpload>();
  for (const upload of gl.bufferUploads()) {
    if (upload.buffer !== null) {
      uploadsByBuffer.set(upload.buffer, upload);
    }
  }

  // Track which VBOs are bound to attribute locations 0 (x) and 2 (y) per VAO.
  let boundVao: unknown = null;
  let boundArrayBuffer: unknown = null;
  const vaoBuffers = new Map<unknown, { xBuf: unknown; yBuf: unknown }>();

  // Track current uniform state before each `drawArraysInstanced`.
  const uniforms = new Map<string, number[]>();
  let currentProgram: unknown = null;
  let lineProgram: unknown = null;
  let markerProgram: unknown = null;

  const traces: ExtractedTrace[] = [];
  let current: { segments: Segment2D[]; markers: Point2D[] } | null = null;

  for (const call of gl.log) {
    if (call.name === "gl.bindVertexArray") {
      boundVao = call.args[0] ?? null;
    } else if (call.name === "gl.bindBuffer") {
      boundArrayBuffer = call.args[1] ?? null;
    } else if (call.name === "gl.vertexAttribPointer" && boundVao !== null) {
      const attribIndex = Number(call.args[0]);
      const entry = vaoBuffers.get(boundVao) ?? { xBuf: null, yBuf: null };
      if (attribIndex === 0) entry.xBuf = boundArrayBuffer;
      if (attribIndex === 2) entry.yBuf = boundArrayBuffer;
      vaoBuffers.set(boundVao, entry);
    } else if (call.name === "gl.useProgram") {
      currentProgram = call.args[0] ?? null;
    } else if (
      call.name === "gl.uniform1fv" ||
      call.name === "gl.uniform2fv" ||
      call.name === "gl.uniform4fv" ||
      call.name === "gl.uniform1iv"
    ) {
      const loc = call.args[0];
      const vals = call.args[1];
      if (loc instanceof FakeUniformLocation && Array.isArray(vals)) {
        const nums: number[] = [];
        for (const v of vals) nums.push(Number(v));
        uniforms.set(loc.name, nums);
        if (loc.name === "u_lineWidth") {
          lineProgram = currentProgram;
        } else if (loc.name === "u_markerSide") {
          markerProgram = currentProgram;
        }
      }
    } else if (call.name === "gl.drawArraysInstanced") {
      const instanceCount = Number(call.args[3]);
      const vaoEntry = vaoBuffers.get(boundVao);
      expect(vaoEntry).toBeDefined();
      if (vaoEntry === undefined) continue;

      const xUpload = uploadsByBuffer.get(vaoEntry.xBuf);
      const yUpload = uploadsByBuffer.get(vaoEntry.yBuf);
      expect(xUpload).toBeDefined();
      expect(yUpload).toBeDefined();
      if (xUpload === undefined || yUpload === undefined) continue;

      const xOffsetMin = uniforms.get("u_xOffsetMin") ?? [0, 0];
      const one = (uniforms.get("u_one") ?? [1])[0] ?? 1;
      const xScale = (uniforms.get("u_xScale") ?? [0])[0] ?? 0;
      const plot = uniforms.get("u_plot") ?? [0, 0, 0, 0];
      const device = uniforms.get("u_device") ?? [1, 1];
      const yUniform = uniforms.get("u_y") ?? [0, 0, 0, 0];
      const yScaleKind = (uniforms.get("u_yScaleKind") ?? [0])[0] ?? 0;

      const u: GlDrawUniforms = {
        xOffsetMin: [xOffsetMin[0] ?? 0, xOffsetMin[1] ?? 0],
        one,
        xScale,
        plot: [plot[0] ?? 0, plot[1] ?? 0, plot[2] ?? 0, plot[3] ?? 0],
        device: [device[0] ?? 1, device[1] ?? 1],
        y: [yUniform[0] ?? 0, yUniform[1] ?? 0, yUniform[2] ?? 0, yUniform[3] ?? 0],
        yScaleKind,
      };

      const xs = xUpload.snapshot;
      const ys = yUpload.snapshot;

      if (currentProgram === lineProgram) {
        const segments: Segment2D[] = [];
        for (let i = 0; i < instanceCount; i += 1) {
          const x0 = xs[i] ?? NaN;
          const x1 = xs[i + 1] ?? NaN;
          const y0 = ys[i] ?? NaN;
          const y1 = ys[i + 1] ?? NaN;
          if (glIsUnrepresentable(y0, y1, u.yScaleKind)) continue;
          const p0 = glClipRoundTrip(glProjectXDevice(x0, u), glProjectYDevice(y0, u), u);
          const p1 = glClipRoundTrip(glProjectXDevice(x1, u), glProjectYDevice(y1, u), u);
          segments.push({ x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y });
        }
        current = { segments, markers: [] };
        traces.push(current);
      } else if (currentProgram === markerProgram) {
        const markers: Point2D[] = [];
        for (let i = 0; i < instanceCount; i += 1) {
          const x = xs[i] ?? NaN;
          const y = ys[i] ?? NaN;
          if (glIsUnrepresentable(y, y, u.yScaleKind)) continue;
          markers.push(glClipRoundTrip(glProjectXDevice(x, u), glProjectYDevice(y, u), u));
        }
        if (current === null) {
          current = { segments: [], markers };
          traces.push(current);
        } else {
          current.markers.push(...markers);
        }
      }
    }
  }

  return traces;
}

function assertTracesMatchWithinTolerance(
  label: string,
  canvasTraces: readonly ExtractedTrace[],
  svgTraces: readonly ExtractedTrace[],
  webglTraces: readonly ExtractedTrace[],
): void {
  expect(canvasTraces.length, `${label}: Canvas2D vs SVG trace count`).toBe(svgTraces.length);
  expect(canvasTraces.length, `${label}: Canvas2D vs WebGL2 trace count`).toBe(webglTraces.length);
  expect(canvasTraces.length, `${label}: must emit at least one trace`).toBeGreaterThan(0);

  let maxDiff = 0;

  for (let t = 0; t < canvasTraces.length; t += 1) {
    const c = canvasTraces[t];
    const s = svgTraces[t];
    const g = webglTraces[t];
    expect(c).toBeDefined();
    expect(s).toBeDefined();
    expect(g).toBeDefined();
    if (c === undefined || s === undefined || g === undefined) continue;

    expect(c.segments.length, `${label} trace[${t}]: Canvas2D vs SVG segment count`).toBe(
      s.segments.length,
    );
    expect(c.segments.length, `${label} trace[${t}]: Canvas2D vs WebGL2 segment count`).toBe(
      g.segments.length,
    );

    for (let i = 0; i < c.segments.length; i += 1) {
      const cs = c.segments[i];
      const ss = s.segments[i];
      const gs = g.segments[i];
      if (cs === undefined || ss === undefined || gs === undefined) continue;

      const diffs = [
        Math.abs(cs.x0 - ss.x0),
        Math.abs(cs.y0 - ss.y0),
        Math.abs(cs.x1 - ss.x1),
        Math.abs(cs.y1 - ss.y1),
        Math.abs(cs.x0 - gs.x0),
        Math.abs(cs.y0 - gs.y0),
        Math.abs(cs.x1 - gs.x1),
        Math.abs(cs.y1 - gs.y1),
        Math.abs(ss.x0 - gs.x0),
        Math.abs(ss.y0 - gs.y0),
        Math.abs(ss.x1 - gs.x1),
        Math.abs(ss.y1 - gs.y1),
      ];
      for (const d of diffs) {
        if (d > maxDiff) maxDiff = d;
        expect(d, `${label} trace[${t}] seg[${i}] exceeded ${MAX_PIXEL_DIFF} device px`).toBeLessThanOrEqual(
          MAX_PIXEL_DIFF,
        );
      }
    }

    expect(c.markers.length, `${label} trace[${t}]: Canvas2D vs SVG marker count`).toBe(
      s.markers.length,
    );
    expect(c.markers.length, `${label} trace[${t}]: Canvas2D vs WebGL2 marker count`).toBe(
      g.markers.length,
    );

    for (let i = 0; i < c.markers.length; i += 1) {
      const cm = c.markers[i];
      const sm = s.markers[i];
      const gm = g.markers[i];
      if (cm === undefined || sm === undefined || gm === undefined) continue;

      const diffs = [
        Math.abs(cm.x - sm.x),
        Math.abs(cm.y - sm.y),
        Math.abs(cm.x - gm.x),
        Math.abs(cm.y - gm.y),
        Math.abs(sm.x - gm.x),
        Math.abs(sm.y - gm.y),
      ];
      for (const d of diffs) {
        if (d > maxDiff) maxDiff = d;
        expect(
          d,
          `${label} trace[${t}] marker[${i}] exceeded ${MAX_PIXEL_DIFF} device px`,
        ).toBeLessThanOrEqual(MAX_PIXEL_DIFF);
      }
    }
  }

  expect(maxDiff).toBeLessThanOrEqual(MAX_PIXEL_DIFF);
}

interface SinglePayloadScenario {
  readonly label: string;
  readonly payload: SpectrumDataPayload;
  readonly domain: { readonly xMin: number; readonly xMax: number; readonly yMin: number; readonly yMax: number };
  readonly yAxes?: readonly YAxisRegistration[];
}

function runSinglePayloadEquivalence(scenario: SinglePayloadScenario): {
  canvas: ExtractedTrace[];
  svg: ExtractedTrace[];
  webgl: ExtractedTrace[];
} {
  // 1. Canvas2D
  const canvasCtx = new RecordingContext();
  const canvasSurface = new FakeSurface(canvasCtx);
  const canvasRenderer = new Canvas2DRenderer({
    surface: asSurface(canvasSurface),
    decimation: { algorithm: "lttb" },
    ...(scenario.yAxes === undefined ? {} : { yAxes: scenario.yAxes }),
  });
  canvasRenderer.resize(CSS_WIDTH, CSS_HEIGHT, DPR);
  canvasRenderer.setData(scenario.payload);
  canvasRenderer.setDomain(
    scenario.domain.xMin,
    scenario.domain.xMax,
    scenario.domain.yMin,
    scenario.domain.yMax,
  );
  canvasRenderer.render();
  const canvas = extractCanvas2DTraces(canvasCtx);
  canvasRenderer.dispose();

  // 2. SVG (CSS px at dpr = 1, scaled by DPR)
  const svgScene: SvgScene = {
    traces: scenario.payload,
    domain: scenario.domain,
    width: CSS_WIDTH,
    height: CSS_HEIGHT,
    ...(scenario.yAxes === undefined ? {} : { yAxes: scenario.yAxes }),
  };
  const svgMarkup = exportToSvg(svgScene, {
    decimationTarget: Math.max(2, scenario.payload.sampleCount),
  });
  const svg = extractSvgTraces(svgMarkup, DPR);

  // 3. WebGL2 (real uniform + VBO capture evaluated through PROJECTION_GLSL)
  const harness = createHarness({
    rendererOptions: scenario.yAxes === undefined ? {} : { yAxes: scenario.yAxes },
  });
  harness.renderer.resize(CSS_WIDTH, CSS_HEIGHT, DPR);
  harness.renderer.setData(scenario.payload);
  harness.renderer.setDomain(
    scenario.domain.xMin,
    scenario.domain.xMax,
    scenario.domain.yMin,
    scenario.domain.yMax,
  );
  harness.renderer.render();
  const webgl = extractWebGl2Traces(harness.gl);
  harness.renderer.dispose();

  assertTracesMatchWithinTolerance(scenario.label, canvas, svg, webgl);
  return { canvas, svg, webgl };
}

function runCollectionEquivalence(
  label: string,
  collection: TraceCollection,
  yAxes: readonly YAxisRegistration[],
): {
  canvas: ExtractedTrace[];
  svg: ExtractedTrace[];
  webgl: ExtractedTrace[];
} {
  const maxSamples = collection.entries.reduce((acc, t) => Math.max(acc, t.payload.sampleCount), 2);
  const firstAxis = yAxes[0];
  expect(firstAxis).toBeDefined();
  const yMin = firstAxis?.domainMin ?? 0;
  const yMax = firstAxis?.domainMax ?? 1;

  // 1. Canvas2D
  const canvasCtx = new RecordingContext();
  const canvasSurface = new FakeSurface(canvasCtx);
  const canvasRenderer = new Canvas2DRenderer({
    surface: asSurface(canvasSurface),
    decimation: { algorithm: "lttb" },
    yAxes,
  });
  canvasRenderer.resize(CSS_WIDTH, CSS_HEIGHT, DPR);
  canvasRenderer.setTraces(collection);
  canvasRenderer.setDomain(collection.xDomainMin, collection.xDomainMax, yMin, yMax);
  canvasRenderer.render();
  const canvas = extractCanvas2DTraces(canvasCtx);
  canvasRenderer.dispose();

  // 2. SVG
  const svgScene: SvgScene = {
    traces: collection,
    domain: { xMin: collection.xDomainMin, xMax: collection.xDomainMax, yMin, yMax },
    yAxes,
    width: CSS_WIDTH,
    height: CSS_HEIGHT,
  };
  const svgMarkup = exportToSvg(svgScene, { decimationTarget: maxSamples });
  const svg = extractSvgTraces(svgMarkup, DPR);

  // 3. WebGL2
  const harness = createHarness({ rendererOptions: { yAxes } });
  harness.renderer.resize(CSS_WIDTH, CSS_HEIGHT, DPR);
  harness.renderer.setTraces(collection);
  harness.renderer.setDomain(collection.xDomainMin, collection.xDomainMax, yMin, yMax);
  harness.renderer.render();
  const webgl = extractWebGl2Traces(harness.gl);
  harness.renderer.dispose();

  assertTracesMatchWithinTolerance(label, canvas, svg, webgl);
  return { canvas, svg, webgl };
}

describe("cross-renderer numeric projection equivalence (Canvas2D vs SVG vs WebGL2)", () => {
  let restorePath2D: () => void = () => {};

  beforeEach(() => {
    restorePath2D = installRecordingPath2D();
  });

  afterEach(() => {
    restorePath2D();
  });

  it("1) matches within <= 0.01 device px for linear single-axis projection at dpr = 2", () => {
    const count = 32;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < count; i += 1) {
      const x = (i / (count - 1)) * 100;
      const y = -40 + 80 * (0.5 + 0.45 * Math.sin(x * 0.13) * Math.cos(x * 0.05));
      xs.push(x);
      ys.push(y);
    }

    const result = runSinglePayloadEquivalence({
      label: "linear-single-axis",
      payload: makePayload(xs, ys, 0),
      domain: { xMin: 0, xMax: 100, yMin: -50, yMax: 50 },
    });
    expect(result.canvas[0]?.segments.length).toBe(count - 1);
  });

  it("2) matches within <= 0.01 device px for logarithmic (log10) Y-axis projection", () => {
    const count = 25;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < count; i += 1) {
      const t = i / (count - 1);
      xs.push(t * 100);
      ys.push(Math.pow(10, -6 + t * 6));
    }

    const logAxis: YAxisRegistration = {
      id: "y-log",
      scaleKind: Y_SCALE_KIND_LOG,
      domainMin: 1e-6,
      domainMax: 1e0,
      side: AXIS_SIDE_LEFT,
    };

    const result = runSinglePayloadEquivalence({
      label: "log10-single-axis",
      payload: makePayload(xs, ys, 0),
      domain: { xMin: 0, xMax: 100, yMin: 1e-6, yMax: 1e0 },
      yAxes: [logAxis],
    });
    expect(result.canvas[0]?.segments.length).toBe(count - 1);
  });

  it("3) matches within <= 0.01 device px for dual-axis overlay (linear + log10 sharing X)", () => {
    const count = 24;
    const xs: number[] = [];
    const yLinear: number[] = [];
    const yLog: number[] = [];
    for (let i = 0; i < count; i += 1) {
      const t = i / (count - 1);
      xs.push(t * 50);
      yLinear.push(-75 + t * 70 + 4 * Math.sin(t * Math.PI * 3));
      yLog.push(Math.pow(10, -5 + t * 6));
    }

    const axes: readonly YAxisRegistration[] = [
      {
        id: "y-linear",
        scaleKind: Y_SCALE_KIND_LINEAR,
        domainMin: -80,
        domainMax: 0,
        side: AXIS_SIDE_LEFT,
      },
      {
        id: "y-log",
        scaleKind: Y_SCALE_KIND_LOG,
        domainMin: 1e-5,
        domainMax: 1e1,
        side: AXIS_SIDE_LEFT,
      },
    ];

    const collection = createTraceCollection(
      [
        {
          id: "trace-linear",
          payload: makePayload(xs, yLinear, 0),
          yAxisId: "y-linear",
          style: { color: "#38bdf8", lineWidthCss: 1.5 },
        },
        {
          id: "trace-log",
          payload: makePayload(xs, yLog, 0),
          yAxisId: "y-log",
          style: { color: "#f59e0b", lineWidthCss: 1.5 },
        },
      ],
      axes,
      0,
      50,
    );

    const result = runCollectionEquivalence("dual-axis-linear-and-log10", collection, axes);
    expect(result.canvas.length).toBe(2);
    expect(result.canvas[0]?.segments.length).toBe(count - 1);
    expect(result.canvas[1]?.segments.length).toBe(count - 1);
  });

  it("4) partitions NaN-gapped traces identically (zero crossing segments, isolated marker matches <= 0.01 px)", () => {
    // Indices 0..3: run of 4 (3 segments)
    // Index 4: NaN
    // Index 5: isolated finite sample (0 segments, 1 isolated marker)
    // Index 6: NaN
    // Indices 7..10: run of 4 (3 segments)
    const xs = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    const ys = [10, 25, 18, 32, Number.NaN, 42, Number.NaN, 15, 28, 22, 36];

    const result = runSinglePayloadEquivalence({
      label: "nan-gapped-with-isolated-sample",
      payload: makePayload(xs, ys, 0),
      domain: { xMin: 0, xMax: 100, yMin: 0, yMax: 50 },
    });

    // Exactly 3 + 3 = 6 connecting segments, zero crossing NaN, and 1 isolated marker at x = 50.
    expect(result.canvas[0]?.segments.length).toBe(6);
    expect(result.svg[0]?.segments.length).toBe(6);
    expect(result.webgl[0]?.segments.length).toBe(6);

    expect(result.canvas[0]?.markers.length).toBe(1);
    expect(result.svg[0]?.markers.length).toBe(1);
    expect(result.webgl[0]?.markers.length).toBe(1);

    // Verify no segment endpoint ever touches x = 50's device coordinate or bridges across the gap.
    const isolatedX = result.canvas[0]?.markers[0]?.x ?? NaN;
    expect(Number.isFinite(isolatedX)).toBe(true);
    for (const seg of result.canvas[0]?.segments ?? []) {
      const spansGap = (seg.x0 < isolatedX && seg.x1 > isolatedX) || (seg.x1 < isolatedX && seg.x0 > isolatedX);
      expect(spansGap).toBe(false);
    }
  });

  it("5) preserves <= 0.01 device px parity for high-precision xOrigin = 1550.123456 narrow window (span = 0.01)", () => {
    const xOrigin = 1550.123456;
    const span = 0.01;
    const count = 24;
    const offsets: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < count; i += 1) {
      const t = i / (count - 1);
      offsets.push(t * span);
      ys.push(-30 + 25 * (1 / (1 + Math.pow((t - 0.5) / 0.12, 2))));
    }

    const result = runSinglePayloadEquivalence({
      label: "high-precision-xOrigin-offset",
      payload: makePayload(offsets, ys, xOrigin),
      domain: { xMin: xOrigin, xMax: xOrigin + span, yMin: -35, yMax: 0 },
    });
    expect(result.canvas[0]?.segments.length).toBe(count - 1);
  });
});

describe("sample-count-invariant pan and zoom work-count regression assertions", () => {
  let restorePath2D: () => void = () => {};

  beforeEach(() => {
    restorePath2D = installRecordingPath2D();
  });

  afterEach(() => {
    restorePath2D();
  });

  function createSyntheticPayload(sampleCount: number): SpectrumDataPayload {
    const payload = createSpectrumDataPayload({
      capacity: sampleCount,
      xOrigin: 1550,
      xUnit: "nm",
      yUnit: "dBm",
    });
    const inv = sampleCount > 1 ? 20 / (sampleCount - 1) : 0;
    for (let i = 0; i < sampleCount; i += 1) {
      const x = i * inv;
      payload.x[i] = x;
      const u = (x - 10) / 0.8;
      payload.y[i] = -60 + 50 / (1 + u * u);
    }
    commitPayloadRevision(payload, sampleCount);
    return payload;
  }

  it("WebGL2 pan/zoom across 1,000 vs 200,000 samples executes 0 VBO re-uploads and 1 trace draw call per frame", () => {
    const sizes = [1_000, 200_000] as const;
    const panFrames = 20;

    for (const size of sizes) {
      const payload = createSyntheticPayload(size);
      const harness = createHarness();
      harness.renderer.resize(CSS_WIDTH, CSS_HEIGHT, 1);
      harness.renderer.setData(payload);
      harness.renderer.setDomain(1550, 1570, -70, 0);

      // Initial upload frame
      harness.renderer.render();
      expect(harness.gl.callsNamed("bufferData").length).toBeGreaterThan(0);

      const initialBufferData = harness.gl.callsNamed("bufferData").length;
      const initialBufferSubData = harness.gl.callsNamed("bufferSubData").length;
      const initialDraws =
        harness.gl.callsNamed("drawArrays").length +
        harness.gl.callsNamed("drawArraysInstanced").length;

      // 20 consecutive pan/zoom frames with unchanged payload.revision
      for (let f = 0; f < panFrames; f += 1) {
        const span = 20 / (1 + f * 0.15);
        const start = 1550 + f * 0.25;
        harness.renderer.setDomain(start, start + span, -70 + f * 0.5, 0 - f * 0.2);
        harness.renderer.render();
      }

      const deltaBufferData = harness.gl.callsNamed("bufferData").length - initialBufferData;
      const deltaBufferSubData = harness.gl.callsNamed("bufferSubData").length - initialBufferSubData;
      const deltaDraws =
        harness.gl.callsNamed("drawArrays").length +
        harness.gl.callsNamed("drawArraysInstanced").length -
        initialDraws;

      expect(deltaBufferData, `WebGL2 bufferData re-uploads for ${size} samples`).toBe(0);
      expect(deltaBufferSubData, `WebGL2 bufferSubData re-uploads for ${size} samples`).toBe(0);
      expect(deltaDraws, `WebGL2 trace draw calls over ${panFrames} frames for ${size} samples`).toBe(
        panFrames,
      );

      harness.renderer.dispose();
    }
  });

  it("Canvas2D pan/zoom bounds stroke calls (1 per frame) and pre-decimated vertices (<= 2 * 800 + 2) for 1,000, 10,000, and 200,000 samples", () => {
    const sizes = [1_000, 10_000, 200_000] as const;
    const panFrames = 10;
    const maxVerticesPerFrame = 2 * CSS_WIDTH + 2;

    for (const size of sizes) {
      const payload = createSyntheticPayload(size);
      const ctx = new RecordingContext();
      const surface = new FakeSurface(ctx);
      const renderer = new Canvas2DRenderer({ surface: asSurface(surface) });
      renderer.resize(CSS_WIDTH, CSS_HEIGHT, 1);
      renderer.setData(payload);

      for (let f = 0; f < panFrames; f += 1) {
        const callsBefore = ctx.calls.length;
        const span = 20 / (1 + f * 0.2);
        const start = 1550 + f * 0.4;
        renderer.setDomain(start, start + span, -70, 0);
        renderer.render();

        const frameTraceStrokes = ctx.calls
          .slice(callsBefore)
          .filter(
            (call) =>
              call.name === "stroke" &&
              call.args.length === 1 &&
              call.args[0] instanceof RecordingPath2D,
          );

        expect(
          frameTraceStrokes.length,
          `Canvas2D trace stroke() count in frame ${f} for ${size} samples`,
        ).toBe(1);

        const tracePath = frameTraceStrokes[0]?.args[0];
        expect(tracePath instanceof RecordingPath2D).toBe(true);
        if (tracePath instanceof RecordingPath2D) {
          const vertexCount = tracePath.ops.filter(
            (op) => op.name === "moveTo" || op.name === "lineTo",
          ).length;
          expect(
            vertexCount,
            `Canvas2D path vertices in frame ${f} for ${size} samples`,
          ).toBeGreaterThan(0);
          expect(
            vertexCount,
            `Canvas2D path vertices in frame ${f} for ${size} samples`,
          ).toBeLessThanOrEqual(maxVerticesPerFrame);
        }
      }

      renderer.dispose();
    }
  });
});
