/**
 * 3-canvas `WebGL2HeatmapRenderer` (`underlay`, `plot`, `overlay`) with primary `R32F` /
 * fallback 4-state `RG8` data texture upload, verbatim `color-scale-gl/` LUT reuse,
 * 4-tap NaN-safe bilinear interpolation, optional 1D `R32F` monotonic-axis textures,
 * and in-place `rehydrate.ts` `WEBGL_lose_context` recovery.
 */

import {
  COLOR_SCALE_NORM_LOG,
  type ColorScalePreparedDomain,
} from "@nmdevs/trace-kit-core";
import {
  createColorScaleLutTexture,
  getColorScaleUniformLocations,
  type ColorScaleLutTextureHandle,
} from "../color-scale-gl/index.js";
import type { Canvas2DSurface } from "../surface.js";
import { attachRecoveryHandle } from "../webgl2/rehydrate.js";
import {
  HeatmapColorScaleResolver,
  acquireHeatmap2DContext,
  drawHeatmapOverlay,
  drawHeatmapUnderlay,
  mergeHeatmapStyle,
  type Heatmap2DContext,
} from "./canvas2d-heatmap-renderer.js";
import {
  DEFAULT_HEATMAP_STYLE,
  type HeatmapActiveEngineKind,
  type HeatmapActiveTexturePrecision,
  type HeatmapRenderState,
  type HeatmapRenderer,
  type HeatmapStyle,
  type HeatmapTexturePrecision,
  type WebGL2HeatmapRendererOptions,
  type WebGL2HeatmapSurfaces,
} from "./types.js";
import {
  GL_COMPILE_STATUS,
  GL_FRAGMENT_SHADER,
  GL_LINK_STATUS,
  GL_VERTEX_SHADER,
  clearHeatmapGlFrame,
  drawHeatmapGlFrame,
  type Gl2HeatmapContext,
  type HeatmapGlDrawParams,
  type HeatmapGlUniformLocations,
} from "./webgl2-heatmap-frame.js";
import { HEATMAP_FRAGMENT_SHADER, HEATMAP_VERTEX_SHADER } from "./webgl2-heatmap-shaders.js";
import { WebGL2HeatmapTextureManager } from "./webgl2-heatmap-texture.js";

const HEATMAP_GL_CONTEXT_ATTRIBUTES: WebGLContextAttributes = /*#__PURE__*/ Object.freeze({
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

function acquireHeatmapWebGl2Context(surface: Canvas2DSurface): Gl2HeatmapContext {
  const ctx = isOffscreenSurface(surface)
    ? surface.getContext("webgl2", HEATMAP_GL_CONTEXT_ATTRIBUTES)
    : surface.getContext("webgl2", HEATMAP_GL_CONTEXT_ATTRIBUTES);
  if (ctx === null) {
    throw new TypeError(
      "WebGL2HeatmapRenderer: getContext('webgl2') returned null for the plot surface.",
    );
  }
  return ctx;
}

function assertDistinctHeatmapSurfaces(surfaces: WebGL2HeatmapSurfaces): void {
  const { underlay, plot, overlay } = surfaces;
  if (underlay === plot || underlay === overlay || plot === overlay) {
    throw new TypeError(
      "WebGL2HeatmapRenderer: underlay, plot, and overlay must be three distinct surfaces.",
    );
  }
}

function compileHeatmapShader(
  gl: Gl2HeatmapContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (shader === null) {
    throw new Error("WebGL2HeatmapRenderer: createShader returned null.");
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, GL_COMPILE_STATUS) !== true) {
    const log = gl.getShaderInfoLog(shader) ?? "";
    gl.deleteShader(shader);
    throw new Error(`WebGL2HeatmapRenderer: shader compilation failed: ${log}`);
  }
  return shader;
}

function compileHeatmapProgram(gl: Gl2HeatmapContext): WebGLProgram {
  const vs = compileHeatmapShader(gl, GL_VERTEX_SHADER, HEATMAP_VERTEX_SHADER);
  let fs: WebGLShader;
  try {
    fs = compileHeatmapShader(gl, GL_FRAGMENT_SHADER, HEATMAP_FRAGMENT_SHADER);
  } catch (err) {
    gl.deleteShader(vs);
    throw err;
  }
  const program = gl.createProgram();
  if (program === null) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error("WebGL2HeatmapRenderer: createProgram returned null.");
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
    throw new Error(`WebGL2HeatmapRenderer: program link failed: ${log}`);
  }
  gl.detachShader(program, vs);
  gl.detachShader(program, fs);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return program;
}

