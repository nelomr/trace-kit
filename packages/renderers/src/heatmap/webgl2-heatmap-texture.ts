/**
 * WebGL2 2D data texture lifecycle (`R32F` primary + 4-state `RG8` fallback), binary64
 * `valueOrigin` narrowing, partial-row `texSubImage2D` ring-wrap streaming, `GL_MAX_TEXTURE_SIZE`
 * automatic downsampling guard, and optional 1D `R32F` monotonic-axis coordinate textures.
 */

import {
  COLOR_SCALE_NORM_LOG,
  COLOR_SCALE_STATUS_NAN,
  COLOR_SCALE_STATUS_OVERFLOW,
  COLOR_SCALE_STATUS_UNDERFLOW,
  COLOR_SCALE_STATUS_VALID,
  MATRIX_AXIS_MONOTONIC,
  createColorScaleSampleResult,
  downsampleMatrix,
  normalizeColorScaleValue,
  type ColorScalePreparedDomain,
  type MatrixAxisValues,
  type MatrixDataPayload,
} from "@nmdevs/trace-kit-core";
import {
  GL_CLAMP_TO_EDGE,
  GL_NEAREST,
  GL_TEXTURE_2D,
  GL_TEXTURE_MAG_FILTER,
  GL_TEXTURE_MIN_FILTER,
  GL_TEXTURE_WRAP_S,
  GL_TEXTURE_WRAP_T,
  GL_UNPACK_ALIGNMENT,
  GL_UNSIGNED_BYTE,
} from "../color-scale-gl/index.js";
import type { HeatmapActiveTexturePrecision, HeatmapTexturePrecision } from "./types.js";
import {
  GL_FLOAT,
  GL_MAX_TEXTURE_SIZE,
  GL_NO_ERROR,
  GL_R32F,
  GL_RED,
  GL_RG,
  GL_RG8,
  type Gl2HeatmapContext,
} from "./webgl2-heatmap-frame.js";

const DEFAULT_FALLBACK_MAX_TEX_SIZE = 4096;

export interface UploadedHeatmapTextureState {
  readonly dataTexture: WebGLTexture;
  readonly xAxisTexture: WebGLTexture | null;
  readonly yAxisTexture: WebGLTexture | null;
  readonly activePrecision: HeatmapActiveTexturePrecision;
  readonly texCols: number;
  readonly texRows: number;
  readonly isDownsampled: boolean;
  readonly xAxisKind: 0 | 1;
  readonly yAxisKind: 0 | 1;
  readonly xStart: number;
  readonly xStep: number;
  readonly yStart: number;
  readonly yStep: number;
  /** Origin subtracted from staged floats during upload (for shifting shader domain uniforms). */
  readonly uploadOrigin: number;
  /** Offset added in shader for R32F log mode where raw Float32 values carry payload.valueOrigin. */
  readonly shaderValueOriginOffset: number;
}

function queryMaxTextureSize(gl: Gl2HeatmapContext): number {
  const raw = gl.getParameter(GL_MAX_TEXTURE_SIZE);
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 1) {
    return Math.floor(raw);
  }
  return DEFAULT_FALLBACK_MAX_TEX_SIZE;
}

function configureNearestClamp(gl: Gl2HeatmapContext, texture: WebGLTexture): void {
  gl.bindTexture(GL_TEXTURE_2D, texture);
  gl.pixelStorei(GL_UNPACK_ALIGNMENT, 1);
  gl.texParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
  gl.texParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
  gl.texParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
  gl.texParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
}

function computeRg8DomainSignature(domain: ColorScalePreparedDomain): string {
  return `${domain.normMode}|${domain.overflowMode}|${domain.domainMin}|${domain.domainMax}|${domain.center}|${domain.halfSpan}`;
}

function encodeStatusByte(status: number): number {
  if (status === COLOR_SCALE_STATUS_VALID) return 0;
  if (status === COLOR_SCALE_STATUS_UNDERFLOW) return 2;
  if (status === COLOR_SCALE_STATUS_OVERFLOW) return 3;
  if (status === COLOR_SCALE_STATUS_NAN) return 1;
  return 1;
}

export class WebGL2HeatmapTextureManager {
  private readonly gl: Gl2HeatmapContext;
  private maxTexSize: number;

  private dataTexture: WebGLTexture | null = null;
  private xAxisTexture: WebGLTexture | null = null;
  private yAxisTexture: WebGLTexture | null = null;

