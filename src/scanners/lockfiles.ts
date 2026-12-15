import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { pathExists } from "../core/fs-walk.js";
import { findLockfilesUp, findWorkspaceRoot } from "../core/workspace-root.js";

const LOCKFILES = [
  { file: "package-lock.json", manager: "npm" },
  { file: "yarn.lock", manager: "yarn" },
  { file: "pnpm-lock.yaml", manager: "pnpm" },
  { file: "bun.lockb", manager: "bun" },
  { file: "bun.lock", manager: "bun" },
];

function describeLock(absolute: string, cwd: string, root: string): string {
  const relCwd = path.relative(cwd, absolute).replaceAll("\\", "/");
  const relRoot = path.relative(root, absolute).replaceAll("\\", "/");
  const base = path.basename(absolute);
  const manager = LOCKFILES.find((l) => l.file === base)?.manager ?? "unknown";
  if (path.resolve(path.dirname(absolute)) === path.resolve(root) && root !== cwd) {
    return `${manager} (${relRoot || base} at workspace root)`;
  }
  return `${manager} (${relCwd || base})`;
}

/**
 * Lockfile check walks up to the workspace root so nested apps never
 * false-positive "no lockfile" when the root has pnpm-lock.yaml.
 */
export async function scanLockfiles(cwd: string): Promise<Finding[]> {
  const ws = await findWorkspaceRoot(cwd);
  const absoluteLocks = await findLockfilesUp(cwd, ws.root);
  // Also check cwd + root explicitly for any we might have missed
  for (const dir of [cwd, ws.root]) {
    for (const lock of LOCKFILES) {
      const full = path.join(dir, lock.file);
      if ((await pathExists(full)) && !absoluteLocks.includes(full)) {
        absoluteLocks.push(full);
      }
    }
  }
  const unique = [...new Set(absoluteLocks.map((p) => path.resolve(p)))];
  const present = unique.map((p) => describeLock(p, cwd, ws.root));

  if (present.length === 0) {
    return [
      createFinding({
        id: "no-lockfile",
        severity: "warn",
        title: "No lockfile found",
        evidence: `Missing package-lock.json / yarn.lock / pnpm-lock.yaml / bun.lock* under ${cwd} and workspace root ${ws.root}`,
        why: "Without a lockfile, installs are non-reproducible and CI caches cannot key reliably.",
        fix: "Commit a single lockfile for your package manager at the workspace root.",
        fixSnippet: "pnpm install   # or npm i --package-lock-only / yarn / bun install",
        effort: "1 minute",
        impact: "high",
        confidence: "verified",
        doNotApplyWhen:
          "Do not apply if this folder is not a JS package (e.g. docs-only) or install is fully vendored elsewhere.",
      }),
    ];
  }

  const managers = new Set(
    unique.map((p) => LOCKFILES.find((l) => l.file === path.basename(p))?.manager).filter(Boolean),
  );
  if (managers.size > 1) {
    return [
      createFinding({
        id: "multiple-lockfiles",
        severity: "warn",
        title: "Multiple lockfiles detected",
        evidence: present.join(", "),
        why: "Multiple lockfiles confuse which installer CI/local tooling should use and thrash installs.",
        fix: "Keep one package manager and delete the extra lockfiles.",
        fixSnippet: "rm yarn.lock   # example: keep only pnpm-lock.yaml",
        effort: "1 minute",
        impact: "medium",
        confidence: "verified",
        doNotApplyWhen:
          "Do not delete lockfiles that belong to intentionally separate package managers in different packages.",
      }),
    ];
  }

  return [];
}
