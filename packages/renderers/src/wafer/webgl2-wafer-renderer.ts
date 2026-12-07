/**
 * Single-draw-call instanced `WebGL2WaferRenderer` over a 3-canvas stack (`underlay`, `plot`,
 * `overlay`) with zero-copy revision-keyed VBOs, shared `color-scale-gl` 256x1 RGBA8 LUT texture,
 * anti-moiré fragment borders, and in-place `rehydrate.ts` context-loss recovery.
 */

import type { WaferMapPayload } from "@nmdevs/trace-kit-core";
import {
  createColorScaleLutTexture,
  getColorScaleUniformLocations,
  type ColorScaleGlFilterMode,
  type ColorScaleLutTextureHandle,
} from "../color-scale-gl/index.js";
import type { Canvas2DSurface } from "../surface.js";
import { tryParseCssColorInto } from "../webgl2/color.js";
import { attachRecoveryHandle } from "../webgl2/rehydrate.js";
import {
  WaferColorScaleResolver,
  acquireWafer2DContext,
  drawWaferOverlay,
  drawWaferSubstrate,
  mergeWaferStyle,
  type Wafer2DContext,
} from "./canvas2d-wafer-renderer.js";
import {
  DEFAULT_WAFER_STYLE,
  type WaferActiveEngineKind,
  type WaferRenderState,
  type WaferRenderer,
  type WaferStyle,
  type WebGL2WaferRendererOptions,
  type WebGL2WaferSurfaces,
} from "./types.js";
import {
  GL_ARRAY_BUFFER,
  GL_COMPILE_STATUS,
  GL_FLOAT,
  GL_FRAGMENT_SHADER,
  GL_LINK_STATUS,
  GL_UNSIGNED_BYTE,
  GL_UNSIGNED_SHORT,
  GL_VERTEX_SHADER,
  clearWaferGlFrame,
  drawWaferInstancedFrame,
  uploadWaferPayloadBuffers,
  type Gl2WaferContext,
  type WaferGlBuffers,
  type WaferGlUniformLocations,
} from "./webgl2-wafer-frame.js";
import { WAFER_DIE_FRAGMENT_SHADER, WAFER_DIE_VERTEX_SHADER } from "./webgl2-wafer-shaders.js";

const WAFER_GL_CONTEXT_ATTRIBUTES: WebGLContextAttributes = /*#__PURE__*/ Object.freeze({
  alpha: true,
  premultipliedAlpha: true,
  antialias: false,
  depth: false,
  stencil: false,
  preserveDrawingBuffer: false,
  powerPreference: "default",
  failIfMajorPerformanceCaveat: false,
  desynchronized: false,
});

function isOffscreenSurface(surface: Canvas2DSurface): surface is OffscreenCanvas {
  return typeof OffscreenCanvas !== "undefined" && surface instanceof OffscreenCanvas;
}

function acquireWaferWebGl2Context(surface: Canvas2DSurface): Gl2WaferContext {
  const ctx = isOffscreenSurface(surface)
    ? surface.getContext("webgl2", WAFER_GL_CONTEXT_ATTRIBUTES)
    : surface.getContext("webgl2", WAFER_GL_CONTEXT_ATTRIBUTES);
  if (ctx === null) {
    throw new TypeError(
      "WebGL2WaferRenderer: getContext('webgl2') returned null for the plot surface.",
    );
  }
  return ctx;
}

function assertDistinctWaferSurfaces(surfaces: WebGL2WaferSurfaces): void {
  const { underlay, plot, overlay } = surfaces;
  if (underlay === plot || underlay === overlay || plot === overlay) {
    throw new TypeError(
      "WebGL2WaferRenderer: underlay, plot, and overlay must be three distinct surfaces.",
    );
  }
}

function compileWaferShader(gl: Gl2WaferContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (shader === null) {
    throw new Error("WebGL2WaferRenderer: createShader returned null.");
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, GL_COMPILE_STATUS) !== true) {
    const log = gl.getShaderInfoLog(shader) ?? "";
    gl.deleteShader(shader);
    throw new Error(`WebGL2WaferRenderer: shader compilation failed: ${log}`);
  }
  return shader;
}

function compileWaferProgram(gl: Gl2WaferContext): WebGLProgram {
  const vs = compileWaferShader(gl, GL_VERTEX_SHADER, WAFER_DIE_VERTEX_SHADER);
  let fs: WebGLShader;
  try {
    fs = compileWaferShader(gl, GL_FRAGMENT_SHADER, WAFER_DIE_FRAGMENT_SHADER);
  } catch (err) {
    gl.deleteShader(vs);
    throw err;
  }
  const program = gl.createProgram();
  if (program === null) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error("WebGL2WaferRenderer: createProgram returned null.");
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, GL_LINK_STATUS) !== true) {
    const log = gl.getProgramInfoLog(program) ?? "";
    gl.detachShader(program, vs);
    gl.detachShader(program, fs);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    gl.deleteProgram(program);
    throw new Error(`WebGL2WaferRenderer: program link failed: ${log}`);
  }
  gl.detachShader(program, vs);
  gl.detachShader(program, fs);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return program;
}

