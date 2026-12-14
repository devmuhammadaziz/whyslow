import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { z } from "zod";

const callFrameSchema = z
  .object({
    functionName: z.string().optional(),
    url: z.string().optional(),
    scriptId: z.string().optional(),
  })
  .passthrough();

const profileNodeSchema = z
  .object({
    id: z.number(),
    callFrame: callFrameSchema,
    hitCount: z.number().optional(),
    children: z.array(z.number()).optional(),
  })
  .passthrough();

const cpuProfileSchema = z
  .object({
    nodes: z.array(profileNodeSchema),
    samples: z.array(z.number()).optional(),
    timeDeltas: z.array(z.number()).optional(),
  })
  .passthrough();

export interface PackageSelfTime {
  label: string;
  hitCount: number;
  percent: number;
  durationMs: number;
}

/**
 * Map a CPU profile frame URL to a package name or "your code".
 */
export function packageFromUrl(url: string | undefined, projectRoot?: string): string | null {
  if (!url || url.startsWith("node:") || url === "native" || url.startsWith("internal/")) {
    return null;
  }

  const normalized = url.replace("file://", "");
  const nm = `${path.sep}node_modules${path.sep}`;
  const idx = normalized.lastIndexOf(nm);
  if (idx !== -1) {
    const rest = normalized.slice(idx + nm.length);
    const parts = rest.split(path.sep).filter(Boolean);
    const first = parts[0];
    if (!first) {
      return "node_modules";
    }
    if (first.startsWith("@")) {
      const second = parts[1];
      return second ? `${first}/${second}` : first;
    }
    return first;
  }

  if (projectRoot) {
    const root = path.resolve(projectRoot);
    if (normalized.startsWith(root)) {
      return "your code";
    }
  }

  return "your code";
}

export function aggregateProfile(
  profile: z.infer<typeof cpuProfileSchema>,
  projectRoot?: string,
): Map<string, number> {
  const hits = new Map<string, number>();

  for (const node of profile.nodes) {
    const count = node.hitCount ?? 0;
    if (count <= 0) {
      continue;
    }
    const label = packageFromUrl(node.callFrame.url, projectRoot);
    if (!label) {
      continue;
    }
    hits.set(label, (hits.get(label) ?? 0) + count);
  }

  return hits;
}

export function toPackageSelfTimes(
  hits: Map<string, number>,
  totalMs: number,
  limit = 12,
): PackageSelfTime[] {
  const totalHits = [...hits.values()].reduce((sum, n) => sum + n, 0);
  if (totalHits === 0) {
    return [];
  }

  const rows = [...hits.entries()]
    .map(([label, hitCount]) => {
      const percent = (hitCount / totalHits) * 100;
      return {
        label,
        hitCount,
        percent,
        durationMs: totalMs > 0 ? (hitCount / totalHits) * totalMs : 0,
      };
    })
    .sort((a, b) => b.hitCount - a.hitCount);

  return rows.slice(0, limit);
}

export async function parseCpuProfiles(
  profileDir: string,
  projectRoot: string,
  totalMs: number,
): Promise<{ packages: PackageSelfTime[]; warnings: string[] }> {
  const warnings: string[] = [];
  let files: string[];
  try {
    files = (await readdir(profileDir)).filter((f) => f.endsWith(".cpuprofile"));
  } catch {
    return {
      packages: [],
      warnings: ["CPU profile directory missing; skipped dependency breakdown."],
    };
  }

  if (files.length === 0) {
    return {
      packages: [],
      warnings: ["No .cpuprofile files produced; dependency breakdown unavailable."],
    };
  }

  const merged = new Map<string, number>();
  for (const file of files) {
    try {
      const raw = await readFile(path.join(profileDir, file), "utf8");
      const json: unknown = JSON.parse(raw);
      const parsed = cpuProfileSchema.safeParse(json);
      if (!parsed.success) {
        warnings.push(`Skipped unreadable CPU profile: ${file}`);
        continue;
      }
      const part = aggregateProfile(parsed.data, projectRoot);
      for (const [label, count] of part) {
        merged.set(label, (merged.get(label) ?? 0) + count);
      }
    } catch {
      warnings.push(`Failed to parse CPU profile: ${file}`);
    }
  }

  return { packages: toPackageSelfTimes(merged, totalMs), warnings };
}
