/**
 * Allocation-free per-frame WebGL2 draw & uniform binding for `WebGL2HeatmapRenderer`.
 *
 * Covered by the strict renderer per-frame ESLint hot-path block: zero heap allocations,
 * zero loops with allocating expressions, and verbatim reuse of `bindColorScaleUniforms`.
 */

import {
  Y_SCALE_KIND_LOG,
  type ColorScalePreparedDomain,
  type ViewportTransform,
} from "@nmdevs/trace-kit-core";
import {
  GL_TEXTURE0,
  GL_TEXTURE_2D,
  bindColorScaleUniforms,
  type ColorScaleGlSentinels,
  type ColorScaleGlUniformLocations,
  type ColorScaleLutTextureHandle,
  type Gl2LutContext,
} from "../color-scale-gl/index.js";

export const GL_VERTEX_SHADER = 0x8b31;
export const GL_FRAGMENT_SHADER = 0x8b30;
export const GL_COMPILE_STATUS = 0x8b81;
export const GL_LINK_STATUS = 0x8b82;
export const GL_COLOR_BUFFER_BIT = 0x4000;
export const GL_SCISSOR_TEST = 0x0c11;
export const GL_BLEND = 0x0be2;
export const GL_SRC_ALPHA = 0x0302;
export const GL_ONE_MINUS_SRC_ALPHA = 0x0303;
export const GL_TRIANGLE_STRIP = 0x0005;
export const GL_MAX_TEXTURE_SIZE = 0x0d33;
export const GL_NO_ERROR = 0;

export const GL_R32F = 0x822e;
export const GL_RED = 0x1903;
export const GL_FLOAT = 0x1406;
export const GL_RG8 = 0x822b;
export const GL_RG = 0x8227;

export interface Gl2HeatmapContext extends Gl2LutContext {
  createShader(type: number): WebGLShader | null;
  shaderSource(shader: WebGLShader, source: string): void;
  compileShader(shader: WebGLShader): void;
  getShaderParameter(shader: WebGLShader, pname: number): unknown;
  getShaderInfoLog(shader: WebGLShader): string | null;
  deleteShader(shader: WebGLShader | null): void;
  createProgram(): WebGLProgram | null;
  attachShader(program: WebGLProgram, shader: WebGLShader): void;
  detachShader(program: WebGLProgram, shader: WebGLShader): void;
  linkProgram(program: WebGLProgram): void;
  getProgramParameter(program: WebGLProgram, pname: number): unknown;
  getProgramInfoLog(program: WebGLProgram): string | null;
  deleteProgram(program: WebGLProgram | null): void;
  useProgram(program: WebGLProgram | null): void;
  createVertexArray(): WebGLVertexArrayObject | null;
  bindVertexArray(array: WebGLVertexArrayObject | null): void;
  deleteVertexArray(array: WebGLVertexArrayObject | null): void;
  getParameter(pname: number): unknown;
  getError(): number;
  viewport(x: number, y: number, width: number, height: number): void;
  scissor(x: number, y: number, width: number, height: number): void;
  enable(cap: number): void;
  disable(cap: number): void;
  blendFunc(sfactor: number, dfactor: number): void;
  clearColor(r: number, g: number, b: number, a: number): void;
  clear(mask: number): void;
  uniform2f(location: WebGLUniformLocation | null, x: number, y: number): void;
  uniform2i(location: WebGLUniformLocation | null, x: number, y: number): void;
  drawArrays(mode: number, first: number, count: number): void;
  isContextLost(): boolean;
}

export interface HeatmapGlUniformLocations {
  readonly hmDataTex: WebGLUniformLocation | null;
  readonly hmXAxisTex: WebGLUniformLocation | null;
  readonly hmYAxisTex: WebGLUniformLocation | null;
  readonly hmTextureMode: WebGLUniformLocation | null;
  readonly hmInterpMode: WebGLUniformLocation | null;
  readonly hmXAxisKind: WebGLUniformLocation | null;
  readonly hmYAxisKind: WebGLUniformLocation | null;
  readonly hmYScaleKind: WebGLUniformLocation | null;
  readonly hmTexDims: WebGLUniformLocation | null;
  readonly hmPlotXRel: WebGLUniformLocation | null;
  readonly hmPlotYRel: WebGLUniformLocation | null;
  readonly hmPlotYLog: WebGLUniformLocation | null;
  readonly hmYOrigin: WebGLUniformLocation | null;
  readonly hmXStart: WebGLUniformLocation | null;
  readonly hmXStep: WebGLUniformLocation | null;
  readonly hmYStart: WebGLUniformLocation | null;
  readonly hmYStep: WebGLUniformLocation | null;
  readonly hmValueOriginOffset: WebGLUniformLocation | null;
  readonly colorScale: ColorScaleGlUniformLocations;
}

export interface HeatmapGlDrawParams {
  readonly dataTexture: WebGLTexture;
  readonly xAxisTexture: WebGLTexture | null;
  readonly yAxisTexture: WebGLTexture | null;
  readonly textureMode: 0 | 1;
  readonly interpMode: 0 | 1;
  readonly xAxisKind: 0 | 1;
  readonly yAxisKind: 0 | 1;
  readonly texCols: number;
  readonly texRows: number;
  readonly xOrigin: number;
  readonly yOrigin: number;
  readonly xStart: number;
  readonly xStep: number;
  readonly yStart: number;
  readonly yStep: number;
  readonly valueOriginOffset: number;
}

