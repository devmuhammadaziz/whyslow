import pc from "picocolors";

import { formatDuration } from "./format.js";

export interface ReportStep {
  label: string;
  durationMs: number;
}

export interface ReportOptions {
  useColor?: boolean;
  suggestions?: string[];
  /** Precomputed bottleneck; null skips the bottleneck line. */
  bottleneck?: { label: string; durationMs: number } | null;
  /** When true, omit bottleneck/suggestions (caller prints a fast-build message). */
  skipFooterAdvice?: boolean;
}

function shouldUseColor(explicit?: boolean): boolean {
  if (explicit !== undefined) {
    return explicit;
  }
  if (process.env["NO_COLOR"] !== undefined) {
    return false;
  }
  return process.stdout.isTTY;
}

function pickBiggest(steps: ReportStep[]): ReportStep | null {
  if (steps.length === 0) {
    return null;
  }
  return steps.reduce((best, step) => (step.durationMs > best.durationMs ? step : best));
}

/**
 * Footer with optional bottleneck and only caller-provided suggestions.
 * Pass suggestions: [] to show no advice. Pass bottleneck: null to skip that line.
 */
export function renderReportFooter(steps: ReportStep[], options: ReportOptions = {}): string {
  if (options.skipFooterAdvice) {
    return "";
  }

  const useColor = shouldUseColor(options.useColor);
  const bottleneck = options.bottleneck !== undefined ? options.bottleneck : pickBiggest(steps);
  const suggestions = (options.suggestions ?? []).slice(0, 3);

  const lines: string[] = [];
  if (bottleneck) {
    const bottleneckLine = `Biggest bottleneck: ${bottleneck.label} (${formatDuration(bottleneck.durationMs)})`;
    lines.push(useColor ? pc.bold(bottleneckLine) : bottleneckLine);
  }

  if (suggestions.length > 0) {
    lines.push("Suggestions:");
    for (const [i, suggestion] of suggestions.entries()) {
      lines.push(`  ${String(i + 1)}. ${suggestion}`);
    }
  }

  return lines.join("\n");
}
