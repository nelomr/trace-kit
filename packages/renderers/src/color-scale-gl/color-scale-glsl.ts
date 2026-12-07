/**
 * Shared GLSL ES 3.00 color-scale LUT uniform declarations, IEEE-754 bit-pattern NaN test,
 * exact texel-center UV sampling, and allocation-free uniform binding.
 *
 * Directly reusable across Step 14 (`WebGL2WaferRenderer`) and Step 14.5 (`spectral-heatmap-engine`).
 */

import type { ColorScalePreparedDomain, RgbaTuple } from "@nmdevs/trace-kit-core";
import type { Gl2LutContext } from "./gl-lut-context.js";

export interface ColorScaleGlUniformLocations {
  readonly lutTex: WebGLUniformLocation | null;
  readonly csNormMode: WebGLUniformLocation | null;
  readonly csOverflowMode: WebGLUniformLocation | null;
  readonly csDomainMin: WebGLUniformLocation | null;
  readonly csInvSpan: WebGLUniformLocation | null;
  readonly csLogDomainMin: WebGLUniformLocation | null;
  readonly csInvLogSpan: WebGLUniformLocation | null;
  readonly csCenter: WebGLUniformLocation | null;
  readonly csInvHalfSpan: WebGLUniformLocation | null;
  readonly csNanColor: WebGLUniformLocation | null;
  readonly csExcludedColor: WebGLUniformLocation | null;
  readonly csUnderflowColor: WebGLUniformLocation | null;
  readonly csOverflowColor: WebGLUniformLocation | null;
}

export interface ColorScaleGlSentinels {
  readonly nanRgba: RgbaTuple;
  readonly excludedRgba: RgbaTuple;
  readonly underflowRgba: RgbaTuple;
  readonly overflowRgba: RgbaTuple;
}

export const COLOR_SCALE_UNIFORMS_GLSL = `
uniform sampler2D u_lutTex;
uniform int u_csNormMode;
uniform int u_csOverflowMode;
uniform float u_csDomainMin;
uniform float u_csInvSpan;
uniform float u_csLogDomainMin;
uniform float u_csInvLogSpan;
uniform float u_csCenter;
uniform float u_csInvHalfSpan;
uniform vec4 u_csNanColor;
uniform vec4 u_csExcludedColor;
uniform vec4 u_csUnderflowColor;
uniform vec4 u_csOverflowColor;
`;

export const COLOR_SCALE_LUT_GLSL = `
const float LOG10_2 = 0.3010299956639812;

bool isColorScaleNanBits(float v) {
  uint bits = floatBitsToUint(v);
  return (bits & 0x7F800000u) == 0x7F800000u && (bits & 0x007FFFFFu) != 0u;
}

bool isColorScaleNonFiniteBits(float v) {
  uint bits = floatBitsToUint(v);
  return (bits & 0x7F800000u) == 0x7F800000u;
}

vec4 sampleColorScaleLut(float rawValue, uint rawBin, uint statusFlag) {
  if (statusFlag == 2u) {
    return u_csExcludedColor;
  }
  if (statusFlag == 3u) {
    return u_csNanColor;
  }
  if (u_csNormMode == 3) {
    if (rawBin > 255u) {
      return u_csNanColor;
    }
    float u = (float(rawBin) + 0.5) / 256.0;
    return texture(u_lutTex, vec2(u, 0.5));
  }
  if (isColorScaleNanBits(rawValue) || isColorScaleNonFiniteBits(rawValue)) {
    return u_csNanColor;
  }
  float t = 0.5;
  if (u_csNormMode == 0) {
    if (u_csInvSpan == 0.0) {
      if (u_csOverflowMode == 1) {
        if (rawValue < u_csDomainMin) {
          return u_csUnderflowColor;
        }
        if (rawValue > u_csDomainMin) {
          return u_csOverflowColor;
        }
      }
      t = 0.5;
    } else {
      t = (rawValue - u_csDomainMin) * u_csInvSpan;
    }
  } else if (u_csNormMode == 1) {
    if (rawValue <= 0.0) {
      return u_csNanColor;
    }
    if (u_csInvLogSpan == 0.0) {
      if (u_csOverflowMode == 1) {
        if (rawValue < u_csDomainMin) {
          return u_csUnderflowColor;
        }
        if (rawValue > u_csDomainMin) {
          return u_csOverflowColor;
        }
      }
      t = 0.5;
    } else {
      t = (log2(rawValue) * LOG10_2 - u_csLogDomainMin) * u_csInvLogSpan;
    }
  } else {
    if (u_csInvHalfSpan == 0.0) {
      if (u_csOverflowMode == 1) {
        if (rawValue < u_csCenter) {
          return u_csUnderflowColor;
        }
        if (rawValue > u_csCenter) {
          return u_csOverflowColor;
        }
      }
      t = 0.5;
    } else {
      t = 0.5 + 0.5 * (rawValue - u_csCenter) * u_csInvHalfSpan;
    }
  }
  if (u_csOverflowMode == 1) {
    if (t < 0.0) {
      return u_csUnderflowColor;
    }
    if (t > 1.0) {
      return u_csOverflowColor;
    }
  }
  float u = (0.5 + clamp(t, 0.0, 1.0) * 255.0) / 256.0;
  return texture(u_lutTex, vec2(u, 0.5));
}
`;

