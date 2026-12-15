import { extractBuildLogWarnings } from "../analyzers/build-warnings.js";
import { collapseBuildLog } from "../analyzers/collapse-log.js";
import { mergeStepsWithPhases, parseBuildOutput } from "../analyzers/phases.js";
import { detectCacheHits, suggestUncachedMeasurement } from "../core/cache-detect.js";
import { detectFrameworks } from "../core/detect.js";
import { reconcileStepsToTotal } from "../core/honest-steps.js";
import { saveRun } from "../core/history.js";
import { analyzeImportSizes } from "../core/imports.js";
import { detectRunKind, type RunKind } from "../core/run-kind.js";
import { cleanupProfileDir, runBuildSegments } from "../core/runner.js";
import { withSchema } from "../core/schema.js";
import { resolveBuildSegments } from "../core/scripts.js";
import { median, medianSteps, range } from "../core/stats.js";
import { filterIgnored, loadWhySlowRc } from "../core/whyslowrc.js";
import { printBuildReport } from "../ui/build-report.js";
import { buildSuggestions, isFastBuild, pickBottleneck } from "../ui/suggestions.js";

import type { CommandOptions } from "./options.js";

export interface BuildCommandOptions extends CommandOptions {
  cwd?: string;
  passthrough?: string[];
  silent?: boolean;
  runs?: number;
  saveLogs?: boolean;
}

export interface BuildResultJson {
  schemaVersion: number;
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
  notes: string[];
  alreadyFast: boolean;
  cached: boolean;
  runKind: RunKind;
  logWarnings: Array<{ id: string; title: string; evidence: string; fix: string }>;
  runs?: number;
  medianMs?: number;
  rangeMs?: { min: number; max: number };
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
  const runCount = Math.max(1, Math.min(options.runs ?? 1, 20));

  let onlyAnalysis: BuildResultJson["only"];
  if (options.only) {
    onlyAnalysis = await analyzeImportSizes(options.only, cwd);
  }

  const { displayCommand, segments } = await resolveBuildSegments(cwd, passthrough);
  const frameworks = await detectFrameworks(cwd);
  const runKind = await detectRunKind(cwd);

  const totals: number[] = [];
  const stepRuns: Array<Array<{ label: string; durationMs: number }>> = [];
  const packagesAcc: BuildResultJson["dependencies"] = [];
  const warnings: string[] = [];
  const notes: string[] = [];
  let exitCode = 0;
  let combinedOutput = "";
  let lastProfileDir = "";
  let phases: BuildResultJson["phases"] = [];

  for (let i = 0; i < runCount; i += 1) {
    const ran = await runBuildSegments({
      cwd,
      segments,
      ...(options.json || options.silent ? { jsonMode: true } : {}),
      ...(options.verbose ? { verbose: true } : {}),
    });
    lastProfileDir = ran.profileDir;
    combinedOutput += ran.output;
    warnings.push(...ran.warnings);
    notes.push(...ran.notes);
    totals.push(ran.totalMs);
    exitCode = ran.exitCode;
    const parsed = parseBuildOutput(ran.output, frameworks);
    if (parsed.warning && i === runCount - 1) {
      warnings.push(parsed.warning);
    }
    phases = parsed.phases;
    const segmentSteps = ran.steps.map((s) => ({ label: s.label, durationMs: s.durationMs }));
    stepRuns.push(mergeStepsWithPhases(segmentSteps, parsed.phases));
    if (packagesAcc.length === 0) {
      packagesAcc.push(
        ...ran.packages.map((p) => ({
          label: p.label,
          durationMs: p.durationMs,
          percent: p.percent,
        })),
      );
    }
    await cleanupProfileDir(ran.profileDir);
    if (ran.exitCode !== 0) {
      break;
    }
  }

  const totalMs = runCount > 1 ? median(totals) : (totals[0] ?? 0);
  const rawSteps = runCount > 1 ? medianSteps(stepRuns) : (stepRuns[0] ?? []);
  const steps = reconcileStepsToTotal(rawSteps, totalMs);
  const cache = detectCacheHits(combinedOutput);
  const cacheTip = suggestUncachedMeasurement(cache.signals);
  if (cacheTip) {
    notes.push(cacheTip);
  }
  if (cache.cached) {
    notes.push("Run marked cached (cache signals detected in build output).");
  }

  const rc = await loadWhySlowRc(cwd);
  const logWarnings = filterIgnored(extractBuildLogWarnings(combinedOutput), rc.ignore);
  const storedLog = collapseBuildLog(combinedOutput, options.verbose === true);
  const alreadyFast = exitCode === 0 && isFastBuild(totalMs);
  const pkgSelf = packagesAcc.map((p) => ({
    label: p.label,
    hitCount: 0,
    percent: p.percent,
    durationMs: p.durationMs,
  }));
  const baseSuggestions =
    alreadyFast || exitCode !== 0
      ? exitCode !== 0
        ? ["Build failed — fix the error above before optimizing timings."]
        : []
      : buildSuggestions({ steps, packages: pkgSelf, totalMs });
  const warningSuggestions = logWarnings.map(
    (w) => `[measured from your build log] ${w.title} — ${w.fix}`,
  );
  const suggestions = [...warningSuggestions, ...baseSuggestions].slice(0, 6);
  const bottleneck = alreadyFast || exitCode !== 0 ? null : pickBottleneck(steps, pkgSelf, totalMs);

  let runId: string | undefined;
  try {
    const saved = await saveRun({
      cwd,
      command: "build",
      totalMs,
      steps,
      saveLogs: options.saveLogs === true,
      ...(options.saveLogs ? { rawLog: storedLog } : {}),
      meta: {
        cached: cache.cached,
        cacheSignals: cache.signals,
        runKind,
        runs: runCount,
        ...(runCount > 1 ? { medianMs: totalMs, rangeMs: range(totals) } : {}),
      },
    });
    runId = saved.id;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    warnings.push(`Failed to save run history: ${message}`);
  }

  if (lastProfileDir) {
    await cleanupProfileDir(lastProfileDir);
  }

  const result = withSchema({
    command: displayCommand,
    exitCode,
    totalMs,
    steps,
    phases: reconcileStepsToTotal(phases, totalMs),
    dependencies: packagesAcc,
    bottleneck,
    suggestions,
    warnings: [...new Set(warnings)],
    notes: [...new Set(notes)],
    alreadyFast,
    cached: cache.cached,
    runKind,
    logWarnings,
    ...(runCount > 1 ? { runs: runCount, medianMs: totalMs, rangeMs: range(totals) } : {}),
    ...(onlyAnalysis ? { only: onlyAnalysis } : {}),
    ...(runId ? { runId } : {}),
  });

  if (!options.silent) {
    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      printBuildReport(result, useColor());
    }
    process.exitCode = result.exitCode;
  }

  return result;
}
