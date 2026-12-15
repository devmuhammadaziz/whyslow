import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { directorySizeBytes, pathExists, readTextIfExists } from "../core/fs-walk.js";
import { impactForMissingCache, type ProjectContext } from "../core/project-context.js";
import { formatSize } from "../ui/format.js";

async function hasAny(cwd: string, files: string[]): Promise<boolean> {
  for (const file of files) {
    if (await pathExists(path.join(cwd, file))) {
      return true;
    }
  }
  return false;
}

export async function scanCacheAndDocker(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  const findings: Finding[] = [];

  const hasBuildCacheMarker = await hasAny(cwd, ["turbo.json", "nx.json", ".turbo", ".nx"]);

  const pkgText = await readTextIfExists(path.join(cwd, "package.json"));
  const pkgHasBuild = pkgText?.includes('"build"') ?? false;

  if (pkgHasBuild && !hasBuildCacheMarker) {
    const decided = ctx
      ? impactForMissingCache(ctx)
      : { impact: "medium" as const, relevant: true };
    findings.push(
      createFinding({
        id: "missing-build-cache",
        severity: decided.impact === "high" ? "warn" : "info",
        title: "No build cache configuration detected",
        evidence: "No turbo.json / nx.json found alongside a build script",
        why: "Without a persistent cache, CI and monorepo builds redo work that could be restored.",
        fix: "Add Turbo/Nx remote cache, or cache node_modules in CI.",
        fixSnippet:
          "# .github/workflows/ci.yml\n- uses: actions/cache@v4\n  with:\n    path: ~/.npm\n    key: npm-${{ hashFiles('**/package-lock.json') }}",
        effort: "10 minutes",
        impact: decided.impact,
        confidence: "heuristic",
        relevant: decided.relevant,
        ...(decided.reason ? { notRelevantReason: decided.reason } : {}),
      }),
    );
  }

  const hasDocker =
    (await pathExists(path.join(cwd, "Dockerfile"))) ||
    (await pathExists(path.join(cwd, "dockerfile")));
  if (hasDocker && !(await pathExists(path.join(cwd, ".dockerignore")))) {
    findings.push(
      createFinding({
        id: "missing-dockerignore",
        severity: "warn",
        title: "Dockerfile without .dockerignore",
        evidence: "Dockerfile present but .dockerignore is missing",
        why: "Docker sends the whole tree as context, so node_modules/.git bloat every build upload.",
        fix: "Add a .dockerignore excluding node_modules, .git, dist, and caches.",
        fixSnippet: "node_modules\n.git\ndist\n.whyslow\ncoverage\n",
        effort: "1 minute",
        impact: "high",
        confidence: "verified",
      }),
    );
  }

  const suspects = ["coverage", "tmp", "temp", ".cache", "storybook-static"];
  for (const name of suspects) {
    const full = path.join(cwd, name);
    if (!(await pathExists(full))) {
      continue;
    }
    const size = await directorySizeBytes(full);
    if (size < 20 * 1024 * 1024) {
      continue;
    }
    const gitignore = (await readTextIfExists(path.join(cwd, ".gitignore"))) ?? "";
    const ignored = gitignore.split("\n").some((line) => {
      const trimmed = line.trim();
      return trimmed === name || trimmed === `/${name}` || trimmed === `${name}/`;
    });
    if (ignored) {
      continue;
    }
    findings.push(
      createFinding({
        id: `huge-unignored-${name}`,
        severity: "warn",
        title: `Large unignored folder: ${name}`,
        evidence: `${name}/ is ${formatSize(size)} and not clearly ignored in .gitignore`,
        why: "Unignored build artifacts get copied into Docker contexts and watched by tooling.",
        fix: `Add ${name}/ to .gitignore and .dockerignore.`,
        fixSnippet: `${name}/`,
        effort: "1 minute",
        impact: "medium",
        confidence: "verified",
      }),
    );
  }

  return findings;
}