  private activePrecision: HeatmapActiveTexturePrecision = "r32f";
  private r32fRejected = false;

  private uploadedPayload: MatrixDataPayload | null = null;
  private uploadedRevision = -1;
  private uploadedRowHead = 0;
  private uploadedTexCols = 0;
  private uploadedTexRows = 0;
  private uploadedPrecision: HeatmapActiveTexturePrecision | null = null;
  private uploadedIsDownsampled = false;
  private uploadedRg8DomainSig = "";
  private uploadedOrigin = 0;
  private uploadedShaderOriginOffset = 0;

  private uploadedXAxisRef: MatrixAxisValues | null = null;
  private uploadedXAxisLen = 0;
  private uploadedYAxisRef: MatrixAxisValues | null = null;
  private uploadedYAxisLen = 0;
  private uploadedYAxisRev = -1;

  private stagingF32: Float32Array = new Float32Array(0);
  private stagingRg8: Uint8Array = new Uint8Array(0);
  private stagingAxisF32: Float32Array = new Float32Array(0);
  private readonly sampleOut = createColorScaleSampleResult();

  constructor(gl: Gl2HeatmapContext, initialPrecision: HeatmapTexturePrecision = "auto") {
    this.gl = gl;
    this.maxTexSize = queryMaxTextureSize(gl);
    if (initialPrecision === "u8") {
      this.activePrecision = "rg8";
    }
    this.dataTexture = this.createTextureOrThrow();
  }

  get precision(): HeatmapActiveTexturePrecision {
    return this.activePrecision;
  }

  get maxTextureSize(): number {
    return this.maxTexSize;
  }

  private createTextureOrThrow(): WebGLTexture {
    const tex = this.gl.createTexture();
    if (tex === null) {
      throw new Error("WebGL2HeatmapTextureManager: gl.createTexture() returned null.");
    }
    configureNearestClamp(this.gl, tex);
    return tex;
  }

  private ensureStagingF32(length: number): Float32Array {
    if (this.stagingF32.length < length) {
      this.stagingF32 = new Float32Array(length);
    }
    return this.stagingF32;
  }

  private ensureStagingRg8(length: number): Uint8Array {
    if (this.stagingRg8.length < length) {
      this.stagingRg8 = new Uint8Array(length);
    }
    return this.stagingRg8;
  }

  private ensureStagingAxisF32(length: number): Float32Array {
    if (this.stagingAxisF32.length < length) {
      this.stagingAxisF32 = new Float32Array(length);
    }
    return this.stagingAxisF32;
  }

  rehydrate(): void {
    // Pre-loss WebGLTexture handles are already invalidated by the lost context.
    this.maxTexSize = queryMaxTextureSize(this.gl);
    this.dataTexture = this.createTextureOrThrow();
    this.xAxisTexture = null;
    this.yAxisTexture = null;
    this.uploadedPayload = null;
    this.uploadedRevision = -1;
    this.uploadedRowHead = 0;
    this.uploadedTexCols = 0;
    this.uploadedTexRows = 0;
    this.uploadedPrecision = null;
    this.uploadedIsDownsampled = false;
    this.uploadedRg8DomainSig = "";
    this.uploadedXAxisRef = null;
    this.uploadedXAxisLen = 0;
    this.uploadedYAxisRef = null;
    this.uploadedYAxisLen = 0;
    this.uploadedYAxisRev = -1;
  }

  dispose(): void {
    if (!this.gl.isContextLost()) {
      if (this.dataTexture !== null) this.gl.deleteTexture(this.dataTexture);
      if (this.xAxisTexture !== null) this.gl.deleteTexture(this.xAxisTexture);
      if (this.yAxisTexture !== null) this.gl.deleteTexture(this.yAxisTexture);
    }
    this.dataTexture = null;
    this.xAxisTexture = null;
    this.yAxisTexture = null;
    this.uploadedPayload = null;
    this.uploadedRevision = -1;
  }

