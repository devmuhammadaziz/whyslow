import { lstat, readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { pathExists } from "../core/fs-walk.js";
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

export async function scanNodeModules(cwd: string): Promise<Finding[]> {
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
        fix: "Prune unused deps, switch to pnpm for dedupe, and avoid committing generated folders.",
        savingsMs: sizeMb >= 800 ? 20_000 : 8_000,
      }),
    );
  } else if (sizeMb >= 150) {
    findings.push(
      createFinding({
        id: "node-modules-large",
        severity: "info",
        title: "node_modules is fairly large",
        evidence: `node_modules is ${formatSize(size)} on disk (symlink-resolved)`,
        fix: "Audit dependencies with a size tool and remove unused packages.",
        savingsMs: 3_000,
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

  const dupes = [...byName.entries()]
    .filter(([, versions]) => versions.size > 1)
    .sort((a, b) => b[1].size - a[1].size)
    .slice(0, 8);

  if (dupes.length > 0) {
    const evidence = dupes
      .map(([name, versions]) => `${name} (${[...versions].join(", ")})`)
      .join("; ");
    findings.push(
      createFinding({
        id: "duplicate-packages",
        severity: dupes.length >= 5 ? "warn" : "info",
        title: "Duplicate package versions installed",
        evidence: `Multiple versions found for: ${evidence}`,
        fix: "Dedupe with your package manager (pnpm is strongest) and pin shared versions via overrides/resolutions.",
        savingsMs: Math.min(15_000, dupes.length * 1_500),
      }),
    );
  }

  return findings;
}
