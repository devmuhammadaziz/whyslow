import { lstat, readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { pathExists } from "../core/fs-walk.js";
import type { ProjectContext } from "../core/project-context.js";
import { formatSize } from "../ui/format.js";

interface InstalledPackage {
  name: string;
  version: string;
  realDir: string;
}

async function directorySizeOnce(root: string, maxEntries = 50_000): Promise<number> {
  let total = 0;
  let count = 0;
  const seen = new Set<string>();

  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (count >= maxEntries) {
        return;
      }
      const full = path.join(dir, entry.name);
      let real: string;
      try {
        real = await realpath(full);
      } catch {
        continue;
      }
      if (seen.has(real)) {
        continue;
      }
      seen.add(real);
      if (entry.isDirectory() || entry.isSymbolicLink()) {
        const st = await lstat(full).catch(() => null);
        if (st?.isDirectory() || st?.isSymbolicLink()) {
          await walk(real);
        }
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      count += 1;
      try {
        const s = await stat(real);
        total += s.size;
      } catch {
        // skip
      }
    }
  }

  await walk(root);
  return total;
}

async function collectPackages(dir: string, found: InstalledPackage[], depth = 0): Promise<void> {
  if (depth > 6 || found.length > 5000) {
    return;
  }
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }

  const seenReal = new Set(found.map((f) => f.realDir));

  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.name.startsWith("@")) {
      await collectPackages(full, found, depth + 1);
      continue;
    }
    let realDir: string;
    try {
      realDir = await realpath(full);
    } catch {
      continue;
    }
    if (seenReal.has(realDir)) {
      continue;
    }
    try {
      const raw = await readFile(path.join(realDir, "package.json"), "utf8");
      const json: unknown = JSON.parse(raw);
      if (
        typeof json === "object" &&
        json !== null &&
        "name" in json &&
        "version" in json &&
        typeof json.name === "string" &&
        typeof json.version === "string"
      ) {
        found.push({ name: json.name, version: json.version, realDir });
        seenReal.add(realDir);
      }
    } catch {
      // not a package
    }
    const nested = path.join(realDir, "node_modules");
    if (await pathExists(nested)) {
      await collectPackages(nested, found, depth + 1);
    }
  }
}

export async function scanNodeModules(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  const nm = path.join(cwd, "node_modules");
  if (!(await pathExists(nm))) {
    return [];
  }

  const findings: Finding[] = [];
  const size = await directorySizeOnce(nm);
  const sizeMb = size / (1024 * 1024);

  if (sizeMb >= 400) {
    findings.push(
      createFinding({
        id: "node-modules-huge",
        severity: sizeMb >= 800 ? "critical" : "warn",
        title: "node_modules is very large",
        evidence: `node_modules is ${formatSize(size)} on disk (symlink-resolved)`,
        why: "Huge dependency trees slow installs, Docker context, and cold starts.",
        fix: "Prune unused deps and prefer pnpm for dedupe.",
        fixSnippet: "npx depcheck",
        effort: "1 hour",
        impact: "high",
        confidence: "verified",
      }),
    );
  } else if (sizeMb >= 150) {
    findings.push(
      createFinding({
        id: "node-modules-large",
        severity: "info",
        title: "node_modules is fairly large",
        evidence: `node_modules is ${formatSize(size)} on disk (symlink-resolved)`,
        why: "Larger trees still cost install and CI cache restore time.",
        fix: "Audit and remove unused packages.",
        fixSnippet: "npx depcheck",
        effort: "10 minutes",
        impact: "low",
        confidence: "verified",
      }),
    );
  }

  const installed: InstalledPackage[] = [];
  await collectPackages(nm, installed);
  const byName = new Map<string, Set<string>>();
  for (const pkg of installed) {
    const versions = byName.get(pkg.name) ?? new Set<string>();
    versions.add(pkg.version);
    byName.set(pkg.name, versions);
  }

  const important = new Set(["react", "react-dom", "styled-components", "next", "vue"]);
  const dupes = [...byName.entries()]
    .filter(([, versions]) => versions.size > 1)
    .sort((a, b) => b[1].size - a[1].size)
    .slice(0, 8);

  const prodDupes = dupes.filter(([name]) => important.has(name) || ctx?.productionDeps.has(name));

  if (
    prodDupes.length > 0 ||
    (dupes.length >= 5 && (ctx?.kind === "web-app" || ctx?.kind === "monorepo"))
  ) {
    const show = (prodDupes.length > 0 ? prodDupes : dupes).slice(0, 8);
    const evidence = show
      .map(([name, versions]) => `${name} (${[...versions].join(", ")})`)
      .join("; ");
    findings.push(
      createFinding({
        id: "duplicate-packages",
        severity: prodDupes.length > 0 ? "warn" : "info",
        title: "Duplicate package versions installed",
        evidence: `Multiple versions found for: ${evidence}`,
        why: "Duplicate versions inflate install size and can ship multiple copies of the same library.",
        fix: "Dedupe with your package manager and pin shared versions via overrides/resolutions.",
        fixSnippet: "pnpm dedupe   # or npm dedupe",
        effort: "10 minutes",
        impact: prodDupes.length > 0 ? "high" : "medium",
        confidence: "verified",
      }),
    );
  } else if (dupes.length > 0) {
    findings.push(
      createFinding({
        id: "duplicate-packages",
        severity: "info",
        title: "Duplicate package versions installed",
        evidence: `Mostly toolchain dupes: ${dupes
          .slice(0, 5)
          .map(([name, versions]) => `${name} (${[...versions].join(", ")})`)
          .join("; ")}`,
        why: "Toolchain duplicates rarely ship to users but still bloat local installs.",
        fix: "Optional: pin shared eslint/esbuild versions via overrides.",
        fixSnippet: '{\n  "overrides": { "esbuild": "$esbuild" }\n}',
        effort: "10 minutes",
        impact: "low",
        confidence: "verified",
        relevant: ctx?.kind !== "cli-library",
        ...(ctx?.kind === "cli-library"
          ? {
              notRelevantReason: "CLI/library project — toolchain-only duplicates are usually fine",
            }
          : {}),
      }),
    );
  }

  return findings;
}