interface HeatmapGlResources {
  readonly program: WebGLProgram;
  readonly vao: WebGLVertexArrayObject;
  readonly uniforms: HeatmapGlUniformLocations;
  readonly lutTexture: ColorScaleLutTextureHandle;
}

function shiftPreparedDomain(
  domain: ColorScalePreparedDomain,
  uploadOrigin: number,
): ColorScalePreparedDomain {
  if (uploadOrigin === 0 || domain.normMode === COLOR_SCALE_NORM_LOG) {
    return domain;
  }
  return {
    normMode: domain.normMode,
    overflowMode: domain.overflowMode,
    domainMin: domain.domainMin - uploadOrigin,
    domainMax: domain.domainMax - uploadOrigin,
    invSpan: domain.invSpan,
    logDomainMin: domain.logDomainMin,
    invLogSpan: domain.invLogSpan,
    center: domain.center - uploadOrigin,
    halfSpan: domain.halfSpan,
    invHalfSpan: domain.invHalfSpan,
  };
}

export class WebGL2HeatmapRenderer implements HeatmapRenderer {
  readonly kind: HeatmapActiveEngineKind = "webgl2";
  private readonly surfaces: WebGL2HeatmapSurfaces;
  private readonly underlayCtx: Heatmap2DContext;
  private readonly overlayCtx: Heatmap2DContext;
  private readonly gl: Gl2HeatmapContext;
  private readonly textureManager: WebGL2HeatmapTextureManager;

  private style: HeatmapStyle;
  private requestedPrecision: HeatmapTexturePrecision;
  private cssWidth = 0;
  private cssHeight = 0;
  private deviceWidth = 0;
  private deviceHeight = 0;
  private dpr = 1;
  private disposed = false;

  private resources: HeatmapGlResources | null = null;
  private readonly colorScaleResolver = new HeatmapColorScaleResolver();
  private readonly scratchFloat4 = new Float32Array(4);
  private readonly tickScratch = new Float64Array(32);

  constructor(options: WebGL2HeatmapRendererOptions) {
    assertDistinctHeatmapSurfaces(options.surfaces);
    this.surfaces = options.surfaces;
    this.underlayCtx = acquireHeatmap2DContext(options.surfaces.underlay, false);
    this.overlayCtx = acquireHeatmap2DContext(options.surfaces.overlay, true);
    this.gl = options.gl ?? acquireHeatmapWebGl2Context(options.surfaces.plot);
    this.style = mergeHeatmapStyle(DEFAULT_HEATMAP_STYLE, options.style);
    this.requestedPrecision = options.texturePrecision ?? "auto";
    this.textureManager = new WebGL2HeatmapTextureManager(this.gl, this.requestedPrecision);

    this.resources = this.initGlResources();

    attachRecoveryHandle(this, {
      isContextLost: () => this.gl.isContextLost(),
      rehydrate: () => this.rehydrateResources(),
    });
  }

  get activeTexturePrecision(): HeatmapActiveTexturePrecision {
    return this.textureManager.precision;
  }

  setTexturePrecision(precision: HeatmapTexturePrecision): void {
    this.requestedPrecision = precision;
  }

  private initGlResources(): HeatmapGlResources {
    const gl = this.gl;
    const program = compileHeatmapProgram(gl);
    const vao = gl.createVertexArray();
    if (vao === null) {
      gl.deleteProgram(program);
      throw new Error("WebGL2HeatmapRenderer: createVertexArray returned null.");
    }

    const uniforms: HeatmapGlUniformLocations = {
      hmDataTex: gl.getUniformLocation(program, "u_hmDataTex"),
      hmXAxisTex: gl.getUniformLocation(program, "u_hmXAxisTex"),
      hmYAxisTex: gl.getUniformLocation(program, "u_hmYAxisTex"),
      hmTextureMode: gl.getUniformLocation(program, "u_hmTextureMode"),
      hmInterpMode: gl.getUniformLocation(program, "u_hmInterpMode"),
      hmXAxisKind: gl.getUniformLocation(program, "u_hmXAxisKind"),
      hmYAxisKind: gl.getUniformLocation(program, "u_hmYAxisKind"),
      hmYScaleKind: gl.getUniformLocation(program, "u_hmYScaleKind"),
      hmTexDims: gl.getUniformLocation(program, "u_hmTexDims"),
      hmPlotXRel: gl.getUniformLocation(program, "u_hmPlotXRel"),
      hmPlotYRel: gl.getUniformLocation(program, "u_hmPlotYRel"),
      hmPlotYLog: gl.getUniformLocation(program, "u_hmPlotYLog"),
      hmYOrigin: gl.getUniformLocation(program, "u_hmYOrigin"),
      hmXStart: gl.getUniformLocation(program, "u_hmXStart"),
      hmXStep: gl.getUniformLocation(program, "u_hmXStep"),
      hmYStart: gl.getUniformLocation(program, "u_hmYStart"),
      hmYStep: gl.getUniformLocation(program, "u_hmYStep"),
      hmValueOriginOffset: gl.getUniformLocation(program, "u_hmValueOriginOffset"),
      colorScale: getColorScaleUniformLocations(gl, program),
    };

    const lutTexture = createColorScaleLutTexture(gl, this.colorScaleResolver.lut, "linear");
    return { program, vao, uniforms, lutTexture };
  }

