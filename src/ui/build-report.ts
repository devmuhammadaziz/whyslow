import pc from "picocolors";

import type { BuildResultJson } from "../commands/build.js"; // type-only; avoid runtime cycle
import { ADVICE_FOOTER } from "./bundle-report.js";
import { renderBarChart } from "./chart.js";
import { formatDuration, formatSize } from "./format.js";
import { printNextSteps } from "./next-steps.js";
import { renderReportFooter } from "./report.js";

export function printBuildReport(result: BuildResultJson, color: boolean): void {
  console.log("");
  console.log(color ? pc.bold("whyslow build") : "whyslow build");
  console.log(`Command: ${result.command}`);
  if (result.runs && result.runs > 1 && result.rangeMs) {
    console.log(
      `Total:   ${formatDuration(result.totalMs)} median (${formatDuration(result.rangeMs.min)}–${formatDuration(result.rangeMs.max)} over ${String(result.runs)} runs)`,
    );
  } else {
    console.log(`Total:   ${formatDuration(result.totalMs)}`);
  }
  console.log(`Kind:    ${result.runKind}${result.cached ? " · cached" : ""}`);
  console.log("");

  if (result.steps.length > 0) {
    console.log(color ? pc.bold("Steps") : "Steps");
    const stepsTotal = result.steps.reduce((sum, s) => sum + s.durationMs, 0);
    console.log(
      renderBarChart(
        result.steps.map((s) => ({ label: s.label, durationMs: s.durationMs })),
        { useColor: color, totalMs: stepsTotal > 0 ? stepsTotal : result.totalMs },
      ),
    );
    console.log("");
  }

  if (result.dependencies.length > 0) {
    console.log(color ? pc.bold("Dependencies / plugins") : "Dependencies / plugins");
    console.log(
      renderBarChart(
        result.dependencies.map((d) => ({ label: d.label, durationMs: d.durationMs })),
        {
          useColor: color,
          totalMs: result.dependencies.reduce((sum, d) => sum + d.durationMs, 0),
        },
      ),
    );
    console.log("");
  }

  if (result.only && result.only.length > 0) {
    console.log(color ? pc.bold("Heaviest files (--only)") : "Heaviest files (--only)");
    for (const row of result.only.slice(0, 10)) {
      console.log(
        `  ${row.file}  ${formatSize(row.importSizeBytes)} imports  (${formatSize(row.sizeBytes)} file)`,
      );
    }
    console.log("");
  }

  if (result.logWarnings.length > 0) {
    console.log(color ? pc.bold("Worth fixing") : "Worth fixing");
    for (const w of result.logWarnings) {
      console.log(`  [${w.id}] ${w.title}`);
      console.log(`    why: measured from your build log`);
      console.log(`    fix: ${w.fix}`);
    }
    console.log("");
  }

  if (result.alreadyFast && result.logWarnings.length === 0) {
    const msg = `Build is already fast (${formatDuration(result.totalMs)}). Nothing to fix.`;
    console.log(color ? pc.green(msg) : msg);
    console.log("");
  } else if (!result.alreadyFast) {
    const nonLogSuggestions = result.suggestions.filter(
      (s) => !s.startsWith("[measured from your build log]"),
    );
    const footer = renderReportFooter(
      result.steps.map((s) => ({ label: s.label, durationMs: s.durationMs })),
      { useColor: color, suggestions: nonLogSuggestions, bottleneck: result.bottleneck },
    );
    if (footer) {
      console.log(footer);
      console.log("");
    }
  }

  if (result.suggestions.length > 0 || result.logWarnings.length > 0) {
    console.log(color ? pc.dim(ADVICE_FOOTER) : ADVICE_FOOTER);
    console.log("");
  }

  for (const note of result.notes) {
    console.log(color ? pc.dim(note) : note);
  }
  for (const warning of result.warnings) {
    console.log(color ? pc.yellow(`Warning: ${warning}`) : `Warning: ${warning}`);
  }
  if (result.exitCode !== 0) {
    const msg = `Build failed with exit code ${String(result.exitCode)}. Fix the build error and re-run.`;
    console.log(color ? pc.red(msg) : msg);
  }

  printNextSteps([
    result.exitCode !== 0
      ? "Fix the build error, then re-run `whyslow build`."
      : "Run `whyslow bundle` after a production build to inspect output size.",
    "Run `whyslow compare` after another build to see deltas.",
    "Run `whyslow scan` for static slowdown causes without waiting on a build.",
  ]);
}
