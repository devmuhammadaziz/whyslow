import { describe, expect, it } from "vitest";

import { createFinding, scoreFindings, sortFindings, topFixes } from "../src/core/finding.js";

describe("findings helpers", () => {
  it("sorts by impact then savings weight then severity", () => {
    const findings = [
      createFinding({
        id: "a",
        severity: "info",
        title: "a",
        evidence: "e",
        fix: "fa",
        savingsMs: 1000,
      }),
      createFinding({
        id: "b",
        severity: "critical",
        title: "b",
        evidence: "e",
        fix: "fb",
        savingsMs: 5000,
      }),
      createFinding({
        id: "c",
        severity: "warn",
        title: "c",
        evidence: "e",
        fix: "fc",
        savingsMs: 5000,
      }),
    ];

    expect(sortFindings(findings).map((f) => f.id)).toEqual(["b", "c", "a"]);
    expect(topFixes(findings, 2)).toEqual(["fb", "fc"]);
  });

  it("scores between 0 and 100", () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      createFinding({
        id: `f${String(i)}`,
        severity: "critical",
        title: "t",
        evidence: "e",
        fix: "f",
        savingsMs: 20_000,
      }),
    );
    expect(scoreFindings([])).toBe(100);
    expect(scoreFindings(many)).toBe(0);
  });
});
