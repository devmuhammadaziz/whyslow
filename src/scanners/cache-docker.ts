import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { directorySizeBytes, pathExists, readTextIfExists } from "../core/fs-walk.js";
import { formatSize } from "../ui/format.js";

async function hasAny(cwd: string, files: string[]): Promise<boolean> {
  for (const file of files) {
    if (await pathExists(path.join(cwd, file))) {
      return true;
    }
  }
  return false;
}

export async function scanCacheAndDocker(cwd: string): Promise<Finding[]> {
  const findings: Finding[] = [];

  const hasBuildCacheMarker = await hasAny(cwd, [
    "turbo.json",
    "nx.json",
    ".turbo",
    ".nx",
    "cache",
    ".cache",
  ]);

  const pkgText = await readTextIfExists(path.join(cwd, "package.json"));
  const pkgHasBuild = pkgText?.includes('"build"') ?? false;

  if (pkgHasBuild && !hasBuildCacheMarker) {
    findings.push(
      createFinding({
        id: "missing-build-cache",
        severity: "info",
        title: "No build cache configuration detected",
        evidence: "No turbo/nx/.cache markers found alongside a build script",
        fix: "Add a persistent build cache (Turbo/Nx remote cache, or CI dependency caching).",
        savingsMs: 12_000,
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
        fix: "Add a .dockerignore that excludes node_modules, .git, dist, and local caches.",
        savingsMs: 15_000,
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
        fix: `Add ${name}/ to .gitignore (and .dockerignore) so it is not copied or watched.`,
        savingsMs: 7_000,
      }),
    );
  }

  return findings;
}
