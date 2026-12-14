import pc from "picocolors";

import { mergeStepsWithPhases, parseBuildOutput } from "../analyzers/phases.js";
import { detectFrameworks } from "../core/detect.js";
import { saveRun } from "../core/history.js";
import { analyzeImportSizes } from "../core/imports.js";
import { cleanupProfileDir, runBuildSegments } from "../core/runner.js";
import { resolveBuildSegments } from "../core/scripts.js";
import { renderBarChart } from "../ui/chart.js";
import { formatDuration, formatSize } from "../ui/format.js";
import { renderReportFooter } from "../ui/report.js";
import { buildSuggestions, pickBottleneck } from "../ui/suggestions.js";

import type { CommandOptions } from "./options.js";

export interface BuildCommandOptions extends CommandOptions {
  cwd?: string;
  passthrough?: string[];
  /** When true, skip console output (used by `whyslow --run`). */
  silent?: boolean;
}

export interface BuildResultJson {
  command: string;
  exitCode: number;
  totalMs: number;
  steps: Array<{ label: string; durationMs: number }>;
  phases: Array<{ label: string; durationMs: number }>;
  dependencies: Array<{ label: string; durationMs: number; percent: number }>;
  bottleneck: { label: string; durationMs: number } | null;
  suggestions: string[];
  only?: Array<{ file: string; sizeBytes: number; importSizeBytes: number }>;
  warnings: string[];
  runId?: string;
}

function useColor(): boolean {
  if (process.env["NO_COLOR"] !== undefined) {
    return false;
  }
  return process.stdout.isTTY;
}

export async function runBuild(options: BuildCommandOptions = {}): Promise<BuildResultJson> {
  const cwd = options.cwd ?? process.cwd();
  const passthrough = options.passthrough ?? [];

  let onlyAnalysis: BuildResultJson["only"];
  if (options.only) {
    onlyAnalysis = await analyzeImportSizes(options.only, cwd);
  }

  const { displayCommand, segments } = await resolveBuildSegments(cwd, passthrough);
  const frameworks = await detectFrameworks(cwd);

  const ran = await runBuildSegments({
    cwd,
    segments,
    ...(options.json || options.silent ? { jsonMode: true } : {}),
  });
  const parsed = parseBuildOutput(ran.output, frameworks);
  const warnings = [...ran.warnings];
  if (parsed.warning) {
    warnings.push(parsed.warning);
  }

  const segmentSteps = ran.steps.map((s) => ({
    label: s.label,
    durationMs: s.durationMs,
  }));
  const steps = mergeStepsWithPhases(segmentSteps, parsed.phases);
  const suggestions = buildSuggestions({ steps, packages: ran.packages });
  const bottleneck = pickBottleneck(steps, ran.packages);

  let runId: string | undefined;
  try {
    const saved = await saveRun({
      cwd,
      command: "build",
      totalMs: ran.totalMs,
      steps,
    });
    runId = saved.id;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    warnings.push(`Failed to save run history: ${message}`);
  }

  await cleanupProfileDir(ran.profileDir);

  const result: BuildResultJson = {
    command: displayCommand,
    exitCode: ran.exitCode,
    totalMs: ran.totalMs,
    steps,
    phases: parsed.phases,
    dependencies: ran.packages.map((p) => ({
      label: p.label,
      durationMs: p.durationMs,
      percent: p.percent,
    })),
    bottleneck,
    suggestions,
    warnings,
    ...(onlyAnalysis ? { only: onlyAnalysis } : {}),
    ...(runId ? { runId } : {}),
  };

  if (!options.silent) {
    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      printHumanReport(result, useColor());
    }
    process.exitCode = result.exitCode;
  }

  return result;
}

function printHumanReport(result: BuildResultJson, color: boolean): void {
  const heading = color ? pc.bold("whyslow build") : "whyslow build";
  console.log("");
  console.log(heading);
  console.log(`Command: ${result.command}`);
  console.log(`Total:   ${formatDuration(result.totalMs)}`);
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
    console.log(
      color ? pc.bold("Dependencies / plugins (CPU self-time)") : "Dependencies / plugins",
    );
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
    console.log(
      color ? pc.bold("Heaviest files by import size (--only)") : "Heaviest files (--only)",
    );
    console.log(
      "(Full build still ran; this ranks files inside --only by local import tree size.)",
    );
    for (const row of result.only.slice(0, 10)) {
      console.log(
        `  ${row.file}  ${formatSize(row.importSizeBytes)} imports  (${formatSize(row.sizeBytes)} file)`,
      );
    }
    console.log("");
  }

  console.log(
    renderReportFooter(
      result.steps.map((s) => ({ label: s.label, durationMs: s.durationMs })),
      { useColor: color, suggestions: result.suggestions },
    ),
  );

  for (const warning of result.warnings) {
    console.log(color ? pc.yellow(`Warning: ${warning}`) : `Warning: ${warning}`);
  }

  if (result.exitCode !== 0) {
    const msg = `Build failed with exit code ${String(result.exitCode)}. Fix the build error and re-run.`;
    console.log(color ? pc.red(msg) : msg);
  }
}
