import type { PackageSelfTime } from "../core/cpuprofile.js";

export interface SuggestionInput {
  steps: Array<{ label: string; durationMs: number }>;
  packages: PackageSelfTime[];
}

function pickBiggest(
  items: Array<{ label: string; durationMs: number }>,
): { label: string; durationMs: number } | null {
  if (items.length === 0) {
    return null;
  }
  return items.reduce((best, item) => (item.durationMs > best.durationMs ? item : best));
}

/**
 * Build 1-3 concrete fix suggestions from steps and CPU package breakdown.
 */
export function buildSuggestions(input: SuggestionInput): string[] {
  const suggestions: string[] = [];
  const labels = [
    ...input.steps.map((s) => s.label.toLowerCase()),
    ...input.packages.map((p) => p.label.toLowerCase()),
  ].join(" ");
  const bottleneck =
    pickBiggest(input.steps) ??
    pickBiggest(input.packages.map((p) => ({ label: p.label, durationMs: p.durationMs })));

  if (labels.includes("type-check") || labels.includes("typescript") || labels.includes("tsc")) {
    suggestions.push(
      "Type-check is expensive in-build: skip it during vite/next build and run `tsc --noEmit` in CI separately.",
    );
  }
  if (labels.includes("sharp")) {
    suggestions.push(
      "sharp is dominating CPU time — cache transformed images and avoid re-encoding on every build.",
    );
  }
  if (
    labels.includes("esbuild") &&
    (bottleneck?.label.toLowerCase().includes("esbuild") ?? false)
  ) {
    suggestions.push(
      "esbuild time is high — reduce transformed entry points or move heavy work out of the critical path.",
    );
  }
  if (labels.includes("sass") || labels.includes("less") || labels.includes("postcss")) {
    suggestions.push(
      "CSS processing is heavy — enable caching or trim unused stylesheets/plugins.",
    );
  }
  if (labels.includes("static generation") || labels.includes("generating static")) {
    suggestions.push(
      "Static generation dominates — reduce pages generated at build time or switch heavy routes to on-demand ISR.",
    );
  }
  if (labels.includes("optimize") || labels.includes("minify") || labels.includes("terser")) {
    suggestions.push(
      "Minify/optimize is slow — try esbuild minify, or disable source maps in production builds.",
    );
  }
  if (labels.includes("babel")) {
    suggestions.push(
      "Babel transform is costly — prefer SWC/esbuild native transforms where possible.",
    );
  }

  if (suggestions.length === 0 && bottleneck) {
    suggestions.push(
      `Biggest cost is "${bottleneck.label}" — profile that step and remove unnecessary work from it.`,
    );
    suggestions.push(
      "Compare against a previous run with `whyslow compare` after you change the build.",
    );
  }

  if (suggestions.length === 0) {
    suggestions.push("Re-run with more verbose tooling to capture step timings.");
  }

  return suggestions.slice(0, 3);
}

export function pickBottleneck(
  steps: Array<{ label: string; durationMs: number }>,
  packages: PackageSelfTime[],
): { label: string; durationMs: number } | null {
  const packageSteps = packages.map((p) => ({ label: p.label, durationMs: p.durationMs }));
  // Prefer step bottleneck; if a package is a larger share of total, surface that.
  const stepBest = pickBiggest(steps);
  const pkgBest = pickBiggest(packageSteps);
  if (!stepBest) {
    return pkgBest;
  }
  if (!pkgBest) {
    return stepBest;
  }
  return pkgBest.durationMs > stepBest.durationMs * 0.8 ? pkgBest : stepBest;
}
