export function median(numbers: number[]): number {
  if (numbers.length === 0) {
    return 0;
  }
  const sorted = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const even = sorted.length % 2 === 0;
  if (even) {
    const a = sorted[mid - 1] ?? 0;
    const b = sorted[mid] ?? 0;
    return (a + b) / 2;
  }
  return sorted[mid] ?? 0;
}

export function range(numbers: number[]): { min: number; max: number } {
  if (numbers.length === 0) {
    return { min: 0, max: 0 };
  }
  return {
    min: Math.min(...numbers),
    max: Math.max(...numbers),
  };
}

export function medianSteps(
  runs: Array<Array<{ label: string; durationMs: number }>>,
): Array<{ label: string; durationMs: number }> {
  const byLabel = new Map<string, number[]>();
  for (const run of runs) {
    for (const step of run) {
      const list = byLabel.get(step.label) ?? [];
      list.push(step.durationMs);
      byLabel.set(step.label, list);
    }
  }
  return [...byLabel.entries()]
    .map(([label, values]) => ({ label, durationMs: median(values) }))
    .sort((a, b) => b.durationMs - a.durationMs);
}