export function clearHeatmapGlFrame(
  gl: Gl2HeatmapContext,
  deviceWidth: number,
  deviceHeight: number,
): void {
  if (deviceWidth <= 0 || deviceHeight <= 0) {
    return;
  }
  gl.disable(GL_SCISSOR_TEST);
  gl.viewport(0, 0, deviceWidth, deviceHeight);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(GL_COLOR_BUFFER_BIT);
}

export function drawHeatmapGlFrame(
  gl: Gl2HeatmapContext,
  program: WebGLProgram,
  vao: WebGLVertexArrayObject,
  uniforms: HeatmapGlUniformLocations,
  lutTexture: ColorScaleLutTextureHandle,
  params: HeatmapGlDrawParams,
  transform: ViewportTransform,
  domain: ColorScalePreparedDomain,
  sentinels: ColorScaleGlSentinels,
  deviceWidth: number,
  deviceHeight: number,
  scratchFloat4: Float32Array,
): void {
  if (deviceWidth <= 0 || deviceHeight <= 0 || params.texCols <= 0 || params.texRows <= 0) {
    clearHeatmapGlFrame(gl, deviceWidth, deviceHeight);
    return;
  }

  gl.disable(GL_SCISSOR_TEST);
  gl.viewport(0, 0, deviceWidth, deviceHeight);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(GL_COLOR_BUFFER_BIT);

  const plotX = Math.max(0, Math.round(transform.plotLeft));
  const plotW = Math.max(0, Math.min(deviceWidth - plotX, Math.round(transform.plotWidth)));
  const plotTopPx = Math.round(transform.plotTop);
  const plotH = Math.max(0, Math.min(deviceHeight, Math.round(transform.plotHeight)));
  const plotBottomY = Math.max(0, deviceHeight - (plotTopPx + plotH));

  if (plotW <= 0 || plotH <= 0) {
    return;
  }

  gl.enable(GL_SCISSOR_TEST);
  gl.scissor(plotX, plotBottomY, plotW, plotH);
  gl.viewport(plotX, plotBottomY, plotW, plotH);

  gl.enable(GL_BLEND);
  gl.blendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);

  gl.useProgram(program);
  gl.bindVertexArray(vao);

  // Unit 0: 256x1 RGBA8 LUT texture
  lutTexture.bind(0);
  bindColorScaleUniforms(gl, uniforms.colorScale, domain, 0, sentinels, scratchFloat4);

  // Unit 1: 2D matrix data texture (R32F or RG8)
  gl.activeTexture(GL_TEXTURE0 + 1);
  gl.bindTexture(GL_TEXTURE_2D, params.dataTexture);
  gl.uniform1i(uniforms.hmDataTex, 1);

  // Unit 2: optional 1D monotonic X axis texture
  gl.activeTexture(GL_TEXTURE0 + 2);
  gl.bindTexture(GL_TEXTURE_2D, params.xAxisTexture);
  gl.uniform1i(uniforms.hmXAxisTex, 2);

  // Unit 3: optional 1D monotonic Y axis texture
  gl.activeTexture(GL_TEXTURE0 + 3);
  gl.bindTexture(GL_TEXTURE_2D, params.yAxisTexture);
  gl.uniform1i(uniforms.hmYAxisTex, 3);

  gl.uniform1i(uniforms.hmTextureMode, params.textureMode);
  gl.uniform1i(uniforms.hmInterpMode, params.interpMode);
  gl.uniform1i(uniforms.hmXAxisKind, params.xAxisKind);
  gl.uniform1i(uniforms.hmYAxisKind, params.yAxisKind);
  gl.uniform1i(uniforms.hmYScaleKind, transform.yScaleKind === Y_SCALE_KIND_LOG ? 1 : 0);

  gl.uniform2i(uniforms.hmTexDims, params.texCols, params.texRows);
  gl.uniform2f(
    uniforms.hmPlotXRel,
    transform.xDomainMin - params.xOrigin,
    transform.xDomainMax - params.xOrigin,
  );
  gl.uniform2f(
    uniforms.hmPlotYRel,
    transform.yDomainMin - params.yOrigin,
    transform.yDomainMax - params.yOrigin,
  );
  if (
    transform.yScaleKind === Y_SCALE_KIND_LOG &&
    transform.yDomainMin > 0 &&
    transform.yDomainMax > 0
  ) {
    gl.uniform2f(
      uniforms.hmPlotYLog,
      transform.yLogDomainMin,
      Math.log10(transform.yDomainMax),
    );
  } else {
    gl.uniform2f(uniforms.hmPlotYLog, 0, 0);
  }
  gl.uniform1f(uniforms.hmYOrigin, params.yOrigin);
  gl.uniform1f(uniforms.hmXStart, params.xStart);
  gl.uniform1f(uniforms.hmXStep, params.xStep);
  gl.uniform1f(uniforms.hmYStart, params.yStart);
  gl.uniform1f(uniforms.hmYStep, params.yStep);
  gl.uniform1f(uniforms.hmValueOriginOffset, params.valueOriginOffset);

  gl.drawArrays(GL_TRIANGLE_STRIP, 0, 4);

  gl.bindVertexArray(null);
  gl.disable(GL_SCISSOR_TEST);
}
