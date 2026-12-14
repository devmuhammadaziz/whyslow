import type { ModuleWeight } from "./modules.js";

export interface PackageStat {
  name: string;
  bytes: number;
  chunks: string[];
}

export interface BundleInsights {
  duplicated: PackageStat[];
  oversized: PackageStat[];
  unusedLikely: PackageStat[];
}

const HEAVY_ALTERNATIVES: Record<string, string> = {
  moment: "Replace with dayjs or date-fns",
  lodash: "Use lodash-es per-method imports or native APIs",
  jquery: "Remove jQuery; use native DOM APIs",
  "core-js": "Ship fewer polyfills via modern browserslist targets",
  axios: "Consider fetch / ky / ofetch for smaller clients",
};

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

export function analyzePackages(modules: ModuleWeight[]): BundleInsights {
  const packages = aggregatePackages(modules);
  const duplicated = packages.filter((p) => p.chunks.length > 1);
  const oversized = packages.filter((p) => p.bytes >= 100 * 1024);
  // Heuristic for "unused big imports": heavy known libs that often ship unused APIs,
  // or oversized packages that only appear in a non-entry vendor chunk once.
  const unusedLikely = packages.filter((p) => {
    if (HEAVY_ALTERNATIVES[p.name]) {
      return true;
    }
    return p.bytes >= 200 * 1024 && p.chunks.length === 1;
  });

  return { duplicated, oversized, unusedLikely };
}

export function suggestBundleFixes(
  insights: BundleInsights,
  largestModules: ModuleWeight[],
): string[] {
  const suggestions: string[] = [];

  for (const pkg of insights.oversized.slice(0, 3)) {
    const alt = HEAVY_ALTERNATIVES[pkg.name];
    if (alt) {
      suggestions.push(`${pkg.name} is ${formatKb(pkg.bytes)} in the bundle — ${alt}.`);
    } else {
      suggestions.push(
        `${pkg.name} is ${formatKb(pkg.bytes)} — load it with a dynamic import() on the routes that need it.`,
      );
    }
  }

  for (const pkg of insights.duplicated.slice(0, 2)) {
    if (suggestions.length >= 5) {
      break;
    }
    suggestions.push(
      `${pkg.name} is duplicated across ${String(pkg.chunks.length)} chunks — configure a shared vendor chunk or dedupe versions.`,
    );
  }

  for (const mod of largestModules.slice(0, 2)) {
    if (suggestions.length >= 5) {
      break;
    }
    if (mod.packageName && suggestions.some((s) => s.includes(mod.packageName ?? ""))) {
      continue;
    }
    suggestions.push(
      `Large module ${mod.module} (${formatKb(mod.bytes)}) — split or lazy-load the feature that pulls it in.`,
    );
  }

  if (suggestions.length === 0) {
    suggestions.push(
      "Bundle looks lean. Keep watching size with `whyslow bundle` after dependency changes.",
    );
  }

  return suggestions.slice(0, 5);
}

function formatKb(bytes: number): string {
  return `${String(Math.round(bytes / 1024))} KB`;
}
