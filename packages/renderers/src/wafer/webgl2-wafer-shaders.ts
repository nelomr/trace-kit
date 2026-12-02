/**
 * GLSL ES 3.00 instanced wafer die shaders consuming the shared `color-scale-gl/` LUT seam.
 *
 * Zero quad VBO: derives the 4 corners of each die directly from `gl_VertexID` for
 * `gl.drawArraysInstanced(GL_TRIANGLE_STRIP, 0, 4, dieCount)`.
 * Anti-moiré border fade uses `smoothstep(3.0, 5.0, minDiePx)` so sub-4-pixel high-density
 * dies preserve full LUT fill luminance without border stroke washout.
 */

import { COLOR_SCALE_LUT_GLSL, COLOR_SCALE_UNIFORMS_GLSL } from "../color-scale-gl/index.js";

export const WAFER_DIE_VERTEX_SHADER = `#version 300 es
precision highp float;
precision highp int;

uniform vec4 u_viewport;
uniform vec2 u_panMm;
uniform vec2 u_dieSizeMm;
uniform vec2 u_device;

layout(location = 0) in float a_xMm;
layout(location = 1) in float a_yMm;
layout(location = 2) in float a_value;
layout(location = 3) in uint a_bin;
layout(location = 4) in uint a_status;

out vec2 v_dieLocalPx;
flat out vec2 v_dieSizePx;
flat out float v_value;
flat out uint v_bin;
flat out uint v_status;

void main() {
  vec2 dieSizePx = u_dieSizeMm * u_viewport.z;
  vec2 centerDev = vec2(
    u_viewport.x + (a_xMm - u_panMm.x) * u_viewport.z,
    u_viewport.y - (a_yMm - u_panMm.y) * u_viewport.z
  );
  vec2 unit = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 devPos = centerDev + (unit - 0.5) * dieSizePx;
  gl_Position = vec4(
    (devPos.x / u_device.x) * 2.0 - 1.0,
    1.0 - (devPos.y / u_device.y) * 2.0,
    0.0,
    1.0
  );
  v_dieLocalPx = unit * dieSizePx;
  v_dieSizePx = dieSizePx;
  v_value = a_value;
  v_bin = a_bin;
  v_status = a_status;
}
`;

export const WAFER_DIE_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp int;

${COLOR_SCALE_UNIFORMS_GLSL}
uniform vec4 u_borderColor;
uniform float u_borderWidthPx;
uniform int u_showBorders;

in vec2 v_dieLocalPx;
flat in vec2 v_dieSizePx;
flat in float v_value;
flat in uint v_bin;
flat in uint v_status;

out vec4 outColor;

${COLOR_SCALE_LUT_GLSL}

void main() {
  vec4 fillColor = sampleColorScaleLut(v_value, v_bin, v_status);
  vec4 finalColor = fillColor;
  if (u_showBorders == 1) {
    float minDiePx = min(v_dieSizePx.x, v_dieSizePx.y);
    float fade = smoothstep(3.0, 5.0, minDiePx);
    if (fade > 0.0) {
      vec2 edgeDist = min(v_dieLocalPx, v_dieSizePx - v_dieLocalPx);
      float minEdge = min(edgeDist.x, edgeDist.y);
      float borderMask = 1.0 - smoothstep(u_borderWidthPx - 0.5, u_borderWidthPx + 0.5, minEdge);
      float mixFactor = borderMask * fade * u_borderColor.a;
      finalColor.rgb = mix(fillColor.rgb, u_borderColor.rgb, mixFactor);
      finalColor.a = max(fillColor.a, mixFactor);
    }
  }
  outColor = vec4(finalColor.rgb * finalColor.a, finalColor.a);
}
`;