interface WaferGlResources {
  readonly program: WebGLProgram;
  readonly vao: WebGLVertexArrayObject;
  readonly buffers: WaferGlBuffers;
  readonly uniforms: WaferGlUniformLocations;
  readonly lutTexture: ColorScaleLutTextureHandle;
}

function createBufferOrThrow(gl: Gl2WaferContext): WebGLBuffer {
  const buf = gl.createBuffer();
  if (buf === null) {
    throw new Error("WebGL2WaferRenderer: createBuffer returned null.");
  }
  return buf;
}

export class WebGL2WaferRenderer implements WaferRenderer {
  readonly kind: WaferActiveEngineKind = "webgl2";
  private readonly surfaces: WebGL2WaferSurfaces;
  private readonly underlayCtx: Wafer2DContext;
  private readonly overlayCtx: Wafer2DContext;
  private readonly gl: Gl2WaferContext;

  private style: WaferStyle;
  private cssWidth = 0;
  private cssHeight = 0;
  private deviceWidth = 0;
  private deviceHeight = 0;
  private dpr = 1;
  private disposed = false;

  private resources: WaferGlResources | null = null;
  private uploadedPayload: WaferMapPayload | null = null;
  private uploadedRevision = -1;
  private currentFilterMode: ColorScaleGlFilterMode = "linear";

  private readonly colorScaleResolver = new WaferColorScaleResolver();
  private readonly borderColorRgba = new Float32Array([0.06, 0.09, 0.16, 1]);
  private readonly scratchFloat4 = new Float32Array(4);

  constructor(options: WebGL2WaferRendererOptions) {
    assertDistinctWaferSurfaces(options.surfaces);
    this.surfaces = options.surfaces;
    this.underlayCtx = acquireWafer2DContext(options.surfaces.underlay, false);
    this.overlayCtx = acquireWafer2DContext(options.surfaces.overlay, true);
    this.gl = options.gl ?? acquireWaferWebGl2Context(options.surfaces.plot);
    this.style = mergeWaferStyle(DEFAULT_WAFER_STYLE, options.style);
    this.updateBorderColor(this.style.dieBorderStroke);

    this.resources = this.initGlResources();

    attachRecoveryHandle(this, {
      isContextLost: () => this.gl.isContextLost(),
      rehydrate: () => this.rehydrateResources(),
    });
  }

  private initGlResources(): WaferGlResources {
    const gl = this.gl;
    const program = compileWaferProgram(gl);
    const vao = gl.createVertexArray();
    if (vao === null) {
      gl.deleteProgram(program);
      throw new Error("WebGL2WaferRenderer: createVertexArray returned null.");
    }

    const buffers: WaferGlBuffers = {
      xMm: createBufferOrThrow(gl),
      yMm: createBufferOrThrow(gl),
      values: createBufferOrThrow(gl),
      bins: createBufferOrThrow(gl),
      status: createBufferOrThrow(gl),
    };

    gl.bindVertexArray(vao);

    gl.bindBuffer(GL_ARRAY_BUFFER, buffers.xMm);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 1, GL_FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 1);

    gl.bindBuffer(GL_ARRAY_BUFFER, buffers.yMm);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, GL_FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(1, 1);

    gl.bindBuffer(GL_ARRAY_BUFFER, buffers.values);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, GL_FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(2, 1);

    gl.bindBuffer(GL_ARRAY_BUFFER, buffers.bins);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribIPointer(3, 1, GL_UNSIGNED_SHORT, 0, 0);
    gl.vertexAttribDivisor(3, 1);

    gl.bindBuffer(GL_ARRAY_BUFFER, buffers.status);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribIPointer(4, 1, GL_UNSIGNED_BYTE, 0, 0);
    gl.vertexAttribDivisor(4, 1);

    gl.bindVertexArray(null);

    const uniforms: WaferGlUniformLocations = {
      viewport: gl.getUniformLocation(program, "u_viewport"),
      panMm: gl.getUniformLocation(program, "u_panMm"),
      dieSizeMm: gl.getUniformLocation(program, "u_dieSizeMm"),
      device: gl.getUniformLocation(program, "u_device"),
      borderColor: gl.getUniformLocation(program, "u_borderColor"),
      borderWidthPx: gl.getUniformLocation(program, "u_borderWidthPx"),
      showBorders: gl.getUniformLocation(program, "u_showBorders"),
      colorScale: getColorScaleUniformLocations(gl, program),
    };

    const lutTexture = createColorScaleLutTexture(
      gl,
      this.colorScaleResolver.lut,
      this.currentFilterMode,
    );

