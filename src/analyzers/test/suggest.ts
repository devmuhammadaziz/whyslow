import type { TestCaseResult, TestFileResult } from "./types.js";

export function suggestTestFixes(
  slowTests: TestCaseResult[],
  slowFiles: TestFileResult[],
  setupMs: number | null,
  totalMs: number,
): string[] {
  const suggestions: string[] = [];
  const slowCount = slowTests.filter((t) => t.durationMs >= 1000).length;

  if (slowCount > 0) {
    suggestions.push(
      `${String(slowCount)} test(s) exceed 1s — mock network/IO and move heavy fixtures to shared setup.`,
    );
  }

  const heavyFile = slowFiles[0];
  if (heavyFile && heavyFile.durationMs >= 2000) {
    suggestions.push(
      `Split ${heavyFile.file} — large files serialize work; prefer smaller files that run in parallel.`,
    );
  }

  if (setupMs !== null && totalMs > 0 && setupMs / totalMs >= 0.25) {
    suggestions.push(
      "Setup is a large share of runtime — use a shared setup/globalSetup or session-scoped fixtures.",
    );
  }

  if (suggestions.length === 0 && slowTests.length === 0 && slowFiles.length === 0) {
    suggestions.push(
      "Nothing to fix here — no per-test timings were available (JSON reporter parse missed).",
    );
  }

  return suggestions.slice(0, 3);
}
