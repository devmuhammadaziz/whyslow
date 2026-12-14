import { describe, expect, it } from "vitest";

import { diffRuns, formatSigned } from "../src/core/compare-runs.js";
import type { RunRecord } from "../src/core/history.js";

function run(partial: Partial<RunRecord> & Pick<RunRecord, "id" | "totalMs" | "steps">): RunRecord {
  return {
    timestamp: "2024-01-01T00:00:00.000Z",
    command: "build",
    gitCommit: null,
    ...partial,
  };
}

describe("diffRuns", () => {
  it("marks regressions over 20% and improvements", () => {
    const before = run({
      id: "a",
      totalMs: 1000,
      steps: [
        { label: "type-check", durationMs: 400 },
        { label: "bundle", durationMs: 600 },
      ],
    });
    const after = run({
      id: "b",
      totalMs: 1500,
      steps: [
        { label: "type-check", durationMs: 900 },
        { label: "bundle", durationMs: 450 },
      ],
    });

    const result = diffRuns(before, after, 20);
    const typecheck = result.steps.find((s) => s.label === "type-check");
    const bundle = result.steps.find((s) => s.label === "bundle");
    expect(typecheck?.kind).toBe("regression");
    expect(bundle?.kind).toBe("improvement");
    expect(result.verdict).toMatch(/REGRESSION/i);
    expect(result.maxRegressionPercent).toBeGreaterThanOrEqual(20);
  });

  it("formats signed durations", () => {
    expect(formatSigned(1200)).toBe("+1.2s");
    expect(formatSigned(-300)).toBe("-300ms");
    expect(formatSigned(0)).toBe("0ms");
  });

  it("supports fail-on-regression threshold via maxRegressionPercent", () => {
    const before = run({
      id: "a",
      totalMs: 1000,
      steps: [{ label: "build", durationMs: 1000 }],
    });
    const after = run({
      id: "b",
      totalMs: 1300,
      steps: [{ label: "build", durationMs: 1300 }],
    });
    const result = diffRuns(before, after, 20);
    expect(result.maxRegressionPercent).toBeGreaterThanOrEqual(30);
  });
});
