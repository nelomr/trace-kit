export interface TreeshakingSlice {
  readonly id: string;
  readonly description: string;
  readonly entrySource: string;
  readonly external: readonly string[];
  readonly maxGzipBytes: number;
  readonly requiredOutputPatterns: readonly string[];
  readonly requiredInputPatterns: readonly string[];
  readonly forbiddenOutputPatterns: readonly string[];
  readonly forbiddenInputPatterns: readonly string[];
}

export interface TreeshakingBuildResult {
  readonly sliceId: string;
  readonly code: string;
  readonly rawBytes: number;
  readonly gzipBytes: number;
  readonly warnings: readonly string[];
  readonly metafileInputs: readonly string[];
  readonly contributingInputs: readonly string[];
  readonly externalImports: readonly string[];
}

export interface TreeshakingSliceEvaluation {
  readonly sliceId: string;
  readonly description: string;
  readonly rawBytes: number;
  readonly gzipBytes: number;
  readonly maxGzipBytes: number;
  readonly warnings: readonly string[];
  readonly ok: boolean;
  readonly violations: readonly string[];
}

export interface TreeshakingGateReport {
  readonly ok: boolean;
  readonly exitCode: number;
  readonly results: readonly TreeshakingSliceEvaluation[];
  readonly failures: readonly string[];
}

export const TREESHAKING_SLICES: readonly TreeshakingSlice[];

export function bundleTreeshakingSlice(
  resolveDir: string,
  slice: TreeshakingSlice,
): Promise<TreeshakingBuildResult>;

export function evaluateTreeshakingSlice(
  buildResult: TreeshakingBuildResult,
  slice: TreeshakingSlice,
): TreeshakingSliceEvaluation;

export function runTreeshakingSlices(
  resolveDir: string,
  slices?: readonly TreeshakingSlice[],
): Promise<TreeshakingGateReport>;

export function runTreeshakingGate(
  repoRoot: string,
  slices?: readonly TreeshakingSlice[],
): Promise<TreeshakingGateReport>;

export function formatTreeshakingReport(report: TreeshakingGateReport): string;
