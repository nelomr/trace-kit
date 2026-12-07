/** @vitest-environment node */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  COLOR_SCALE_OVERFLOW_CLIP,
  allocateMatrixBuffer,
  appendMatrixRow,
  createMatrixDataPayload,
  createViewportTransform,
} from "@nmdevs/trace-kit-core";
import { describe, expect, it } from "vitest";
import {
  GL_CLAMP_TO_EDGE,
  GL_NEAREST,
  GL_TEXTURE_MAG_FILTER,
  GL_TEXTURE_MIN_FILTER,
  GL_TEXTURE_WRAP_S,
  GL_TEXTURE_WRAP_T,
  GL_UNPACK_ALIGNMENT,
  GL_UNSIGNED_BYTE,
} from "../../src/color-scale-gl/index.js";
import type { Canvas2DSurface } from "../../src/surface.js";
import { getRecoveryHandle } from "../../src/webgl2/rehydrate.js";
import {
  GL_FLOAT,
  GL_MAX_TEXTURE_SIZE,
  GL_NO_ERROR,
  GL_R32F,
  GL_RED,
  GL_RG,
  GL_RG8,
  type Gl2HeatmapContext,
} from "../../src/heatmap/webgl2-heatmap-frame.js";
import { WebGL2HeatmapRenderer } from "../../src/heatmap/webgl2-heatmap-renderer.js";
import { HEATMAP_FRAGMENT_SHADER, HEATMAP_VERTEX_SHADER } from "../../src/heatmap/webgl2-heatmap-shaders.js";

const packageRoot = fileURLToPath(new URL("../../", import.meta.url));

interface TexImage2DRecord {
  readonly texture: WebGLTexture | null;
  readonly internalformat: number;
  readonly width: number;
  readonly height: number;
  readonly format: number;
  readonly type: number;
  readonly pixels: ArrayBufferView | null;
  readonly snapshot: Float32Array | Uint8Array | null;
}

interface TexSubImage2DRecord {
  readonly texture: WebGLTexture | null;
  readonly xoffset: number;
  readonly yoffset: number;
  readonly width: number;
  readonly height: number;
  readonly format: number;
  readonly type: number;
  readonly pixels: ArrayBufferView | null;
}

interface Uniform1fRecord {
  readonly name: string;
  readonly value: number;
}

interface RecordingFakeGl {
  readonly gl: Gl2HeatmapContext;
  readonly texImage2DCalls: TexImage2DRecord[];
  readonly texSubImage2DCalls: TexSubImage2DRecord[];
  readonly texParamCalls: Array<{ readonly pname: number; readonly param: number }>;
  readonly pixelStoreCalls: Array<{ readonly pname: number; readonly param: number }>;
  readonly uniform1fCalls: Uniform1fRecord[];
  programCreateCount: number;
  vaoCreateCount: number;
  textureCreateCount: number;
  drawCalls: number;
  failR32f: boolean;
  maxTextureSize: number;
  contextLost: boolean;
}

function createFake2DSurface(): Canvas2DSurface {
  const noop = () => {};
  const fakeCtx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left" as CanvasTextAlign,
    textBaseline: "alphabetic" as CanvasTextBaseline,
    imageSmoothingEnabled: false,
    setTransform: noop,
    clearRect: noop,
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    rect: noop,
    clip: noop,
    stroke: noop,
    setLineDash: noop,
    fillText: noop,
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    drawImage: noop,
  };
  const surface = {
    width: 400,
    height: 300,
    getContext: (kind: string) => (kind === "2d" ? fakeCtx : null),
  };
  return surface as HTMLCanvasElement;
}

