import { describe, expect, it } from "vitest";

import {
  createFinding,
  groupFinding,
  normalizeImpact,
  scoreFindings,
  sortFindings,
  topFixes,
} from "../src/core/finding.js";

function f(
  partial: Partial<Parameters<typeof createFinding>[0]> & {
    id: string;
    impact: "high" | "medium" | "low";
    effort: "1 minute" | "10 minutes" | "1 hour";
    confidence?: "measured" | "verified" | "heuristic";
  },
) {
  return createFinding({
    severity: "warn",
    title: partial.id,
    evidence: "e",
    why: "why",
    fix: `fix-${partial.id}`,
    confidence: partial.confidence ?? "verified",
    ...partial,
  });
}

describe("findings helpers", () => {
  it("sorts by impact then effort", () => {
    const findings = [
      f({ id: "a", impact: "low", effort: "1 hour" }),
      f({ id: "b", impact: "high", effort: "1 minute" }),
      f({ id: "c", impact: "medium", effort: "10 minutes" }),
    ];
    expect(sortFindings(findings).map((x) => x.id)).toEqual(["b", "c", "a"]);
    expect(topFixes(findings, 2)).toEqual(["fix-b", "fix-c"]);
  });

  it("caps heuristic high impact at medium and never Quick wins", () => {
    expect(normalizeImpact("high", "heuristic")).toBe("medium");
    expect(normalizeImpact("high", "measured")).toBe("high");
    const finding = f({
      id: "h",
      impact: "high",
      effort: "1 minute",
      confidence: "heuristic",
    });
    expect(finding.impact).toBe("medium");
    expect(groupFinding(finding)).toBe("nice-to-have");
  });

  it("does not score nice-to-have or not-relevant", () => {
    const findings = [
      f({ id: "q", impact: "high", effort: "1 minute", severity: "critical" }),
      f({ id: "n", impact: "low", effort: "1 hour", severity: "info" }),
      createFinding({
        id: "nr",
        severity: "info",
        title: "nr",
        evidence: "e",
        why: "why",
        fix: "fix",
        effort: "1 hour",
        impact: "low",
        confidence: "heuristic",
        relevant: false,
        notRelevantReason: "not a web app",
      }),
    ];
    expect(scoreFindings([])).toBe(100);
    const scored = scoreFindings(findings);
    expect(scored).toBeLessThan(100);
    // nice-to-have + not-relevant do not further reduce vs quick-win alone
    const quickWin = findings[0];
    expect(quickWin).toBeDefined();
    if (!quickWin) {
      throw new Error("expected quick-win finding");
    }
    expect(scored).toBe(scoreFindings([quickWin]));
  });
});
