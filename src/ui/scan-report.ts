import pc from "picocolors";

import {
  groupFinding,
  isDefaultVisibleFinding,
  isHeuristicFinding,
  scoreExplanation,
  sortFindings,
  type Finding,
  type FindingGroup,
} from "../core/finding.js";
import { formatDuration, formatSize } from "./format.js";

export interface ScanReportModel {
  score: number;
  findings: Finding[];
  mode: "project" | "folder" | "file";
  target: string;
  verbose?: boolean;
  /** When true, show heuristic findings under Ideas (unverified). */
  showAllSuggestions?: boolean;
  monorepoBanner?: string;
  fileGraph?: {
    totalBytes: number;
    bundleMs: number;
    heaviest: Array<{ path: string; bytes: number }>;
  };
  build?: {
    totalMs: number;
    exitCode: number;
  };
  nextSteps?: string[];
}

function useColor(explicit?: boolean): boolean {
  if (explicit !== undefined) {
    return explicit;
  }
  if (process.env["NO_COLOR"] !== undefined) {
    return false;
  }
  return process.stdout.isTTY;
}

function severityTag(severity: Finding["severity"], color: boolean): string {
  const text = `[${severity}]`;
  if (!color) {
    return text;
  }
  if (severity === "critical") {
    return pc.red(text);
  }
  if (severity === "warn") {
    return pc.yellow(text);
  }
  return pc.cyan(text);
}

const GROUP_TITLE: Record<FindingGroup, string> = {
  "quick-wins": "Quick wins",
  "worth-doing": "Worth doing",
  "nice-to-have": "Nice to have",
  "not-relevant": "Not relevant here",
};

function printFinding(finding: Finding, color: boolean): void {
  const tag = severityTag(finding.severity, color);
  console.log(`\n${tag} ${finding.title}`);
  console.log(`  evidence:   ${finding.evidence}`);
  console.log(`  why:        ${finding.why}`);
  console.log(`  fix:        ${finding.fix}`);
  if (finding.fixSnippet) {
    const lines = finding.fixSnippet.split("\n");
    const first = lines[0] ?? "";
    console.log(`  snippet:    ${first}`);
    for (const line of lines.slice(1)) {
      console.log(`              ${line}`);
    }
  }
  console.log(
    `  impact:     ${finding.impact}  |  effort: ${finding.effort}  |  confidence: ${finding.confidence}`,
  );
}