  private rehydrateResources(): void {
    if (this.disposed || this.gl.isContextLost()) {
      return;
    }
    this.resources = null;
    this.textureManager.rehydrate();
    this.resources = this.initGlResources();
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

  setStyle(style: Partial<HeatmapStyle>): void {
    if (this.disposed) {
      return;
    }
    this.style = mergeHeatmapStyle(this.style, style);
  }

  clear(): void {
    if (this.disposed || this.gl.isContextLost()) {
      return;
    }
    this.underlayCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.underlayCtx.fillStyle = this.style.background;
    this.underlayCtx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    clearHeatmapGlFrame(this.gl, this.deviceWidth, this.deviceHeight);

    this.overlayCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.overlayCtx.clearRect(0, 0, this.cssWidth, this.cssHeight);
  }

  render(state: HeatmapRenderState): void {
    if (this.disposed || this.gl.isContextLost() || this.resources === null) {
      return;
    }
    const { payload, transform } = state;
    const style =
      state.style !== undefined ? mergeHeatmapStyle(this.style, state.style) : this.style;

    const devW = this.deviceWidth > 0 ? this.deviceWidth : transform.deviceWidth;
    const devH = this.deviceHeight > 0 ? this.deviceHeight : transform.deviceHeight;

    // 1. Resolve color scale & update 256x1 LUT texture ONLY on change
    const resolved = this.colorScaleResolver.resolve(state.colorScale, payload);
    if (resolved.lutChanged) {
      this.resources.lutTexture.upload(this.colorScaleResolver.lut, "linear");
    }

    // 2. Underlay 2D: background, plot frame, axes, ticks, colorbar
    drawHeatmapUnderlay(
      this.underlayCtx,
      state,
      style,
      this.colorScaleResolver.lut,
      resolved.domain,
      this.tickScratch,
    );

    // 3. Sync 2D data texture (R32F zero-copy/staging or 4-state RG8, partial-row streaming, MAX_TEXTURE_SIZE guard)
    const texState = this.textureManager.sync(payload, resolved.domain, this.requestedPrecision);

    const shaderDomain =
      texState.activePrecision === "r32f"
        ? shiftPreparedDomain(resolved.domain, texState.uploadOrigin)
        : resolved.domain;

    const drawParams: HeatmapGlDrawParams = {
      dataTexture: texState.dataTexture,
      xAxisTexture: texState.xAxisTexture,
      yAxisTexture: texState.yAxisTexture,
      textureMode: texState.activePrecision === "r32f" ? 0 : 1,
      interpMode: state.interpolation === "bilinear" ? 1 : 0,
      xAxisKind: texState.xAxisKind,
      yAxisKind: texState.yAxisKind,
      texCols: texState.texCols,
      texRows: texState.texRows,
      xOrigin: payload.xOrigin,
      yOrigin: payload.yOrigin,
      xStart: texState.xStart,
      xStep: texState.xStep,
      yStart: texState.yStart,
      yStep: texState.yStep,
      valueOriginOffset: texState.shaderValueOriginOffset,
    };

    // 4. Plot WebGL2 single 4-vertex TRIANGLE_STRIP draw
    drawHeatmapGlFrame(
      this.gl,
      this.resources.program,
      this.resources.vao,
      this.resources.uniforms,
      this.resources.lutTexture,
      drawParams,
      transform,
      shaderDomain,
      resolved.sentinels,
      devW,
      devH,
      this.scratchFloat4,
    );

    // 5. Overlay 2D: hover crosshair, slice guides, focus, sync cursor, box-zoom
    drawHeatmapOverlay(this.overlayCtx, state, style, true);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    const res = this.resources;
    this.resources = null;
    this.textureManager.dispose();
    if (res !== null && !this.gl.isContextLost()) {
      res.lutTexture.dispose();
      this.gl.deleteVertexArray(res.vao);
      this.gl.deleteProgram(res.program);
    }
  }
}