  private computeUploadOrigin(
    payload: MatrixDataPayload,
    domain: ColorScalePreparedDomain,
  ): { readonly uploadOrigin: number; readonly shaderOffset: number } {
    if (domain.normMode === COLOR_SCALE_NORM_LOG) {
      // Log mode requires positive physical values in the shader.
      if (payload.values instanceof Float64Array) {
        return { uploadOrigin: 0, shaderOffset: 0 };
      }
      return { uploadOrigin: 0, shaderOffset: payload.valueOrigin };
    }
    if (payload.values instanceof Float64Array) {
      const origin = Number.isFinite(payload.zMin) ? payload.zMin : payload.valueOrigin;
      return { uploadOrigin: origin, shaderOffset: 0 };
    }
    // Float32Array: texel stores raw values[i]; shift shader domain by payload.valueOrigin.
    return { uploadOrigin: payload.valueOrigin, shaderOffset: 0 };
  }

  private packRowsF32(
    payload: MatrixDataPayload,
    startRow: number,
    rowCount: number,
    uploadOrigin: number,
  ): Float32Array {
    const cols = payload.cols;
    const stride = payload.rowStride;
    const offset = payload.offset;
    const vals = payload.values;
    const valueOrigin = payload.valueOrigin;
    const isF64 = vals instanceof Float64Array;
    const out = this.ensureStagingF32(rowCount * cols);
    const deltaOrigin = valueOrigin - uploadOrigin;
    let dst = 0;
    for (let r = 0; r < rowCount; r += 1) {
      const srcBase = offset + (startRow + r) * stride;
      if (isF64) {
        for (let c = 0; c < cols; c += 1) {
          out[dst] = vals[srcBase + c]! + deltaOrigin;
          dst += 1;
        }
      } else {
        for (let c = 0; c < cols; c += 1) {
          out[dst] = vals[srcBase + c]!;
          dst += 1;
        }
      }
    }
    return out;
  }

  private packRowsRg8(
    payload: MatrixDataPayload,
    startRow: number,
    rowCount: number,
    domain: ColorScalePreparedDomain,
  ): Uint8Array {
    const cols = payload.cols;
    const stride = payload.rowStride;
    const offset = payload.offset;
    const vals = payload.values;
    const valueOrigin = payload.valueOrigin;
    const out = this.ensureStagingRg8(rowCount * cols * 2);
    const sample = this.sampleOut;
    let dst = 0;
    for (let r = 0; r < rowCount; r += 1) {
      const srcBase = offset + (startRow + r) * stride;
      for (let c = 0; c < cols; c += 1) {
        const phys = valueOrigin + vals[srcBase + c]!;
        normalizeColorScaleValue(phys, domain, sample);
        out[dst] = sample.lutIndex;
        out[dst + 1] = encodeStatusByte(sample.status);
        dst += 2;
      }
    }
    return out;
  }

  private packDownsampledRg8(
    downsampledPhys: Float32Array,
    count: number,
    domain: ColorScalePreparedDomain,
  ): Uint8Array {
    const out = this.ensureStagingRg8(count * 2);
    const sample = this.sampleOut;
    let dst = 0;
    for (let i = 0; i < count; i += 1) {
      normalizeColorScaleValue(downsampledPhys[i]!, domain, sample);
      out[dst] = sample.lutIndex;
      out[dst + 1] = encodeStatusByte(sample.status);
      dst += 2;
    }
    return out;
  }

  private uploadAxisTexture(
    axisValues: MatrixAxisValues,
    count: number,
    existing: WebGLTexture | null,
  ): WebGLTexture {
    const tex = existing ?? this.createTextureOrThrow();
    const gl = this.gl;
    configureNearestClamp(gl, tex);
    let data: Float32Array;
    if (axisValues instanceof Float32Array && axisValues.length === count) {
      data = axisValues;
    } else {
      const staging = this.ensureStagingAxisF32(count);
      for (let i = 0; i < count; i += 1) {
        staging[i] = axisValues[i]!;
      }
      data = staging.subarray(0, count);
    }
    gl.texImage2D(GL_TEXTURE_2D, 0, GL_R32F, count, 1, 0, GL_RED, GL_FLOAT, data);
    return tex;
  }

