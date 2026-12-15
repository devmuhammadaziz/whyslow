import { isFrameworkCorePackage } from "./package-name.js";
import type { BundleInsights, PackageStat } from "./analyze-types.js";
import type { ModuleWeight } from "./modules.js";

export type { PackageStat, BundleInsights } from "./analyze-types.js";

export function aggregatePackages(modules: ModuleWeight[]): PackageStat[] {
  const map = new Map<string, { bytes: number; chunks: Set<string> }>();
  for (const mod of modules) {
    if (!mod.packageName) {
      continue;
    }
    const entry = map.get(mod.packageName) ?? { bytes: 0, chunks: new Set<string>() };
    entry.bytes += mod.bytes;
    entry.chunks.add(mod.chunk);
    map.set(mod.packageName, entry);
  }
  return [...map.entries()]
    .map(([name, value]) => ({
      name,
      bytes: value.bytes,
      chunks: [...value.chunks].sort(),
    }))
    .sort((a, b) => b.bytes - a.bytes);
}

/**
 * Separate real duplication problems from normal code splitting.
 */
export function analyzePackages(modules: ModuleWeight[]): BundleInsights {
  const clientModules = modules.filter(
    (m) => !/\.next\/server\//.test(m.chunk.replaceAll("\\", "/")),
  );
  const packages = aggregatePackages(clientModules);
  const oversized = packages.filter((p) => p.bytes >= 100 * 1024);

  const multiChunkNormal = packages.filter(
    (p) => p.chunks.length > 1 && !isFrameworkCorePackage(p.name),
  );

  // Same module path+size in 4+ chunks, >50KB — abnormal copy
  const byKey = new Map<string, { module: string; bytes: number; chunks: Set<string> }>();
  for (const mod of clientModules) {
    if (mod.bytes < 50 * 1024) {
      continue;
    }
    if (mod.packageName && isFrameworkCorePackage(mod.packageName)) {
      continue;
    }
    const key = `${mod.module}::${String(mod.bytes)}`;
    const entry = byKey.get(key) ?? {
      module: mod.module,
      bytes: mod.bytes,
      chunks: new Set<string>(),
    };
    entry.chunks.add(mod.chunk);
    byKey.set(key, entry);
  }
  const duplicatedModules = [...byKey.values()]
    .filter((e) => e.chunks.size >= 4)
    .map((e) => ({
      module: e.module,
      bytes: e.bytes,
      chunks: [...e.chunks].sort(),
    }));

  const frameworkHit = packages.some((p) => isFrameworkCorePackage(p.name) && p.chunks.length > 1);

  return {
    duplicatedVersions: [], // version matrix needs lockfile; leave empty unless filled by caller
    multiChunkNormal,
    duplicatedModules,
    oversized,
    frameworkInternalsNote: frameworkHit
      ? "framework internals appear in multiple chunks (normal code splitting)"
      : null,
  };
}
