import {
  commitPayloadRevision,
  createSpectrumDataPayload,
  type SpectrumDataPayload,
} from "@nmdevs/trace-kit-core";

/** Maximum pre-allocated capacity of the Stress-Test Lab payload pool. */
export const STRESS_LAB_MAX_SAMPLES = 1_000_000;

/** Canonical sample-count presets exercised by the Stress-Test Lab. */
export const STRESS_LAB_SAMPLE_PRESETS = [10_000, 100_000, 500_000, 1_000_000] as const;

/** Base optical wavelength origin in nm (C-band telecom center). */
export const STRESS_LAB_X_ORIGIN_NM = 1550.0;

/** Default relative wavelength span in nm. */
export const STRESS_LAB_X_SPAN_NM = 20.0;

/** Supported deterministic physical optical line-shape presets. */
export type OpticalPresetId = "lorentzian" | "fano" | "fabry-perot" | "gaussian";

/** Ordered list of all supported optical line-shape presets. */
export const OPTICAL_PRESET_IDS: readonly OpticalPresetId[] = [
  "lorentzian",
  "fano",
  "fabry-perot",
  "gaussian",
];

/** Type guard for `OpticalPresetId`. */
export function isOpticalPresetId(value: string): value is OpticalPresetId {
  return (
    value === "lorentzian" ||
    value === "fano" ||
    value === "fabry-perot" ||
    value === "gaussian"
  );
}

/** Configuration parameters for the optical line-shape generators. */
export interface OpticalGeneratorParams {
  /** 32-bit unsigned integer seed for the deterministic mulberry32 PRNG. */
  readonly seed: number;
  /** Relative X-axis span in nm (starting at 0 relative to xOrigin). Default: 20.0. */
  readonly spanNm?: number;
  /** Peak amplitude of additive uniform noise in [-noiseFloor, +noiseFloor). Default: 0.015. */
  readonly noiseFloor?: number;
  /** Center offset within the span in nm. Default: 10.0. */
  readonly centerOffsetNm?: number;
  /** Full width at half maximum (Gamma) in nm for Lorentzian/Fano. Default: 1.2. */
  readonly fwhmNm?: number;
  /** Peak amplitude scale factor. Default: 1.0. */
  readonly amplitude?: number;
  /** Fano asymmetry parameter q (q !== 0). Default: 2.5. */
  readonly fanoQ?: number;
  /** Fabry-Perot free spectral range in nm. Default: 2.0. */
  readonly fsrNm?: number;
  /** Fabry-Perot coefficient of finesse F_c. Default: 40.0. */
  readonly finesseCoeff?: number;
  /** Gaussian comb peak standard deviation sigma in nm. Default: 0.55. */
  readonly gaussianSigmaNm?: number;
}

/** Default parameter values used when optional fields are omitted. */
export const DEFAULT_OPTICAL_GENERATOR_PARAMS: Readonly<Required<OpticalGeneratorParams>> = {
  seed: 0x2f6e_2b1d,
  spanNm: STRESS_LAB_X_SPAN_NM,
  noiseFloor: 0.015,
  centerOffsetNm: 10.0,
  fwhmNm: 1.2,
  amplitude: 1.0,
  fanoQ: 2.5,
  fsrNm: 2.0,
  finesseCoeff: 40.0,
  gaussianSigmaNm: 0.55,
};