  private syncAxisTextures(payload: MatrixDataPayload, isDownsampled: boolean): void {
    if (isDownsampled) {
      return;
    }
    if (payload.xAxisKind === MATRIX_AXIS_MONOTONIC && payload.xValues !== null && payload.cols > 0) {
      if (
        this.xAxisTexture === null ||
        this.uploadedXAxisRef !== payload.xValues ||
        this.uploadedXAxisLen !== payload.cols
      ) {
        this.xAxisTexture = this.uploadAxisTexture(
          payload.xValues,
          payload.cols,
          this.xAxisTexture,
        );
        this.uploadedXAxisRef = payload.xValues;
        this.uploadedXAxisLen = payload.cols;
      }
    }
    if (payload.yAxisKind === MATRIX_AXIS_MONOTONIC && payload.yValues !== null && payload.rows > 0) {
      if (
        this.yAxisTexture === null ||
        this.uploadedYAxisRef !== payload.yValues ||
        this.uploadedYAxisLen !== payload.rows ||
        this.uploadedYAxisRev !== payload.revision
      ) {
        this.yAxisTexture = this.uploadAxisTexture(
          payload.yValues,
          payload.rows,
          this.yAxisTexture,
        );
        this.uploadedYAxisRef = payload.yValues;
        this.uploadedYAxisLen = payload.rows;
        this.uploadedYAxisRev = payload.revision;
      }
    }
  }

  private tryFullUploadR32F(
    payload: MatrixDataPayload,
    texCols: number,
    texRows: number,
    isDownsampled: boolean,
    uploadOrigin: number,
  ): boolean {
    const gl = this.gl;
    if (this.dataTexture === null) {
      this.dataTexture = this.createTextureOrThrow();
    }
    configureNearestClamp(gl, this.dataTexture);

    // Clear any stale GL error before testing R32F allocation
    gl.getError();

    let src: Float32Array;
    if (isDownsampled) {
      const count = texRows * texCols;
      const staging = this.ensureStagingF32(count);
      downsampleMatrix(payload, texRows, texCols, staging, "max");
      if (uploadOrigin !== 0) {
        for (let i = 0; i < count; i += 1) {
          staging[i] = staging[i]! - uploadOrigin;
        }
      }
      src = staging.length === count ? staging : staging.subarray(0, count);
    } else if (
      payload.values instanceof Float32Array &&
      payload.rowStride === payload.cols &&
      payload.offset === 0
    ) {
      // Zero-copy direct upload!
      src = payload.values;
    } else {
      const packed = this.packRowsF32(payload, 0, payload.rows, uploadOrigin);
      const count = payload.rows * payload.cols;
      src = packed.length === count ? packed : packed.subarray(0, count);
    }

    gl.texImage2D(GL_TEXTURE_2D, 0, GL_R32F, texCols, texRows, 0, GL_RED, GL_FLOAT, src);
    const err = gl.getError();
    return err === GL_NO_ERROR;
  }

  private fullUploadRg8(
    payload: MatrixDataPayload,
    texCols: number,
    texRows: number,
    isDownsampled: boolean,
    domain: ColorScalePreparedDomain,
  ): void {
    const gl = this.gl;
    if (this.dataTexture === null) {
      this.dataTexture = this.createTextureOrThrow();
    }
    configureNearestClamp(gl, this.dataTexture);

    let src: Uint8Array;
    const byteCount = texRows * texCols * 2;
    if (isDownsampled) {
      const count = texRows * texCols;
      const staging = this.ensureStagingF32(count);
      downsampleMatrix(payload, texRows, texCols, staging, "max");
      const packed = this.packDownsampledRg8(staging, count, domain);
      src = packed.length === byteCount ? packed : packed.subarray(0, byteCount);
    } else {
      const packed = this.packRowsRg8(payload, 0, payload.rows, domain);
      src = packed.length === byteCount ? packed : packed.subarray(0, byteCount);
    }

    gl.texImage2D(
      GL_TEXTURE_2D,
      0,
      GL_RG8,
      texCols,
      texRows,
      0,
      GL_RG,
      GL_UNSIGNED_BYTE,
      src,
    );
  }

  private uploadPartialRowSpan(
    payload: MatrixDataPayload,
    startRow: number,
    rowCount: number,
    domain: ColorScalePreparedDomain,
  ): void {
    const gl = this.gl;
    if (this.dataTexture === null || rowCount <= 0) {
      return;
    }
    gl.bindTexture(GL_TEXTURE_2D, this.dataTexture);
    gl.pixelStorei(GL_UNPACK_ALIGNMENT, 1);

    if (this.activePrecision === "r32f") {
      const cols = payload.cols;
      const packed = this.packRowsF32(payload, startRow, rowCount, this.uploadedOrigin);
      const count = rowCount * cols;
      const slice = packed.length === count ? packed : packed.subarray(0, count);
      gl.texSubImage2D(
        GL_TEXTURE_2D,
        0,
        0,
        startRow,
        cols,
        rowCount,
        GL_RED,
        GL_FLOAT,
        slice,
      );
    } else {
      const cols = payload.cols;
      const packed = this.packRowsRg8(payload, startRow, rowCount, domain);
      const byteCount = rowCount * cols * 2;
      const slice = packed.length === byteCount ? packed : packed.subarray(0, byteCount);
      gl.texSubImage2D(
        GL_TEXTURE_2D,
        0,
        0,
        startRow,
        cols,
        rowCount,
        GL_RG,
        GL_UNSIGNED_BYTE,
        slice,
      );
    }
  }

