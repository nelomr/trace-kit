/**
 * Narrow structural slice of `WebGL2RenderingContext` and fixed WebGL numeric constants
 * required by the shared 256x1 RGBA8 color-scale LUT texture and uniform pipeline.
 *
 * Shared internal seam consumed by Step 14 (`WebGL2WaferRenderer`) and
 * Step 14.5 (`spectral-heatmap-engine`) without any DOM or renderer-specific dependency.
 */

export const GL_TEXTURE_2D = 0x0de1;
export const GL_TEXTURE0 = 0x84c0;
export const GL_RGBA = 0x1908;
export const GL_RGBA8 = 0x8058;
export const GL_UNSIGNED_BYTE = 0x1401;
export const GL_LINEAR = 0x2601;
export const GL_NEAREST = 0x2600;
export const GL_CLAMP_TO_EDGE = 0x812f;
export const GL_TEXTURE_MIN_FILTER = 0x2801;
export const GL_TEXTURE_MAG_FILTER = 0x2800;
export const GL_TEXTURE_WRAP_S = 0x2802;
export const GL_TEXTURE_WRAP_T = 0x2803;
export const GL_UNPACK_ALIGNMENT = 0x0cf5;

export interface Gl2LutContext {
  createTexture(): WebGLTexture | null;
  deleteTexture(texture: WebGLTexture | null): void;
  activeTexture(texture: number): void;
  bindTexture(target: number, texture: WebGLTexture | null): void;
  texParameteri(target: number, pname: number, param: number): void;
  pixelStorei(pname: number, param: number): void;
  texImage2D(
    target: number,
    level: number,
    internalformat: number,
    width: number,
    height: number,
    border: number,
    format: number,
    type: number,
    pixels: ArrayBufferView | null,
  ): void;
  texSubImage2D(
    target: number,
    level: number,
    xoffset: number,
    yoffset: number,
    width: number,
    height: number,
    format: number,
    type: number,
    pixels: ArrayBufferView,
  ): void;
  getUniformLocation(program: WebGLProgram, name: string): WebGLUniformLocation | null;
  uniform1i(location: WebGLUniformLocation | null, x: number): void;
  uniform1f(location: WebGLUniformLocation | null, x: number): void;
  uniform4fv(
    location: WebGLUniformLocation | null,
    data: Float32Array,
    srcOffset?: number,
    srcLength?: number,
  ): void;
}