export function getColorScaleUniformLocations(
  gl: Gl2LutContext,
  program: WebGLProgram,
): ColorScaleGlUniformLocations {
  return {
    lutTex: gl.getUniformLocation(program, "u_lutTex"),
    csNormMode: gl.getUniformLocation(program, "u_csNormMode"),
    csOverflowMode: gl.getUniformLocation(program, "u_csOverflowMode"),
    csDomainMin: gl.getUniformLocation(program, "u_csDomainMin"),
    csInvSpan: gl.getUniformLocation(program, "u_csInvSpan"),
    csLogDomainMin: gl.getUniformLocation(program, "u_csLogDomainMin"),
    csInvLogSpan: gl.getUniformLocation(program, "u_csInvLogSpan"),
    csCenter: gl.getUniformLocation(program, "u_csCenter"),
    csInvHalfSpan: gl.getUniformLocation(program, "u_csInvHalfSpan"),
    csNanColor: gl.getUniformLocation(program, "u_csNanColor"),
    csExcludedColor: gl.getUniformLocation(program, "u_csExcludedColor"),
    csUnderflowColor: gl.getUniformLocation(program, "u_csUnderflowColor"),
    csOverflowColor: gl.getUniformLocation(program, "u_csOverflowColor"),
  };
}

function writeNormalizedRgba(rgba: RgbaTuple, scratchFloat4: Float32Array): void {
  scratchFloat4[0] = rgba[0] / 255;
  scratchFloat4[1] = rgba[1] / 255;
  scratchFloat4[2] = rgba[2] / 255;
  scratchFloat4[3] = rgba[3] / 255;
}

export function bindColorScaleUniforms(
  gl: Gl2LutContext,
  locations: ColorScaleGlUniformLocations,
  domain: ColorScalePreparedDomain,
  lutTextureUnit: number,
  sentinels: ColorScaleGlSentinels,
  scratchFloat4: Float32Array,
): void {
  gl.uniform1i(locations.lutTex, lutTextureUnit);
  gl.uniform1i(locations.csNormMode, domain.normMode);
  gl.uniform1i(locations.csOverflowMode, domain.overflowMode);
  gl.uniform1f(locations.csDomainMin, domain.domainMin);
  gl.uniform1f(locations.csInvSpan, domain.invSpan);
  gl.uniform1f(locations.csLogDomainMin, domain.logDomainMin);
  gl.uniform1f(locations.csInvLogSpan, domain.invLogSpan);
  gl.uniform1f(locations.csCenter, domain.center);
  gl.uniform1f(locations.csInvHalfSpan, domain.invHalfSpan);

  writeNormalizedRgba(sentinels.nanRgba, scratchFloat4);
  gl.uniform4fv(locations.csNanColor, scratchFloat4, 0, 4);

  writeNormalizedRgba(sentinels.excludedRgba, scratchFloat4);
  gl.uniform4fv(locations.csExcludedColor, scratchFloat4, 0, 4);

  writeNormalizedRgba(sentinels.underflowRgba, scratchFloat4);
  gl.uniform4fv(locations.csUnderflowColor, scratchFloat4, 0, 4);

  writeNormalizedRgba(sentinels.overflowRgba, scratchFloat4);
  gl.uniform4fv(locations.csOverflowColor, scratchFloat4, 0, 4);
}
