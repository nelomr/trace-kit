/**
 * Non-mipmapped 256x1 RGBA8 WebGL2 LUT texture allocation and in-place `texSubImage2D` updates.
 *
 * Explicitly configures `UNPACK_ALIGNMENT = 1`, `CLAMP_TO_EDGE` on both axes, and non-mipmap
 * `LINEAR`/`NEAREST` min/mag filters so WebGL2 never marks the 256x1 texture incomplete and
 * never samples opaque black `(0, 0, 0, 1)`.
 */

import { COLOR_SCALE_LUT_BYTES, COLOR_SCALE_LUT_ENTRIES } from "@nmdevs/trace-kit-core";
import {
  GL_CLAMP_TO_EDGE,
  GL_LINEAR,
  GL_NEAREST,
  GL_RGBA,
  GL_RGBA8,
  GL_TEXTURE0,
  GL_TEXTURE_2D,
  GL_TEXTURE_MAG_FILTER,
  GL_TEXTURE_MIN_FILTER,
  GL_TEXTURE_WRAP_S,
  GL_TEXTURE_WRAP_T,
  GL_UNPACK_ALIGNMENT,
  GL_UNSIGNED_BYTE,
  type Gl2LutContext,
} from "./gl-lut-context.js";

export type ColorScaleGlFilterMode = "linear" | "nearest";

export interface ColorScaleLutTextureHandle {
  readonly texture: WebGLTexture;
  readonly filterMode: ColorScaleGlFilterMode;
  upload(lut: Uint8Array, filterMode?: ColorScaleGlFilterMode): void;
  bind(textureUnit: number): void;
  dispose(): void;
}

function assertValidLutBuffer(lut: Uint8Array): void {
  if (lut.byteLength !== COLOR_SCALE_LUT_BYTES) {
    throw new RangeError(
      `Color-scale LUT buffer must have exact byteLength ${COLOR_SCALE_LUT_BYTES}, received ${lut.byteLength}`,
    );
  }
}

function resolveFilterParam(filterMode: ColorScaleGlFilterMode): number {
  return filterMode === "nearest" ? GL_NEAREST : GL_LINEAR;
}

export function createColorScaleLutTexture(
  gl: Gl2LutContext,
  initialLut: Uint8Array,
  filterMode: ColorScaleGlFilterMode = "linear",
): ColorScaleLutTextureHandle {
  assertValidLutBuffer(initialLut);

  const texture = gl.createTexture();
  if (texture === null) {
    throw new Error("createColorScaleLutTexture: gl.createTexture() returned null.");
  }

  let currentFilter: ColorScaleGlFilterMode = filterMode;
  let disposed = false;

  const filterParam = resolveFilterParam(currentFilter);
  gl.bindTexture(GL_TEXTURE_2D, texture);
  gl.pixelStorei(GL_UNPACK_ALIGNMENT, 1);
  gl.texParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, filterParam);
  gl.texParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, filterParam);
  gl.texParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
  gl.texParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
  gl.texImage2D(
    GL_TEXTURE_2D,
    0,
    GL_RGBA8,
    COLOR_SCALE_LUT_ENTRIES,
    1,
    0,
    GL_RGBA,
    GL_UNSIGNED_BYTE,
    initialLut,
  );

  return {
    texture,
    get filterMode(): ColorScaleGlFilterMode {
      return currentFilter;
    },
    upload(lut: Uint8Array, nextFilterMode?: ColorScaleGlFilterMode): void {
      if (disposed) {
        return;
      }
      assertValidLutBuffer(lut);
      gl.bindTexture(GL_TEXTURE_2D, texture);
      if (nextFilterMode !== undefined && nextFilterMode !== currentFilter) {
        currentFilter = nextFilterMode;
        const nextParam = resolveFilterParam(nextFilterMode);
        gl.texParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, nextParam);
        gl.texParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, nextParam);
      }
      gl.pixelStorei(GL_UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(
        GL_TEXTURE_2D,
        0,
        0,
        0,
        COLOR_SCALE_LUT_ENTRIES,
        1,
        GL_RGBA,
        GL_UNSIGNED_BYTE,
        lut,
      );
    },
    bind(textureUnit: number): void {
      if (disposed) {
        return;
      }
      gl.activeTexture(GL_TEXTURE0 + textureUnit);
      gl.bindTexture(GL_TEXTURE_2D, texture);
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      gl.deleteTexture(texture);
    },
  };
}

export function uploadColorScaleLutTexture(
  _gl: Gl2LutContext,
  handle: ColorScaleLutTextureHandle,
  lut: Uint8Array,
  filterMode?: ColorScaleGlFilterMode,
): void {
  assertValidLutBuffer(lut);
  handle.upload(lut, filterMode);
}
