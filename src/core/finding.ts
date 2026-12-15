import { z } from "zod";

export const severitySchema = z.enum(["critical", "warn", "info"]);
export type Severity = z.infer<typeof severitySchema>;

export const impactSchema = z.enum(["high", "medium", "low"]);
export type Impact = z.infer<typeof impactSchema>;

export const confidenceSchema = z.enum(["measured", "verified", "heuristic"]);
export type Confidence = z.infer<typeof confidenceSchema>;

export const effortSchema = z.enum(["1 minute", "10 minutes", "1 hour"]);
export type Effort = z.infer<typeof effortSchema>;

export const findingGroupSchema = z.enum([
  "quick-wins",
  "worth-doing",
  "nice-to-have",
  "not-relevant",
]);
export type FindingGroup = z.infer<typeof findingGroupSchema>;

export const findingSchema = z.object({
  id: z.string().min(1),
  severity: severitySchema,
  title: z.string().min(1),
  evidence: z.string().min(1),
  why: z.string().min(1),
  fix: z.string().min(1),
  fixSnippet: z.string().optional(),
  effort: effortSchema,
  impact: impactSchema,
  confidence: confidenceSchema,
  doNotApplyWhen: z.string().min(1),
  relevant: z.boolean(),
  notRelevantReason: z.string().optional(),
  /** Internal sort weight only. */
  savingsMs: z.number().nonnegative(),
});

export type Finding = z.infer<typeof findingSchema>;

export interface CreateFindingInput {
  id: string;
  severity: Severity;
  title: string;
  evidence: string;
  why: string;
  fix: string;
  fixSnippet?: string;
  effort: Effort;
  impact: Impact;
  confidence: Confidence;
  /** When this advice must NOT be applied. Defaults to a safe verify message. */
  doNotApplyWhen?: string;
  relevant?: boolean;
  notRelevantReason?: string;
  savingsMs?: number;
}

const IMPACT_WEIGHT: Record<Impact, number> = { high: 10_000, medium: 5_000, low: 1_000 };

/**
 * Heuristic findings cannot claim high impact — cap at medium.
 */
export function normalizeImpact(impact: Impact, confidence: Confidence): Impact {
  if (confidence === "heuristic" && impact === "high") {
    return "medium";
  }
  return impact;
}

export function createFinding(input: CreateFindingInput): Finding {
  if (!input.evidence.trim()) {
    throw new Error(`Finding "${input.id}" rejected: evidence is required`);
  }
  const doNotApplyWhen =
    input.doNotApplyWhen?.trim() ||
    "Verify this applies to your stack and monorepo layout before changing production code.";
  const confidence = input.confidence;
  const impact = normalizeImpact(input.impact, confidence);
  const finding: Finding = {
    id: input.id,
    severity: input.severity,
    title: input.title,
    evidence: input.evidence,
    why: input.why,
    fix: input.fix,
    ...(input.fixSnippet ? { fixSnippet: input.fixSnippet } : {}),
    effort: input.effort,
    impact,
    confidence,
    doNotApplyWhen,
    relevant: input.relevant ?? true,
    ...(input.notRelevantReason ? { notRelevantReason: input.notRelevantReason } : {}),
    savingsMs: input.savingsMs ?? IMPACT_WEIGHT[impact],
  };
  return findingSchema.parse(finding);
}

/** Default display: measured + verified only (heuristics are "ideas"). */
export function isDefaultVisibleFinding(finding: Finding): boolean {
  return finding.confidence === "measured" || finding.confidence === "verified";
}

export function isHeuristicFinding(finding: Finding): boolean {
  return finding.confidence === "heuristic";
}

export function groupFinding(finding: Finding): FindingGroup {
  if (!finding.relevant) {
    return "not-relevant";
  }
  // Heuristics never appear under Quick wins
  if (finding.confidence === "heuristic") {
    return "nice-to-have";
  }
  if (finding.impact === "high" && finding.effort === "1 minute") {
    return "quick-wins";
  }
  if (finding.impact === "high" && finding.effort === "10 minutes") {
    return "quick-wins";
  }
  if (finding.impact === "medium") {
    return "worth-doing";
  }
  return "nice-to-have";
}

export function sortFindings(findings: Finding[]): Finding[] {
  const impactRank: Record<Impact, number> = { high: 0, medium: 1, low: 2 };
  const effortRank: Record<Effort, number> = {
    "1 minute": 0,
    "10 minutes": 1,
    "1 hour": 2,
  };
  return [...findings].sort((a, b) => {
    if (impactRank[a.impact] !== impactRank[b.impact]) {
      return impactRank[a.impact] - impactRank[b.impact];
    }
    if (effortRank[a.effort] !== effortRank[b.effort]) {
      return effortRank[a.effort] - effortRank[b.effort];
    }
    return b.savingsMs - a.savingsMs;
  });
}

/**
 * Score only verified findings in Quick wins / Worth doing.
 * Measured, heuristic, ideas, and not-applicable never lower the score.
 */
export function scoreFindings(findings: Finding[]): number {
  let score = 100;
  for (const finding of findings) {
    if (finding.confidence !== "verified") {
      continue;
    }
    const group = groupFinding(finding);
    if (group === "nice-to-have" || group === "not-relevant") {
      continue;
    }
    const severityPenalty =
      finding.severity === "critical" ? 12 : finding.severity === "warn" ? 7 : 3;
    const impactPenalty = finding.impact === "high" ? 8 : 4;
    score -= severityPenalty + impactPenalty;
  }
  return Math.max(0, Math.min(100, score));
}

export function scoreExplanation(): string {
  return "Score = 100 − penalties from verified Quick wins / Worth doing only. Measured, heuristic, and not-relevant never lower the score.";
}

export function topFixes(findings: Finding[], limit = 3): string[] {
  return sortFindings(
    findings.filter(
      (f) => f.relevant && f.confidence === "verified" && groupFinding(f) !== "not-relevant",
    ),
  )
    .slice(0, limit)
    .map((f) => f.fix);
}
