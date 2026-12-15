import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { directorySizeBytes, pathExists, readTextIfExists } from "../core/fs-walk.js";
import { impactForMissingCache, type ProjectContext } from "../core/project-context.js";
import { findWorkspaceRoot } from "../core/workspace-root.js";
import { formatSize } from "../ui/format.js";

async function hasAny(dir: string, files: string[]): Promise<boolean> {
  for (const file of files) {
    if (await pathExists(path.join(dir, file))) {
      return true;
    }
  }
  return false;
}

function turboTaskMissingCacheFields(raw: string, taskName: string): boolean {
  // Look for "build": { ... } without outputs or inputs
  const re = new RegExp(`"${taskName}"\\s*:\\s*\\{([^}]*)\\}`, "s");
  const m = re.exec(raw);
  if (!m?.[1]) {
    // task may be missing entirely
    return /"tasks"\s*:/.test(raw);
  }
  const body = m[1];
  return !/"outputs"\s*:/.test(body) && !/"inputs"\s*:/.test(body);
}

export async function scanCacheAndDocker(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  const findings: Finding[] = [];
  const ws = await findWorkspaceRoot(cwd);
  const searchDirs = [...new Set([cwd, ws.root])];

  const hasTurbo = await hasAny(ws.root, ["turbo.json"]);
  const hasNx = await hasAny(ws.root, ["nx.json"]);
  const hasBuildCacheMarker =
    hasTurbo ||
    hasNx ||
    (await hasAny(cwd, [".turbo", ".nx"])) ||
    (await hasAny(ws.root, [".turbo", ".nx"]));

  const pkgText = await readTextIfExists(path.join(cwd, "package.json"));
  const pkgHasBuild = pkgText?.includes('"build"') ?? false;

  if (pkgHasBuild && hasTurbo) {
    const turboRaw = (await readTextIfExists(path.join(ws.root, "turbo.json"))) ?? "";
    if (turboTaskMissingCacheFields(turboRaw, "build")) {
      findings.push(
        createFinding({
          id: "turbo-task-missing-outputs",
          severity: "warn",
          title: "Turbo build task missing outputs/inputs",
          evidence: `turbo.json at ${path.relative(cwd, path.join(ws.root, "turbo.json")) || "turbo.json"} — build task has no outputs/inputs`,
          why: "Without outputs/inputs, Turbo cannot restore this app's build artifacts from cache.",
          fix: 'Add "outputs" (and ideally "inputs") to the build task in turbo.json.',
          fixSnippet:
            '"build": { "dependsOn": ["^build"], "outputs": [".next/**", "!.next/cache/**"] }',
          effort: "10 minutes",
          impact: "high",
          confidence: "verified",
          doNotApplyWhen:
            "Skip if this package is intentionally uncached (codegen-only or always-local scripts).",
        }),
      );
    }
  } else if (pkgHasBuild && !hasBuildCacheMarker) {
    const decided = ctx
      ? impactForMissingCache(ctx)
      : { impact: "medium" as const, relevant: true };
    findings.push(
      createFinding({
        id: "missing-build-cache",
        severity: decided.impact === "high" ? "warn" : "info",
        title: "No build cache configuration detected",
        evidence: `No turbo.json / nx.json under ${cwd} or workspace root ${ws.root}`,
        why: "Without a persistent cache, CI and monorepo builds redo work that could be restored.",
        fix: "Add Turbo/Nx remote cache, or cache node_modules in CI.",
        fixSnippet:
          "# .github/workflows/ci.yml\n- uses: actions/cache@v4\n  with:\n    path: ~/.npm\n    key: npm-${{ hashFiles('**/package-lock.json') }}",
        effort: "10 minutes",
        impact: decided.impact,
        confidence: "heuristic",
        relevant: decided.relevant,
        doNotApplyWhen: "Skip for tiny single-package apps without CI.",
        ...(decided.reason ? { notRelevantReason: decided.reason } : {}),
      }),
    );
  }

  let hasDocker = false;
  let dockerDir = cwd;
  for (const dir of searchDirs) {
    if (
      (await pathExists(path.join(dir, "Dockerfile"))) ||
      (await pathExists(path.join(dir, "dockerfile")))
    ) {
      hasDocker = true;
      dockerDir = dir;
      break;
    }
  }
  if (hasDocker) {
    const hasIgnore =
      (await pathExists(path.join(dockerDir, ".dockerignore"))) ||
      (await pathExists(path.join(ws.root, ".dockerignore"))) ||
      (await pathExists(path.join(cwd, ".dockerignore")));
    if (!hasIgnore) {
      findings.push(
        createFinding({
          id: "missing-dockerignore",
          severity: "warn",
          title: "Dockerfile without .dockerignore",
          evidence: `Dockerfile under ${path.relative(cwd, dockerDir) || "."} but no .dockerignore at app or workspace root`,
          why: "Docker sends the whole tree as context, so node_modules/.git bloat every build upload.",
          fix: "Add a .dockerignore excluding node_modules, .git, dist, and caches.",
          fixSnippet: "node_modules\n.git\ndist\n.whyslow\ncoverage\n",
          effort: "1 minute",
          impact: "high",
          confidence: "verified",
          doNotApplyWhen: "Skip only if the Docker context is already a tiny pre-built directory.",
        }),
      );
    }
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
    const gitignore =
      (await readTextIfExists(path.join(cwd, ".gitignore"))) ??
      (await readTextIfExists(path.join(ws.root, ".gitignore"))) ??
      "";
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
        doNotApplyWhen: "Skip if the folder is intentionally published or mounted.",
      }),
    );
  }

  return findings;
}
