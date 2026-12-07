/**
 * Allocation-free per-frame WebGL2 instanced die draw hot path.
 *
 * Covered by the strict ESLint renderer hot-path rule block in `eslint.config.js`:
 * zero heap allocations, zero loops over dies, zero CPU buffer copies.
 */

import type { ColorScalePreparedDomain, WaferMapPayload, WaferViewportTransform } from "@nmdevs/trace-kit-core";
import {
  bindColorScaleUniforms,
  type ColorScaleGlSentinels,
  type ColorScaleGlUniformLocations,
  type ColorScaleLutTextureHandle,
  type Gl2LutContext,
} from "../color-scale-gl/index.js";

export const GL_COLOR_BUFFER_BIT = 0x4000;
export const GL_BLEND = 0x0be2;
export const GL_ONE = 1;
export const GL_ONE_MINUS_SRC_ALPHA = 0x0303;
export const GL_TRIANGLE_STRIP = 5;
export const GL_ARRAY_BUFFER = 0x8892;
export const GL_DYNAMIC_DRAW = 0x88e8;
export const GL_FLOAT = 0x1406;
export const GL_UNSIGNED_BYTE = 0x1401;
export const GL_UNSIGNED_SHORT = 0x1403;
export const GL_VERTEX_SHADER = 0x8b31;
export const GL_FRAGMENT_SHADER = 0x8b30;
export const GL_COMPILE_STATUS = 0x8b81;
export const GL_LINK_STATUS = 0x8b82;

export interface Gl2WaferContext extends Gl2LutContext {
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

  createBuffer(): WebGLBuffer | null;
  deleteBuffer(buffer: WebGLBuffer | null): void;
  bindBuffer(target: number, buffer: WebGLBuffer | null): void;
  bufferData(
    target: number,
    srcData: ArrayBufferView,
    usage: number,
    srcOffset: number,
    length: number,
  ): void;

  createVertexArray(): WebGLVertexArrayObject | null;
  deleteVertexArray(vertexArray: WebGLVertexArrayObject | null): void;
  bindVertexArray(vertexArray: WebGLVertexArrayObject | null): void;
  enableVertexAttribArray(index: number): void;
  vertexAttribPointer(
    index: number,
    size: number,
    type: number,
    normalized: boolean,
    stride: number,
    offset: number,
  ): void;
  vertexAttribIPointer(
    index: number,
    size: number,
    type: number,
    stride: number,
    offset: number,
  ): void;
  vertexAttribDivisor(index: number, divisor: number): void;

  viewport(x: number, y: number, width: number, height: number): void;
  enable(capability: number): void;
  clearColor(red: number, green: number, blue: number, alpha: number): void;
  clear(mask: number): void;
  blendFuncSeparate(srcRgb: number, dstRgb: number, srcAlpha: number, dstAlpha: number): void;

  uniform2f(location: WebGLUniformLocation | null, x: number, y: number): void;
  uniform4f(
    location: WebGLUniformLocation | null,
    x: number,
    y: number,
    z: number,
    w: number,
  ): void;

  drawArraysInstanced(mode: number, first: number, count: number, instanceCount: number): void;
  isContextLost(): boolean;
}

export interface WaferGlBuffers {
  readonly xMm: WebGLBuffer;
  readonly yMm: WebGLBuffer;
  readonly values: WebGLBuffer;
  readonly bins: WebGLBuffer;
  readonly status: WebGLBuffer;
}

export interface WaferGlUniformLocations {
  readonly viewport: WebGLUniformLocation | null;
  readonly panMm: WebGLUniformLocation | null;
  readonly dieSizeMm: WebGLUniformLocation | null;
  readonly device: WebGLUniformLocation | null;
  readonly borderColor: WebGLUniformLocation | null;
  readonly borderWidthPx: WebGLUniformLocation | null;
  readonly showBorders: WebGLUniformLocation | null;
  readonly colorScale: ColorScaleGlUniformLocations;
}

