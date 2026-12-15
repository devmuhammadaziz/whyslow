import { readFile } from "node:fs/promises";
import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { walkFiles } from "../core/fs-walk.js";
import type { ProjectContext } from "../core/project-context.js";
import { shouldIgnoreRelative } from "../core/scan-ignore.js";

import { scanLintAndFonts } from "./lint-fonts.js";

/** Circular imports, dynamic imports, tests-import-app, plus lint/font helpers. */
export async function scanCodePatterns(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  return [
    ...(await scanCircularImports(cwd, ctx)),
    ...(await scanDynamicImportOpportunities(cwd, ctx)),
    ...(await scanLintAndFonts(cwd, ctx)),
  ];
}

async function listSource(
  cwd: string,
  ctx?: ProjectContext,
  exts = new Set([".ts", ".tsx", ".js", ".jsx"]),
): Promise<string[]> {
  const files = await walkFiles(cwd, {
    maxDepth: 8,
    extensions: exts,
    projectRoot: cwd,
    ...(ctx?.ignore ? { ignore: ctx.ignore } : {}),
  });
  return files.filter((f) => !shouldIgnoreRelative(path.relative(cwd, f), ctx?.ignore ?? {}));
}

function resolveRelative(
  fromFile: string,
  spec: string,
  cwd: string,
  existing: Set<string>,
): string | null {
  if (!spec.startsWith(".")) {
    return null;
  }
  const resolved = path.resolve(path.dirname(fromFile), spec);
  const withoutExt = resolved.replace(/\.(js|jsx|ts|tsx|mjs|cjs)$/i, "");
  const candidates = [
    resolved,
    withoutExt,
    `${withoutExt}.ts`,
    `${withoutExt}.tsx`,
    `${withoutExt}.js`,
    `${withoutExt}.jsx`,
    path.join(withoutExt, "index.ts"),
    path.join(withoutExt, "index.tsx"),
    path.join(withoutExt, "index.js"),
  ];
  for (const c of candidates) {
    if (existing.has(c)) {
      return c;
    }
  }
  return null;
}

async function scanCircularImports(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  const files = (await listSource(cwd, ctx)).slice(0, 400);
  const graph = new Map<string, string[]>();
  const existing = new Set(files);

  for (const file of files) {
    let raw = "";
    try {
      raw = await readFile(file, "utf8");
    } catch {
      continue;
    }
    const edges: string[] = [];
    const re =
      /(?:import|export)\s+[^'";]*?from\s+['"](\.[^'"]+)['"]|require\(\s*['"](\.[^'"]+)['"]\s*\)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(raw)) !== null) {
      const spec = m[1] ?? m[2];
      if (!spec) {
        continue;
      }
      const resolved = resolveRelative(file, spec, cwd, existing);
      if (resolved) {
        edges.push(resolved);
      }
    }
    graph.set(file, edges);
  }

  const cycles: string[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];

  function dfs(node: string): void {
    if (visited.has(node) || cycles.length >= 3) {
      return;
    }
    if (visiting.has(node)) {
      const idx = stack.indexOf(node);
      if (idx >= 0) {
        cycles.push([...stack.slice(idx), node].map((f) => path.relative(cwd, f)).join(" → "));
      }
      return;
    }
    visiting.add(node);
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      dfs(next);
    }
    stack.pop();
    visiting.delete(node);
    visited.add(node);
  }

  for (const file of files) {
    dfs(file);
    if (cycles.length >= 3) {
      break;
    }
  }

  if (cycles.length === 0) {
    return [];
  }
  return [
    createFinding({
      id: "circular-imports",
      severity: "warn",
      title: "Circular imports detected",
      evidence: cycles.slice(0, 3).join("; "),
      why: "Cycles force bundlers/typecheckers to revisit modules and can defeat tree-shaking.",
      fix: "Break the cycle by extracting shared types/helpers into a leaf module.",
      fixSnippet: "// move shared types to ./types.ts and import from both sides",
      effort: "1 hour",
      impact: "medium",
      confidence: "verified",
    }),
  ];
}

async function scanDynamicImportOpportunities(
  cwd: string,
  ctx?: ProjectContext,
): Promise<Finding[]> {
  if (ctx?.kind === "cli-library" || ctx?.kind === "api") {
    return [];
  }
  const files = await listSource(cwd, ctx);
  const routeLike = files.filter((f) => {
    const rel = path.relative(cwd, f).replaceAll("\\", "/");
    return /\/(pages|app|routes|views)\//.test(rel) || /\/(Page|Route|Screen)\.[jt]sx?$/.test(rel);
  });
  const heavy = ["moment", "lodash", "chart.js", "three", "monaco-editor", "@mui/icons-material"];
  const hits: string[] = [];
  for (const file of routeLike.slice(0, 80)) {
    let raw = "";
    try {
      raw = await readFile(file, "utf8");
    } catch {
      continue;
    }
    if (/import\s*\(/.test(raw)) {
      continue;
    }
    const found = heavy.filter((h) => new RegExp(`from\\s+['"]${h.replace("/", "\\/")}`).test(raw));
    if (found.length > 0) {
      hits.push(`${path.relative(cwd, file)} imports ${found.join(", ")} statically`);
    }
  }
  if (hits.length === 0) {
    return [];
  }
  return [
    createFinding({
      id: "dynamic-import-opportunity",
      severity: "info",
      title: "Heavy modules statically imported on routes",
      evidence: hits.slice(0, 5).join("; "),
      why: "Static imports of heavy libs on routes force them into the initial bundle.",
      fix: "Use dynamic import() / next/dynamic / React.lazy for route-only heavy modules.",
      fixSnippet: "const Chart = lazy(() => import('chart.js'))",
      effort: "1 hour",
      impact: "medium",
      confidence: "heuristic",
    }),
  ];
}
