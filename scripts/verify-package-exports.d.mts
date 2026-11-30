export interface PublishablePackageInfo {
  readonly dir: string;
  readonly absDir: string;
  readonly name: string;
  readonly version: string;
  readonly manifest: Record<string, unknown>;
}

export interface PackedTarball {
  readonly tgzPath: string;
  readonly tarballBuffer: Buffer;
  readonly entries: readonly string[];
  readonly extractedDir: string;
  readonly extractedPackageDir: string;
  readonly packedManifest: Record<string, unknown>;
}

export interface PublintAuditResult {
  readonly ok: boolean;
  readonly pkgName: string;
  readonly issueCount: number;
  readonly violations: readonly string[];
}

export interface AttwAuditResult {
  readonly ok: boolean;
  readonly pkgName: string;
  readonly entrypointCount: number;
  readonly problemCount: number;
  readonly violations: readonly string[];
}

export interface ExtractedTarballInfo {
  readonly name: string;
  readonly extractedPackageDir: string;
}

export interface ConsumerSmokeChecks {
  readonly esm: boolean;
  readonly cjs: boolean;
  readonly tscNode16: boolean;
  readonly tscBundler: boolean;
  readonly coreNoNodeTypes: boolean;
  readonly ssr: boolean;
}

export interface ConsumerSmokeResult {
  readonly ok: boolean;
  readonly checks: ConsumerSmokeChecks;
  readonly violations: readonly string[];
}

export interface ExportsGateReport {
  readonly ok: boolean;
  readonly packageCount: number;
  readonly entrypointCount: number;
  readonly publintIssueCount: number;
  readonly attwProblemCount: number;
  readonly consumerSmokePassed: boolean;
  readonly violations: readonly string[];
  readonly summaryLine: string;
}

export function discoverPublishablePackages(repoRoot?: string): PublishablePackageInfo[];

export function packWorkspacePackage(pkgDir: string, destDir: string): PackedTarball;

export function auditTarballEntries(pkgName: string, entries: readonly string[]): string[];

export function auditWorkspaceRootAndChangeset(repoRoot?: string): string[];

export function verifyUseClientDirective(fileLabel: string, sourceText: string): string[];

export function auditPackageManifest(
  pkgName: string,
  packedManifest: Record<string, unknown>,
  extractedPackageDir: string,
): string[];

export function runPublintOnTarball(
  extractedPkgDir: string,
  pkgName: string,
): Promise<PublintAuditResult>;

export function runAttwOnTarball(
  tgzBuffer: Uint8Array,
  pkgName: string,
  expectedEntrypointCount: number,
): Promise<AttwAuditResult>;

export function runIsolatedConsumerSmoke(
  repoRoot: string,
  extractedTarballs: readonly ExtractedTarballInfo[],
): ConsumerSmokeResult;

export function runExportsVerificationGate(repoRoot?: string): Promise<ExportsGateReport>;
