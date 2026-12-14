import pc from "picocolors";

import type { Finding } from "../core/finding.js";
import { formatDuration, formatSize } from "./format.js";

export interface ScanReportModel {
  score: number;
  findings: Finding[];
  topFixes: string[];
  mode: "project" | "folder" | "file";
  target: string;
  fileGraph?: {
    totalBytes: number;
    bundleMs: number;
    heaviest: Array<{ path: string; bytes: number }>;
  };
  build?: {
    totalMs: number;
    exitCode: number;
  };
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

export function printScanReport(
  model: ScanReportModel,
  options: { useColor?: boolean } = {},
): void {
  const color = useColor(options.useColor);
  const heading = color ? pc.bold("whyslow scan") : "whyslow scan";
  console.log("");
  console.log(heading);
  console.log(`Target: ${model.target} (${model.mode})`);
  console.log(`Score:  ${String(model.score)}/100`);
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

  if (model.findings.length === 0) {
    console.log("No slowdown findings. Nice.");
  } else {
    console.log(color ? pc.bold("Findings (by estimated savings)") : "Findings");
    for (const finding of model.findings) {
      const tag = severityTag(finding.severity, color);
      console.log(`\n${tag} ${finding.title}`);
      console.log(`  evidence: ${finding.evidence}`);
      console.log(`  fix:      ${finding.fix}`);
      console.log(`  savings:  ${finding.estimatedSavings}`);
    }
    console.log("");
  }

  console.log(color ? pc.bold("Top 3 fixes") : "Top 3 fixes");
  if (model.topFixes.length === 0) {
    console.log("  (none)");
  } else {
    model.topFixes.forEach((fix, i) => {
      console.log(`  ${String(i + 1)}. ${fix}`);
    });
  }
  console.log("");
}
