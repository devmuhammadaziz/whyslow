import type { Framework } from "../core/detect.js";

import { parseNextOutput } from "./next.js";
import { parseNextTurbopackOutput } from "./next-turbopack.js";
import type { ParseResult, Phase } from "./types.js";
import { parseViteOutput } from "./vite.js";
import { parseWebpackOutput } from "./webpack.js";

export type { Phase, ParseResult };

export function parseBuildOutput(output: string, frameworks: Framework[]): ParseResult {
  const warnings: string[] = [];
  const parsers: Array<{ name: string; run: (out: string) => ParseResult }> = [];

  if (frameworks.includes("next")) {
    parsers.push({ name: "next-turbopack", run: parseNextTurbopackOutput });
    parsers.push({ name: "next", run: parseNextOutput });
  }
  if (frameworks.includes("vite")) {
    parsers.push({ name: "vite", run: parseViteOutput });
  }
  if (frameworks.includes("webpack")) {
    parsers.push({ name: "webpack", run: parseWebpackOutput });
  }

  // Fallbacks when detection is empty but logs look familiar.
  if (parsers.length === 0) {
    if (/✓\s+built in/i.test(output) || /vite v\d/i.test(output)) {
      parsers.push({ name: "vite", run: parseViteOutput });
    } else if (
      /next\.js/i.test(output) ||
      /creating an optimized production build/i.test(output) ||
      /compiled successfully in/i.test(output)
    ) {
      parsers.push({ name: "next-turbopack", run: parseNextTurbopackOutput });
      parsers.push({ name: "next", run: parseNextOutput });
    } else if (/webpack/i.test(output)) {
      parsers.push({ name: "webpack", run: parseWebpackOutput });
    }
  }

  let best: ParseResult = { phases: [], totalMs: null };

  for (const parser of parsers) {
    try {
      const result = parser.run(output);
      if (result.warning) {
        warnings.push(result.warning);
      }
      if (result.phases.length > best.phases.length) {
        best = result;
      } else if (
        result.phases.length === best.phases.length &&
        result.totalMs !== null &&
        best.totalMs === null
      ) {
        best = result;
      }
    } catch {
      warnings.push(`Failed to parse ${parser.name} output; ignoring.`);
    }
  }

  const firstWarning = warnings[0];
  if (!best.warning && firstWarning) {
    return { phases: best.phases, totalMs: best.totalMs, warning: firstWarning };
  }
  return best;
}

export function mergeStepsWithPhases(segments: Phase[], phases: Phase[]): Phase[] {
  if (phases.length === 0) {
    return segments;
  }
  // Prefer detailed phases when we effectively timed a single build step.
  if (segments.length <= 1) {
    return phases;
  }
  return segments;
}
