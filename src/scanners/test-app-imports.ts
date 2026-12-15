import { readFile } from "node:fs/promises";
import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { walkFiles } from "../core/fs-walk.js";
import type { ProjectContext } from "../core/project-context.js";

/** Flag unit tests that import the whole app entry. */
export async function scanTestsImportApp(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  const testFiles = await walkFiles(cwd, {
    maxDepth: 8,
    extensions: new Set([".ts", ".tsx", ".js", ".jsx"]),
    projectRoot: cwd,
    ignore: {
      includeTests: true,
      ...(ctx ? { gitignoreRules: ctx.ignore.gitignoreRules } : {}),
    },
  });
  const tests = testFiles.filter((f) => {
    const rel = path.relative(cwd, f).replaceAll("\\", "/");
    return (
      /\.(test|spec|sample-test)\.[jt]sx?$/.test(rel) ||
      rel.includes("/__tests__/") ||
      rel.includes("/tests/")
    );
  });
  const hits: string[] = [];
  for (const file of tests.slice(0, 80)) {
    let raw = "";
    try {
      raw = await readFile(file, "utf8");
    } catch {
      continue;
    }
    if (
      /from\s+['"](\.\.\/)+src(\/index)?['"]/.test(raw) ||
      /from\s+['"](\.\.\/)+App['"]/.test(raw) ||
      /from\s+['"]@\/app['"]/.test(raw)
    ) {
      hits.push(path.relative(cwd, file));
    }
  }
  if (hits.length === 0) {
    return [];
  }
  return [
    createFinding({
      id: "tests-import-whole-app",
      severity: "info",
      title: "Tests import the whole app entry",
      evidence: hits.slice(0, 6).join(", "),
      why: "Importing the app entry pulls the full module graph into unit tests and slows suites.",
      fix: "Import the specific module under test instead of the app root.",
      fixSnippet: "import { sum } from '../sum' // not from '../src'",
      effort: "10 minutes",
      impact: "medium",
      confidence: "heuristic",
    }),
  ];
}
