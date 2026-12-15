import { describe, expect, it } from "vitest";

import {
  classifyDelta,
  diffRuns,
  formatSigned,
  isMeaningfulChange,
} from "../src/core/compare-runs.js";
import type { RunRecord } from "../src/core/history.js";

function run(partial: Partial<RunRecord> & Pick<RunRecord, "id" | "totalMs" | "steps">): RunRecord {
  return {
    timestamp: "2024-01-01T00:00:00.000Z",
    command: "build",
    gitCommit: null,
    ...partial,
  };
}

describe("diffRuns honesty", () => {
  it("marks regressions over threshold when the change is meaningful", () => {
    const before = run({
      id: "a",
      totalMs: 5000,
      steps: [
        { label: "type-check", durationMs: 2000 },
        { label: "bundle", durationMs: 3000 },
      ],
    });
    const after = run({
      id: "b",
      totalMs: 7500,
      steps: [
        { label: "type-check", durationMs: 4500 },
        { label: "bundle", durationMs: 3000 },
      ],
    });

    const result = diffRuns(before, after, 20);
    const typecheck = result.steps.find((s) => s.label === "type-check");
    expect(typecheck?.kind).toBe("regression");
    expect(result.verdict).toMatch(/REGRESSION/i);
    expect(result.stepsDiffer).toBe(false);
  });

  it("treats sub-10% or sub-200ms deltas as no meaningful change", () => {
    expect(isMeaningfulChange(1000, 1050)).toBe(false);
    expect(isMeaningfulChange(5000, 5400)).toBe(false);
    expect(isMeaningfulChange(5000, 6000)).toBe(true);
    expect(classifyDelta(1000, 1080, 20)).toBe("unchanged");
    expect(classifyDelta(5000, 5200, 20)).toBe("unchanged");

    const before = run({
      id: "a",
      totalMs: 1000,
      steps: [{ label: "build", durationMs: 1000 }],
    });
    const after = run({
      id: "b",
      totalMs: 1080,
      steps: [{ label: "build", durationMs: 1080 }],
    });
    const result = diffRuns(before, after, 20);
    expect(result.steps.every((s) => s.kind === "unchanged")).toBe(true);
    expect(result.verdict).toMatch(/STABLE|no meaningful change/i);
  });

  it("refuses per-step compare when step names differ", () => {
    const before = run({
      id: "a",
      totalMs: 5000,
      steps: [
        { label: "type-check", durationMs: 2000 },
        { label: "bundle", durationMs: 3000 },
      ],
    });
    const after = run({
      id: "b",
      totalMs: 2000,
      steps: [{ label: "bun", durationMs: 2000 }],
    });

    const result = diffRuns(before, after, 20);
    expect(result.stepsDiffer).toBe(true);
    expect(result.steps).toEqual([]);
    expect(result.stepsDifferNote).toMatch(/not comparable|fresh baseline/i);
    expect(result.verdict).toMatch(/no speed verdict|informational|Totals only/i);
    expect(result.verdict).not.toMatch(/Verdict: (IMPROVED|REGRESSION)/i);
    expect(result.honestyNotes.some((n) => /single run each/i.test(n))).toBe(true);
  });

  it("notes cached vs uncached and cold vs warm mismatches", () => {
    const before = run({
      id: "a",
      totalMs: 5000,
      steps: [{ label: "build", durationMs: 5000 }],
      meta: { cached: true, runKind: "warm", runs: 1 },
    });
    const after = run({
      id: "b",
      totalMs: 8000,
      steps: [{ label: "build", durationMs: 8000 }],
      meta: { cached: false, runKind: "cold", runs: 1 },
    });
    const result = diffRuns(before, after, 20);
    expect(result.honestyNotes.join(" ")).toMatch(/cached run against an uncached/i);
    expect(result.honestyNotes.join(" ")).toMatch(/cold vs warm|warm vs cold/i);
  });

  it("formats signed durations", () => {
    expect(formatSigned(1200)).toBe("+1.2s");
    expect(formatSigned(-300)).toBe("-300ms");
    expect(formatSigned(0)).toBe("0ms");
  });

  it("supports fail-on-regression threshold via maxRegressionPercent", () => {
    const before = run({
      id: "a",
      totalMs: 2000,
      steps: [{ label: "build", durationMs: 2000 }],
    });
    const after = run({
      id: "b",
      totalMs: 3000,
      steps: [{ label: "build", durationMs: 3000 }],
    });
    const result = diffRuns(before, after, 20);
    expect(result.maxRegressionPercent).toBeGreaterThanOrEqual(30);
  });
});
