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
  stepsDiffer: boolean;
  stepsDifferNote: string | null;
  honestyNotes: string[];
}

const MEANINGFUL_MIN_MS = 200;
const MEANINGFUL_MIN_PERCENT = 10;

function stepMap(steps: RunStep[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const step of steps) {
    map.set(step.label, (map.get(step.label) ?? 0) + step.durationMs);
  }
  return map;
}

/**
 * Differences under 200ms or under 10% are noise ("no meaningful change").
 */
export function isMeaningfulChange(beforeMs: number, afterMs: number): boolean {
  const delta = Math.abs(afterMs - beforeMs);
  if (delta < MEANINGFUL_MIN_MS) {
    return false;
  }
  if (beforeMs <= 0) {
    return afterMs >= MEANINGFUL_MIN_MS;
  }
  const percent = (delta / beforeMs) * 100;
  return percent >= MEANINGFUL_MIN_PERCENT;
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
  if (!isMeaningfulChange(beforeMs, afterMs)) {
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

function describeStepSetDiff(before: RunRecord, after: RunRecord): string | null {
  const beforeLabels = new Set(before.steps.map((s) => s.label));
  const afterLabels = new Set(after.steps.map((s) => s.label));
  const removed = [...beforeLabels].filter((l) => !afterLabels.has(l)).sort();
  const added = [...afterLabels].filter((l) => !beforeLabels.has(l)).sort();
  if (removed.length === 0 && added.length === 0) {
    return null;
  }
  const parts: string[] = [];
  for (const label of removed) {
    parts.push(`${label} removed`);
  }
  for (const label of added) {
    parts.push(`${label} added`);
  }
  return `Steps differ between these runs (${parts.join(", ")}), so this is not a like-for-like comparison.`;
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

  const stepsDifferNote = describeStepSetDiff(before, after);
  const stepsDiffer = stepsDifferNote !== null;

  const regressions = steps.filter((s) => s.kind === "regression");
  const maxRegressionPercent = regressions.reduce(
    (max, s) => {
      const p = s.percent ?? 0;
      return p > max ? p : max;
    },
    totalPercent !== null &&
      totalPercent >= regressionThreshold &&
      isMeaningfulChange(before.totalMs, after.totalMs)
      ? totalPercent
      : 0,
  );

  const honestyNotes: string[] = [];
  const beforeCached = before.meta?.["cached"] === true;
  const afterCached = after.meta?.["cached"] === true;
  if (beforeCached !== afterCached) {
    honestyNotes.push(
      "Comparing a cached run against an uncached run — not like-for-like. Re-measure both cold (or both warm) with --force / no-cache.",
    );
  }
  const beforeKind = before.meta?.["runKind"];
  const afterKind = after.meta?.["runKind"];
  if (
    typeof beforeKind === "string" &&
    typeof afterKind === "string" &&
    beforeKind !== afterKind &&
    beforeKind !== "unknown" &&
    afterKind !== "unknown"
  ) {
    honestyNotes.push(
      `Comparing ${beforeKind} vs ${afterKind} runs — timing kind differs; treat the verdict cautiously.`,
    );
  }
  const beforeRuns = before.meta?.["runs"];
  const afterRuns = after.meta?.["runs"];
  const singleEach =
    (beforeRuns === undefined || beforeRuns === 1) && (afterRuns === undefined || afterRuns === 1);
  if (singleEach) {
    honestyNotes.push("single run each, timing variance can be 10-30%");
  }

  let verdict: string;
  if (stepsDiffer) {
    verdict = `Verdict: CHANGED — step names differ; not a like-for-like comparison (${formatSigned(totalDeltaMs)} total).`;
  } else if (
    regressions.length > 0 ||
    (totalPercent !== null &&
      totalPercent >= regressionThreshold &&
      isMeaningfulChange(before.totalMs, after.totalMs))
  ) {
    const worst = regressions[0];
    verdict = worst
      ? `Verdict: REGRESSION — ${worst.label} got slower (${formatSigned(worst.deltaMs)}).`
      : `Verdict: REGRESSION — total time got slower (${formatSigned(totalDeltaMs)}).`;
  } else if (
    steps.some((s) => s.kind === "improvement") ||
    (totalPercent !== null &&
      totalPercent <= -regressionThreshold &&
      isMeaningfulChange(before.totalMs, after.totalMs))
  ) {
    verdict = `Verdict: IMPROVED — overall ${formatSigned(totalDeltaMs)}.`;
  } else {
    verdict = "Verdict: STABLE — no meaningful change.";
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
    stepsDiffer,
    stepsDifferNote,
    honestyNotes,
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
