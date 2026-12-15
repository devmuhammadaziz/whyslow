import type { RunStep } from "./history.js";

export type StepDiffKind = "regression" | "improvement" | "unchanged" | "added" | "removed";

export const MEANINGFUL_MIN_MS = 200;
export const MEANINGFUL_MIN_PERCENT = 10;

export function stepMap(steps: RunStep[]): Map<string, number> {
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
): StepDiffKind {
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
