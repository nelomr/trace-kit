/** @vitest-environment node */
import {
  COLOR_SCALE_NORM_LINEAR,
  COLOR_SCALE_OVERFLOW_CLIP,
  DEFAULT_EXCLUDED_RGBA,
  DEFAULT_NAN_RGBA,
  DEFAULT_OVERFLOW_RGBA,
  DEFAULT_UNDERFLOW_RGBA,
  createColorScaleLut,
  fillColorScaleLut,
  prepareColorScaleDomain,
} from "@nmdevs/trace-kit-core";
import { describe, expect, it } from "vitest";
import {
  COLOR_SCALE_LUT_GLSL,
  COLOR_SCALE_UNIFORMS_GLSL,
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
  bindColorScaleUniforms,
  createColorScaleLutTexture,
  getColorScaleUniformLocations,
  uploadColorScaleLutTexture,
  type Gl2LutContext,
} from "../../src/color-scale-gl/index.js";

interface RecordedCall {
  readonly op: string;
  readonly args: readonly unknown[];
}

function createRecordingLutGl() {
  const calls: RecordedCall[] = [];
  let nextTextureId = 1;
  const uniformLocations = new Map<string, WebGLUniformLocation>();

  const gl: Gl2LutContext = {
    createTexture() {
      const tex: WebGLTexture = { __texId: nextTextureId++ };
      calls.push({ op: "createTexture", args: [tex] });
      return tex;
    },
    deleteTexture(texture) {
      calls.push({ op: "deleteTexture", args: [texture] });
    },
    activeTexture(texture) {
      calls.push({ op: "activeTexture", args: [texture] });
    },
    bindTexture(target, texture) {
      calls.push({ op: "bindTexture", args: [target, texture] });
    },
    texParameteri(target, pname, param) {
      calls.push({ op: "texParameteri", args: [target, pname, param] });
    },
    pixelStorei(pname, param) {
      calls.push({ op: "pixelStorei", args: [pname, param] });
    },
    texImage2D(target, level, internalformat, width, height, border, format, type, pixels) {
      calls.push({
        op: "texImage2D",
        args: [target, level, internalformat, width, height, border, format, type, pixels],
      });
    },
    texSubImage2D(target, level, xoffset, yoffset, width, height, format, type, pixels) {
      calls.push({
        op: "texSubImage2D",
        args: [target, level, xoffset, yoffset, width, height, format, type, pixels],
      });
    },
    getUniformLocation(_program, name) {
      let loc = uniformLocations.get(name);
      if (loc === undefined) {
        loc = { __uniform: name };
        uniformLocations.set(name, loc);
      }
      calls.push({ op: "getUniformLocation", args: [name] });
      return loc;
    },
    uniform1i(location, x) {
      calls.push({ op: "uniform1i", args: [location, x] });
    },
    uniform1f(location, x) {
      calls.push({ op: "uniform1f", args: [location, x] });
    },
    uniform4fv(location, data, srcOffset = 0, srcLength = 4) {
      const snapshot = [
        data[srcOffset],
        data[srcOffset + 1],
        data[srcOffset + 2],
        data[srcOffset + 3],
      ];
      calls.push({ op: "uniform4fv", args: [location, snapshot, srcOffset, srcLength] });
    },
  };

  return { gl, calls, uniformLocations };
}

