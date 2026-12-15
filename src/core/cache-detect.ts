export interface CacheDetection {
  cached: boolean;
  signals: string[];
}

const RULES: Array<{ id: string; pattern: RegExp }> = [
  { id: "turbo-full", pattern: /FULL TURBO/i },
  { id: "turbo-hit", pattern: /\bcache hit\b/i },
  { id: "nx-local", pattern: /\[local cache\]/i },
  { id: "nx-remote", pattern: /\[remote cache\]/i },
  { id: "next-cache", pattern: /\b(using|restored).{0,40}cache\b/i },
  { id: "vite-cache", pattern: /\bvite.{0,20}cache\b|\bcache (hit|reused)\b/i },
  { id: "docker-cached", pattern: /^#\d+\s+CACHED\b/im },
];

export function detectCacheHits(output: string): CacheDetection {
  const signals: string[] = [];
  for (const rule of RULES) {
    if (rule.pattern.test(output)) {
      signals.push(rule.id);
    }
  }
  return { cached: signals.length > 0, signals };
}

export function suggestUncachedMeasurement(signals: string[]): string | null {
  if (signals.length === 0) {
    return null;
  }
  if (signals.some((s) => s.startsWith("turbo"))) {
    return "This run looks cached (Turbo). Re-measure with `turbo run build --force` for a cold timing.";
  }
  if (signals.some((s) => s.startsWith("nx"))) {
    return "This run looks cached (Nx). Re-measure with `nx reset` or `--skip-nx-cache` for a cold timing.";
  }
  if (signals.includes("docker-cached")) {
    return "Docker layers were CACHED. Use `docker build --no-cache` for a real layer timing.";
  }
  return "This run looks cached. Re-run with the tool's --force / no-cache flag for a cold measurement.";
}
