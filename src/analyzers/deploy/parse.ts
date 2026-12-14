import { patternsForPlatform } from "./detect.js";
import type {
  DeployParseResult,
  DeployPhase,
  DeployPhaseName,
  DeployPlatform,
  PhasePattern,
} from "./types.js";

function matchPhase(line: string, patterns: PhasePattern[]): DeployPhaseName | null {
  for (const entry of patterns) {
    if (entry.patterns.some((re) => re.test(line))) {
      return entry.phase;
    }
  }
  return null;
}

/**
 * Derive phase durations from timestamped log lines.
 * Each line should optionally start with an elapsed-ms prefix like `[1234ms]`.
 * Falls back to equal splitting of totalMs when no markers match.
 */
export function parseDeployPhases(
  output: string,
  platform: DeployPlatform,
  totalMs: number,
): DeployParseResult {
  const patterns = patternsForPlatform(platform);
  const lines = output.split(/\r?\n/).filter((l) => l.trim().length > 0);

  type Marker = { phase: DeployPhaseName; atMs: number };
  const markers: Marker[] = [];

  for (const line of lines) {
    const elapsedMatch = /^\[(\d+(?:\.\d+)?)ms\]\s*(.*)$/.exec(line);
    const atMs = elapsedMatch ? Number(elapsedMatch[1]) : null;
    const body = elapsedMatch?.[2] ?? line;
    const phase = matchPhase(body, patterns);
    if (!phase) {
      continue;
    }
    const when = atMs !== null && Number.isFinite(atMs) ? atMs : null;
    if (when === null) {
      // Without per-line timestamps, record order only; timed later.
      markers.push({ phase, atMs: markers.length });
      continue;
    }
    const last = markers[markers.length - 1];
    if (!last || last.phase !== phase) {
      markers.push({ phase, atMs: when });
    }
  }

  if (markers.length === 0) {
    return {
      platform,
      phases: totalMs > 0 ? [{ label: "deploy", durationMs: totalMs }] : [],
      totalMs,
      warning:
        platform === "generic"
          ? "Unknown platform — using total deploy time only."
          : `No ${platform} phase markers found — using total deploy time only.`,
    };
  }

  // If we only have ordinal markers (no real timestamps), distribute totalMs by spans.
  const hasRealTime = lines.some((l) => /^\[\d+(?:\.\d+)?ms\]/.test(l));
  const phases: DeployPhase[] = [];

  if (!hasRealTime) {
    const uniqueOrder: DeployPhaseName[] = [];
    for (const m of markers) {
      if (uniqueOrder[uniqueOrder.length - 1] !== m.phase) {
        uniqueOrder.push(m.phase);
      }
    }
    const share = totalMs / uniqueOrder.length;
    for (const label of uniqueOrder) {
      phases.push({ label, durationMs: share });
    }
  } else {
    for (let i = 0; i < markers.length; i += 1) {
      const current = markers[i];
      if (!current) {
        continue;
      }
      const next = markers[i + 1];
      const end = next?.atMs ?? totalMs;
      const durationMs = Math.max(0, end - current.atMs);
      const existing = phases.find((p) => p.label === current.phase);
      if (existing) {
        existing.durationMs += durationMs;
      } else {
        phases.push({ label: current.phase, durationMs });
      }
    }
  }

  const filtered = phases.filter((p) => p.durationMs > 0);
  if (filtered.length === 0 && totalMs > 0) {
    return {
      platform,
      phases: [{ label: "deploy", durationMs: totalMs }],
      totalMs,
      warning: "Phase timings were empty; using total deploy time.",
    };
  }

  return { platform, phases: filtered, totalMs };
}

/** Match a single log line to a phase (for live tracking). */
export function detectPhaseFromLine(
  line: string,
  platform: DeployPlatform,
): DeployPhaseName | null {
  return matchPhase(line, patternsForPlatform(platform));
}
