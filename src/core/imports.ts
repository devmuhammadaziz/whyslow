import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

import { WhySlowError } from "./errors.js";

const SOURCE_EXT = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts"]);

export interface ImportHeavyFile {
  file: string;
  sizeBytes: number;
  importSizeBytes: number;
}

async function listSourceFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist" || entry.name.startsWith(".")) {
        continue;
      }
      files.push(...(await listSourceFiles(full)));
      continue;
    }
    if (SOURCE_EXT.has(path.extname(entry.name))) {
      files.push(full);
    }
  }
  return files;
}

function extractSpecifiers(source: string): string[] {
  const specs: string[] = [];
  const patterns = [
    /import\s+(?:[^'";]+?\s+from\s+)?['"]([^'"]+)['"]/g,
    /export\s+[^'";]+?\s+from\s+['"]([^'"]+)['"]/g,
    /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(source)) !== null) {
      if (match[1]) {
        specs.push(match[1]);
      }
    }
  }
  return specs;
}

async function fileSize(filePath: string): Promise<number | null> {
  try {
    const s = await stat(filePath);
    return s.isFile() ? s.size : null;
  } catch {
    return null;
  }
}

async function resolveExisting(fromFile: string, specifier: string): Promise<string | null> {
  if (!specifier.startsWith(".") && !specifier.startsWith("/")) {
    return null;
  }
  const base = path.resolve(path.dirname(fromFile), specifier);
  const stripped = base.replace(/\.(js|jsx|mjs|cjs|ts|tsx)$/, "");
  const candidates = [
    base,
    stripped,
    `${stripped}.ts`,
    `${stripped}.tsx`,
    `${stripped}.js`,
    `${stripped}.jsx`,
    `${stripped}.mjs`,
    `${stripped}.cjs`,
    path.join(stripped, "index.ts"),
    path.join(stripped, "index.tsx"),
    path.join(stripped, "index.js"),
  ];
  for (const candidate of candidates) {
    const size = await fileSize(candidate);
    if (size !== null) {
      return candidate;
    }
  }
  return null;
}

async function importTreeSize(
  filePath: string,
  seen: Set<string>,
  cache: Map<string, number>,
): Promise<number> {
  const cached = cache.get(filePath);
  if (cached !== undefined) {
    return cached;
  }
  if (seen.has(filePath)) {
    return 0;
  }
  seen.add(filePath);

  const own = (await fileSize(filePath)) ?? 0;
  let total = own;
  try {
    const source = await readFile(filePath, "utf8");
    for (const spec of extractSpecifiers(source)) {
      const resolved = await resolveExisting(filePath, spec);
      if (!resolved) {
        continue;
      }
      total += await importTreeSize(resolved, seen, cache);
    }
  } catch {
    // Ignore unreadable files.
  }

  cache.set(filePath, total);
  return total;
}

/**
 * Rank files under a folder by transitive local import tree size.
 * Does not perform a partial build.
 */
export async function analyzeImportSizes(
  onlyPath: string,
  cwd: string,
): Promise<ImportHeavyFile[]> {
  const absolute = path.resolve(cwd, onlyPath);
  let st;
  try {
    st = await stat(absolute);
  } catch {
    throw new WhySlowError(
      `Path not found for --only: ${onlyPath}. Pass an existing file or folder.`,
      "ONLY_PATH_MISSING",
    );
  }

  const targets: string[] = [];
  if (st.isFile()) {
    targets.push(absolute);
  } else if (st.isDirectory()) {
    targets.push(...(await listSourceFiles(absolute)));
  } else {
    throw new WhySlowError(`--only path is not a file or folder: ${onlyPath}`, "ONLY_PATH_INVALID");
  }

  const cache = new Map<string, number>();
  const rows: ImportHeavyFile[] = [];

  for (const file of targets) {
    const sizeBytes = (await fileSize(file)) ?? 0;
    const importSizeBytes = await importTreeSize(file, new Set(), cache);
    rows.push({
      file: path.relative(cwd, file) || file,
      sizeBytes,
      importSizeBytes,
    });
  }

  return rows.sort((a, b) => b.importSizeBytes - a.importSizeBytes).slice(0, 15);
}
