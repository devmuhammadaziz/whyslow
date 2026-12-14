import { access, readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

const IGNORE_DIRS = new Set([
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
]);

export async function pathExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function walkFiles(
  root: string,
  options: {
    maxDepth?: number;
    includeNodeModules?: boolean;
    extensions?: Set<string>;
    /** When true, do not skip dist/.next/build-style directories (for bundle analysis). */
    includeOutputDirs?: boolean;
  } = {},
): Promise<string[]> {
  const maxDepth = options.maxDepth ?? 12;
  const results: string[] = [];

  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > maxDepth) {
      return;
    }
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!options.includeOutputDirs && IGNORE_DIRS.has(entry.name)) {
          continue;
        }
        if (entry.name === "node_modules" && !options.includeNodeModules) {
          continue;
        }
        if (options.includeOutputDirs && entry.name === "node_modules") {
          continue;
        }
        await walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      if (options.extensions && !options.extensions.has(path.extname(entry.name))) {
        continue;
      }
      results.push(full);
    }
  }

  await walk(root, 0);
  return results;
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
