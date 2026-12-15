import type { PackageSelfTime } from "../core/cpuprofile.js";

export interface SuggestionInput {
  steps: Array<{ label: string; durationMs: number }>;
  packages: PackageSelfTime[];
  totalMs: number;
}

const FAST_BUILD_MS = 1000;
const BOTTLENECK_MIN_MS = 1000;
const BOTTLENECK_MIN_SHARE = 0.3;

function pickBiggest(
  items: Array<{ label: string; durationMs: number }>,
): { label: string; durationMs: number } | null {
  if (items.length === 0) {
    return null;
  }
  return items.reduce((best, item) => (item.durationMs > best.durationMs ? item : best));
}

export function isFastBuild(totalMs: number): boolean {
  return totalMs < FAST_BUILD_MS;
}

/**
 * Only report a bottleneck when there are 2+ steps and the top step is
 * both over 1s and over 30% of total. Packages alone never invent a bottleneck.
 */
export function pickBottleneck(
  steps: Array<{ label: string; durationMs: number }>,
  _packages: PackageSelfTime[],
  totalMs: number,
): { label: string; durationMs: number } | null {
  if (isFastBuild(totalMs) || steps.length < 2) {
    return null;
  }
  const stepBest = pickBiggest(steps);
  if (!stepBest) {
    return null;
  }
  const total = totalMs > 0 ? totalMs : steps.reduce((sum, s) => sum + s.durationMs, 0);
  if (total <= 0) {
    return null;
  }
  if (stepBest.durationMs < BOTTLENECK_MIN_MS) {
    return null;
  }
  if (stepBest.durationMs / total < BOTTLENECK_MIN_SHARE) {
    return null;
  }
  return stepBest;
}

/**
 * Build up to 3 suggestions tied to a detected cause. No generic filler.
 */
export function buildSuggestions(input: SuggestionInput): string[] {
  if (isFastBuild(input.totalMs)) {
    return [];
  }

  const suggestions: string[] = [];
  const labels = [
    ...input.steps.map((s) => s.label.toLowerCase()),
    ...input.packages.map((p) => p.label.toLowerCase()),
  ].join(" ");

  if (labels.includes("type-check") || labels.includes("typescript") || labels.includes("tsc")) {
    suggestions.push(
      "Type-check is expensive in-build: skip it during vite/next build and run `tsc --noEmit` in CI separately.",
    );
  }
  if (labels.includes("sharp") || labels.includes("image")) {
    suggestions.push(
      "Image processing is dominating CPU time — cache transformed images and avoid re-encoding on every build.",
    );
  }
  if (labels.includes("moment") || labels.includes("lodash")) {
    const heavy = labels.includes("moment") ? "moment" : "lodash";
    suggestions.push(
      `${heavy} is heavy in the build graph — replace with a lighter alternative or trim unused imports.`,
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

  return suggestions.slice(0, 3);
}
