export interface VerifyStackblitzTemplatesOptions {
  readonly repoRoot?: string;
  readonly templatesDir?: string;
  readonly expectedTemplates?: readonly string[];
}

export interface TemplateVerificationDetail {
  readonly template: string;
  readonly verifiedImportCount: number;
  readonly verifiedSymbolCount: number;
  readonly violations: readonly string[];
}

export interface StackblitzTemplatesGateReport {
  readonly ok: boolean;
  readonly templateCount: number;
  readonly verifiedTemplates: readonly string[];
  readonly totalVerifiedSymbols: number;
  readonly details: readonly TemplateVerificationDetail[];
  readonly violations: readonly string[];
  readonly summaryLine: string;
}

export function verifyStackblitzTemplates(
  options?: VerifyStackblitzTemplatesOptions,
): Promise<StackblitzTemplatesGateReport>;
