import pc from "picocolors";

import { summarizeHmr, type HmrEvent } from "../core/hmr.js";
import { formatDuration, formatSize } from "../ui/format.js";

import type { RequestRecorder, RouteStats } from "./recorder.js";

export interface DashboardModel {
  proxyUrl: string;
  targetPort: number;
  recorder: RequestRecorder;
  hmrEvents: HmrEvent[];
  startedAt: number;
}

function useColor(): boolean {
  if (process.env["NO_COLOR"] !== undefined) {
    return false;
  }
  return process.stdout.isTTY;
}

function clearScreen(): void {
  if (!process.stdout.isTTY) {
    return;
  }
  process.stdout.write("\x1b[2J\x1b[0f");
}

function renderRows(stats: RouteStats[], color: boolean): string[] {
  if (stats.length === 0) {
    return ["  (no requests yet — open the proxy URL in your browser)"];
  }
  const header = "  METHOD  ROUTE                          AVG     P95   SLOW   SIZE";
  const lines = [color ? pc.dim(header) : header];
  for (const row of stats.slice(0, 12)) {
    const method = row.method.padEnd(6, " ");
    const route = `${row.method === "GET" ? "" : ""}${row.pattern}`.padEnd(28, " ").slice(0, 28);
    const avg = formatDuration(row.averageMs).padStart(6, " ");
    const p95 = formatDuration(row.p95Ms).padStart(6, " ");
    const slow = String(row.slowCount).padStart(4, " ");
    const size = formatSize(row.averageSizeBytes).padStart(6, " ");
    let line = `  ${method}  ${route}  ${avg}  ${p95}  ${slow}  ${size}`;
    if (color && row.averageMs >= 500) {
      line = pc.red(line);
    } else if (color && row.averageMs >= 200) {
      line = pc.yellow(line);
    }
    lines.push(line);
  }
  return lines;
}

export function renderDashboard(model: DashboardModel): string {
  const color = useColor();
  const elapsed = performance.now() - model.startedAt;
  const stats = model.recorder.stats();
  const hmr = summarizeHmr(model.hmrEvents);
  const title = color ? pc.bold("whyslow dev") : "whyslow dev";
  const proxyLine = color
    ? pc.bold(`Open ${model.proxyUrl} to profile`)
    : `Open ${model.proxyUrl} to profile`;

  return [
    title,
    proxyLine,
    `Upstream: http://localhost:${String(model.targetPort)}  |  session ${formatDuration(elapsed)}`,
    "",
    color ? pc.bold("Slowest routes") : "Slowest routes",
    ...renderRows(stats, color),
    "",
    color ? pc.bold("HMR / rebuilds") : "HMR / rebuilds",
    hmr.count === 0
      ? "  (none observed yet)"
      : `  count ${String(hmr.count)}  |  avg ${formatDuration(hmr.averageMs)}  |  last ${formatDuration(hmr.lastMs ?? 0)}`,
    "",
    color
      ? pc.dim("Refreshing every 1s · Ctrl+C to stop and save report")
      : "Refreshing every 1s · Ctrl+C to stop",
  ].join("\n");
}

export function startDashboard(
  model: DashboardModel,
  options: { intervalMs?: number; json?: boolean } = {},
): { stop: () => void } {
  if (options.json) {
    return { stop: () => undefined };
  }

  const intervalMs = options.intervalMs ?? 1000;
  const tick = (): void => {
    clearScreen();
    console.log(renderDashboard(model));
  };
  tick();
  const handle = setInterval(tick, intervalMs);
  return {
    stop: () => {
      clearInterval(handle);
    },
  };
}
