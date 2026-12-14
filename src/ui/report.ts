import pc from "picocolors";

import { formatDuration } from "./format.js";

export interface ReportStep {
  label: string;
  durationMs: number;
}

export interface ReportOptions {
  useColor?: boolean;
  suggestions?: string[];
}

function shouldUseColor(explicit?: boolean): boolean {
  if (explicit !== undefined) {
    return explicit;
  }
  if (process.env["NO_COLOR"] !== undefined) {
    return false;
  }
  return process.stdout.isTTY;
}

function pickBiggest(steps: ReportStep[]): ReportStep | null {
  if (steps.length === 0) {
    return null;
  }
  return steps.reduce((best, step) => (step.durationMs > best.durationMs ? step : best));
}

function defaultSuggestions(bottleneck: ReportStep | null): string[] {
  if (!bottleneck) {
    return ["Re-run with more verbose tooling to capture step timings."];
  }

  const label = bottleneck.label.toLowerCase();
  if (label.includes("install") || label.includes("deps")) {
    return [
      "Cache node_modules between runs or switch to a faster package manager.",
      "Prune unused dependencies to shrink the install graph.",
    ];
  }
  if (label.includes("compile") || label.includes("transpile") || label.includes("typescript")) {
    return [
      "Enable incremental TypeScript builds or project references.",
      "Narrow the files included in tsconfig to speed up typechecking.",
    ];
  }
  if (label.includes("bundle") || label.includes("minify")) {
    return [
      "Split large entry points and enable code splitting.",
      "Profile the bundler to find oversized modules.",
    ];
  }
  if (label.includes("test")) {
    return [
      "Run only affected tests with --only or a test filter.",
      "Parallelize test files and avoid shared global setup where possible.",
    ];
  }
  if (label.includes("docker") || label.includes("image")) {
    return [
      "Use multi-stage builds and smaller base images.",
      "Order Dockerfile layers so dependency installs are cached.",
    ];
  }

  return [
    `Investigate why "${bottleneck.label}" dominates the timeline.`,
    "Compare this run against a previous one with `whyslow compare`.",
  ];
}

/**
 * Footer with "Biggest bottleneck" and 1-3 concrete fix suggestions.
 */
export function renderReportFooter(steps: ReportStep[], options: ReportOptions = {}): string {
  const useColor = shouldUseColor(options.useColor);
  const bottleneck = pickBiggest(steps);
  const suggestions = (options.suggestions ?? defaultSuggestions(bottleneck)).slice(0, 3);

  const bottleneckLine = bottleneck
    ? `Biggest bottleneck: ${bottleneck.label} (${formatDuration(bottleneck.durationMs)})`
    : "Biggest bottleneck: none detected";

  const heading = useColor ? pc.bold(bottleneckLine) : bottleneckLine;
  const suggestionLines = suggestions.map((s, i) => `  ${String(i + 1)}. ${s}`);

  return [heading, "Suggestions:", ...suggestionLines].join("\n");
}
