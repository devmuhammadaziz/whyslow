export interface HmrEvent {
  label: string;
  durationMs: number;
  at: number;
}

/**
 * Parse HMR / rebuild timings from Vite, Next, Webpack, and similar logs.
 */
export function parseHmrFromChunk(chunk: string, now = performance.now()): HmrEvent[] {
  const events: HmrEvent[] = [];
  const lines = chunk.split(/\r?\n/);

  for (const line of lines) {
    const patterns: Array<{ label: string; re: RegExp }> = [
      { label: "hmr", re: /hmr\s+update[^\n]*?([\d.]+)\s*ms/i },
      { label: "hmr", re: /hot updated[^\n]*?([\d.]+)\s*ms/i },
      { label: "rebuild", re: /page reload[^\n]*?([\d.]+)\s*ms/i },
      { label: "rebuild", re: /rebuilt? in\s+([\d.]+)\s*ms/i },
      { label: "rebuild", re: /compiled(?: successfully)? in\s+([\d.]+)\s*(?:ms|s)/i },
      { label: "rebuild", re: /✓\s+built in\s+([\d.]+)\s*(ms|s)/i },
      { label: "rebuild", re: /vite.*?\breload\b[^\n]*?([\d.]+)\s*ms/i },
    ];

    for (const { label, re } of patterns) {
      const match = re.exec(line);
      if (!match?.[1]) {
        continue;
      }
      let ms = Number(match[1]);
      if (!Number.isFinite(ms)) {
        continue;
      }
      if ((match[2] ?? "").toLowerCase() === "s") {
        ms *= 1000;
      }
      events.push({ label, durationMs: ms, at: now });
      break;
    }
  }

  return events;
}

export function summarizeHmr(events: HmrEvent[]): {
  count: number;
  averageMs: number;
  lastMs: number | null;
} {
  if (events.length === 0) {
    return { count: 0, averageMs: 0, lastMs: null };
  }
  const total = events.reduce((sum, e) => sum + e.durationMs, 0);
  const last = events[events.length - 1];
  return {
    count: events.length,
    averageMs: total / events.length,
    lastMs: last?.durationMs ?? null,
  };
}
