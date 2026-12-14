import type { RunRecord, RunStep } from "./history.js";

export interface StepDiff {
  label: string;
  beforeMs: number | null;
  afterMs: number | null;
  deltaMs: number;
  percent: number | null;
  kind: "regression" | "improvement" | "unchanged" | "added" | "removed";
}

export interface CompareResult {
  before: RunRecord;
  after: RunRecord;
  steps: StepDiff[];
  totalDeltaMs: number;
  totalPercent: number | null;
  regressions: StepDiff[];
  verdict: string;
  maxRegressionPercent: number;
}

function stepMap(steps: RunStep[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const step of steps) {
    map.set(step.label, (map.get(step.label) ?? 0) + step.durationMs);
  }
  return map;
}

export function classifyDelta(
  beforeMs: number | null,
  afterMs: number | null,
  regressionThreshold = 20,
): StepDiff["kind"] {
  if (beforeMs === null && afterMs !== null) {
    return "added";
  }
  if (beforeMs !== null && afterMs === null) {
    return "removed";
  }
  if (beforeMs === null || afterMs === null) {
    return "unchanged";
  }
  if (beforeMs === 0) {
    return afterMs > 0 ? "regression" : "unchanged";
  }
  const percent = ((afterMs - beforeMs) / beforeMs) * 100;
  if (percent >= regressionThreshold) {
    return "regression";
  }
  if (percent <= -regressionThreshold) {
    return "improvement";
  }
  return "unchanged";
}

export function diffRuns(
  before: RunRecord,
  after: RunRecord,
  regressionThreshold = 20,
): CompareResult {
  const beforeSteps = stepMap(before.steps);
  const afterSteps = stepMap(after.steps);
  const labels = new Set([...beforeSteps.keys(), ...afterSteps.keys()]);

  const steps: StepDiff[] = [];
  for (const label of labels) {
    const beforeMs = beforeSteps.has(label) ? (beforeSteps.get(label) ?? 0) : null;
    const afterMs = afterSteps.has(label) ? (afterSteps.get(label) ?? 0) : null;
    const deltaMs = (afterMs ?? 0) - (beforeMs ?? 0);
    const percent =
      beforeMs !== null && beforeMs > 0 && afterMs !== null
        ? ((afterMs - beforeMs) / beforeMs) * 100
        : null;
    steps.push({
      label,
      beforeMs,
      afterMs,
      deltaMs,
      percent,
      kind: classifyDelta(beforeMs, afterMs, regressionThreshold),
    });
  }

  steps.sort((a, b) => Math.abs(b.deltaMs) - Math.abs(a.deltaMs));

  const totalDeltaMs = after.totalMs - before.totalMs;
  const totalPercent =
    before.totalMs > 0 ? ((after.totalMs - before.totalMs) / before.totalMs) * 100 : null;

  const regressions = steps.filter((s) => s.kind === "regression");
  const maxRegressionPercent = regressions.reduce(
    (max, s) => {
      const p = s.percent ?? 0;
      return p > max ? p : max;
    },
    totalPercent !== null && totalPercent >= regressionThreshold ? totalPercent : 0,
  );

  let verdict: string;
  if (regressions.length > 0 || (totalPercent !== null && totalPercent >= regressionThreshold)) {
    const worst = regressions[0];
    verdict = worst
      ? `Verdict: REGRESSION — ${worst.label} got slower (${formatSigned(worst.deltaMs)}).`
      : `Verdict: REGRESSION — total time got slower (${formatSigned(totalDeltaMs)}).`;
  } else if (
    steps.some((s) => s.kind === "improvement") ||
    (totalPercent !== null && totalPercent <= -regressionThreshold)
  ) {
    verdict = `Verdict: IMPROVED — overall ${formatSigned(totalDeltaMs)}.`;
  } else {
    verdict = `Verdict: STABLE — no change over ${String(regressionThreshold)}%.`;
  }

  return {
    before,
    after,
    steps,
    totalDeltaMs,
    totalPercent,
    regressions,
    verdict,
    maxRegressionPercent,
  };
}

export function formatSigned(ms: number): string {
  const abs = Math.abs(ms);
  let body: string;
  if (abs < 1000) {
    body = `${String(Math.round(abs))}ms`;
  } else {
    const seconds = abs / 1000;
    const rounded = seconds >= 10 ? Math.round(seconds) : Math.round(seconds * 10) / 10;
    body = `${String(rounded)}s`;
  }
  if (ms > 0) {
    return `+${body}`;
  }
  if (ms < 0) {
    return `-${body}`;
  }
  return body;
}