  sync(
    payload: MatrixDataPayload,
    domain: ColorScalePreparedDomain,
    requestedPrecision: HeatmapTexturePrecision,
  ): UploadedHeatmapTextureState {
    if (this.dataTexture === null) {
      this.dataTexture = this.createTextureOrThrow();
    }

    const isDownsampled = payload.cols > this.maxTexSize || payload.rows > this.maxTexSize;
    const texCols = Math.min(payload.cols, this.maxTexSize);
    const texRows = Math.min(payload.rows, this.maxTexSize);

    let desiredPrecision: HeatmapActiveTexturePrecision;
    if (requestedPrecision === "u8") {
      desiredPrecision = "rg8";
    } else if (requestedPrecision === "f32") {
      desiredPrecision = this.r32fRejected ? "rg8" : "r32f";
    } else {
      desiredPrecision = this.r32fRejected ? "rg8" : "r32f";
    }

    const rg8DomainSig =
      desiredPrecision === "rg8" ? computeRg8DomainSignature(domain) : "";

    const samePayload = payload === this.uploadedPayload;
    const sameDims = texCols === this.uploadedTexCols && texRows === this.uploadedTexRows;
    const samePrecision = desiredPrecision === this.uploadedPrecision;
    const sameDownsampled = isDownsampled === this.uploadedIsDownsampled;
    const rg8DomainChanged =
      desiredPrecision === "rg8" && rg8DomainSig !== this.uploadedRg8DomainSig;

    // Check if an R32F origin shift changed (e.g. toggling linear <-> log on Float64Array)
    const nextOriginInfo = this.computeUploadOrigin(payload, domain);
    const r32fLogModeChanged =
      desiredPrecision === "r32f" &&
      samePayload &&
      samePrecision &&
      ((domain.normMode === COLOR_SCALE_NORM_LOG && this.uploadedOrigin !== 0) ||
        (domain.normMode !== COLOR_SCALE_NORM_LOG &&
          payload.values instanceof Float64Array &&
          this.uploadedOrigin === 0 &&
          nextOriginInfo.uploadOrigin !== 0));

    if (texCols > 0 && texRows > 0) {
      const needsFullUpload =
        !samePayload ||
        !sameDims ||
        !samePrecision ||
        !sameDownsampled ||
        rg8DomainChanged ||
        r32fLogModeChanged ||
        this.uploadedRevision < 0;

      if (needsFullUpload) {
        if (desiredPrecision === "r32f") {
          const ok = this.tryFullUploadR32F(
            payload,
            texCols,
            texRows,
            isDownsampled,
            nextOriginInfo.uploadOrigin,
          );
          if (ok) {
            this.activePrecision = "r32f";
            this.uploadedPrecision = "r32f";
            this.uploadedOrigin = nextOriginInfo.uploadOrigin;
            this.uploadedShaderOriginOffset = nextOriginInfo.shaderOffset;
            this.uploadedRg8DomainSig = "";
          } else {
            this.r32fRejected = true;
            this.activePrecision = "rg8";
            this.uploadedPrecision = "rg8";
            this.uploadedOrigin = 0;
            this.uploadedShaderOriginOffset = 0;
            this.fullUploadRg8(payload, texCols, texRows, isDownsampled, domain);
            this.uploadedRg8DomainSig = computeRg8DomainSignature(domain);
          }
        } else {
          this.activePrecision = "rg8";
          this.uploadedPrecision = "rg8";
          this.uploadedOrigin = 0;
          this.uploadedShaderOriginOffset = 0;
          this.fullUploadRg8(payload, texCols, texRows, isDownsampled, domain);
          this.uploadedRg8DomainSig = rg8DomainSig;
        }
        this.uploadedPayload = payload;
        this.uploadedRevision = payload.revision;
        this.uploadedRowHead = payload.rowHead;
        this.uploadedTexCols = texCols;
        this.uploadedTexRows = texRows;
        this.uploadedIsDownsampled = isDownsampled;
      } else if (payload.revision !== this.uploadedRevision) {
        // Same payload, same dims, same precision, revision advanced
        const deltaRev = payload.revision - this.uploadedRevision;
        let dirtyStart = payload.dirtyRowStart;
        let dirtyCount = payload.dirtyRowCount;

        // Detect multi-row appendMatrixRow streaming between renders
        if (
          !isDownsampled &&
          deltaRev > 1 &&
          deltaRev < payload.rows &&
          payload.dirtyRowCount === 1 &&
          payload.rowHead === (this.uploadedRowHead + deltaRev) % payload.rows
        ) {
          dirtyStart = this.uploadedRowHead;
          dirtyCount = deltaRev;
        } else if (deltaRev > 1 && payload.dirtyRowCount === 1 && deltaRev >= payload.rows) {
          dirtyStart = 0;
          dirtyCount = payload.rows;
        }

        if (!isDownsampled && dirtyCount > 0 && dirtyCount < payload.rows) {
          const endRow = dirtyStart + dirtyCount;
          if (endRow <= payload.rows) {
            this.uploadPartialRowSpan(payload, dirtyStart, dirtyCount, domain);
          } else {
            const firstCount = payload.rows - dirtyStart;
            const wrapCount = endRow - payload.rows;
            this.uploadPartialRowSpan(payload, dirtyStart, firstCount, domain);
            this.uploadPartialRowSpan(payload, 0, wrapCount, domain);
          }
        } else if (dirtyCount > 0) {
          if (this.activePrecision === "r32f") {
            this.tryFullUploadR32F(
              payload,
              texCols,
              texRows,
              isDownsampled,
              this.uploadedOrigin,
            );
          } else {
            this.fullUploadRg8(payload, texCols, texRows, isDownsampled, domain);
          }
        }
        this.uploadedRevision = payload.revision;
        this.uploadedRowHead = payload.rowHead;
      }
    }

    this.syncAxisTextures(payload, isDownsampled);

    // Compute axis mapping parameters for shader
    let xAxisKind: 0 | 1 = payload.xAxisKind;
    let yAxisKind: 0 | 1 = payload.yAxisKind;
    let xStart = payload.xStart;
    let xStep = payload.xStep;
    let yStart = payload.yStart;
    let yStep = payload.yStep;

    if (isDownsampled && payload.cols > 0 && payload.rows > 0) {
      xAxisKind = 0;
      yAxisKind = 0;
      const xFirst =
        payload.xAxisKind === MATRIX_AXIS_MONOTONIC && payload.xValues !== null
          ? payload.xValues[0]!
          : payload.xStart;
      const xLast =
        payload.xAxisKind === MATRIX_AXIS_MONOTONIC && payload.xValues !== null
          ? payload.xValues[payload.cols - 1]!
          : payload.xStart + (payload.cols - 1) * payload.xStep;
      const yFirst =
        payload.yAxisKind === MATRIX_AXIS_MONOTONIC && payload.yValues !== null
          ? payload.yValues[0]!
          : payload.yStart;
      const yLast =
        payload.yAxisKind === MATRIX_AXIS_MONOTONIC && payload.yValues !== null
          ? payload.yValues[payload.rows - 1]!
          : payload.yStart + (payload.rows - 1) * payload.yStep;

      xStep = texCols > 1 ? (xLast - xFirst) / (texCols - 1) : 1;
      xStart = xFirst;
      yStep = texRows > 1 ? (yLast - yFirst) / (texRows - 1) : 1;
      yStart = yFirst;
    }

    return {
      dataTexture: this.dataTexture,
      xAxisTexture: xAxisKind === MATRIX_AXIS_MONOTONIC ? this.xAxisTexture : null,
      yAxisTexture: yAxisKind === MATRIX_AXIS_MONOTONIC ? this.yAxisTexture : null,
      activePrecision: this.activePrecision,
      texCols,
      texRows,
      isDownsampled,
      xAxisKind,
      yAxisKind,
      xStart,
      xStep,
      yStart,
      yStep,
      uploadOrigin: this.uploadedOrigin,
      shaderValueOriginOffset: this.uploadedShaderOriginOffset,
    };
  }
}
