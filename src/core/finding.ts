import { z } from "zod";

import { formatDuration } from "../ui/format.js";

export const severitySchema = z.enum(["critical", "warn", "info"]);
export type Severity = z.infer<typeof severitySchema>;

export const findingSchema = z.object({
  id: z.string().min(1),
  severity: severitySchema,
  title: z.string().min(1),
  evidence: z.string().min(1),
  fix: z.string().min(1),
  estimatedSavings: z.string().min(1),
  savingsMs: z.number().nonnegative(),
});

export type Finding = z.infer<typeof findingSchema>;

export interface CreateFindingInput {
  id: string;
  severity: Severity;
  title: string;
  evidence: string;
  fix: string;
  savingsMs: number;
}

export function createFinding(input: CreateFindingInput): Finding {
  const finding: Finding = {
    id: input.id,
    severity: input.severity,
    title: input.title,
    evidence: input.evidence,
    fix: input.fix,
    estimatedSavings: `~${formatDuration(input.savingsMs)}`,
    savingsMs: input.savingsMs,
  };
  return findingSchema.parse(finding);
}

export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((a, b) => {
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
    const savingsPenalty = Math.min(20, Math.round(finding.savingsMs / 2500));
    score -= severityPenalty + savingsPenalty;
  }
  return Math.max(0, Math.min(100, score));
}

export function topFixes(findings: Finding[], limit = 3): string[] {
  return sortFindings(findings)
    .slice(0, limit)
    .map((f) => f.fix);
}
