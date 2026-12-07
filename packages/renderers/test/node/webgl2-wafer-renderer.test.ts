/** @vitest-environment node */
import {
  COLOR_SCALE_NORM_CATEGORICAL,
  COLOR_SCALE_NORM_LINEAR,
  WAFER_DIE_STATUS_EDGE_EXCLUDED,
  WAFER_DIE_STATUS_MISSING,
  commitWaferMapRevision,
  createWaferGeometry,
  createWaferViewportTransform,
  generateWaferGridPayload,
} from "@nmdevs/trace-kit-core";
import { describe, expect, it } from "vitest";
import { getRecoveryHandle } from "../../src/webgl2/rehydrate.js";
import {
  Canvas2DWaferRenderer,
  DEFAULT_WAFER_STYLE,
  WebGL2WaferRenderer,
  type WaferRenderState,
  type WaferRenderer,
} from "../../src/wafer/index.js";
import {
  GL_TRIANGLE_STRIP,
  GL_UNSIGNED_BYTE,
  GL_UNSIGNED_SHORT,
  type Gl2WaferContext,
} from "../../src/wafer/webgl2-wafer-frame.js";
import {
  WAFER_DIE_FRAGMENT_SHADER,
  WAFER_DIE_VERTEX_SHADER,
} from "../../src/wafer/webgl2-wafer-shaders.js";

interface CallEntry {
  readonly op: string;
  readonly args: readonly unknown[];
}

function createRecording2DSurface() {
  const calls: CallEntry[] = [];
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left" as CanvasTextAlign,
    textBaseline: "alphabetic" as CanvasTextBaseline,
    setTransform(...args: number[]) {
      calls.push({ op: "setTransform", args });
    },
    clearRect(...args: number[]) {
      calls.push({ op: "clearRect", args });
    },
    fillRect(...args: number[]) {
      calls.push({ op: "fillRect", args: [...args, ctx.fillStyle] });
    },
    strokeRect(...args: number[]) {
      calls.push({ op: "strokeRect", args: [...args, ctx.strokeStyle] });
    },
    beginPath() {
      calls.push({ op: "beginPath", args: [] });
    },
    closePath() {
      calls.push({ op: "closePath", args: [] });
    },
    moveTo(...args: number[]) {
      calls.push({ op: "moveTo", args });
    },
    lineTo(...args: number[]) {
      calls.push({ op: "lineTo", args });
    },
    arc(...args: unknown[]) {
      calls.push({ op: "arc", args });
    },
    fill() {
      calls.push({ op: "fill", args: [ctx.fillStyle] });
    },
    stroke() {
      calls.push({ op: "stroke", args: [ctx.strokeStyle] });
    },
    setLineDash(segments: number[]) {
      calls.push({ op: "setLineDash", args: [[...segments]] });
    },
    fillText(text: string, x: number, y: number) {
      calls.push({ op: "fillText", args: [text, x, y] });
    },
    save() {
      calls.push({ op: "save", args: [] });
    },
    restore() {
      calls.push({ op: "restore", args: [] });
    },
  };

  const surface = {
    width: 600,
    height: 600,
    getContext(kind: string) {
      return kind === "2d" ? ctx : null;
    },
  };

  return {
    surface: surface as HTMLCanvasElement,
    ctx,
    calls,
  };
}