/** Advances a mulberry32-shaped 32-bit state and returns the next uint32 output. */
function nextUint32(state: number): number {
  let t = (state + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/**
 * Writes a symmetric Lorentzian resonance peak into caller-owned buffers:
 * `u = (x - x0) / (Gamma / 2)`, `L(x) = A / (1 + u^2) + noise`.
 * Pure `+ - * /` arithmetic, zero heap allocations.
 */
export function generateLorentzianProfile(
  xBuffer: Float32Array,
  yBuffer: Float32Array,
  sampleCount: number,
  params?: OpticalGeneratorParams,
): number {
  const count = Math.max(0, Math.min(sampleCount, xBuffer.length, yBuffer.length));
  if (count === 0) return 0;

  const spanNm = params?.spanNm ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.spanNm;
  const center = params?.centerOffsetNm ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.centerOffsetNm;
  const fwhm = Math.max(1e-6, params?.fwhmNm ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.fwhmNm);
  const amplitude = params?.amplitude ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.amplitude;
  const noiseFloor = params?.noiseFloor ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.noiseFloor;
  const invHalfWidth = 2.0 / fwhm;
  const invDenom = count > 1 ? spanNm / (count - 1) : 0;
  const noiseScale = 2.0 * noiseFloor;
  let prngState = (params?.seed ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.seed) >>> 0;

  for (let i = 0; i < count; i += 1) {
    const x = i * invDenom;
    const u = (x - center) * invHalfWidth;
    const lineshape = amplitude / (1.0 + u * u);

    prngState = nextUint32(prngState);
    const noise = (prngState / 4_294_967_296 - 0.5) * noiseScale;

    xBuffer[i] = x;
    yBuffer[i] = lineshape + noise;
  }

  return count;
}

/**
 * Writes an asymmetric Fano interference resonance profile into caller-owned buffers:
 * `eps = (x - x0) / (Gamma / 2)`, `F(x) = A * (q + eps)^2 / ((1 + q^2) * (1 + eps^2)) + noise`.
 * Pure `+ - * /` arithmetic, zero heap allocations.
 */
export function generateFanoProfile(
  xBuffer: Float32Array,
  yBuffer: Float32Array,
  sampleCount: number,
  params?: OpticalGeneratorParams,
): number {
  const count = Math.max(0, Math.min(sampleCount, xBuffer.length, yBuffer.length));
  if (count === 0) return 0;

  const spanNm = params?.spanNm ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.spanNm;
  const center = params?.centerOffsetNm ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.centerOffsetNm;
  const fwhm = Math.max(1e-6, params?.fwhmNm ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.fwhmNm);
  const amplitude = params?.amplitude ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.amplitude;
  const q = params?.fanoQ ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.fanoQ;
  const noiseFloor = params?.noiseFloor ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.noiseFloor;
  const invHalfWidth = 2.0 / fwhm;
  const normFactor = amplitude / (1.0 + q * q);
  const invDenom = count > 1 ? spanNm / (count - 1) : 0;
  const noiseScale = 2.0 * noiseFloor;
  let prngState = (params?.seed ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.seed) >>> 0;

  for (let i = 0; i < count; i += 1) {
    const x = i * invDenom;
    const eps = (x - center) * invHalfWidth;
    const num = q + eps;
    const lineshape = (normFactor * (num * num)) / (1.0 + eps * eps);

    prngState = nextUint32(prngState);
    const noise = (prngState / 4_294_967_296 - 0.5) * noiseScale;

    xBuffer[i] = x;
    yBuffer[i] = lineshape + noise;
  }

  return count;
}

/**
 * Writes a periodic Fabry-Perot Airy resonance comb into caller-owned buffers:
 * `phi = pi * (x - x0) / FSR`, `T(x) = A / (1 + F_c * sin^2(phi)) + noise`.
 * Zero heap allocations.
 */
export function generateFabryPerotProfile(
  xBuffer: Float32Array,
  yBuffer: Float32Array,
  sampleCount: number,
  params?: OpticalGeneratorParams,
): number {
  const count = Math.max(0, Math.min(sampleCount, xBuffer.length, yBuffer.length));
  if (count === 0) return 0;

  const spanNm = params?.spanNm ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.spanNm;
  const center = params?.centerOffsetNm ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.centerOffsetNm;
  const fsr = Math.max(1e-6, params?.fsrNm ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.fsrNm);
  const finesseCoeff = Math.max(
    0,
    params?.finesseCoeff ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.finesseCoeff,
  );
  const amplitude = params?.amplitude ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.amplitude;
  const noiseFloor = params?.noiseFloor ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.noiseFloor;
  const phaseScale = Math.PI / fsr;
  const invDenom = count > 1 ? spanNm / (count - 1) : 0;
  const noiseScale = 2.0 * noiseFloor;
  let prngState = (params?.seed ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.seed) >>> 0;

  for (let i = 0; i < count; i += 1) {
    const x = i * invDenom;
    const s = Math.sin((x - center) * phaseScale);
    const lineshape = amplitude / (1.0 + finesseCoeff * s * s);

    prngState = nextUint32(prngState);
    const noise = (prngState / 4_294_967_296 - 0.5) * noiseScale;

    xBuffer[i] = x;
    yBuffer[i] = lineshape + noise;
  }

  return count;
}

/**
 * Writes a 5-peak multi-Gaussian optical comb into caller-owned buffers using scalar peak
 * constants (zero heap allocations inside the loop).
 */
export function generateGaussianProfile(
  xBuffer: Float32Array,
  yBuffer: Float32Array,
  sampleCount: number,
  params?: OpticalGeneratorParams,
): number {
  const count = Math.max(0, Math.min(sampleCount, xBuffer.length, yBuffer.length));
  if (count === 0) return 0;

  const spanNm = params?.spanNm ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.spanNm;
  const sigma = Math.max(
    1e-6,
    params?.gaussianSigmaNm ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.gaussianSigmaNm,
  );
  const amplitude = params?.amplitude ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.amplitude;
  const noiseFloor = params?.noiseFloor ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.noiseFloor;
  const invTwoSigmaSq = 1.0 / (2.0 * sigma * sigma);
  const invDenom = count > 1 ? spanNm / (count - 1) : 0;
  const noiseScale = 2.0 * noiseFloor;

  // Scalar peak centers and amplitudes (zero array allocation in hot loop).
  const c0 = spanNm * 0.14;
  const c1 = spanNm * 0.32;
  const c2 = spanNm * 0.5;
  const c3 = spanNm * 0.68;
  const c4 = spanNm * 0.86;
  const a0 = amplitude * 0.72;
  const a1 = amplitude * 0.9;
  const a2 = amplitude * 1.0;
  const a3 = amplitude * 0.85;
  const a4 = amplitude * 0.68;

  let prngState = (params?.seed ?? DEFAULT_OPTICAL_GENERATOR_PARAMS.seed) >>> 0;

  for (let i = 0; i < count; i += 1) {
    const x = i * invDenom;
    const d0 = x - c0;
    const d1 = x - c1;
    const d2 = x - c2;
    const d3 = x - c3;
    const d4 = x - c4;

    const lineshape =
      a0 * Math.exp(-(d0 * d0) * invTwoSigmaSq) +
      a1 * Math.exp(-(d1 * d1) * invTwoSigmaSq) +
      a2 * Math.exp(-(d2 * d2) * invTwoSigmaSq) +
      a3 * Math.exp(-(d3 * d3) * invTwoSigmaSq) +
      a4 * Math.exp(-(d4 * d4) * invTwoSigmaSq);

    prngState = nextUint32(prngState);
    const noise = (prngState / 4_294_967_296 - 0.5) * noiseScale;

    xBuffer[i] = x;
    yBuffer[i] = lineshape + noise;
  }

  return count;
}

/** Dispatches to the selected zero-GC optical line-shape generator. */
export function generateOpticalPreset(
  preset: OpticalPresetId,
  xBuffer: Float32Array,
  yBuffer: Float32Array,
  sampleCount: number,
  params?: OpticalGeneratorParams,
): number {
  switch (preset) {
    case "lorentzian":
      return generateLorentzianProfile(xBuffer, yBuffer, sampleCount, params);
    case "fano":
      return generateFanoProfile(xBuffer, yBuffer, sampleCount, params);
    case "fabry-perot":
      return generateFabryPerotProfile(xBuffer, yBuffer, sampleCount, params);
    case "gaussian":
      return generateGaussianProfile(xBuffer, yBuffer, sampleCount, params);
  }
}

/** Reusable pre-allocated 1M-sample payload pool for `/stress-test-lab`. */
export interface StressLabBufferPool {
  readonly payload: SpectrumDataPayload;
  readonly maxSamples: number;
  /** Regenerates data in place and commits the payload revision with zero buffer reallocation. */
  populate(
    preset: OpticalPresetId,
    sampleCount: number,
    params?: OpticalGeneratorParams,
  ): number;
}

/**
 * Allocates a single reusable `SpectrumDataPayload` at `maxSamples` capacity (default `1_000_000`).
 * Every `populate()` call writes directly into `payload.x` / `payload.y` and commits the revision,
 * preserving strict `===` identity of the underlying TypedArrays across all regenerations.
 */
export function createStressLabBufferPool(
  maxSamples: number = STRESS_LAB_MAX_SAMPLES,
): StressLabBufferPool {
  const safeCapacity = Math.max(1, Math.floor(maxSamples));
  const payload = createSpectrumDataPayload({
    capacity: safeCapacity,
    xOrigin: STRESS_LAB_X_ORIGIN_NM,
    xUnit: "nm",
    yUnit: "a.u.",
  });

  return {
    payload,
    maxSamples: safeCapacity,
    populate(preset, sampleCount, params) {
      const clamped = Math.max(1, Math.min(safeCapacity, Math.floor(sampleCount)));
      generateOpticalPreset(preset, payload.x, payload.y, clamped, params);
      commitPayloadRevision(payload, clamped);
      return clamped;
    },
  };
}
