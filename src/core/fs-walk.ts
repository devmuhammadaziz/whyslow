import { access, readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

import {
  ALWAYS_IGNORE_DIRS,
  shouldIgnoreRelative,
  TEST_IGNORE_DIRS,
  type ScanIgnoreOptions,
} from "./scan-ignore.js";

export async function pathExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

const walkMemo = new Map<string, string[]>();

function walkCacheKey(
  root: string,
  options: {
    maxDepth?: number;
    includeNodeModules?: boolean;
    extensions?: Set<string>;
    includeOutputDirs?: boolean;
    projectRoot?: string;
    ignore?: ScanIgnoreOptions & { gitignoreRules?: string[] };
    maxFiles?: number;
  },
): string {
  const exts = options.extensions ? [...options.extensions].sort().join(",") : "*";
  const ign = options.ignore
    ? `${String(options.ignore.includeTests)}:${(options.ignore.gitignoreRules ?? []).join("|")}`
    : "";
  return [
    root,
    String(options.maxDepth ?? 12),
    String(options.includeNodeModules === true),
    String(options.includeOutputDirs === true),
    options.projectRoot ?? root,
    exts,
    ign,
    String(options.maxFiles ?? 0),
  ].join("\0");
}

export async function walkFiles(
  root: string,
  options: {
    maxDepth?: number;
    includeNodeModules?: boolean;
    extensions?: Set<string>;
    includeOutputDirs?: boolean;
    /** Project root for relative ignore decisions. Defaults to root. */
    projectRoot?: string;
    ignore?: ScanIgnoreOptions & { gitignoreRules?: string[] };
    /** Soft cap — stop collecting after this many files. */
    maxFiles?: number;
  } = {},
): Promise<string[]> {
  const key = walkCacheKey(root, options);
  const cached = walkMemo.get(key);
  if (cached) {
    return cached;
  }

  const maxDepth = options.maxDepth ?? 12;
  const projectRoot = options.projectRoot ?? root;
  const maxFiles = options.maxFiles ?? Number.POSITIVE_INFINITY;
  const results: string[] = [];

  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > maxDepth || results.length >= maxFiles) {
      return;
    }
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= maxFiles) {
        return;
      }
      const full = path.join(dir, entry.name);
      const rel = path.relative(projectRoot, full);

      if (entry.isDirectory()) {
        if (entry.name === "node_modules" && !options.includeNodeModules) {
          continue;
        }
        if (options.includeOutputDirs && entry.name === "node_modules") {
          continue;
        }
        if (!options.includeOutputDirs) {
          if (ALWAYS_IGNORE_DIRS.has(entry.name)) {
            continue;
          }
          if (!options.ignore?.includeTests && TEST_IGNORE_DIRS.has(entry.name)) {
            continue;
          }
          if (shouldIgnoreRelative(rel, options.ignore ?? {})) {
            continue;
          }
        }
        await walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      if (!options.includeOutputDirs && shouldIgnoreRelative(rel, options.ignore ?? {})) {
        continue;
      }
      if (options.extensions && !options.extensions.has(path.extname(entry.name))) {
        continue;
      }
      results.push(full);
    }
  }

  await walk(root, 0);
  walkMemo.set(key, results);
  return results;
}

/** Clear walk memo (tests / long-running CLI). */
export function clearWalkCache(): void {
  walkMemo.clear();
}

export async function directorySizeBytes(root: string, maxEntries = 50_000): Promise<number> {
  let total = 0;
  let count = 0;

  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (count >= maxEntries) {
        return;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      count += 1;
      try {
        const s = await stat(full);
        total += s.size;
      } catch {
        // skip
      }
    }
  }

  await walk(root);
  return total;
}

export async function readTextIfExists(filePath: string): Promise<string | null> {
  try {
    return await readFile(filePath, "utf8");
  } catch {
    return null;
  }
}