function createRecordingWaferGl() {
  const calls: CallEntry[] = [];
  let lost = false;
  let nextId = 1;
  const uniformLocations = new Map<string, WebGLUniformLocation>();

  const gl: Gl2WaferContext = {
    createShader(type) {
      const shader: WebGLShader = { __id: nextId++, __type: type };
      calls.push({ op: "createShader", args: [type] });
      return shader;
    },
    shaderSource(shader, source) {
      calls.push({ op: "shaderSource", args: [shader, source] });
    },
    compileShader(shader) {
      calls.push({ op: "compileShader", args: [shader] });
    },
    getShaderParameter() {
      return true;
    },
    getShaderInfoLog() {
      return "";
    },
    deleteShader(shader) {
      calls.push({ op: "deleteShader", args: [shader] });
    },
    createProgram() {
      const program: WebGLProgram = { __id: nextId++ };
      calls.push({ op: "createProgram", args: [program] });
      return program;
    },
    attachShader(program, shader) {
      calls.push({ op: "attachShader", args: [program, shader] });
    },
    detachShader(program, shader) {
      calls.push({ op: "detachShader", args: [program, shader] });
    },
    linkProgram(program) {
      calls.push({ op: "linkProgram", args: [program] });
    },
    getProgramParameter() {
      return true;
    },
    getProgramInfoLog() {
      return "";
    },
    deleteProgram(program) {
      calls.push({ op: "deleteProgram", args: [program] });
    },
    useProgram(program) {
      calls.push({ op: "useProgram", args: [program] });
    },
    getUniformLocation(_program, name) {
      let loc = uniformLocations.get(name);
      if (loc === undefined) {
        loc = { __uniform: name };
        uniformLocations.set(name, loc);
      }
      return loc;
    },
    createBuffer() {
      const buf: WebGLBuffer = { __id: nextId++ };
      calls.push({ op: "createBuffer", args: [buf] });
      return buf;
    },
    deleteBuffer(buffer) {
      calls.push({ op: "deleteBuffer", args: [buffer] });
    },
    bindBuffer(target, buffer) {
      calls.push({ op: "bindBuffer", args: [target, buffer] });
    },
    bufferData(target, srcData, usage, srcOffset, length) {
      calls.push({ op: "bufferData", args: [target, srcData, usage, srcOffset, length] });
    },
    createVertexArray() {
      const vao: WebGLVertexArrayObject = { __id: nextId++ };
      calls.push({ op: "createVertexArray", args: [vao] });
      return vao;
    },
    deleteVertexArray(vao) {
      calls.push({ op: "deleteVertexArray", args: [vao] });
    },
    bindVertexArray(vao) {
      calls.push({ op: "bindVertexArray", args: [vao] });
    },
    enableVertexAttribArray(index) {
      calls.push({ op: "enableVertexAttribArray", args: [index] });
    },
    vertexAttribPointer(index, size, type, normalized, stride, offset) {
      calls.push({
        op: "vertexAttribPointer",
        args: [index, size, type, normalized, stride, offset],
      });
    },
    vertexAttribIPointer(index, size, type, stride, offset) {
      calls.push({
        op: "vertexAttribIPointer",
        args: [index, size, type, stride, offset],
      });
    },
    vertexAttribDivisor(index, divisor) {
      calls.push({ op: "vertexAttribDivisor", args: [index, divisor] });
    },
    createTexture() {
      const tex: WebGLTexture = { __id: nextId++ };
      calls.push({ op: "createTexture", args: [tex] });
      return tex;
    },
    deleteTexture(texture) {
      calls.push({ op: "deleteTexture", args: [texture] });
    },
    activeTexture(texture) {
      calls.push({ op: "activeTexture", args: [texture] });
    },
    bindTexture(target, texture) {
      calls.push({ op: "bindTexture", args: [target, texture] });
    },
    texParameteri(target, pname, param) {
      calls.push({ op: "texParameteri", args: [target, pname, param] });
    },
    pixelStorei(pname, param) {
      calls.push({ op: "pixelStorei", args: [pname, param] });
    },
    texImage2D(target, level, internalformat, width, height, border, format, type, pixels) {
      calls.push({
        op: "texImage2D",
        args: [target, level, internalformat, width, height, border, format, type, pixels],
      });
    },
    texSubImage2D(target, level, xoffset, yoffset, width, height, format, type, pixels) {
      calls.push({
        op: "texSubImage2D",
        args: [target, level, xoffset, yoffset, width, height, format, type, pixels],
      });
    },
    viewport(x, y, w, h) {
      calls.push({ op: "viewport", args: [x, y, w, h] });
    },
    enable(cap) {
      calls.push({ op: "enable", args: [cap] });
    },
    clearColor(r, g, b, a) {
      calls.push({ op: "clearColor", args: [r, g, b, a] });
    },
    clear(mask) {
      calls.push({ op: "clear", args: [mask] });
    },
    blendFuncSeparate(sr, dr, sa, da) {
      calls.push({ op: "blendFuncSeparate", args: [sr, dr, sa, da] });
    },
    uniform1i(loc, x) {
      calls.push({ op: "uniform1i", args: [loc, x] });
    },
    uniform1f(loc, x) {
      calls.push({ op: "uniform1f", args: [loc, x] });
    },
    uniform2f(loc, x, y) {
      calls.push({ op: "uniform2f", args: [loc, x, y] });
    },
    uniform4f(loc, x, y, z, w) {
      calls.push({ op: "uniform4f", args: [loc, x, y, z, w] });
    },
    uniform4fv(loc, data, srcOffset = 0, srcLength = 4) {
      calls.push({
        op: "uniform4fv",
        args: [loc, [data[srcOffset], data[srcOffset + 1], data[srcOffset + 2], data[srcOffset + 3]], srcOffset, srcLength],
      });
    },
    drawArraysInstanced(mode, first, count, instanceCount) {
      calls.push({ op: "drawArraysInstanced", args: [mode, first, count, instanceCount] });
    },
    isContextLost() {
      return lost;
    },
  };

  return {
    gl,
    calls,
    setLost(next: boolean) {
      lost = next;
    },
  };
}

