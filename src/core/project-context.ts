import { readdir } from "node:fs/promises";
import path from "node:path";

import { detectFrameworks, detectPackageManager, type Framework } from "./detect.js";
import { walkFiles } from "./fs-walk.js";
import { detectMonorepo } from "./monorepo.js";
import { readPackageJson } from "./package-json.js";
import { loadGitignoreRules, shouldIgnoreRelative, type ScanIgnoreOptions } from "./scan-ignore.js";

export type ProjectKind = "cli-library" | "small-site" | "web-app" | "api" | "monorepo";

export interface ProjectContext {
  kind: ProjectKind;
  frameworks: Framework[];
  packageManager: string;
  fileCount: number;
  dependencyCount: number;
  isMonorepo: boolean;
  apps: string[];
  hasCi: boolean;
  productionDeps: Set<string>;
  ignore: ScanIgnoreOptions & { gitignoreRules: string[] };
}

async function countSourceFiles(cwd: string, ignore: ProjectContext["ignore"]): Promise<number> {
  const files = await walkFiles(cwd, {
    maxDepth: 8,
    extensions: new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".vue", ".svelte"]),
  });
  return files.filter((f) => {
    const rel = path.relative(cwd, f);
    return !shouldIgnoreRelative(rel, ignore);
  }).length;
}

export async function detectProjectContext(
  cwd: string,
  options: ScanIgnoreOptions = {},
): Promise<ProjectContext> {
  const gitignoreRules = await loadGitignoreRules(cwd);
  const ignore = {
    includeTests: options.includeTests === true,
    gitignoreRules,
    ...(options.extraPrefixes ? { extraPrefixes: options.extraPrefixes } : {}),
  };

  const pkg = await readPackageJson(cwd);
  const mono = await detectMonorepo(cwd);
  const frameworks = await detectFrameworks(cwd);
  const packageManager = await detectPackageManager(cwd);
  const productionDeps = new Set(Object.keys(pkg?.dependencies ?? {}));
  const dependencyCount =
    Object.keys(pkg?.dependencies ?? {}).length + Object.keys(pkg?.devDependencies ?? {}).length;

  let fileCount = 0;
  try {
    fileCount = await countSourceFiles(cwd, ignore);
  } catch {
    fileCount = 0;
  }

  const hasCi =
    (await pathExistsSafe(path.join(cwd, ".github", "workflows"))) ||
    (await pathExistsSafe(path.join(cwd, ".gitlab-ci.yml")));

  let kind: ProjectKind = "cli-library";
  if (mono.isMonorepo) {
    kind = "monorepo";
  } else if (frameworks.includes("next") || frameworks.includes("nuxt")) {
    kind = "web-app";
  } else if (frameworks.includes("vite") || frameworks.includes("astro")) {
    kind = fileCount < 40 && dependencyCount < 30 ? "small-site" : "web-app";
  } else if (
    (pkg?.scripts?.["start"] && !pkg.scripts["dev"]) ||
    /api|server|backend/i.test(pkg?.name ?? "")
  ) {
    kind = "api";
  } else if (pkg?.["bin"] || pkg?.name?.startsWith("@") || fileCount < 80) {
    kind = "cli-library";
  }

  return {
    kind,
    frameworks,
    packageManager,
    fileCount,
    dependencyCount,
    isMonorepo: mono.isMonorepo,
    apps: mono.apps,
    hasCi,
    productionDeps,
    ignore,
  };
}

async function pathExistsSafe(p: string): Promise<boolean> {
  try {
    await readdir(p);
    return true;
  } catch {
    try {
      const { access } = await import("node:fs/promises");
      await access(p);
      return true;
    } catch {
      return false;
    }
  }
}

/** Context-aware impact for "missing build cache". */
export function impactForMissingCache(ctx: ProjectContext): {
  impact: "high" | "medium" | "low";
  relevant: boolean;
  reason?: string;
} {
  if (ctx.kind === "monorepo" || ctx.hasCi) {
    return { impact: "high", relevant: true };
  }
  if (ctx.kind === "cli-library" || ctx.kind === "small-site" || ctx.kind === "api") {
    return {
      impact: "low",
      relevant: false,
      reason: `${ctx.kind} without CI — persistent build cache is optional`,
    };
  }
  return { impact: "medium", relevant: true };
}
