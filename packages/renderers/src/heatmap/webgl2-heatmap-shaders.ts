/**
 * GLSL ES 3.00 vertex and fragment shaders for `WebGL2HeatmapRenderer`.
 *
 * Reuses `COLOR_SCALE_UNIFORMS_GLSL` and `COLOR_SCALE_LUT_GLSL` verbatim from
 * `../color-scale-gl/index.js` — zero duplication of LUT sampling or IEEE-754 NaN bit tests,
 * zero `isnan()` calls, and zero `OES_texture_float_linear` dependency.
 */

import { COLOR_SCALE_LUT_GLSL, COLOR_SCALE_UNIFORMS_GLSL } from "../color-scale-gl/index.js";

export const HEATMAP_VERTEX_SHADER = `#version 300 es
precision highp float;

out vec2 v_uv;

void main() {
  vec2 pos;
  if (gl_VertexID == 0) {
    pos = vec2(-1.0, -1.0);
  } else if (gl_VertexID == 1) {
    pos = vec2(1.0, -1.0);
  } else if (gl_VertexID == 2) {
    pos = vec2(-1.0, 1.0);
  } else {
    pos = vec2(1.0, 1.0);
  }
  v_uv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

export const HEATMAP_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 v_uv;
out vec4 outColor;

${COLOR_SCALE_UNIFORMS_GLSL}

uniform sampler2D u_hmDataTex;
uniform sampler2D u_hmXAxisTex;
uniform sampler2D u_hmYAxisTex;

uniform int u_hmTextureMode;
uniform int u_hmInterpMode;
uniform int u_hmXAxisKind;
uniform int u_hmYAxisKind;
uniform int u_hmYScaleKind;

uniform ivec2 u_hmTexDims;
uniform vec2 u_hmPlotXRel;
uniform vec2 u_hmPlotYRel;
uniform vec2 u_hmPlotYLog;
uniform float u_hmYOrigin;

uniform float u_hmXStart;
uniform float u_hmXStep;
uniform float u_hmYStart;
uniform float u_hmYStep;
uniform float u_hmValueOriginOffset;

${COLOR_SCALE_LUT_GLSL}

float resolveAxisCoord(
  float rel,
  int axisKind,
  float axisStart,
  float axisStep,
  int count,
  sampler2D axisTex
) {
  if (count <= 0) {
    return -2.0;
  }
  if (axisKind == 0) {
    return (rel - axisStart) / axisStep;
  }
  if (count == 1) {
    float v0 = texelFetch(axisTex, ivec2(0, 0), 0).r;
    return abs(rel - v0) <= 1e-6 ? 0.0 : -2.0;
  }
  float first = texelFetch(axisTex, ivec2(0, 0), 0).r;
  float last = texelFetch(axisTex, ivec2(count - 1, 0), 0).r;
  bool asc = first < last;
  float second = texelFetch(axisTex, ivec2(1, 0), 0).r;
  float prevLast = texelFetch(axisTex, ivec2(count - 2, 0), 0).r;

  if (asc) {
    float loBound = first - 0.5 * (second - first);
    float hiBound = last + 0.5 * (last - prevLast);
    if (rel < loBound || rel > hiBound) {
      return -2.0;
    }
    if (rel <= first) {
      return (rel - first) / max(second - first, 1e-30);
    }
    if (rel >= last) {
      return float(count - 1) + (rel - last) / max(last - prevLast, 1e-30);
    }
    int lo = 0;
    int hi = count - 1;
    for (int iter = 0; iter < 16; iter += 1) {
      if (lo >= hi) {
        break;
      }
      int mid = (lo + hi) >> 1;
      float mv = texelFetch(axisTex, ivec2(mid, 0), 0).r;
      if (mv < rel) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    int idx = max(1, lo);
    float v0 = texelFetch(axisTex, ivec2(idx - 1, 0), 0).r;
    float v1 = texelFetch(axisTex, ivec2(idx, 0), 0).r;
    float denom = v1 - v0;
    float frac = denom != 0.0 ? clamp((rel - v0) / denom, 0.0, 1.0) : 0.0;
    return float(idx - 1) + frac;
  } else {
    float hiBound = first + 0.5 * (first - second);
    float loBound = last - 0.5 * (prevLast - last);
    if (rel > hiBound || rel < loBound) {
      return -2.0;
    }
    if (rel >= first) {
      return (first - rel) / max(first - second, 1e-30);
    }
    if (rel <= last) {
      return float(count - 1) + (last - rel) / max(prevLast - last, 1e-30);
    }
    int lo = 0;
    int hi = count - 1;
    for (int iter = 0; iter < 16; iter += 1) {
      if (lo >= hi) {
        break;
      }
      int mid = (lo + hi) >> 1;
      float mv = texelFetch(axisTex, ivec2(mid, 0), 0).r;
      if (mv > rel) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    int idx = max(1, lo);
    float v0 = texelFetch(axisTex, ivec2(idx - 1, 0), 0).r;
    float v1 = texelFetch(axisTex, ivec2(idx, 0), 0).r;
    float denom = v0 - v1;
    float frac = denom != 0.0 ? clamp((v0 - rel) / denom, 0.0, 1.0) : 0.0;
    return float(idx - 1) + frac;
  }
}

vec4 evalTap(ivec2 coord, out bool isValid) {
  if (u_hmTextureMode == 0) {
    float rawVal = texelFetch(u_hmDataTex, coord, 0).r + u_hmValueOriginOffset;
    if (isColorScaleNanBits(rawVal) || isColorScaleNonFiniteBits(rawVal)) {
      isValid = false;
      return u_csNanColor;
    }
    isValid = true;
    return sampleColorScaleLut(rawVal, 0u, 0u);
  }
  vec2 rg = texelFetch(u_hmDataTex, coord, 0).rg;
  int status = int(floor(rg.g * 255.0 + 0.5));
  if (status == 0) {
    isValid = true;
    float u = (rg.r * 255.0 + 0.5) / 256.0;
    return texture(u_lutTex, vec2(u, 0.5));
  }
  isValid = false;
  if (status == 2) {
    return u_csUnderflowColor;
  }
  if (status == 3) {
    return u_csOverflowColor;
  }
  return u_csNanColor;
}

void main() {
  float xRel = mix(u_hmPlotXRel.x, u_hmPlotXRel.y, v_uv.x);
  float yRel;
  if (u_hmYScaleKind == 1) {
    float yLog = mix(u_hmPlotYLog.x, u_hmPlotYLog.y, v_uv.y);
    yRel = pow(10.0, yLog) - u_hmYOrigin;
  } else {
    yRel = mix(u_hmPlotYRel.x, u_hmPlotYRel.y, v_uv.y);
  }

  int cols = u_hmTexDims.x;
  int rows = u_hmTexDims.y;
  float colF = resolveAxisCoord(xRel, u_hmXAxisKind, u_hmXStart, u_hmXStep, cols, u_hmXAxisTex);
  float rowF = resolveAxisCoord(yRel, u_hmYAxisKind, u_hmYStart, u_hmYStep, rows, u_hmYAxisTex);

  if (colF < -0.5 || colF > float(cols) - 0.5 || rowF < -0.5 || rowF > float(rows) - 0.5) {
    discard;
  }

  int nearCol = clamp(int(floor(colF + 0.5)), 0, cols - 1);
  int nearRow = clamp(int(floor(rowF + 0.5)), 0, rows - 1);
  bool nearValid = false;
  vec4 nearColor = evalTap(ivec2(nearCol, nearRow), nearValid);

  if (u_hmInterpMode == 0 || !nearValid) {
    outColor = nearColor;
    return;
  }

  int c0 = clamp(int(floor(colF)), 0, cols - 1);
  int r0 = clamp(int(floor(rowF)), 0, rows - 1);
  int c1 = clamp(c0 + 1, 0, cols - 1);
  int r1 = clamp(r0 + 1, 0, rows - 1);
  float fx = clamp(colF - float(c0), 0.0, 1.0);
  float fy = clamp(rowF - float(r0), 0.0, 1.0);

  bool v00 = false;
  bool v10 = false;
  bool v01 = false;
  bool v11 = false;
  vec4 col00 = evalTap(ivec2(c0, r0), v00);
  vec4 col10 = evalTap(ivec2(c1, r0), v10);
  vec4 col01 = evalTap(ivec2(c0, r1), v01);
  vec4 col11 = evalTap(ivec2(c1, r1), v11);

  float w00 = v00 ? (1.0 - fx) * (1.0 - fy) : 0.0;
  float w10 = v10 ? fx * (1.0 - fy) : 0.0;
  float w01 = v01 ? (1.0 - fx) * fy : 0.0;
  float w11 = v11 ? fx * fy : 0.0;
  float wSum = w00 + w10 + w01 + w11;

  if (wSum > 0.0) {
    outColor = (col00 * w00 + col10 * w10 + col01 * w01 + col11 * w11) / wSum;
  } else {
    outColor = nearColor;
  }
}
`;
