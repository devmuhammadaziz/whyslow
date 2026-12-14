import pc from "picocolors";

import { formatDuration, formatPercent } from "./format.js";

export interface ChartItem {
  label: string;
  durationMs: number;
}

export interface ChartOptions {
  width?: number;
  useColor?: boolean;
  totalMs?: number;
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

function colorBar(bar: string, ratio: number, useColor: boolean): string {
  if (!useColor) {
    return bar;
  }
  if (ratio > 0.3) {
    return pc.red(bar);
  }
  if (ratio >= 0.1) {
    return pc.yellow(bar);
  }
  return pc.green(bar);
}

/**
 * Render a horizontal bar chart.
 * Slowest item first. Format: label | bar | duration | percentage
 */
export function renderBarChart(items: ChartItem[], options: ChartOptions = {}): string {
  if (items.length === 0) {
    return "";
  }

  const useColor = shouldUseColor(options.useColor);
  const barWidth = options.width ?? 24;
  const sorted = [...items].sort((a, b) => b.durationMs - a.durationMs);
  const total =
    options.totalMs ?? sorted.reduce((sum, item) => sum + Math.max(0, item.durationMs), 0);
  const maxDuration = Math.max(...sorted.map((item) => item.durationMs), 1);
  const labelWidth = Math.max(...sorted.map((item) => item.label.length), 1);

  const lines = sorted.map((item) => {
    const duration = Math.max(0, item.durationMs);
    const ratio = total > 0 ? duration / total : 0;
    const filled = Math.max(0, Math.round((duration / maxDuration) * barWidth));
    const empty = Math.max(0, barWidth - filled);
    const bar = colorBar(`${"█".repeat(filled)}${"░".repeat(empty)}`, ratio, useColor);
    const label = item.label.padEnd(labelWidth, " ");
    const durationText = formatDuration(duration).padStart(8, " ");
    const percentText = formatPercent(duration, total).padStart(4, " ");
    return `${label}  ${bar}  ${durationText}  ${percentText}`;
  });

  return lines.join("\n");
}
