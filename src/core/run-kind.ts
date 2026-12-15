import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import { pathExists } from "./fs-walk.js";

export type RunKind = "cold" | "warm" | "unknown";

/**
 * Heuristic cold/warm detection for honesty in compare.
 * Cold: first saved run, or node_modules newer than any prior run file.
 */
export async function detectRunKind(
  cwd: string,
  options: { forceCold?: boolean } = {},
): Promise<RunKind> {
  if (options.forceCold) {
    return "cold";
  }

  const runsDir = path.join(cwd, ".whyslow", "runs");
  if (!(await pathExists(runsDir))) {
    return "cold";
  }

  let runFiles: string[] = [];
  try {
    runFiles = (await readdir(runsDir)).filter((f) => f.endsWith(".json"));
  } catch {
    return "unknown";
  }
  if (runFiles.length === 0) {
    return "cold";
  }

  try {
    const nm = path.join(cwd, "node_modules");
    if (await pathExists(nm)) {
      const nmStat = await stat(nm);
      let newestRun = 0;
      for (const file of runFiles) {
        const s = await stat(path.join(runsDir, file));
        newestRun = Math.max(newestRun, s.mtimeMs);
      }
      if (nmStat.mtimeMs > newestRun) {
        return "cold";
      }
    }
  } catch {
    return "unknown";
  }

  return "warm";
}
