import { parseDurationToken } from "./duration.js";
import type { ParseResult, Phase } from "./types.js";

/**
 * Parse Vite build logs for phase timings. Tolerant: returns total only on failure.
 */
export function parseViteOutput(output: string): ParseResult {
  const phases: Phase[] = [];
  let totalMs: number | null = null;

  const builtIn = /✓\s+built in\s+([\d.]+\s*[a-z]+)/i.exec(output);
  if (builtIn?.[1]) {
    totalMs = parseDurationToken(builtIn[1]);
  }

  const patterns: Array<{ label: string; re: RegExp }> = [
    { label: "transform", re: /transform(?:ing)?[^\n]*?([\d.]+\s*(?:ms|s))/i },
    { label: "bundle", re: /rendering chunks?[^\n]*?([\d.]+\s*(?:ms|s))/i },
    { label: "optimize", re: /(?:optimiz(?:e|ing)|minify(?:ing)?)[^\n]*?([\d.]+\s*(?:ms|s))/i },
    { label: "type-check", re: /(?:type-?check(?:ing)?|vue-tsc)[^\n]*?([\d.]+\s*(?:ms|s))/i },
  ];

  for (const { label, re } of patterns) {
    const match = re.exec(output);
    if (match?.[1]) {
      const dur = parseDurationToken(match[1]);
      if (dur !== null) {
        phases.push({ label, durationMs: dur });
      }
    }
  }

  const pluginTiming = /vite:([a-z0-9_-]+)\s+([\d.]+)\s*ms/gi;
  let pluginMatch: RegExpExecArray | null;
  while ((pluginMatch = pluginTiming.exec(output)) !== null) {
    const name = pluginMatch[1];
    const ms = Number(pluginMatch[2]);
    if (!name || !Number.isFinite(ms)) {
      continue;
    }
    const label = name === "esbuild" ? "transform" : name;
    if (!phases.some((p) => p.label === label)) {
      phases.push({ label, durationMs: ms });
    }
  }

  if (phases.length === 0 && totalMs !== null) {
    return {
      phases: [{ label: "vite build", durationMs: totalMs }],
      totalMs,
    };
  }

  if (phases.length === 0) {
    return {
      phases: [],
      totalMs,
      warning: "Could not parse Vite phase timings; using wall-clock total only.",
    };
  }

  return { phases, totalMs };
}
