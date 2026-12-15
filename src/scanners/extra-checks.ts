import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { pathExists, readTextIfExists, walkFiles } from "../core/fs-walk.js";
import { readPackageJson } from "../core/package-json.js";
import type { ProjectContext } from "../core/project-context.js";
import { shouldIgnoreRelative } from "../core/scan-ignore.js";

/**
 * Additional heuristic/verified checks (CI cache, eslint on dist, turbo outputs, etc.).
 */
export async function scanExtraChecks(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  const findings: Finding[] = [];
  findings.push(...(await scanGithubActionsCache(cwd, ctx)));
  findings.push(...(await scanEslintIgnore(cwd)));
  findings.push(...(await scanTurboOutputs(cwd, ctx)));
  findings.push(...(await scanGiantFiles(cwd, ctx)));
  findings.push(...(await scanIconLibraries(cwd)));
  findings.push(...(await scanDevDepMisplaced(cwd)));
  return findings;
}

async function scanGithubActionsCache(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  const dir = path.join(cwd, ".github", "workflows");
  if (!(await pathExists(dir))) {
    return [];
  }
  let files: string[] = [];
  try {
    files = (await readdir(dir)).filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"));
  } catch {
    return [];
  }
  let mentionsNode = false;
  let hasCache = false;
  for (const file of files) {
    const raw = (await readTextIfExists(path.join(dir, file))) ?? "";
    if (/node|npm|pnpm|yarn|bun/i.test(raw)) {
      mentionsNode = true;
    }
    if (/actions\/cache|setup-node.*cache|pnpm\/action-setup|cache:\s*['"]npm/i.test(raw)) {
      hasCache = true;
    }
  }
  if (!mentionsNode || hasCache) {
    return [];
  }
  return [
    createFinding({
      id: "ci-missing-node-cache",
      severity: "warn",
      title: "GitHub Actions workflow missing Node/pnpm cache",
      evidence: `${String(files.length)} workflow file(s) under .github/workflows with no actions/cache or setup-node cache`,
      why: "CI reinstalls dependencies every run without a cache key for node_modules or the pnpm store.",
      fix: "Enable setup-node cache or actions/cache for your lockfile.",
      fixSnippet:
        ctx?.packageManager === "pnpm" || ctx?.kind === "monorepo"
          ? "- uses: actions/setup-node@v4\n  with:\n    node-version: 20\n    cache: pnpm"
          : "- uses: actions/setup-node@v4\n  with:\n    node-version: 20\n    cache: npm",
      effort: "10 minutes",
      impact: ctx?.hasCi || ctx?.kind === "monorepo" ? "high" : "medium",
      confidence: "verified",
    }),
  ];
}

async function scanEslintIgnore(cwd: string): Promise<Finding[]> {
  const candidates = ["eslint.config.js", "eslint.config.mjs", ".eslintrc.cjs", ".eslintrc.js"];
  for (const name of candidates) {
    const raw = await readTextIfExists(path.join(cwd, name));
    if (!raw) {
      continue;
    }
    if (/dist\/|\.next\/|build\//.test(raw) && /ignores|ignorePatterns/.test(raw)) {
      return [];
    }
    if (!/ignores|ignorePatterns/.test(raw)) {
      return [
        createFinding({
          id: "eslint-no-dist-ignore",
          severity: "info",
          title: "ESLint config may lint build output",
          evidence: `${name} has no ignores/ignorePatterns for dist/.next/build`,
          why: "Linting generated output wastes CPU and produces noisy false positives.",
          fix: "Ignore dist, build, and .next in ESLint.",
          fixSnippet: "ignores: ['dist/**', 'build/**', '.next/**']",
          effort: "1 minute",
          impact: "low",
          confidence: "heuristic",
        }),
      ];
    }
  }
  return [];
}

async function scanTurboOutputs(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  if (!ctx?.isMonorepo && !(await pathExists(path.join(cwd, "turbo.json")))) {
    return [];
  }
  const raw = await readTextIfExists(path.join(cwd, "turbo.json"));
  if (!raw) {
    return [];
  }
  if (/"outputs"\s*:/.test(raw)) {
    return [];
  }
  return [
    createFinding({
      id: "turbo-missing-outputs",
      severity: "warn",
      title: "Turbo tasks missing outputs config",
      evidence: "turbo.json has no outputs fields on tasks",
      why: "Without outputs, Turbo cannot restore task artifacts from cache effectively.",
      fix: 'Add "outputs" to build tasks in turbo.json.',
      fixSnippet: '"build": { "outputs": ["dist/**"] }',
      effort: "10 minutes",
      impact: "high",
      confidence: "verified",
    }),
  ];
}

async function scanGiantFiles(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  const files = await walkFiles(cwd, {
    maxDepth: 8,
    extensions: new Set([".ts", ".tsx", ".js", ".jsx"]),
    projectRoot: cwd,
    ...(ctx?.ignore ? { ignore: ctx.ignore } : {}),
  });
  const giants: string[] = [];
  for (const file of files.slice(0, 2000)) {
    const rel = path.relative(cwd, file);
    if (shouldIgnoreRelative(rel, ctx?.ignore ?? {})) {
      continue;
    }
    try {
      const raw = await readFile(file, "utf8");
      const lines = raw.split(/\r?\n/).length;
      if (lines > 1000) {
        giants.push(`${rel} (${String(lines)} lines)`);
      }
    } catch {
      // skip
    }
  }
  if (giants.length === 0) {
    return [];
  }
  return [
    createFinding({
      id: "giant-source-files",
      severity: "info",
      title: "Very large source files",
      evidence: giants.slice(0, 5).join(", "),
      why: "Files over ~1000 lines are slower to typecheck/transform and harder to tree-shake.",
      fix: "Split giant modules into smaller units.",
      fixSnippet: "// extract helpers into ./fooHelpers.ts",
      effort: "1 hour",
      impact: "low",
      confidence: "verified",
    }),
  ];
}

async function scanIconLibraries(cwd: string): Promise<Finding[]> {
  const pkg = await readPackageJson(cwd);
  if (!pkg?.dependencies) {
    return [];
  }
  const heavyIcons = ["@fortawesome/fontawesome-free", "material-icons", "react-icons"];
  const hits = heavyIcons.filter((n) => n in (pkg.dependencies ?? {}));
  if (hits.length === 0) {
    return [];
  }
  return [
    createFinding({
      id: "heavy-icon-library",
      severity: "warn",
      title: "Full icon library in dependencies",
      evidence: hits.map((h) => `${h}@${pkg.dependencies?.[h] ?? "?"}`).join(", "),
      why: "Full icon packs often pull thousands of glyphs into the install/bundle graph.",
      fix: "Import individual icons or use a lighter set.",
      fixSnippet: "import { FaCheck } from 'react-icons/fa'",
      effort: "10 minutes",
      impact: "medium",
      confidence: "verified",
    }),
  ];
}

async function scanDevDepMisplaced(cwd: string): Promise<Finding[]> {
  const pkg = await readPackageJson(cwd);
  if (!pkg?.dependencies) {
    return [];
  }
  const shouldBeDev = ["typescript", "eslint", "prettier", "vitest", "jest", "tsup", "vite"];
  const misplaced = shouldBeDev.filter((n) => n in (pkg.dependencies ?? {}));
  if (misplaced.length === 0) {
    return [];
  }
  return [
    createFinding({
      id: "deps-should-be-dev",
      severity: "info",
      title: "Build tools listed in dependencies",
      evidence: misplaced.join(", "),
      why: "Shipping build/test tools as production deps bloats install size for consumers/deploy.",
      fix: "Move them to devDependencies.",
      fixSnippet: `npm install -D ${misplaced.join(" ")} && npm uninstall ${misplaced.join(" ")}`,
      effort: "1 minute",
      impact: "low",
      confidence: "verified",
    }),
  ];
}

/** Optional: detect empty public images dirs — unused helper for size stats. */
export async function fileSizeIfExists(filePath: string): Promise<number | null> {
  try {
    return (await stat(filePath)).size;
  } catch {
    return null;
  }
}
