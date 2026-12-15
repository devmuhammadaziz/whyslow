import {
  classifyDelta,
  formatSigned,
  isMeaningfulChange,
  stepMap,
  type StepDiffKind,
} from "./compare-format.js";
import type { RunRecord } from "./history.js";

export type { StepDiffKind };
export { classifyDelta, formatSigned, isMeaningfulChange };

export interface StepDiff {
  label: string;
  beforeMs: number | null;
  afterMs: number | null;
  deltaMs: number;
  percent: number | null;
  kind: StepDiffKind;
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

function collectHonestyNotes(before: RunRecord, after: RunRecord): string[] {
  const notes: string[] = [];
  if ((before.meta?.["cached"] === true) !== (after.meta?.["cached"] === true)) {
    notes.push(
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
    notes.push(
      `Comparing ${beforeKind} vs ${afterKind} runs — timing kind differs; treat the verdict cautiously.`,
    );
  }
  const beforeRuns = before.meta?.["runs"];
  const afterRuns = after.meta?.["runs"];
  if (
    (beforeRuns === undefined || beforeRuns === 1) &&
    (afterRuns === undefined || afterRuns === 1)
  ) {
    notes.push("single run each, timing variance can be 10-30%");
  }
  return notes;
}

function buildVerdict(
  steps: StepDiff[],
  regressions: StepDiff[],
  totalMsBefore: number,
  totalMsAfter: number,
  totalDeltaMs: number,
  totalPercent: number | null,
  regressionThreshold: number,
): string {
  if (
    regressions.length > 0 ||
    (totalPercent !== null &&
      totalPercent >= regressionThreshold &&
      isMeaningfulChange(totalMsBefore, totalMsAfter))
  ) {
    const worst = regressions[0];
    return worst
      ? `Verdict: REGRESSION — ${worst.label} got slower (${formatSigned(worst.deltaMs)}).`
      : `Verdict: REGRESSION — total time got slower (${formatSigned(totalDeltaMs)}).`;
  }
  if (
    steps.some((s) => s.kind === "improvement") ||
    (totalPercent !== null &&
      totalPercent <= -regressionThreshold &&
      isMeaningfulChange(totalMsBefore, totalMsAfter))
  ) {
    return `Verdict: IMPROVED — overall ${formatSigned(totalDeltaMs)}.`;
  }
  return "Verdict: STABLE — no meaningful change.";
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
  const honestyNotes = collectHonestyNotes(before, after);
  const regressions = steps.filter((s) => s.kind === "regression");
  const maxRegressionPercent = regressions.reduce(
    (max, s) => Math.max(max, s.percent ?? 0),
    totalPercent !== null &&
      totalPercent >= regressionThreshold &&
      isMeaningfulChange(before.totalMs, after.totalMs)
      ? totalPercent
      : 0,
  );

  if (stepsDiffer) {
    const note =
      "These runs measured different steps, so they are not comparable. Run whyslow build again to get a fresh baseline.";
    honestyNotes.unshift(note);
    return {
      before,
      after,
      steps: [],
      totalDeltaMs,
      totalPercent,
      regressions: [],
      verdict: `Totals only (informational): ${formatSigned(totalDeltaMs)} — step schemas differ; no speed verdict.`,
      maxRegressionPercent: 0,
      stepsDiffer: true,
      stepsDifferNote: note,
      honestyNotes,
    };
  }

  const meaningful = steps.filter((s) => s.kind !== "unchanged");
  return {
    before,
    after,
    steps: meaningful.length > 0 ? meaningful : steps,
    totalDeltaMs,
    totalPercent,
    regressions,
    verdict: buildVerdict(
      steps,
      regressions,
      before.totalMs,
      after.totalMs,
      totalDeltaMs,
      totalPercent,
      regressionThreshold,
    ),
    maxRegressionPercent,
    stepsDiffer: false,
    stepsDifferNote: null,
    honestyNotes,
  };
}
