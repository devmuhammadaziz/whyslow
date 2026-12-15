import pc from "picocolors";

import { detectDeployPlatform } from "../analyzers/deploy/detect.js";
import { parseDeployPhases } from "../analyzers/deploy/parse.js";
import type { DeployPhase, DeployPlatform } from "../analyzers/deploy/types.js";
import { confirmOrAbort, isProductionDeploy } from "../core/confirm.js";
import { WhySlowError } from "../core/errors.js";
import { saveRun } from "../core/history.js";
import { installProcessGuards } from "../core/process-registry.js";
import { withSchema } from "../core/schema.js";
import { runDeployPreflight, type PreflightResult } from "../deploy/preflight.js";
import { runDeployCommand } from "../deploy/runner.js";
import { suggestDeployFixes } from "../deploy/suggestions.js";
import { renderBarChart } from "../ui/chart.js";
import { formatDuration, formatSize } from "../ui/format.js";
import { renderReportFooter } from "../ui/report.js";

import type { CommandOptions } from "./options.js";

export interface DeployCommandOptions extends CommandOptions {
  cwd?: string;
  passthrough?: string[];
  yes?: boolean;
}

export interface DeployResultJson {
  schemaVersion: number;
  platform: DeployPlatform;
  command: string;
  exitCode: number;
  totalMs: number;
  phases: DeployPhase[];
  slowest: DeployPhase | null;
  suggestions: string[];
  preflight: {
    estimatedUploadBytes: number;
    fileCount: number;
    warnings: Array<{ id: string; message: string }>;
  };
  warnings: string[];
  runId?: string;
}

function useColor(): boolean {
  if (process.env["NO_COLOR"] !== undefined) {
    return false;
  }
  return process.stdout.isTTY;
}

function printPreflight(preflight: PreflightResult, color: boolean): void {
  console.log(color ? pc.bold("Pre-flight") : "Pre-flight");
  console.log(
    `  Estimated upload: ${formatSize(preflight.estimatedUploadBytes)} across ${String(preflight.fileCount)} files`,
  );
  for (const warning of preflight.warnings) {
    const line = `  Warning: ${warning.message}`;
    console.log(color ? pc.yellow(line) : line);
  }
  if (preflight.warnings.length === 0) {
    console.log("  No upload warnings.");
  }
  console.log("");
}

function printReport(result: DeployResultJson): void {
  const color = useColor();
  console.log("");
  console.log(color ? pc.bold("whyslow deploy") : "whyslow deploy");
  console.log(`Platform: ${result.platform}`);
  console.log(`Command:  ${result.command}`);
  console.log(`Total:    ${formatDuration(result.totalMs)}`);
  console.log("");

  if (result.phases.length > 0) {
    console.log(color ? pc.bold("Phases") : "Phases");
    const total = result.phases.reduce((sum, p) => sum + p.durationMs, 0);
    console.log(
      renderBarChart(
        result.phases.map((p) => ({ label: p.label, durationMs: p.durationMs })),
        { useColor: color, totalMs: total > 0 ? total : result.totalMs },
      ),
    );
    console.log("");
  }

  console.log(
    renderReportFooter(
      result.phases.map((p) => ({ label: p.label, durationMs: p.durationMs })),
      { useColor: color, suggestions: result.suggestions },
    ),
  );

  for (const warning of result.warnings) {
    console.log(color ? pc.yellow(`Warning: ${warning}`) : `Warning: ${warning}`);
  }

  if (result.exitCode !== 0) {
    const msg = `Deploy failed with exit code ${String(result.exitCode)}.`;
    console.log(color ? pc.red(msg) : msg);
  }
  console.log(color ? pc.bold("Next steps") : "Next steps");
  console.log("  1. Shrink uploads (`.dockerignore` / `.vercelignore`), then re-deploy.");
  console.log("  2. Run `whyslow bundle` to confirm production assets are lean.");
  console.log("  3. Use `whyslow compare` after another timed deploy run.");
  console.log("");
}

export async function runDeploy(options: DeployCommandOptions = {}): Promise<DeployResultJson> {
  installProcessGuards();
  const cwd = options.cwd ?? process.cwd();
  const commandParts = options.passthrough ?? [];
  if (commandParts.length === 0) {
    throw new WhySlowError(
      "Missing deploy command. Example: whyslow deploy -- vercel --prod",
      "DEPLOY_NO_COMMAND",
    );
  }

  const platform = detectDeployPlatform(commandParts);
  const displayCommand = commandParts.join(" ");

  console.log(`Exact command: ${displayCommand}`);
  if (isProductionDeploy(commandParts)) {
    const ok = await confirmOrAbort({ command: displayCommand, yes: options.yes === true });
    if (!ok) {
      throw new WhySlowError(
        'Production deploy not confirmed. Re-run and type "yes", or pass --yes.',
        "DEPLOY_NOT_CONFIRMED",
      );
    }
  }

  const preflight = await runDeployPreflight(cwd, platform);

  if (!options.json) {
    console.log("");
    console.log(`whyslow deploy (${platform})`);
    console.log(`Running: ${displayCommand}`);
    console.log("");
    printPreflight(preflight, useColor());
  }

  const ran = await runDeployCommand({
    cwd,
    commandParts,
    platform,
    ...(options.json ? { json: true } : {}),
  });

  const parsed = parseDeployPhases(ran.output, platform, ran.totalMs);
  const phases = parsed.phases;
  const slowest = [...phases].sort((a, b) => b.durationMs - a.durationMs)[0] ?? null;
  const suggestions = suggestDeployFixes(platform, phases);
  const warnings: string[] = [];
  if (parsed.warning) {
    warnings.push(parsed.warning);
  }

  let runId: string | undefined;
  try {
    const saved = await saveRun({
      cwd,
      command: "deploy",
      totalMs: ran.totalMs,
      steps: phases.map((p) => ({ label: p.label, durationMs: p.durationMs })),
      meta: {
        platform,
        deployCommand: displayCommand,
        estimatedUploadBytes: preflight.estimatedUploadBytes,
      },
    });
    runId = saved.id;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    warnings.push(`Failed to save run history: ${message}`);
  }

  const result = withSchema({
    platform,
    command: displayCommand,
    exitCode: ran.exitCode,
    totalMs: ran.totalMs,
    phases,
    slowest,
    suggestions,
    preflight: {
      estimatedUploadBytes: preflight.estimatedUploadBytes,
      fileCount: preflight.fileCount,
      warnings: preflight.warnings,
    },
    warnings,
    ...(runId ? { runId } : {}),
  });

  process.exitCode = result.exitCode;

  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    printReport(result);
  }

  return result;
}
