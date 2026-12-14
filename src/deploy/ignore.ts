import path from "node:path";

import { readTextIfExists } from "../core/fs-walk.js";

/**
 * Minimal gitignore-style matcher (supports *, **, trailing /, and ! negation).
 */
export function compileIgnoreRules(raw: string): Array<{ negate: boolean; regex: RegExp }> {
  const rules: Array<{ negate: boolean; regex: RegExp }> = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    let pattern = trimmed;
    let negate = false;
    if (pattern.startsWith("!")) {
      negate = true;
      pattern = pattern.slice(1);
    }
    const dirOnly = pattern.endsWith("/");
    if (dirOnly) {
      pattern = pattern.slice(0, -1);
    }
    const escaped = pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*/g, "::DS::")
      .replace(/\*/g, "[^/]*")
      .replace(/::DS::/g, ".*");
    const anchored = pattern.startsWith("/") ? `^${escaped.replace(/^\//, "")}` : `(^|/)${escaped}`;
    const suffix = dirOnly ? `(?:/.*)?$` : `(?:$|/.*)`;
    rules.push({ negate, regex: new RegExp(`${anchored}${suffix}`) });
  }
  return rules;
}

export function isIgnored(
  relPath: string,
  rules: Array<{ negate: boolean; regex: RegExp }>,
): boolean {
  const normalized = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
  let ignored = false;
  for (const rule of rules) {
    if (rule.regex.test(normalized)) {
      ignored = !rule.negate;
    }
  }
  return ignored;
}

export async function loadIgnoreRules(
  cwd: string,
  ignoreFiles: string[],
): Promise<Array<{ negate: boolean; regex: RegExp }>> {
  const rules: Array<{ negate: boolean; regex: RegExp }> = [];
  // Always ignore .git
  rules.push(...compileIgnoreRules(".git/\n.whyslow/\n"));
  for (const file of ignoreFiles) {
    const raw = await readTextIfExists(path.join(cwd, file));
    if (raw) {
      rules.push(...compileIgnoreRules(raw));
    }
  }
  return rules;
}