describe("color-scale-gl shared WebGL2 LUT seam", () => {
  it("validates lut.byteLength === 1024 on create and upload", () => {
    const { gl } = createRecordingLutGl();
    expect(() => createColorScaleLutTexture(gl, new Uint8Array(512))).toThrow(RangeError);
    expect(() => createColorScaleLutTexture(gl, new Uint8Array(2048))).toThrow(RangeError);

    const validLut = fillColorScaleLut("viridis", createColorScaleLut());
    const handle = createColorScaleLutTexture(gl, validLut, "linear");
    expect(() => handle.upload(new Uint8Array(100))).toThrow(RangeError);
    expect(() => uploadColorScaleLutTexture(gl, handle, new Uint8Array(1020))).toThrow(RangeError);
    handle.dispose();
  });

  it("configures non-mipmap 256x1 RGBA8 CLAMP_TO_EDGE texture, updates via texSubImage2D, binds units, and disposes idempotently", () => {
    const { gl, calls } = createRecordingLutGl();
    const viridis = fillColorScaleLut("viridis", createColorScaleLut());
    const plasma = fillColorScaleLut("plasma", createColorScaleLut());

    const handle = createColorScaleLutTexture(gl, viridis, "linear");
    expect(handle.filterMode).toBe("linear");

    expect(calls.some((c) => c.op === "pixelStorei" && c.args[0] === GL_UNPACK_ALIGNMENT && c.args[1] === 1)).toBe(true);
    expect(
      calls.some(
        (c) =>
          c.op === "texParameteri" &&
          c.args[0] === GL_TEXTURE_2D &&
          c.args[1] === GL_TEXTURE_MIN_FILTER &&
          c.args[2] === GL_LINEAR,
      ),
    ).toBe(true);
    expect(
      calls.some(
        (c) =>
          c.op === "texParameteri" &&
          c.args[0] === GL_TEXTURE_2D &&
          c.args[1] === GL_TEXTURE_MAG_FILTER &&
          c.args[2] === GL_LINEAR,
      ),
    ).toBe(true);
    expect(
      calls.some(
        (c) =>
          c.op === "texParameteri" &&
          c.args[0] === GL_TEXTURE_2D &&
          c.args[1] === GL_TEXTURE_WRAP_S &&
          c.args[2] === GL_CLAMP_TO_EDGE,
      ),
    ).toBe(true);
    expect(
      calls.some(
        (c) =>
          c.op === "texParameteri" &&
          c.args[0] === GL_TEXTURE_2D &&
          c.args[1] === GL_TEXTURE_WRAP_T &&
          c.args[2] === GL_CLAMP_TO_EDGE,
      ),
    ).toBe(true);

    const texImageCalls = calls.filter((c) => c.op === "texImage2D");
    expect(texImageCalls).toHaveLength(1);
    expect(texImageCalls[0]!.args).toEqual([
      GL_TEXTURE_2D,
      0,
      GL_RGBA8,
      256,
      1,
      0,
      GL_RGBA,
      GL_UNSIGNED_BYTE,
      viridis,
    ]);

    // Update via handle.upload switching filter to nearest
    const beforeUpdateCount = calls.length;
    handle.upload(plasma, "nearest");
    expect(handle.filterMode).toBe("nearest");
    const updateCalls = calls.slice(beforeUpdateCount);
    expect(updateCalls.filter((c) => c.op === "texImage2D")).toHaveLength(0);
    expect(updateCalls.filter((c) => c.op === "texSubImage2D")).toHaveLength(1);
    expect(updateCalls.filter((c) => c.op === "texSubImage2D")[0]!.args).toEqual([
      GL_TEXTURE_2D,
      0,
      0,
      0,
      256,
      1,
      GL_RGBA,
      GL_UNSIGNED_BYTE,
      plasma,
    ]);
    expect(
      updateCalls.some(
        (c) =>
          c.op === "texParameteri" &&
          c.args[1] === GL_TEXTURE_MIN_FILTER &&
          c.args[2] === GL_NEAREST,
      ),
    ).toBe(true);
    expect(
      updateCalls.some(
        (c) =>
          c.op === "texParameteri" &&
          c.args[1] === GL_TEXTURE_MAG_FILTER &&
          c.args[2] === GL_NEAREST,
      ),
    ).toBe(true);

    // Update via uploadColorScaleLutTexture keeping nearest (no redundant texParameteri)
    const beforeHelperCount = calls.length;
    uploadColorScaleLutTexture(gl, handle, viridis, "nearest");
    const helperCalls = calls.slice(beforeHelperCount);
    expect(helperCalls.filter((c) => c.op === "texSubImage2D")).toHaveLength(1);
    expect(helperCalls.filter((c) => c.op === "texParameteri")).toHaveLength(0);

    // Bind on arbitrary texture unit (e.g. unit 1 for Step 14.5 reuse)
    handle.bind(1);
    expect(calls[calls.length - 2]).toEqual({ op: "activeTexture", args: [GL_TEXTURE0 + 1] });
    expect(calls[calls.length - 1]).toEqual({
      op: "bindTexture",
      args: [GL_TEXTURE_2D, handle.texture],
    });

    // Idempotent dispose
    handle.dispose();
    handle.dispose();
    expect(calls.filter((c) => c.op === "deleteTexture")).toHaveLength(1);
  });

  it("exports GLSL ES 3.00 LUT contract with floatBitsToUint NaN check, exact texel-center UV, LOG10_2, and zero isnan()", () => {
    expect(COLOR_SCALE_UNIFORMS_GLSL).toContain("uniform sampler2D u_lutTex;");
    expect(COLOR_SCALE_UNIFORMS_GLSL).toContain("u_csNormMode");
    expect(COLOR_SCALE_UNIFORMS_GLSL).toContain("u_csOverflowMode");
    expect(COLOR_SCALE_UNIFORMS_GLSL).toContain("u_csDomainMin");
    expect(COLOR_SCALE_UNIFORMS_GLSL).toContain("u_csInvSpan");
    expect(COLOR_SCALE_UNIFORMS_GLSL).toContain("u_csLogDomainMin");
    expect(COLOR_SCALE_UNIFORMS_GLSL).toContain("u_csInvLogSpan");
    expect(COLOR_SCALE_UNIFORMS_GLSL).toContain("u_csCenter");
    expect(COLOR_SCALE_UNIFORMS_GLSL).toContain("u_csInvHalfSpan");
    expect(COLOR_SCALE_UNIFORMS_GLSL).toContain("u_csNanColor");
    expect(COLOR_SCALE_UNIFORMS_GLSL).toContain("u_csExcludedColor");
    expect(COLOR_SCALE_UNIFORMS_GLSL).toContain("u_csUnderflowColor");
    expect(COLOR_SCALE_UNIFORMS_GLSL).toContain("u_csOverflowColor");

    expect(COLOR_SCALE_LUT_GLSL).toContain("isColorScaleNanBits");
    expect(COLOR_SCALE_LUT_GLSL).toContain("floatBitsToUint");
    expect(COLOR_SCALE_LUT_GLSL).toContain("sampleColorScaleLut");
    expect(COLOR_SCALE_LUT_GLSL).toContain("0.5 + clamp(");
    expect(COLOR_SCALE_LUT_GLSL).toContain("/ 256.0");
    expect(COLOR_SCALE_LUT_GLSL).toContain("LOG10_2");
    expect(COLOR_SCALE_UNIFORMS_GLSL).not.toContain("isnan(");
    expect(COLOR_SCALE_LUT_GLSL).not.toContain("isnan(");
  });

  it("resolves uniform locations and binds normalized [0, 1] sentinels using caller-owned scratchFloat4", () => {
    const { gl, calls, uniformLocations } = createRecordingLutGl();
    const program: WebGLProgram = {};
    const locs = getColorScaleUniformLocations(gl, program);
    const domain = prepareColorScaleDomain({
      mode: COLOR_SCALE_NORM_LINEAR,
      min: -10,
      max: 10,
      overflow: COLOR_SCALE_OVERFLOW_CLIP,
    });
    const scratch = new Float32Array(4);

    bindColorScaleUniforms(
      gl,
      locs,
      domain,
      1,
      {
        nanRgba: DEFAULT_NAN_RGBA,
        excludedRgba: DEFAULT_EXCLUDED_RGBA,
        underflowRgba: DEFAULT_UNDERFLOW_RGBA,
        overflowRgba: DEFAULT_OVERFLOW_RGBA,
      },
      scratch,
    );

    expect(
      calls.some((c) => c.op === "uniform1i" && c.args[0] === uniformLocations.get("u_lutTex") && c.args[1] === 1),
    ).toBe(true);
    expect(
      calls.some(
        (c) => c.op === "uniform1i" && c.args[0] === uniformLocations.get("u_csNormMode") && c.args[1] === COLOR_SCALE_NORM_LINEAR,
      ),
    ).toBe(true);
    expect(
      calls.some(
        (c) =>
          c.op === "uniform1i" &&
          c.args[0] === uniformLocations.get("u_csOverflowMode") &&
          c.args[1] === COLOR_SCALE_OVERFLOW_CLIP,
      ),
    ).toBe(true);

    const nanCall = calls.find(
      (c) => c.op === "uniform4fv" && c.args[0] === uniformLocations.get("u_csNanColor"),
    );
    expect(nanCall).toBeDefined();
    expect(nanCall!.args[1]).toEqual([
      Math.fround(DEFAULT_NAN_RGBA[0] / 255),
      Math.fround(DEFAULT_NAN_RGBA[1] / 255),
      Math.fround(DEFAULT_NAN_RGBA[2] / 255),
      Math.fround(DEFAULT_NAN_RGBA[3] / 255),
    ]);
  });
});
