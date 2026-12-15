import { readFile } from "node:fs/promises";
import path from "node:path";

import { pathExists } from "./fs-walk.js";

/** Always-ignored directory names (unless includeTests overrides test dirs). */
export const ALWAYS_IGNORE_DIRS = new Set([
  ".git",
  ".whyslow",
  "dist",
  "build",
  "coverage",
  ".next",
  ".nuxt",
  ".output",
  ".turbo",
  ".cache",
  "node_modules",
  "examples",
  "docs",
  "fixtures",
  "__mocks__",
]);

export const TEST_IGNORE_DIRS = new Set(["tests", "__tests__", "test", "spec", "__test__"]);

export interface ScanIgnoreOptions {
  includeTests?: boolean;
  /** Extra relative path prefixes to skip (posix-style). */
  extraPrefixes?: string[];
}

export async function loadGitignoreRules(cwd: string): Promise<string[]> {
  const file = path.join(cwd, ".gitignore");
  if (!(await pathExists(file))) {
    return [];
  }
  try {
    const raw = await readFile(file, "utf8");
    return raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("!") && !l.startsWith("#"));
  } catch {
    return [];
  }
}

function matchesGitignore(relPosix: string, rules: string[]): boolean {
  for (const rule of rules) {
    const cleaned = rule.replace(/^\//, "").replace(/\/$/, "");
    if (!cleaned) {
      continue;
    }
    if (cleaned.includes("*")) {
      const re = new RegExp(
        `^${cleaned
          .replace(/[.+^${}()|[\]\\]/g, "\\$&")
          .replace(/\*\*/g, ".*")
          .replace(/\*/g, "[^/]*")}$`,
      );
      if (re.test(relPosix) || re.test(path.posix.basename(relPosix))) {
        return true;
      }
      continue;
    }
    if (
      relPosix === cleaned ||
      relPosix.startsWith(`${cleaned}/`) ||
      relPosix.split("/").includes(cleaned)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Decide if a path relative to project root should be skipped during scans.
 */
export function shouldIgnoreRelative(
  relPath: string,
  options: ScanIgnoreOptions & { gitignoreRules?: string[] } = {},
): boolean {
  const rel = relPath.replaceAll("\\", "/").replace(/^\.\//, "");
  if (!rel) {
    return false;
  }
  const parts = rel.split("/");

  for (const part of parts) {
    if (ALWAYS_IGNORE_DIRS.has(part)) {
      return true;
    }
    if (!options.includeTests && TEST_IGNORE_DIRS.has(part)) {
      return true;
    }
  }

  // Explicit fixtures path anywhere
  if (!options.includeTests && parts.includes("fixtures")) {
    return true;
  }

  for (const prefix of options.extraPrefixes ?? []) {
    const p = prefix.replaceAll("\\", "/").replace(/\/$/, "");
    if (rel === p || rel.startsWith(`${p}/`)) {
      return true;
    }
  }

  if (options.gitignoreRules && matchesGitignore(rel, options.gitignoreRules)) {
    return true;
  }

  return false;
}

export function isUnderFixtures(relPath: string): boolean {
  const parts = relPath.replaceAll("\\", "/").split("/");
  return parts.includes("fixtures") || parts.includes("tests") || parts.includes("__tests__");
}
