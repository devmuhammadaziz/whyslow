import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { pathExists } from "./fs-walk.js";

/**
 * When creating .whyslow, ensure .gitignore ignores it if a .gitignore exists.
 */
export async function ensureWhyslowGitignored(cwd: string): Promise<boolean> {
  const gitignorePath = path.join(cwd, ".gitignore");
  if (!(await pathExists(gitignorePath))) {
    return false;
  }
  let raw: string;
  try {
    raw = await readFile(gitignorePath, "utf8");
  } catch {
    return false;
  }
  const lines = raw.split(/\r?\n/).map((l) => l.trim());
  if (lines.some((l) => l === ".whyslow" || l === ".whyslow/" || l === "**/.whyslow/")) {
    return false;
  }
  const suffix = raw.endsWith("\n") || raw.length === 0 ? "" : "\n";
  await writeFile(gitignorePath, `${raw}${suffix}.whyslow/\n`, "utf8");
  return true;
}
