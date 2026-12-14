import { readFile } from "node:fs/promises";
import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { pathExists, walkFiles } from "../core/fs-walk.js";

function countReexports(source: string): number {
  const patterns = [
    /export\s+\*\s+from\s+['"][^'"]+['"]/g,
    /export\s+\{[^}]+\}\s+from\s+['"][^'"]+['"]/g,
  ];
  let count = 0;
  for (const re of patterns) {
    const matches = source.match(re);
    count += matches?.length ?? 0;
  }
  return count;
}

export async function scanBarrelFiles(cwd: string, scope?: string): Promise<Finding[]> {
  const root = scope ? path.resolve(cwd, scope) : cwd;
  if (!(await pathExists(root))) {
    return [];
  }

  const files = await walkFiles(root, {
    extensions: new Set([".ts", ".tsx", ".js", ".jsx", ".mjs"]),
    maxDepth: 12,
  });

  const barrels: Array<{ file: string; count: number }> = [];
  for (const file of files) {
    const base = path.basename(file);
    if (
      base !== "index.ts" &&
      base !== "index.tsx" &&
      base !== "index.js" &&
      base !== "index.jsx"
    ) {
      continue;
    }
    let source: string;
    try {
      source = await readFile(file, "utf8");
    } catch {
      continue;
    }
    const count = countReexports(source);
    if (count >= 5) {
      barrels.push({ file: path.relative(cwd, file) || file, count });
    }
  }

  barrels.sort((a, b) => b.count - a.count);
  if (barrels.length === 0) {
    return [];
  }

  const top = barrels.slice(0, 5);
  return [
    createFinding({
      id: "barrel-files",
      severity: barrels.some((b) => b.count >= 15) ? "warn" : "info",
      title: "Barrel files may hurt tree-shaking",
      evidence: top.map((b) => `${b.file} (${String(b.count)} re-exports)`).join(", "),
      fix: "Import modules directly instead of through fat index.ts barrels; prefer explicit entry points.",
      savingsMs: Math.min(12_000, barrels.reduce((s, b) => s + b.count, 0) * 200),
    }),
  ];
}
