import { z } from "zod";

export const dockerLayerSchema = z.object({
  id: z.string(),
  step: z.string(),
  durationMs: z.number().nonnegative(),
  cache: z.enum(["hit", "miss", "unknown"]),
});

export type DockerLayer = z.infer<typeof dockerLayerSchema>;

/**
 * Parse `docker build --progress=plain` output for step timings and cache status.
 */
export function parseDockerBuildLog(output: string): DockerLayer[] {
  const layers = new Map<
    string,
    { step: string; durationMs: number; cache: DockerLayer["cache"] }
  >();

  for (const line of output.split(/\r?\n/)) {
    // #12 [4/8] RUN npm install
    const start = /^#(\d+)\s+(\[[^\]]+\]\s+.+)$/.exec(line);
    if (start?.[1] && start[2]) {
      const id = start[1];
      const existing = layers.get(id);
      layers.set(id, {
        step: start[2].trim(),
        durationMs: existing?.durationMs ?? 0,
        cache: existing?.cache ?? "unknown",
      });
      continue;
    }

    // #12 CACHED
    const cached = /^#(\d+)\s+CACHED\b/i.exec(line);
    if (cached?.[1]) {
      const id = cached[1];
      const existing = layers.get(id) ?? { step: `step ${id}`, durationMs: 0, cache: "hit" };
      layers.set(id, { ...existing, cache: "hit", durationMs: existing.durationMs || 0 });
      continue;
    }

    // #12 DONE 12.3s
    const done = /^#(\d+)\s+DONE\s+([\d.]+)s\b/i.exec(line);
    if (done?.[1] && done[2]) {
      const id = done[1];
      const seconds = Number(done[2]);
      const existing = layers.get(id) ?? {
        step: `step ${id}`,
        durationMs: 0,
        cache: "miss",
      };
      layers.set(id, {
        ...existing,
        durationMs: Number.isFinite(seconds) ? seconds * 1000 : existing.durationMs,
        cache: existing.cache === "hit" ? "hit" : "miss",
      });
    }
  }

  return [...layers.entries()]
    .map(([id, value]) => ({
      id: `#${id}`,
      step: value.step,
      durationMs: value.durationMs,
      cache: value.cache,
    }))
    .filter((l) => l.step.length > 0)
    .sort((a, b) => b.durationMs - a.durationMs);
}
