import pc from "picocolors";

import { diffRuns, formatSigned, type CompareResult } from "../core/compare-runs.js";
import { WhySlowError } from "../core/errors.js";
import { listRunsByCommand, loadRun, resolveComparePair, type RunRecord } from "../core/history.js";
import { createWorktree, installWorktreeDeps } from "../core/worktree.js";
import { formatDuration } from "../ui/format.js";

import { runBuild } from "./build.js";
import type { CommandOptions } from "./options.js";

export interface CompareCommandOptions extends CommandOptions {
  runA?: string;
  runB?: string;
  git?: string;
  failOnRegression?: number;
  commandHint?: string;
}

export interface CompareResultJson extends CompareResult {
  exitCode: number;
}

function useColor(): boolean {
  if (process.env["NO_COLOR"] !== undefined) {
    return false;
  }
  return process.stdout.isTTY;
}

function colorDelta(
  text: string,
  kind: CompareResult["steps"][number]["kind"],
  color: boolean,
): string {
  if (!color) {
    return text;
  }
  if (kind === "regression" || kind === "added") {
    return pc.red(text);
  }
  if (kind === "improvement" || kind === "removed") {
    return pc.green(text);
  }
  return text;
}

function runKindOf(run: RunRecord): string {
  const kind = run.meta?.["runKind"];
  const cached = run.meta?.["cached"] === true;
  if (typeof kind === "string" && kind.length > 0) {
    return cached ? `${kind}+cached` : kind;
  }
  return cached ? "cached" : "unknown";
}

function printCompare(result: CompareResult): void {
  const color = useColor();
  console.log("");
  console.log(color ? pc.bold("whyslow compare") : "whyslow compare");
  console.log(
    `Before: ${result.before.id.slice(0, 8)} (${result.before.command}, ${formatDuration(result.before.totalMs)}, kind: ${runKindOf(result.before)})`,
  );
  console.log(
    `After:  ${result.after.id.slice(0, 8)} (${result.after.command}, ${formatDuration(result.after.totalMs)}, kind: ${runKindOf(result.after)})`,
  );
  console.log("");

  if (result.stepsDiffer) {
    const msg =
      result.stepsDifferNote ??
      "These runs measured different steps, so they are not comparable. Run whyslow build again to get a fresh baseline.";
    console.log(color ? pc.yellow(msg) : msg);
    console.log("");
    console.log(
      `Totals (informational only): ${formatDuration(result.before.totalMs)} → ${formatDuration(result.after.totalMs)}  ${formatSigned(result.totalDeltaMs)}`,
    );
  } else {
    for (const step of result.steps) {
      const before = step.beforeMs === null ? "—" : formatDuration(step.beforeMs);
      const after = step.afterMs === null ? "—" : formatDuration(step.afterMs);
      const delta = formatSigned(step.deltaMs);
      const pct =
        step.percent === null
          ? ""
          : ` (${step.percent >= 0 ? "+" : ""}${step.percent.toFixed(0)}%)`;
      const line = `  ${step.label.padEnd(24, " ")} ${before.padStart(8, " ")} → ${after.padStart(8, " ")}  ${delta}${pct}`;
      console.log(colorDelta(line, step.kind, color));
    }
    console.log("");
    const totalLine = `Total: ${formatDuration(result.before.totalMs)} → ${formatDuration(result.after.totalMs)}  ${formatSigned(result.totalDeltaMs)}`;
    const totalKind =
      result.totalPercent !== null && result.totalPercent >= 20
        ? "regression"
        : result.totalPercent !== null && result.totalPercent <= -20
          ? "improvement"
          : "unchanged";
    console.log(colorDelta(totalLine, totalKind, color));
  }

  for (const note of result.honestyNotes) {
    console.log(color ? pc.dim(note) : note);
  }
  console.log(color ? pc.bold(result.verdict) : result.verdict);
  console.log("");
  console.log(color ? pc.bold("Next steps") : "Next steps");
  console.log("  1. Run `whyslow build` again after changes, then `whyslow compare`.");
  console.log("  2. Use `whyslow compare --git HEAD~1` to compare against a previous commit.");
  console.log("  3. Run `whyslow scan` if the regression looks config/dependency related.");
  console.log("");
}

async function compareGitRef(
  cwd: string,
  ref: string,
): Promise<{ before: RunRecord; after: RunRecord }> {
  const currentRuns = await listRunsByCommand("build", cwd);
  let after = currentRuns[0];
  if (!after) {
    const built = await runBuild({ cwd, silent: true });
    if (!built.runId) {
      throw new WhySlowError(
        "Could not save a current build run to compare against the git ref.",
        "COMPARE_NO_CURRENT",
      );
    }
    after = await loadRun(built.runId, cwd);
  }

  const session = await createWorktree(cwd, ref);
  try {
    await installWorktreeDeps(session.dir);
    const built = await runBuild({ cwd: session.dir, silent: true });
    if (!built.runId) {
      throw new WhySlowError(
        `Build in worktree (${ref}) did not produce a saved run (exit ${String(built.exitCode)}).`,
        "COMPARE_GIT_BUILD",
      );
    }
    // Load before cleanup — record stays in memory after the worktree is removed.
    const before = await loadRun(built.runId, session.dir);
    return { before, after };
  } finally {
    // Always remove the worktree, including when install/build fails.
    await session.cleanup();
  }
}

export async function runCompare(options: CompareCommandOptions = {}): Promise<CompareResultJson> {
  const cwd = options.cwd ?? process.cwd();
  const threshold = options.failOnRegression ?? 20;

  let before: RunRecord;
  let after: RunRecord;

  if (options.git) {
    const pair = await compareGitRef(cwd, options.git);
    before = pair.before;
    after = pair.after;
  } else {
    const pair = await resolveComparePair(
      cwd,
      options.runA,
      options.runB,
      options.commandHint ?? "build",
    );
    before = pair.before;
    after = pair.after;
  }

  if (before.command !== after.command) {
    throw new WhySlowError(
      `Cannot compare runs of different commands (${before.command} vs ${after.command}). Compare only the same command.`,
      "COMPARE_COMMAND_MISMATCH",
    );
  }

  const result = diffRuns(before, after, threshold);
  const shouldFail =
    options.failOnRegression !== undefined &&
    !result.stepsDiffer &&
    result.maxRegressionPercent >= options.failOnRegression;
  const exitCode = shouldFail ? 1 : 0;
  process.exitCode = exitCode;

  if (options.json) {
    console.log(JSON.stringify({ ...result, exitCode }, null, 2));
  } else {
    printCompare(result);
    if (shouldFail) {
      console.log(
        `Failing: max regression ${result.maxRegressionPercent.toFixed(0)}% >= --fail-on-regression ${String(options.failOnRegression)}.`,
      );
    }
  }

  return { ...result, exitCode };
}