    return { program, vao, buffers, uniforms, lutTexture };
  }

  private rehydrateResources(): void {
    if (this.disposed || this.gl.isContextLost()) {
      return;
    }
    // Pre-loss handles are already invalidated by the lost context: never call delete* on them.
    this.resources = null;
    this.uploadedPayload = null;
    this.uploadedRevision = -1;
    this.resources = this.initGlResources();
  }

  private updateBorderColor(cssColor: string): void {
    if (!tryParseCssColorInto(cssColor, this.borderColorRgba, 0)) {
      this.borderColorRgba[0] = 0.06;
      this.borderColorRgba[1] = 0.09;
      this.borderColorRgba[2] = 0.16;
      this.borderColorRgba[3] = 1;
    }
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    if (this.disposed) {
      return;
    }
    this.cssWidth = Math.max(0, cssWidth);
    this.cssHeight = Math.max(0, cssHeight);
    this.dpr = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
    this.deviceWidth = Math.max(1, Math.round(this.cssWidth * this.dpr));
    this.deviceHeight = Math.max(1, Math.round(this.cssHeight * this.dpr));

    const { underlay, plot, overlay } = this.surfaces;
    if (underlay.width !== this.deviceWidth) underlay.width = this.deviceWidth;
    if (underlay.height !== this.deviceHeight) underlay.height = this.deviceHeight;
    if (plot.width !== this.deviceWidth) plot.width = this.deviceWidth;
    if (plot.height !== this.deviceHeight) plot.height = this.deviceHeight;
    if (overlay.width !== this.deviceWidth) overlay.width = this.deviceWidth;
    if (overlay.height !== this.deviceHeight) overlay.height = this.deviceHeight;
  }

  setStyle(style: Partial<WaferStyle>): void {
    if (this.disposed) {
      return;
    }
    this.style = mergeWaferStyle(this.style, style);
    this.updateBorderColor(this.style.dieBorderStroke);
  }

  clear(): void {
    if (this.disposed || this.gl.isContextLost()) {
      return;
    }
    this.underlayCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.underlayCtx.fillStyle = this.style.background;
    this.underlayCtx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    clearWaferGlFrame(this.gl, this.deviceWidth, this.deviceHeight);

    this.overlayCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.overlayCtx.clearRect(0, 0, this.cssWidth, this.cssHeight);
  }

  render(state: WaferRenderState): void {
    if (this.disposed || this.gl.isContextLost() || this.resources === null) {
      return;
    }
    const { payload, transform } = state;
    const style =
      state.style !== undefined ? mergeWaferStyle(this.style, state.style) : this.style;
    if (state.style?.dieBorderStroke !== undefined) {
      this.updateBorderColor(style.dieBorderStroke);
    }

    const devW = this.deviceWidth > 0 ? this.deviceWidth : Math.max(1, Math.round(transform.cssWidth * transform.dpr));
    const devH = this.deviceHeight > 0 ? this.deviceHeight : Math.max(1, Math.round(transform.cssHeight * transform.dpr));

    // 1. Underlay 2D: background + wafer substrate + SEMI fiducial
    drawWaferSubstrate(this.underlayCtx, payload.geometry, transform, style);

    // 2. Resolve color scale & update 256x1 LUT via texSubImage2D ONLY on change
    const resolved = this.colorScaleResolver.resolve(state.colorScale, payload);
    if (resolved.lutChanged || resolved.filterMode !== this.currentFilterMode) {
      this.currentFilterMode = resolved.filterMode;
      this.resources.lutTexture.upload(this.colorScaleResolver.lut, resolved.filterMode);
    }

    // 3. Revision-keyed zero-copy VBO upload (0 bufferData calls on pan/zoom/hover/selection/palette)
    if (payload !== this.uploadedPayload || payload.revision !== this.uploadedRevision) {
      uploadWaferPayloadBuffers(this.gl, this.resources.buffers, payload);
      this.uploadedPayload = payload;
      this.uploadedRevision = payload.revision;
    }

    // 4. Single-draw-call instanced die plane
    drawWaferInstancedFrame(
      this.gl,
      this.resources.program,
      this.resources.vao,
      this.resources.uniforms,
      this.resources.lutTexture,
      payload,
      transform,
      resolved.domain,
      resolved.sentinels,
      this.borderColorRgba,
      style.dieBorderWidthPx,
      style.showBorders,
      devW,
      devH,
      this.scratchFloat4,
    );

    // 5. Overlay 2D: edge-exclusion ring, zoomed die labels, highlights, color-bar legend
    drawWaferOverlay(
      this.overlayCtx,
      state,
      style,
      this.colorScaleResolver.lut,
      resolved.domain,
      true,
    );
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    const res = this.resources;
    this.resources = null;
    this.uploadedPayload = null;
    this.uploadedRevision = -1;
    if (res !== null && !this.gl.isContextLost()) {
      res.lutTexture.dispose();
      this.gl.deleteBuffer(res.buffers.xMm);
      this.gl.deleteBuffer(res.buffers.yMm);
      this.gl.deleteBuffer(res.buffers.values);
      this.gl.deleteBuffer(res.buffers.bins);
      this.gl.deleteBuffer(res.buffers.status);
      this.gl.deleteVertexArray(res.vao);
      this.gl.deleteProgram(res.program);
    }
  }
}
