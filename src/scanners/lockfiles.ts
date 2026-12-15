import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { pathExists } from "../core/fs-walk.js";

const LOCKFILES = [
  { file: "package-lock.json", manager: "npm" },
  { file: "yarn.lock", manager: "yarn" },
  { file: "pnpm-lock.yaml", manager: "pnpm" },
  { file: "bun.lockb", manager: "bun" },
  { file: "bun.lock", manager: "bun" },
];

export async function scanLockfiles(cwd: string): Promise<Finding[]> {
  const present: string[] = [];
  for (const lock of LOCKFILES) {
    if (await pathExists(path.join(cwd, lock.file))) {
      present.push(`${lock.manager} (${lock.file})`);
    }
  }

  if (present.length === 0) {
    return [
      createFinding({
        id: "no-lockfile",
        severity: "warn",
        title: "No lockfile found",
        evidence: "Missing package-lock.json / yarn.lock / pnpm-lock.yaml / bun.lock*",
        why: "Without a lockfile, installs are non-reproducible and CI caches cannot key reliably.",
        fix: "Commit a single lockfile for your package manager.",
        fixSnippet: "npm i --package-lock-only   # or pnpm install / yarn / bun install",
        effort: "1 minute",
        impact: "high",
        confidence: "verified",
      }),
    ];
  }

  if (present.length > 1) {
    return [
      createFinding({
        id: "multiple-lockfiles",
        severity: "warn",
        title: "Multiple lockfiles detected",
        evidence: present.join(", "),
        why: "Multiple lockfiles confuse which installer CI/local tooling should use and thrash installs.",
        fix: "Keep one package manager and delete the extra lockfiles.",
        fixSnippet: "rm yarn.lock   # example: keep only package-lock.json",
        effort: "1 minute",
        impact: "medium",
        confidence: "verified",
      }),
    ];
  }

  return [];
}
