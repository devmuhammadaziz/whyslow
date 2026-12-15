import { readFile } from "node:fs/promises";
import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { pathExists, walkFiles } from "../core/fs-walk.js";
import type { ProjectContext } from "../core/project-context.js";
import { shouldIgnoreRelative } from "../core/scan-ignore.js";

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

export async function scanBarrelFiles(
  cwd: string,
  scope?: string,
  ctx?: ProjectContext,
): Promise<Finding[]> {
  const root = scope ? path.resolve(cwd, scope) : cwd;
  if (!(await pathExists(root))) {
    return [];
  }

  const files = await walkFiles(root, {
    extensions: new Set([".ts", ".tsx", ".js", ".jsx", ".mjs"]),
    maxDepth: 12,
    projectRoot: cwd,
    ...(ctx?.ignore ? { ignore: ctx.ignore } : {}),
  });

  const barrels: Array<{ file: string; count: number }> = [];
  for (const file of files) {
    const rel = path.relative(cwd, file);
    if (shouldIgnoreRelative(rel, ctx?.ignore ?? {})) {
      continue;
    }
    const base = path.basename(file);
    if (!/^index\.(ts|tsx|js|jsx|mjs)$/.test(base)) {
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
      barrels.push({ file: rel || file, count });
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
      why: "Fat index re-exports force bundlers to consider more modules than a direct import needs.",
      fix: "Import modules directly instead of through fat index.ts barrels.",
      fixSnippet: "import { Button } from './ui/Button' // not from './ui'",
      effort: "10 minutes",
      impact: "low",
      confidence: "heuristic",
    }),
  ];
}