describe("Canvas2DWaferRenderer & WebGL2WaferRenderer", () => {
  it("both renderers satisfy WaferRenderer contract and idempotent dispose()", () => {
    const c2dRec = createRecording2DSurface();
    const c2d: WaferRenderer = new Canvas2DWaferRenderer({ surface: c2dRec.surface });

    const underlay = createRecording2DSurface();
    const plot = createRecording2DSurface();
    const overlay = createRecording2DSurface();
    const glRec = createRecordingWaferGl();
    const glRenderer: WaferRenderer = new WebGL2WaferRenderer({
      surfaces: { underlay: underlay.surface, plot: plot.surface, overlay: overlay.surface },
      gl: glRec.gl,
    });

    expect(c2d.kind).toBe("canvas2d");
    expect(glRenderer.kind).toBe("webgl2");

    const geom = createWaferGeometry({
      diameterMm: 200,
      dieWidthMm: 20,
      dieHeightMm: 20,
      edgeExclusionMm: 3,
      fiducialKind: "notch",
    });
    const payload = generateWaferGridPayload(geom, { metricName: "IL", metricUnit: "dB" });
    for (let i = 0; i < payload.dieCount; i += 1) {
      payload.values[i] = i * 0.1;
    }
    commitWaferMapRevision(payload);

    const state: WaferRenderState = {
      payload,
      transform: createWaferViewportTransform({
        diameterMm: 200,
        cssWidth: 500,
        cssHeight: 500,
        dpr: 1,
      }),
      colorScale: { preset: "viridis", normMode: COLOR_SCALE_NORM_LINEAR },
      hoveredDieIndex: -1,
      focusedDieIndex: -1,
      selectedDieIndices: new Set<number>(),
    };

    c2d.resize(500, 500, 1);
    c2d.setStyle({ showBorders: true });
    c2d.render(state);
    c2d.clear();
    c2d.dispose();
    c2d.dispose();

    glRenderer.resize(500, 500, 1);
    glRenderer.setStyle({ showBorders: true });
    glRenderer.render(state);
    glRenderer.clear();
    glRenderer.dispose();
    glRenderer.dispose();

    expect(glRec.calls.filter((c) => c.op === "deleteProgram")).toHaveLength(1);
    expect(glRec.calls.filter((c) => c.op === "deleteVertexArray")).toHaveLength(1);
    expect(glRec.calls.filter((c) => c.op === "deleteBuffer")).toHaveLength(5);
    expect(glRec.calls.filter((c) => c.op === "deleteTexture")).toHaveLength(1);
  });

  it("Canvas2DWaferRenderer skips borders below 4 device px, draws zoomed labels >= 36x22 CSS px, and frustum-culls off-screen dies", () => {
    const rec = createRecording2DSurface();
    const renderer = new Canvas2DWaferRenderer({ surface: rec.surface });
    renderer.resize(400, 400, 1);

    // 300mm wafer with 2.0mm dies at zoom=1 on 400x400 => fitPxPerMm = (400-48)/300 = 1.173 => die ~ 2.35 dev px (< 4px)
    const geom = createWaferGeometry({
      diameterMm: 300,
      dieWidthMm: 2.0,
      dieHeightMm: 2.0,
      scribeXMm: 0.1,
      scribeYMm: 0.1,
      edgeExclusionMm: 3,
      fiducialKind: "notch",
    });
    const payload = generateWaferGridPayload(geom, { metricName: "IL", metricUnit: "dB" });
    for (let i = 0; i < payload.dieCount; i += 1) {
      payload.values[i] = -1.5 + (i % 10) * 0.1;
    }
    commitWaferMapRevision(payload);

    // Zoom = 1: projected die width ~ 2.35 dev px (< 4 px), colorBar hidden to isolate die fillText/strokeRect
    rec.calls.length = 0;
    renderer.render({
      payload,
      transform: createWaferViewportTransform({
        diameterMm: 300,
        cssWidth: 400,
        cssHeight: 400,
        dpr: 1,
        zoom: 1,
      }),
      colorScale: { preset: "viridis" },
      hoveredDieIndex: -1,
      focusedDieIndex: -1,
      selectedDieIndices: new Set(),
      colorBar: { visible: false },
    });

    const lowZoomStrokes = rec.calls.filter((c) => c.op === "strokeRect");
    const lowZoomTexts = rec.calls.filter((c) => c.op === "fillText");
    expect(lowZoomStrokes).toHaveLength(0);
    expect(lowZoomTexts).toHaveLength(0);

    // Zoom = 25: projected die width = 2.0 * 1.173 * 25 = 58.6 CSS px (>= 36x22)
    rec.calls.length = 0;
    renderer.render({
      payload,
      transform: createWaferViewportTransform({
        diameterMm: 300,
        cssWidth: 400,
        cssHeight: 400,
        dpr: 1,
        zoom: 25,
      }),
      colorScale: { preset: "viridis" },
      hoveredDieIndex: -1,
      focusedDieIndex: -1,
      selectedDieIndices: new Set(),
      colorBar: { visible: false },
    });

    const zoomedFills = rec.calls.filter((c) => c.op === "fillRect");
    const zoomedStrokes = rec.calls.filter((c) => c.op === "strokeRect");
    const zoomedTexts = rec.calls.filter((c) => c.op === "fillText");
    // Frustum culling must draw far fewer dies than total dieCount (~16,000)
    expect(zoomedStrokes.length).toBeGreaterThan(0);
    expect(zoomedStrokes.length).toBeLessThan(200);
    expect(zoomedFills.length).toBeLessThan(200);
    expect(zoomedTexts.length).toBe(zoomedStrokes.length);
  });

  it("Canvas2DWaferRenderer paints fiducial, dashed edge-exclusion ring, hover/focus/selection highlights, and color-bar legend", () => {
    const rec = createRecording2DSurface();
    const renderer = new Canvas2DWaferRenderer({ surface: rec.surface });
    renderer.resize(500, 500, 1);

    const geom = createWaferGeometry({
      diameterMm: 200,
      dieWidthMm: 20,
      dieHeightMm: 20,
      edgeExclusionMm: 3,
      fiducialKind: "flat",
      orientation: "bottom",
    });
    const payload = generateWaferGridPayload(geom, { metricName: "IL", metricUnit: "dB" });
    payload.status[0] = WAFER_DIE_STATUS_EDGE_EXCLUDED;
    payload.status[1] = WAFER_DIE_STATUS_MISSING;
    commitWaferMapRevision(payload);

    renderer.render({
      payload,
      transform: createWaferViewportTransform({
        diameterMm: 200,
        cssWidth: 500,
        cssHeight: 500,
        dpr: 1,
      }),
      colorScale: { preset: "viridis" },
      hoveredDieIndex: 5,
      focusedDieIndex: 6,
      selectedDieIndices: new Set([10, 11]),
      colorBar: { visible: true, tickCount: 5 },
    });

    // Substrate arc + dashed edge-exclusion ring
    expect(rec.calls.filter((c) => c.op === "arc").length).toBeGreaterThanOrEqual(2);
    expect(
      rec.calls.some(
        (c) => c.op === "setLineDash" && Array.isArray(c.args[0]) && (c.args[0] as number[]).length > 0,
      ),
    ).toBe(true);
    // Distinct hover, focus, and selection highlight strokes
    expect(
      rec.calls.some(
        (c) => c.op === "strokeRect" && c.args[4] === DEFAULT_WAFER_STYLE.hoverStroke,
      ),
    ).toBe(true);
    expect(
      rec.calls.some(
        (c) => c.op === "strokeRect" && c.args[4] === DEFAULT_WAFER_STYLE.focusStroke,
      ),
    ).toBe(true);
    expect(
      rec.calls.filter(
        (c) => c.op === "strokeRect" && c.args[4] === DEFAULT_WAFER_STYLE.selectionStroke,
      ).length,
    ).toBeGreaterThanOrEqual(2);
    // Color-bar tick labels rendered
    expect(rec.calls.filter((c) => c.op === "fillText").length).toBeGreaterThanOrEqual(5);
  });

  it("WebGL2WaferRenderer draws 100,000 dies in 1 drawArraysInstanced call with vertexAttribIPointer and 0 bufferData on pan/zoom/palette changes", () => {
    const underlay = createRecording2DSurface();
    const plot = createRecording2DSurface();
    const overlay = createRecording2DSurface();
    const glRec = createRecordingWaferGl();

    const renderer = new WebGL2WaferRenderer({
      surfaces: { underlay: underlay.surface, plot: plot.surface, overlay: overlay.surface },
      gl: glRec.gl,
    });
    renderer.resize(600, 600, 1);

    // 300mm wafer with ~100,000 dies (die pitch ~0.84mm -> pi*150^2 / 0.84^2 ~= 100,150)
    const geom = createWaferGeometry({
      diameterMm: 300,
      dieWidthMm: 0.8,
      dieHeightMm: 0.8,
      scribeXMm: 0.04,
      scribeYMm: 0.04,
      edgeExclusionMm: 3,
    });
    const payload = generateWaferGridPayload(geom);
    expect(payload.dieCount).toBeGreaterThanOrEqual(95_000);
    for (let i = 0; i < payload.dieCount; i += 1) {
      payload.values[i] = i / payload.dieCount;
    }
    commitWaferMapRevision(payload);

    // Verify anti-moiré smoothstep(3.0, 5.0, minDiePx) and zero isnan( in shader sources
    expect(WAFER_DIE_FRAGMENT_SHADER).toContain("smoothstep(3.0, 5.0, minDiePx)");
    expect(WAFER_DIE_FRAGMENT_SHADER).not.toContain("isnan(");
    expect(WAFER_DIE_VERTEX_SHADER).toContain("gl_VertexID");

    // Verify integer attribute setup via vertexAttribIPointer on loc 3 (UNSIGNED_SHORT) and loc 4 (UNSIGNED_BYTE)
    expect(
      glRec.calls.some(
        (c) =>
          c.op === "vertexAttribIPointer" &&
          c.args[0] === 3 &&
          c.args[1] === 1 &&
          c.args[2] === GL_UNSIGNED_SHORT,
      ),
    ).toBe(true);
    expect(
      glRec.calls.some(
        (c) =>
          c.op === "vertexAttribIPointer" &&
          c.args[0] === 4 &&
          c.args[1] === 1 &&
          c.args[2] === GL_UNSIGNED_BYTE,
      ),
    ).toBe(true);
    expect(
      glRec.calls.some((c) => c.op === "vertexAttribDivisor" && c.args[0] === 3 && c.args[1] === 1),
    ).toBe(true);
    expect(
      glRec.calls.some((c) => c.op === "vertexAttribDivisor" && c.args[0] === 4 && c.args[1] === 1),
    ).toBe(true);

    // Frame 1: initial upload of 5 VBOs + 1 drawArraysInstanced
    const f1Start = glRec.calls.length;
    renderer.render({
      payload,
      transform: createWaferViewportTransform({
        diameterMm: 300,
        cssWidth: 600,
        cssHeight: 600,
        dpr: 1,
      }),
      colorScale: { preset: "viridis" },
      hoveredDieIndex: -1,
      focusedDieIndex: -1,
      selectedDieIndices: new Set(),
    });
    const f1Calls = glRec.calls.slice(f1Start);
    expect(f1Calls.filter((c) => c.op === "bufferData")).toHaveLength(5);
    const f1Draws = f1Calls.filter((c) => c.op === "drawArraysInstanced");
    expect(f1Draws).toHaveLength(1);
    expect(f1Draws[0]!.args).toEqual([GL_TRIANGLE_STRIP, 0, 4, payload.dieCount]);

    // Frame 2: pan + zoom + hover + selection -> 0 bufferData, 0 texSubImage2D, 1 draw
    const f2Start = glRec.calls.length;
    renderer.render({
      payload,
      transform: createWaferViewportTransform({
        diameterMm: 300,
        cssWidth: 600,
        cssHeight: 600,
        dpr: 1,
        zoom: 4,
        panXMm: 20,
        panYMm: -15,
      }),
      colorScale: { preset: "viridis" },
      hoveredDieIndex: 42,
      focusedDieIndex: 42,
      selectedDieIndices: new Set([100, 200]),
    });
    const f2Calls = glRec.calls.slice(f2Start);
    expect(f2Calls.filter((c) => c.op === "bufferData")).toHaveLength(0);
    expect(f2Calls.filter((c) => c.op === "texSubImage2D")).toHaveLength(0);
    expect(f2Calls.filter((c) => c.op === "drawArraysInstanced")).toHaveLength(1);

    // Frame 3: switch palette viridis -> plasma -> 0 bufferData, 1 texSubImage2D, 1 draw
    const f3Start = glRec.calls.length;
    renderer.render({
      payload,
      transform: createWaferViewportTransform({
        diameterMm: 300,
        cssWidth: 600,
        cssHeight: 600,
        dpr: 1,
        zoom: 4,
        panXMm: 20,
        panYMm: -15,
      }),
      colorScale: { preset: "plasma" },
      hoveredDieIndex: 42,
      focusedDieIndex: 42,
      selectedDieIndices: new Set([100, 200]),
    });
    const f3Calls = glRec.calls.slice(f3Start);
    expect(f3Calls.filter((c) => c.op === "bufferData")).toHaveLength(0);
    expect(f3Calls.filter((c) => c.op === "texImage2D")).toHaveLength(0);
    expect(f3Calls.filter((c) => c.op === "texSubImage2D")).toHaveLength(1);
    expect(f3Calls.filter((c) => c.op === "drawArraysInstanced")).toHaveLength(1);

    // Frame 4: commitWaferMapRevision increments revision -> re-uploads 5 VBOs
    payload.values[0] = 0.99;
    commitWaferMapRevision(payload);
    const f4Start = glRec.calls.length;
    renderer.render({
      payload,
      transform: createWaferViewportTransform({
        diameterMm: 300,
        cssWidth: 600,
        cssHeight: 600,
        dpr: 1,
      }),
      colorScale: { preset: "plasma", displayMode: "categorical", normMode: COLOR_SCALE_NORM_CATEGORICAL },
      hoveredDieIndex: -1,
      focusedDieIndex: -1,
      selectedDieIndices: new Set(),
    });
    const f4Calls = glRec.calls.slice(f4Start);
    expect(f4Calls.filter((c) => c.op === "bufferData")).toHaveLength(5);
    expect(f4Calls.filter((c) => c.op === "drawArraysInstanced")).toHaveLength(1);

    renderer.dispose();
  });

  it("WebGL2WaferRenderer suspends during context loss and rehydrates resources in place without deleting pre-loss handles", () => {
    const underlay = createRecording2DSurface();
    const plot = createRecording2DSurface();
    const overlay = createRecording2DSurface();
    const glRec = createRecordingWaferGl();

    const renderer = new WebGL2WaferRenderer({
      surfaces: { underlay: underlay.surface, plot: plot.surface, overlay: overlay.surface },
      gl: glRec.gl,
    });
    renderer.resize(400, 400, 1);

    const geom = createWaferGeometry({ diameterMm: 200, dieWidthMm: 20, dieHeightMm: 20 });
    const payload = generateWaferGridPayload(geom);
    const state: WaferRenderState = {
      payload,
      transform: createWaferViewportTransform({
        diameterMm: 200,
        cssWidth: 400,
        cssHeight: 400,
        dpr: 1,
      }),
      colorScale: { preset: "viridis" },
      hoveredDieIndex: -1,
      focusedDieIndex: -1,
      selectedDieIndices: new Set(),
    };

    renderer.render(state);

    const recovery = getRecoveryHandle(renderer);
    expect(recovery).not.toBeNull();
    expect(recovery!.isContextLost()).toBe(false);

    // Lose context
    glRec.setLost(true);
    expect(recovery!.isContextLost()).toBe(true);

    const lostStart = glRec.calls.length;
    expect(() => {
      renderer.render(state);
      renderer.clear();
    }).not.toThrow();
    const lostCalls = glRec.calls.slice(lostStart);
    expect(lostCalls.filter((c) => c.op === "drawArraysInstanced")).toHaveLength(0);
    expect(lostCalls.filter((c) => c.op === "clear")).toHaveLength(0);

    // Restore context & rehydrate
    glRec.setLost(false);
    const rehydrateStart = glRec.calls.length;
    recovery!.rehydrate();
    const rehydrateCalls = glRec.calls.slice(rehydrateStart);

    // Must NOT delete pre-loss program/VAO/VBOs/texture
    expect(rehydrateCalls.filter((c) => c.op === "deleteProgram")).toHaveLength(0);
    expect(rehydrateCalls.filter((c) => c.op === "deleteVertexArray")).toHaveLength(0);
    expect(rehydrateCalls.filter((c) => c.op === "deleteBuffer")).toHaveLength(0);
    expect(rehydrateCalls.filter((c) => c.op === "deleteTexture")).toHaveLength(0);

    // Must recreate program, VAO, 5 VBOs, and 256x1 LUT texture
    expect(rehydrateCalls.filter((c) => c.op === "createProgram")).toHaveLength(1);
    expect(rehydrateCalls.filter((c) => c.op === "createVertexArray")).toHaveLength(1);
    expect(rehydrateCalls.filter((c) => c.op === "createBuffer")).toHaveLength(5);
    expect(rehydrateCalls.filter((c) => c.op === "createTexture")).toHaveLength(1);
    expect(rehydrateCalls.filter((c) => c.op === "texImage2D")).toHaveLength(1);

    // Subsequent render must re-upload all 5 VBOs and issue 1 drawArraysInstanced
    const afterStart = glRec.calls.length;
    renderer.render(state);
    const afterCalls = glRec.calls.slice(afterStart);
    expect(afterCalls.filter((c) => c.op === "bufferData")).toHaveLength(5);
    expect(afterCalls.filter((c) => c.op === "drawArraysInstanced")).toHaveLength(1);

    renderer.dispose();
  });
});
