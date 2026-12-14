import { parseDurationToken } from "./duration.js";
import type { ParseResult, Phase } from "./types.js";

/**
 * Parse webpack build logs for phase timings. Tolerant on failure.
 */
export function parseWebpackOutput(output: string): ParseResult {
  const phases: Phase[] = [];
  let totalMs: number | null = null;

  const compiled =
    /webpack\s+[\d.]+\s+compiled.*?in\s+([\d.]+\s*[a-z]+)/i.exec(output) ??
    /compiled successfully.*?in\s+([\d.]+\s*[a-z]+)/i.exec(output);
  if (compiled?.[1]) {
    totalMs = parseDurationToken(compiled[1]);
  }

  const patterns: Array<{ label: string; re: RegExp }> = [
    { label: "transform", re: /(?:babel|swc|esbuild)-loader[^\n]*?([\d.]+\s*(?:ms|s))/i },
    { label: "type-check", re: /(?:fork-ts-checker|type-?check)[^\n]*?([\d.]+\s*(?:ms|s))/i },
    { label: "optimize", re: /(?:minify|terser|optimization)[^\n]*?([\d.]+\s*(?:ms|s))/i },
    { label: "bundle", re: /(?:asset|emitting|seal)[^\n]*?([\d.]+\s*(?:ms|s))/i },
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

  if (phases.length === 0 && totalMs !== null) {
    return {
      phases: [{ label: "webpack", durationMs: totalMs }],
      totalMs,
    };
  }

  if (phases.length === 0) {
    return {
      phases: [],
      totalMs,
      warning: "Could not parse webpack phase timings; using wall-clock total only.",
    };
  }

  return { phases, totalMs };
}
