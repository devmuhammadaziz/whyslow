import { parseDurationToken } from "./duration.js";
import type { ParseResult, Phase } from "./types.js";

/**
 * Parse Next.js build logs for phase timings. Tolerant on failure.
 */
export function parseNextOutput(output: string): ParseResult {
  const phases: Phase[] = [];
  const durations: number[] = [];

  const compiled =
    /compiled successfully in\s+([\d.]+\s*[a-z]+)/i.exec(output) ??
    /compiled in\s+([\d.]+\s*[a-z]+)/i.exec(output);
  if (compiled?.[1]) {
    const dur = parseDurationToken(compiled[1]);
    if (dur !== null) {
      phases.push({ label: "compile", durationMs: dur });
      durations.push(dur);
    }
  }

  const timedPatterns: Array<{ label: string; re: RegExp }> = [
    {
      label: "type-check",
      re: /(?:checking validity of types|type-?check(?:ing)?)[^\n]*?\(([\d.]+\s*[a-z]+)\)/i,
    },
    { label: "lint", re: /linting[^\n]*?\(([\d.]+\s*[a-z]+)\)/i },
    {
      label: "static generation",
      re: /generating static pages[^\n]*?\(([\d.]+\s*[a-z]+)\)/i,
    },
    {
      label: "optimize",
      re: /(?:finalizing page optimization|collecting page data)[^\n]*?\(([\d.]+\s*[a-z]+)\)/i,
    },
    {
      label: "bundle",
      re: /creating an optimized production build[^\n]*?\(([\d.]+\s*[a-z]+)\)/i,
    },
  ];

  for (const { label, re } of timedPatterns) {
    const match = re.exec(output);
    if (match?.[1]) {
      const dur = parseDurationToken(match[1]);
      if (dur !== null) {
        phases.push({ label, durationMs: dur });
        durations.push(dur);
      }
    }
  }

  const phaseLine = /(?:^|\n)\s*([A-Za-z][A-Za-z -]+?):\s*([\d.]+\s*(?:ms|s))/g;
  let lineMatch: RegExpExecArray | null;
  while ((lineMatch = phaseLine.exec(output)) !== null) {
    const labelRaw = lineMatch[1]?.trim().toLowerCase();
    const dur = lineMatch[2] ? parseDurationToken(lineMatch[2]) : null;
    if (!labelRaw || dur === null) {
      continue;
    }
    let label = labelRaw;
    if (labelRaw.includes("type")) {
      label = "type-check";
    } else if (labelRaw.includes("static")) {
      label = "static generation";
    } else if (labelRaw.includes("optim")) {
      label = "optimize";
    } else if (labelRaw.includes("compil")) {
      label = "compile";
    } else if (labelRaw.includes("bundle") || labelRaw.includes("collect")) {
      label = "bundle";
    }
    if (!phases.some((p) => p.label === label)) {
      phases.push({ label, durationMs: dur });
      durations.push(dur);
    }
  }

  const timed = phases.filter((p) => p.durationMs > 0);
  const totalMs = durations.length > 0 ? durations.reduce((a, b) => a + b, 0) : null;

  if (timed.length === 0) {
    if (totalMs !== null) {
      return {
        phases: [{ label: "next build", durationMs: totalMs }],
        totalMs,
        warning: "Could not parse Next phase timings; using total build time.",
      };
    }
    return {
      phases: [],
      totalMs: null,
      warning: "Could not parse Next.js build timings; using wall-clock total only.",
    };
  }

  return { phases: timed, totalMs };
}
