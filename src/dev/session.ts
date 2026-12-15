import type { HmrEvent } from "../core/hmr.js";
import { summarizeHmr } from "../core/hmr.js";
import { formatDuration } from "../ui/format.js";

import type { RequestRecorder, RouteStats } from "./recorder.js";

export interface DevSessionSummary {
  proxyUrl: string;
  targetPort: number;
  durationMs: number;
  topRoutes: RouteStats[];
  suggestions: string[];
  hmr: { count: number; averageMs: number; lastMs: number | null };
  requestCount: number;
}

export function buildDevSuggestions(routes: RouteStats[]): string[] {
  const suggestions: string[] = [];
  for (const route of routes.slice(0, 5)) {
    if (route.averageMs < 200) {
      continue;
    }
    const path = route.pattern.toLowerCase();
    if (path.includes("/api/") || path.startsWith("/api")) {
      suggestions.push(
        `Route ${route.method} ${route.pattern} averaged ${formatDuration(route.averageMs)} — check for N+1 queries, missing indexes, or response caching.`,
      );
    } else if (path.includes("image") || path.includes("upload") || path.includes("media")) {
      suggestions.push(
        `Route ${route.pattern} is media-heavy (${formatDuration(route.averageMs)} avg) — compress assets or serve from a CDN/cache.`,
      );
    } else {
      suggestions.push(
        `Route ${route.method} ${route.pattern} averaged ${formatDuration(route.averageMs)} — profile the handler and cache expensive work.`,
      );
    }
    if (suggestions.length >= 3) {
      break;
    }
  }
  return suggestions;
}

export function createSessionSummary(input: {
  proxyUrl: string;
  targetPort: number;
  startedAt: number;
  recorder: RequestRecorder;
  hmrEvents: HmrEvent[];
}): DevSessionSummary {
  const topRoutes = input.recorder.stats().slice(0, 5);
  return {
    proxyUrl: input.proxyUrl,
    targetPort: input.targetPort,
    durationMs: performance.now() - input.startedAt,
    topRoutes,
    suggestions: buildDevSuggestions(topRoutes),
    hmr: summarizeHmr(input.hmrEvents),
    requestCount: input.recorder.all().length,
  };
}

export function toDevResultJson(
  summary: DevSessionSummary,
  runId?: string,
): {
  proxyUrl: string;
  targetPort: number;
  durationMs: number;
  topRoutes: Array<{
    method: string;
    pattern: string;
    averageMs: number;
    p95Ms: number;
    slowCount: number;
    count: number;
  }>;
  suggestions: string[];
  requestCount: number;
  runId?: string;
} {
  return {
    proxyUrl: summary.proxyUrl,
    targetPort: summary.targetPort,
    durationMs: summary.durationMs,
    topRoutes: summary.topRoutes.map((r) => ({
      method: r.method,
      pattern: r.pattern,
      averageMs: r.averageMs,
      p95Ms: r.p95Ms,
      slowCount: r.slowCount,
      count: r.count,
    })),
    suggestions: summary.suggestions,
    requestCount: summary.requestCount,
    ...(runId ? { runId } : {}),
  };
}

export function formatFinalReport(summary: DevSessionSummary): string {
  const lines = [
    "",
    "whyslow dev — session summary",
    `Duration: ${formatDuration(summary.durationMs)}  |  requests: ${String(summary.requestCount)}`,
    `Proxy: ${summary.proxyUrl}`,
    "",
    "Top 5 slow routes",
  ];

  if (summary.topRoutes.length === 0) {
    lines.push("  (none recorded)");
  } else {
    for (const [i, route] of summary.topRoutes.entries()) {
      lines.push(
        `  ${String(i + 1)}. ${route.method} ${route.pattern}  avg ${formatDuration(route.averageMs)}  p95 ${formatDuration(route.p95Ms)}  slow ${String(route.slowCount)}/${String(route.count)}`,
      );
    }
  }

  lines.push("", "Suggestions:");
  if (summary.suggestions.length === 0) {
    lines.push("  Nothing to fix here — no slow routes observed.");
  } else {
    summary.suggestions.forEach((s, i) => {
      lines.push(`  ${String(i + 1)}. ${s}`);
    });
  }
  lines.push(
    "",
    "Next steps",
    "  1. Re-run `whyslow dev --only /api` to focus on API routes.",
    "  2. Run `whyslow scan` for static config/dependency slowdowns.",
    "  3. Run `whyslow build` once you are ready to measure production builds.",
    "",
  );
  return lines.join("\n");
}
