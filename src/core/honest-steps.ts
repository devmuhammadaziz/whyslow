export interface TimedStep {
  label: string;
  durationMs: number;
}

/**
 * Ensure step durations sum to totalMs by adding "other / unattributed".
 * Never leave a lone step claiming 100% of a much larger total.
 */
export function reconcileStepsToTotal(steps: TimedStep[], totalMs: number): TimedStep[] {
  if (totalMs <= 0) {
    return steps;
  }
  if (steps.length === 0) {
    return [{ label: "other / unattributed", durationMs: totalMs }];
  }
  const sum = steps.reduce((a, s) => a + s.durationMs, 0);
  const remainder = totalMs - sum;
  // If a single step is wildly short vs wall clock, attribute the rest.
  if (steps.length === 1) {
    const only = steps[0];
    if (!only) {
      return [{ label: "other / unattributed", durationMs: totalMs }];
    }
    if (only.durationMs < totalMs * 0.85) {
      const other = Math.max(0, totalMs - only.durationMs);
      if (other >= 1) {
        return [only, { label: "other / unattributed", durationMs: other }];
      }
    }
    // Cap overshoot
    if (only.durationMs > totalMs) {
      return [{ label: only.label, durationMs: totalMs }];
    }
    return steps;
  }

  if (remainder > totalMs * 0.05 && remainder >= 5) {
    return [...steps, { label: "other / unattributed", durationMs: remainder }];
  }
  if (remainder < -totalMs * 0.05) {
    // Scale down proportionally if over
    const scale = totalMs / Math.max(sum, 1);
    return steps.map((s) => ({
      label: s.label,
      durationMs: Math.max(0, s.durationMs * scale),
    }));
  }
  return steps;
}