export function printScanReport(
  model: ScanReportModel,
  options: { useColor?: boolean } = {},
): void {
  const color = useColor(options.useColor);
  console.log("");
  console.log(color ? pc.bold("whyslow scan") : "whyslow scan");
  console.log(`Target: ${model.target} (${model.mode})`);
  if (model.monorepoBanner) {
    console.log(color ? pc.cyan(model.monorepoBanner) : model.monorepoBanner);
  }
  console.log(`Score:  ${String(model.score)}/100`);
  console.log(color ? pc.dim(scoreExplanation()) : scoreExplanation());
  console.log("");

  if (model.fileGraph) {
    console.log(color ? pc.bold("File import graph") : "File import graph");
    console.log(
      `  Total weight: ${formatSize(model.fileGraph.totalBytes)}  |  esbuild: ${formatDuration(model.fileGraph.bundleMs)}`,
    );
    for (const row of model.fileGraph.heaviest.slice(0, 8)) {
      console.log(`  ${formatSize(row.bytes).padStart(8, " ")}  ${row.path}`);
    }
    console.log("");
  }

  if (model.build) {
    console.log(color ? pc.bold("Timed build (--run)") : "Timed build (--run)");
    console.log(
      `  Total: ${formatDuration(model.build.totalMs)}  |  exit: ${String(model.build.exitCode)}`,
    );
    console.log("");
  }

  const showIdeas = model.showAllSuggestions === true;
  const trusted = sortFindings(
    model.findings.filter((f) => isDefaultVisibleFinding(f) || !f.relevant),
  );
  const ideas = sortFindings(model.findings.filter((f) => f.relevant && isHeuristicFinding(f)));

  const grouped: Record<FindingGroup, Finding[]> = {
    "quick-wins": [],
    "worth-doing": [],
    "nice-to-have": [],
    "not-relevant": [],
  };
  for (const finding of trusted) {
    // Skip heuristics from normal groups (they go to Ideas)
    if (isHeuristicFinding(finding) && finding.relevant) {
      continue;
    }
    grouped[groupFinding(finding)].push(finding);
  }

  const trustedRelevant =
    grouped["quick-wins"].length + grouped["worth-doing"].length + grouped["nice-to-have"].length;

  if (trustedRelevant === 0 && ideas.length === 0 && grouped["not-relevant"].length === 0) {
    console.log("Nothing to fix here — no slowdown findings matched this project.");
  } else {
    for (const group of ["quick-wins", "worth-doing", "nice-to-have"] as FindingGroup[]) {
      const list = grouped[group].filter((f) => !isHeuristicFinding(f));
      if (list.length === 0) {
        continue;
      }
      console.log(color ? pc.bold(GROUP_TITLE[group]) : GROUP_TITLE[group]);
      for (const finding of list) {
        printFinding(finding, color);
      }
      console.log("");
    }

    if (!showIdeas && ideas.length > 0) {
      console.log(
        color
          ? pc.dim(
              `${String(ideas.length)} unverified ideas hidden. Run whyslow scan --suggestions all to see them.`,
            )
          : `${String(ideas.length)} unverified ideas hidden. Run whyslow scan --suggestions all to see them.`,
      );
      console.log("");
    }

    if (showIdeas && ideas.length > 0) {
      console.log(color ? pc.bold("Ideas (unverified)") : "Ideas (unverified)");
      for (const finding of ideas) {
        printFinding(finding, color);
      }
      console.log("");
    }

    if (grouped["not-relevant"].length > 0) {
      console.log(color ? pc.bold(GROUP_TITLE["not-relevant"]) : GROUP_TITLE["not-relevant"]);
      if (model.verbose) {
        for (const finding of grouped["not-relevant"]) {
          printFinding(finding, color);
          if (finding.notRelevantReason) {
            console.log(`  reason:     ${finding.notRelevantReason}`);
          }
        }
      } else {
        for (const finding of grouped["not-relevant"]) {
          const reason = finding.notRelevantReason ?? "not applicable";
          console.log(`  - ${finding.title} (${reason})`);
        }
        console.log(
          color ? pc.dim("  (pass --verbose to expand)") : "  (pass --verbose to expand)",
        );
      }
      console.log("");
    }
  }

  if (model.nextSteps && model.nextSteps.length > 0) {
    console.log(color ? pc.bold("Next steps") : "Next steps");
    model.nextSteps.forEach((step, i) => {
      console.log(`  ${String(i + 1)}. ${step}`);
    });
    console.log("");
  }
}

export function printFixPlan(findings: Finding[]): void {
  const actionable = sortFindings(
    findings.filter(
      (f) =>
        f.relevant &&
        isDefaultVisibleFinding(f) &&
        groupFinding(f) !== "not-relevant" &&
        !isHeuristicFinding(f),
    ),
  );
  console.log("");
  console.log("whyslow fix-plan");
  if (actionable.length === 0) {
    console.log("Nothing to fix here.");
    return;
  }
  actionable.forEach((f, i) => {
    const snippetLine = f.fixSnippet?.split("\n")[0];
    const snippet = snippetLine ? `\n   $ ${snippetLine}` : "";
    console.log(`${String(i + 1)}. [${f.impact}/${f.effort}] ${f.title}\n   ${f.fix}${snippet}`);
  });
  console.log("");
}

export function printExportPrompt(findings: Finding[], target: string): void {
  const actionable = sortFindings(findings.filter((f) => f.relevant && isDefaultVisibleFinding(f)));
  const body = actionable
    .map(
      (f, i) =>
        `${String(i + 1)}. ${f.title}\nEvidence: ${f.evidence}\nWhy: ${f.why}\nFix: ${f.fix}\n${f.fixSnippet ? `Snippet:\n${f.fixSnippet}\n` : ""}`,
    )
    .join("\n");
  console.log(`You are helping optimize performance for ${target}.
Apply these whyslow findings. Prefer the exact snippets when provided.
Do not invent timings. Keep changes minimal.

Findings:
${body || "(none)"}
`);
}