export function clearWaferGlFrame(
  gl: Gl2WaferContext,
  deviceWidth: number,
  deviceHeight: number,
): void {
  if (gl.isContextLost()) {
    return;
  }
  gl.viewport(0, 0, deviceWidth, deviceHeight);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(GL_COLOR_BUFFER_BIT);
}

export function uploadWaferPayloadBuffers(
  gl: Gl2WaferContext,
  buffers: WaferGlBuffers,
  payload: WaferMapPayload,
): void {
  const count = payload.dieCount;
  if (count <= 0) {
    return;
  }
  const xBuf = payload.xMm;
  const yBuf = payload.yMm;
  const valBuf = payload.values;
  const binBuf = payload.bins;
  const statusBuf = payload.status;

  gl.bindBuffer(GL_ARRAY_BUFFER, buffers.xMm);
  gl.bufferData(GL_ARRAY_BUFFER, xBuf, GL_DYNAMIC_DRAW, 0, count);

  gl.bindBuffer(GL_ARRAY_BUFFER, buffers.yMm);
  gl.bufferData(GL_ARRAY_BUFFER, yBuf, GL_DYNAMIC_DRAW, 0, count);

  gl.bindBuffer(GL_ARRAY_BUFFER, buffers.values);
  gl.bufferData(GL_ARRAY_BUFFER, valBuf, GL_DYNAMIC_DRAW, 0, count);

  gl.bindBuffer(GL_ARRAY_BUFFER, buffers.bins);
  gl.bufferData(GL_ARRAY_BUFFER, binBuf, GL_DYNAMIC_DRAW, 0, count);

  gl.bindBuffer(GL_ARRAY_BUFFER, buffers.status);
  gl.bufferData(GL_ARRAY_BUFFER, statusBuf, GL_DYNAMIC_DRAW, 0, count);
}

export function drawWaferInstancedFrame(
  gl: Gl2WaferContext,
  program: WebGLProgram,
  vao: WebGLVertexArrayObject,
  uniforms: WaferGlUniformLocations,
  lutTexture: ColorScaleLutTextureHandle,
  payload: WaferMapPayload,
  transform: WaferViewportTransform,
  domain: ColorScalePreparedDomain,
  sentinels: ColorScaleGlSentinels,
  borderColorRgba: Float32Array,
  borderWidthPx: number,
  showBorders: boolean,
  deviceWidth: number,
  deviceHeight: number,
  scratchFloat4: Float32Array,
): void {
  if (gl.isContextLost()) {
    return;
  }

  gl.viewport(0, 0, deviceWidth, deviceHeight);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(GL_COLOR_BUFFER_BIT);

  const count = payload.dieCount;
  if (count <= 0 || deviceWidth <= 0 || deviceHeight <= 0) {
    return;
  }

  gl.enable(GL_BLEND);
  gl.blendFuncSeparate(GL_ONE, GL_ONE_MINUS_SRC_ALPHA, GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
  gl.useProgram(program);

  const dpr = transform.dpr;
  const centerDevX = transform.centerCssX * dpr;
  const centerDevY = transform.centerCssY * dpr;
  const devPxPerMm = transform.pxPerMm * dpr;

  gl.uniform4f(uniforms.viewport, centerDevX, centerDevY, devPxPerMm, dpr);
  gl.uniform2f(uniforms.panMm, transform.panXMm, transform.panYMm);
  gl.uniform2f(uniforms.dieSizeMm, payload.geometry.dieWidthMm, payload.geometry.dieHeightMm);
  gl.uniform2f(uniforms.device, deviceWidth, deviceHeight);

  gl.uniform4fv(uniforms.borderColor, borderColorRgba, 0, 4);
  gl.uniform1f(uniforms.borderWidthPx, borderWidthPx * dpr);
  gl.uniform1i(uniforms.showBorders, showBorders ? 1 : 0);

  lutTexture.bind(0);
  bindColorScaleUniforms(gl, uniforms.colorScale, domain, 0, sentinels, scratchFloat4);

  gl.bindVertexArray(vao);
  gl.drawArraysInstanced(GL_TRIANGLE_STRIP, 0, 4, count);
  gl.bindVertexArray(null);
}
