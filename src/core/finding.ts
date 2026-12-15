import { z } from "zod";

export const severitySchema = z.enum(["critical", "warn", "info"]);
export type Severity = z.infer<typeof severitySchema>;

export const impactSchema = z.enum(["high", "medium", "low"]);
export type Impact = z.infer<typeof impactSchema>;

export const findingSchema = z.object({
  id: z.string().min(1),
  severity: severitySchema,
  title: z.string().min(1),
  evidence: z.string().min(1),
  fix: z.string().min(1),
  /** Qualitative impact — never an unmeasured time estimate. */
  impact: impactSchema,
  /** Internal sort weight only; not shown as a time claim. */
  savingsMs: z.number().nonnegative(),
});

export type Finding = z.infer<typeof findingSchema>;

export interface CreateFindingInput {
  id: string;
  severity: Severity;
  title: string;
  evidence: string;
  fix: string;
  /** Preferred: explicit impact. Else derived from savingsMs weight. */
  impact?: Impact;
  savingsMs: number;
}

export function impactFromWeight(savingsMs: number): Impact {
  if (savingsMs >= 10_000) {
    return "high";
  }
  if (savingsMs >= 5_000) {
    return "medium";
  }
  return "low";
}

export function createFinding(input: CreateFindingInput): Finding {
  const finding: Finding = {
    id: input.id,
    severity: input.severity,
    title: input.title,
    evidence: input.evidence,
    fix: input.fix,
    impact: input.impact ?? impactFromWeight(input.savingsMs),
    savingsMs: input.savingsMs,
  };
  return findingSchema.parse(finding);
}

export function sortFindings(findings: Finding[]): Finding[] {
  const impactRank: Record<Impact, number> = { high: 0, medium: 1, low: 2 };
  return [...findings].sort((a, b) => {
    if (impactRank[a.impact] !== impactRank[b.impact]) {
      return impactRank[a.impact] - impactRank[b.impact];
    }
    if (b.savingsMs !== a.savingsMs) {
      return b.savingsMs - a.savingsMs;
    }
    const rank = { critical: 0, warn: 1, info: 2 };
    return rank[a.severity] - rank[b.severity];
  });
}

/**
 * Score 0–100: start at 100 and subtract weighted penalties.
 */
export function scoreFindings(findings: Finding[]): number {
  let score = 100;
  for (const finding of findings) {
    const severityPenalty =
      finding.severity === "critical" ? 12 : finding.severity === "warn" ? 7 : 3;
    const impactPenalty = finding.impact === "high" ? 10 : finding.impact === "medium" ? 5 : 2;
    score -= severityPenalty + impactPenalty;
  }
  return Math.max(0, Math.min(100, score));
}

export function topFixes(findings: Finding[], limit = 3): string[] {
  return sortFindings(findings)
    .slice(0, limit)
    .map((f) => f.fix);
}
