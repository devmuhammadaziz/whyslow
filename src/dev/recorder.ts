import { groupRoute, matchesOnlyPrefix } from "../core/routes.js";

export interface RequestRecord {
  method: string;
  route: string;
  pattern: string;
  status: number;
  ttfbMs: number;
  totalMs: number;
  sizeBytes: number;
  at: number;
}

export interface RouteStats {
  pattern: string;
  method: string;
  count: number;
  averageMs: number;
  p95Ms: number;
  slowCount: number;
  averageSizeBytes: number;
}

const SLOW_MS = 500;

export class RequestRecorder {
  private readonly records: RequestRecord[] = [];
  private readonly only?: string;

  constructor(options: { only?: string } = {}) {
    if (options.only) {
      this.only = options.only;
    }
  }

  record(input: {
    method: string;
    url: string;
    status: number;
    ttfbMs: number;
    totalMs: number;
    sizeBytes: number;
  }): RequestRecord | null {
    const pathname = input.url.split("?")[0] ?? input.url;
    if (!matchesOnlyPrefix(pathname, this.only)) {
      return null;
    }
    const record: RequestRecord = {
      method: input.method.toUpperCase(),
      route: pathname,
      pattern: groupRoute(pathname),
      status: input.status,
      ttfbMs: input.ttfbMs,
      totalMs: input.totalMs,
      sizeBytes: input.sizeBytes,
      at: performance.now(),
    };
    this.records.push(record);
    return record;
  }

  all(): RequestRecord[] {
    return [...this.records];
  }

  clear(): void {
    this.records.length = 0;
  }

  stats(): RouteStats[] {
    const buckets = new Map<string, RequestRecord[]>();
    for (const record of this.records) {
      const key = `${record.method} ${record.pattern}`;
      const list = buckets.get(key) ?? [];
      list.push(record);
      buckets.set(key, list);
    }

    const rows: RouteStats[] = [];
    for (const [, list] of buckets) {
      const first = list[0];
      if (!first) {
        continue;
      }
      const totals = list.map((r) => r.totalMs).sort((a, b) => a - b);
      const sum = totals.reduce((a, b) => a + b, 0);
      const sizeSum = list.reduce((a, b) => a + b.sizeBytes, 0);
      rows.push({
        pattern: first.pattern,
        method: first.method,
        count: list.length,
        averageMs: sum / list.length,
        p95Ms: percentile(totals, 95),
        slowCount: list.filter((r) => r.totalMs >= SLOW_MS).length,
        averageSizeBytes: sizeSum / list.length,
      });
    }

    return rows.sort((a, b) => b.averageMs - a.averageMs || b.p95Ms - a.p95Ms);
  }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx] ?? 0;
}
