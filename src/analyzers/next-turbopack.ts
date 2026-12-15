import { parseDurationToken } from "./duration.js";
import type { ParseResult, Phase } from "./types.js";

/**
 * Parse Next.js 16 Turbopack-style build logs.
 * Uses explicit durations when present; otherwise timestamps between lines.
 */
export function parseNextTurbopackOutput(output: string): ParseResult {
  const lines = output.split(/\r?\n/);
  const phases: Phase[] = [];
  const stamps: Array<{ label: string; atMs: number | null; durMs: number | null }> = [];

  const patterns: Array<{ label: string; re: RegExp }> = [
    { label: "compile", re: /compiled successfully in\s+([\d.]+\s*[a-z]+)/i },
    { label: "type-check", re: /running typescript/i },
    { label: "collect-page-data", re: /collecting page data/i },
    {
      label: "static-pages",
      re: /generating static pages[^\n]*?(?:in\s+([\d.]+\s*[a-z]+))?/i,
    },
    {
      label: "finalize",
      re: /finalizing page optimization/i,
    },
  ];

  for (const line of lines) {
    const ts = parseLineTimestamp(line);
    for (const { label, re } of patterns) {
      const m = re.exec(line);
      if (!m) {
        continue;
      }
      const explicit = m[1] ? parseDurationToken(m[1]) : null;
      stamps.push({ label, atMs: ts, durMs: explicit });
    }
  }

  // Deduplicate labels keeping first occurrence order
  const seen = new Set<string>();
  const ordered = stamps.filter((s) => {
    if (seen.has(s.label)) {
      return false;
    }
    seen.add(s.label);
    return true;
  });

  for (let i = 0; i < ordered.length; i += 1) {
    const cur = ordered[i];
    if (!cur) {
      continue;
    }
    if (cur.durMs !== null && cur.durMs > 0) {
      phases.push({ label: cur.label, durationMs: cur.durMs });
      continue;
    }
    const next = ordered[i + 1];
    const nextAt = next?.atMs;
    if (cur.atMs !== null && nextAt != null && nextAt > cur.atMs) {
      phases.push({ label: cur.label, durationMs: nextAt - cur.atMs });
    } else if (cur.durMs === null) {
      // unknown duration — skip; caller adds "other"
      continue;
    }
  }

  const totalMs = phases.length > 0 ? phases.reduce((a, b) => a + b.durationMs, 0) : null;

  if (phases.length === 0) {
    return {
      phases: [],
      totalMs: null,
      warning: "Could not parse Next Turbopack timings; using wall-clock total only.",
    };
  }
  return { phases, totalMs };
}

function parseLineTimestamp(line: string): number | null {
  // 12:34:56.789 or ISO-ish
  const m =
    /\b(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?\b/.exec(line) ??
    /\[(\d{2}):(\d{2}):(\d{2})\.(\d{3})\]/.exec(line);
  if (!m) {
    return null;
  }
  const h = Number(m[1]);
  const min = Number(m[2]);
  const s = Number(m[3]);
  const ms = Number((m[4] ?? "0").padEnd(3, "0"));
  if (![h, min, s, ms].every((n) => Number.isFinite(n))) {
    return null;
  }
  return ((h * 60 + min) * 60 + s) * 1000 + ms;
}