function createRecordingFakeGl(options?: {
  failR32f?: boolean;
  maxTextureSize?: number;
}): RecordingFakeGl {
  const texImage2DCalls: TexImage2DRecord[] = [];
  const texSubImage2DCalls: TexSubImage2DRecord[] = [];
  const texParamCalls: Array<{ readonly pname: number; readonly param: number }> = [];
  const pixelStoreCalls: Array<{ readonly pname: number; readonly param: number }> = [];
  const uniform1fCalls: Uniform1fRecord[] = [];

  let boundTexture: WebGLTexture | null = null;
  let lastError = GL_NO_ERROR;
  let idCounter = 1;
  const uniformNames = new Map<WebGLUniformLocation, string>();

  let programCreateCount = 0;
  let vaoCreateCount = 0;
  let textureCreateCount = 0;
  let drawCalls = 0;
  let failR32f = options?.failR32f ?? false;
  let maxTextureSize = options?.maxTextureSize ?? 4096;
  let contextLost = false;

  const gl: Gl2HeatmapContext = {
    createShader: (): WebGLShader => ({ __id: idCounter++ }),
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => "",
    deleteShader: () => {},
    createProgram: (): WebGLProgram => {
      programCreateCount += 1;
      return { __id: idCounter++ };
    },
    attachShader: () => {},
    detachShader: () => {},
    linkProgram: () => {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => "",
    deleteProgram: () => {},
    useProgram: () => {},
    createVertexArray: (): WebGLVertexArrayObject => {
      vaoCreateCount += 1;
      return { __id: idCounter++ };
    },
    bindVertexArray: () => {},
    deleteVertexArray: () => {},
    createTexture: (): WebGLTexture => {
      textureCreateCount += 1;
      return { __id: idCounter++ };
    },
    bindTexture: (_target, texture) => {
      boundTexture = texture;
    },
    activeTexture: () => {},
    deleteTexture: () => {},
    pixelStorei: (pname, param) => {
      pixelStoreCalls.push({ pname, param });
    },
    texParameteri: (_target, pname, param) => {
      texParamCalls.push({ pname, param });
    },
    texImage2D: (
      _target,
      _level,
      internalformat,
      width,
      height,
      _border,
      format,
      type,
      pixels,
    ) => {
      if (failR32f && internalformat === GL_R32F) {
        lastError = 0x0500; // GL_INVALID_ENUM
      }
      let snapshot: Float32Array | Uint8Array | null = null;
      if (pixels instanceof Float32Array) {
        snapshot = new Float32Array(pixels);
      } else if (pixels instanceof Uint8Array) {
        snapshot = new Uint8Array(pixels);
      }
      texImage2DCalls.push({
        texture: boundTexture,
        internalformat,
        width,
        height,
        format,
        type,
        pixels,
        snapshot,
      });
    },
    texSubImage2D: (_target, _level, xoffset, yoffset, width, height, format, type, pixels) => {
      texSubImage2DCalls.push({
        texture: boundTexture,
        xoffset,
        yoffset,
        width,
        height,
        format,
        type,
        pixels,
      });
    },
    getUniformLocation: (_program, name): WebGLUniformLocation => {
      const loc: WebGLUniformLocation = { __name: name };
      uniformNames.set(loc, name);
      return loc;
    },
    uniform1i: () => {},
    uniform1f: (location, value) => {
      if (location !== null) {
        const name = uniformNames.get(location) ?? "";
        uniform1fCalls.push({ name, value });
      }
    },
    uniform2f: () => {},
    uniform2i: () => {},
    uniform4fv: () => {},
    getParameter: (pname) => {
      if (pname === GL_MAX_TEXTURE_SIZE) return maxTextureSize;
      return 0;
    },
    getError: () => {
      const err = lastError;
      lastError = GL_NO_ERROR;
      return err;
    },
    viewport: () => {},
    scissor: () => {},
    enable: () => {},
    disable: () => {},
    blendFunc: () => {},
    clearColor: () => {},
    clear: () => {},
    drawArrays: () => {
      drawCalls += 1;
    },
    isContextLost: () => contextLost,
  };

  return {
    gl,
    texImage2DCalls,
    texSubImage2DCalls,
    texParamCalls,
    pixelStoreCalls,
    uniform1fCalls,
    get programCreateCount() {
      return programCreateCount;
    },
    set programCreateCount(v: number) {
      programCreateCount = v;
    },
    get vaoCreateCount() {
      return vaoCreateCount;
    },
    set vaoCreateCount(v: number) {
      vaoCreateCount = v;
    },
    get textureCreateCount() {
      return textureCreateCount;
    },
    set textureCreateCount(v: number) {
      textureCreateCount = v;
    },
    get drawCalls() {
      return drawCalls;
    },
    set drawCalls(v: number) {
      drawCalls = v;
    },
    get failR32f() {
      return failR32f;
    },
    set failR32f(v: boolean) {
      failR32f = v;
    },
    get maxTextureSize() {
      return maxTextureSize;
    },
    set maxTextureSize(v: number) {
      maxTextureSize = v;
    },
    get contextLost() {
      return contextLost;
    },
    set contextLost(v: boolean) {
      contextLost = v;
    },
  };
}

function makeTransform(xMin = 0, xMax = 64, yMin = 0, yMax = 32) {
  return createViewportTransform({
    cssWidth: 400,
    cssHeight: 300,
    dpr: 1,
    insetLeft: 40,
    insetRight: 60,
    insetTop: 20,
    insetBottom: 30,
    xDomainMin: xMin,
    xDomainMax: xMax,
    yDomainMin: yMin,
    yDomainMax: yMax,
    xOrigin: 0,
  });
}

describe("WebGL2HeatmapRenderer (Node fake-GL contract)", () => {
  it("uploads contiguous Float32Array zero-copy to R32F and performs 0 data-texture re-uploads on rescale or pan/zoom", () => {
    const fake = createRecordingFakeGl();
    const renderer = new WebGL2HeatmapRenderer({
      surfaces: {
        underlay: createFake2DSurface(),
        plot: createFake2DSurface(),
        overlay: createFake2DSurface(),
      },
      gl: fake.gl,
    });
    renderer.resize(400, 300, 1);

    const rows = 32;
    const cols = 64;
    const values = allocateMatrixBuffer(rows * cols);
    for (let i = 0; i < values.length; i += 1) {
      values[i] = i / values.length;
    }
    const payload = createMatrixDataPayload({ rows, cols, values });

    renderer.render({
      payload,
      transform: makeTransform(),
      colorScale: { preset: "viridis", domainMin: 0, domainMax: 1 },
    });

    const r32fUploads = fake.texImage2DCalls.filter((c) => c.internalformat === GL_R32F);
    expect(r32fUploads).toHaveLength(1);
    expect(r32fUploads[0]!.format).toBe(GL_RED);
    expect(r32fUploads[0]!.type).toBe(GL_FLOAT);
    expect(r32fUploads[0]!.width).toBe(cols);
    expect(r32fUploads[0]!.height).toBe(rows);
    expect(r32fUploads[0]!.pixels).toBe(payload.values);
    expect(renderer.activeTexturePrecision).toBe("r32f");

    expect(fake.pixelStoreCalls.some((c) => c.pname === GL_UNPACK_ALIGNMENT && c.param === 1)).toBe(true);
    expect(fake.texParamCalls.some((c) => c.pname === GL_TEXTURE_MIN_FILTER && c.param === GL_NEAREST)).toBe(true);
    expect(fake.texParamCalls.some((c) => c.pname === GL_TEXTURE_MAG_FILTER && c.param === GL_NEAREST)).toBe(true);
    expect(fake.texParamCalls.some((c) => c.pname === GL_TEXTURE_WRAP_S && c.param === GL_CLAMP_TO_EDGE)).toBe(true);
    expect(fake.texParamCalls.some((c) => c.pname === GL_TEXTURE_WRAP_T && c.param === GL_CLAMP_TO_EDGE)).toBe(true);

    const dataTex = r32fUploads[0]!.texture;
    const beforeSubCount = fake.texSubImage2DCalls.filter((c) => c.texture === dataTex).length;

    // Rescale domain + change preset + pan/zoom at same revision -> 0 data-texture uploads!
    renderer.render({
      payload,
      transform: makeTransform(10, 40, 5, 20),
      colorScale: { preset: "plasma", domainMin: 0.2, domainMax: 0.8 },
    });

    const r32fUploadsAfter = fake.texImage2DCalls.filter((c) => c.internalformat === GL_R32F);
    const afterSubCount = fake.texSubImage2DCalls.filter((c) => c.texture === dataTex).length;
    expect(r32fUploadsAfter).toHaveLength(1);
    expect(afterSubCount).toBe(beforeSubCount);

    renderer.dispose();
  });

  it("preserves narrow-range Float64Array precision via binary64 origin subtraction", () => {
    const fake = createRecordingFakeGl();
    const renderer = new WebGL2HeatmapRenderer({
      surfaces: {
        underlay: createFake2DSurface(),
        plot: createFake2DSurface(),
        overlay: createFake2DSurface(),
      },
      gl: fake.gl,
    });
    renderer.resize(400, 300, 1);

    const values = new Float64Array([1550.0001, 1550.0003, 1550.0005]);
    const payload = createMatrixDataPayload({ rows: 1, cols: 3, values, valueOrigin: 0 });

    renderer.render({
      payload,
      transform: makeTransform(0, 3, 0, 1),
      colorScale: { preset: "viridis", domainMin: 1550.0001, domainMax: 1550.0005 },
    });

    const r32fUploads = fake.texImage2DCalls.filter((c) => c.internalformat === GL_R32F);
    expect(r32fUploads).toHaveLength(1);
    const staged = r32fUploads[0]!.snapshot as Float32Array;
    expect(staged.length).toBe(3);
    // Relative deltas are distinct (not collapsed to 1550.0)
    expect(staged[0]!).toBeCloseTo(0, 6);
    expect(staged[1]!).toBeCloseTo(0.0002, 6);
    expect(staged[2]!).toBeCloseTo(0.0004, 6);
    expect(staged[1]!).toBeGreaterThan(staged[0]!);
    expect(staged[2]!).toBeGreaterThan(staged[1]!);

    // Matching origin-shifted domainMin uniform (~0)
    const domainMinUniform = fake.uniform1fCalls.find((u) => u.name === "u_csDomainMin");
    expect(domainMinUniform).toBeDefined();
    expect(domainMinUniform!.value).toBeCloseTo(0, 6);

    renderer.dispose();
  });

  it("packs exact 4-state RG8 status bytes [0, 1, 2, 3] under forced texturePrecision: 'u8'", () => {
    const fake = createRecordingFakeGl();
    const renderer = new WebGL2HeatmapRenderer({
      surfaces: {
        underlay: createFake2DSurface(),
        plot: createFake2DSurface(),
        overlay: createFake2DSurface(),
      },
      texturePrecision: "u8",
      gl: fake.gl,
    });
    renderer.resize(400, 300, 1);

    const values = allocateMatrixBuffer(4);
    values[0] = 0.5;
    values[1] = Number.NaN;
    values[2] = -10;
    values[3] = 10;
    const payload = createMatrixDataPayload({ rows: 1, cols: 4, values });

    renderer.render({
      payload,
      transform: makeTransform(0, 4, 0, 1),
      colorScale: {
        preset: "viridis",
        domainMin: 0,
        domainMax: 1,
        overflowMode: COLOR_SCALE_OVERFLOW_CLIP,
      },
    });

    expect(renderer.activeTexturePrecision).toBe("rg8");
    const rg8Uploads = fake.texImage2DCalls.filter((c) => c.internalformat === GL_RG8);
    expect(rg8Uploads).toHaveLength(1);
    expect(rg8Uploads[0]!.format).toBe(GL_RG);
    expect(rg8Uploads[0]!.type).toBe(GL_UNSIGNED_BYTE);
    const bytes = rg8Uploads[0]!.snapshot as Uint8Array;
    expect(bytes.length).toBe(8);
    // R for 0.5 is ~128 (+-1)
    expect(Math.abs(bytes[0]! - 128)).toBeLessThanOrEqual(1);
    // G status bytes: 0 = valid, 1 = NaN, 2 = underflow, 3 = overflow
    expect([bytes[1], bytes[3], bytes[5], bytes[7]]).toEqual([0, 1, 2, 3]);

    renderer.dispose();
  });

  it("falls back seamlessly from R32F to RG8 on GL error in 'auto' mode and stays in RG8", () => {
    const fake = createRecordingFakeGl({ failR32f: true });
    const renderer = new WebGL2HeatmapRenderer({
      surfaces: {
        underlay: createFake2DSurface(),
        plot: createFake2DSurface(),
        overlay: createFake2DSurface(),
      },
      texturePrecision: "auto",
      gl: fake.gl,
    });
    renderer.resize(400, 300, 1);

    const values = allocateMatrixBuffer(8);
    for (let i = 0; i < 8; i += 1) values[i] = i / 7;
    const payload = createMatrixDataPayload({ rows: 2, cols: 4, values });

    renderer.render({
      payload,
      transform: makeTransform(),
      colorScale: { preset: "viridis", domainMin: 0, domainMax: 1 },
    });

    expect(renderer.activeTexturePrecision).toBe("rg8");
    expect(fake.drawCalls).toBe(1);
    const rg8Count1 = fake.texImage2DCalls.filter((c) => c.internalformat === GL_RG8).length;
    expect(rg8Count1).toBe(1);

    // Subsequent frame stays in RG8 without retrying R32F
    const r32fCountBefore = fake.texImage2DCalls.filter((c) => c.internalformat === GL_R32F).length;
    renderer.render({
      payload,
      transform: makeTransform(1, 3, 0, 2),
      colorScale: { preset: "viridis", domainMin: 0, domainMax: 1 },
    });
    const r32fCountAfter = fake.texImage2DCalls.filter((c) => c.internalformat === GL_R32F).length;
    expect(r32fCountAfter).toBe(r32fCountBefore);
    expect(renderer.activeTexturePrecision).toBe("rg8");

    renderer.dispose();
  });

  it("issues 0 texImage2D and exactly 2 texSubImage2D calls on wrapped multi-row appendMatrixRow", () => {
    const fake = createRecordingFakeGl();
    const renderer = new WebGL2HeatmapRenderer({
      surfaces: {
        underlay: createFake2DSurface(),
        plot: createFake2DSurface(),
        overlay: createFake2DSurface(),
      },
      gl: fake.gl,
    });
    renderer.resize(400, 300, 1);

    const rows = 16;
    const cols = 32;
    const values = allocateMatrixBuffer(rows * cols);
    const payload = createMatrixDataPayload({ rows, cols, values, rowHead: 15 });

    renderer.render({
      payload,
      transform: makeTransform(),
      colorScale: { preset: "viridis", domainMin: 0, domainMax: 1 },
    });

    const dataTex = fake.texImage2DCalls.find((c) => c.internalformat === GL_R32F)!.texture;
    const texImageBefore = fake.texImage2DCalls.length;
    const subBefore = fake.texSubImage2DCalls.filter((c) => c.texture === dataTex).length;

    const rowData = new Float32Array(cols).fill(0.75);
    appendMatrixRow(payload, rowData); // writes row 15, rowHead -> 0
    appendMatrixRow(payload, rowData); // writes row 0, rowHead -> 1

    renderer.render({
      payload,
      transform: makeTransform(),
      colorScale: { preset: "viridis", domainMin: 0, domainMax: 1 },
    });

    expect(fake.texImage2DCalls.length).toBe(texImageBefore);
    const newSubs = fake.texSubImage2DCalls
      .filter((c) => c.texture === dataTex)
      .slice(subBefore);
    expect(newSubs).toHaveLength(2);
    expect(newSubs[0]!.yoffset).toBe(15);
    expect(newSubs[0]!.height).toBe(1);
    expect(newSubs[1]!.yoffset).toBe(0);
    expect(newSubs[1]!.height).toBe(1);

    renderer.dispose();
  });

  it("automatically downsamples oversized matrices exceeding GL_MAX_TEXTURE_SIZE", () => {
    const fake = createRecordingFakeGl({ maxTextureSize: 64 });
    const renderer = new WebGL2HeatmapRenderer({
      surfaces: {
        underlay: createFake2DSurface(),
        plot: createFake2DSurface(),
        overlay: createFake2DSurface(),
      },
      gl: fake.gl,
    });
    renderer.resize(400, 300, 1);

    const values = allocateMatrixBuffer(128 * 16);
    const payload = createMatrixDataPayload({ rows: 128, cols: 16, values });

    renderer.render({
      payload,
      transform: makeTransform(0, 16, 0, 128),
      colorScale: { preset: "viridis", domainMin: 0, domainMax: 1 },
    });

    const r32fUploads = fake.texImage2DCalls.filter((c) => c.internalformat === GL_R32F);
    expect(r32fUploads).toHaveLength(1);
    expect(r32fUploads[0]!.width).toBe(16);
    expect(r32fUploads[0]!.height).toBe(64);
    for (const call of fake.texImage2DCalls) {
      expect(call.width).toBeLessThanOrEqual(256); // 256x1 LUT or <= 64 data
      expect(call.height).toBeLessThanOrEqual(64);
    }

    renderer.dispose();
  });

  it("reuses color-scale-gl verbatim without duplicating isColorScaleNanBits and rebuilds via rehydrate()", () => {
    const shadersSrc = readFileSync(
      path.join(packageRoot, "src/heatmap/webgl2-heatmap-shaders.ts"),
      "utf8",
    );
    const rendererSrc = readFileSync(
      path.join(packageRoot, "src/heatmap/webgl2-heatmap-renderer.ts"),
      "utf8",
    );
    expect(shadersSrc).toContain("../color-scale-gl/index.js");
    expect(rendererSrc).toContain("../color-scale-gl/index.js");
    expect(shadersSrc).not.toContain("bool isColorScaleNanBits");
    expect(HEATMAP_VERTEX_SHADER).not.toContain("isnan(");
    expect(HEATMAP_FRAGMENT_SHADER).not.toContain("isnan(");
    expect(HEATMAP_FRAGMENT_SHADER).toContain("sampleColorScaleLut");
    expect(HEATMAP_FRAGMENT_SHADER).toContain("u_lutTex");

    const fake = createRecordingFakeGl();
    const renderer = new WebGL2HeatmapRenderer({
      surfaces: {
        underlay: createFake2DSurface(),
        plot: createFake2DSurface(),
        overlay: createFake2DSurface(),
      },
      gl: fake.gl,
    });
    renderer.resize(400, 300, 1);

    const values = allocateMatrixBuffer(16);
    const payload = createMatrixDataPayload({ rows: 4, cols: 4, values });
    renderer.render({
      payload,
      transform: makeTransform(),
      colorScale: { preset: "viridis", domainMin: 0, domainMax: 1 },
    });

    const handle = getRecoveryHandle(renderer);
    expect(handle).not.toBeNull();
    const progsBefore = fake.programCreateCount;
    const vaosBefore = fake.vaoCreateCount;
    const texUploadsBefore = fake.texImage2DCalls.filter((c) => c.internalformat === GL_R32F).length;

    handle!.rehydrate();
    renderer.render({
      payload,
      transform: makeTransform(),
      colorScale: { preset: "viridis", domainMin: 0, domainMax: 1 },
    });

    expect(fake.programCreateCount).toBe(progsBefore + 1);
    expect(fake.vaoCreateCount).toBe(vaosBefore + 1);
    expect(fake.texImage2DCalls.filter((c) => c.internalformat === GL_R32F).length).toBe(
      texUploadsBefore + 1,
    );

    renderer.dispose();
  });
});
