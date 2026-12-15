import { execa } from "execa";
import pc from "picocolors";

import {
  createFinding,
  scoreExplanation,
  scoreFindings,
  sortFindings,
  type Finding,
} from "../core/finding.js";
import { pathExists } from "../core/fs-walk.js";
import { saveRun } from "../core/history.js";
import { withSchema } from "../core/schema.js";
import { findWorkspaceRoot, formatMonorepoBanner } from "../core/workspace-root.js";
import { filterIgnored, loadWhySlowRc } from "../core/whyslowrc.js";
import { runStaticScan } from "../scanners/run-static.js";
import { printExportPrompt, printFixPlan, printScanReport } from "../ui/scan-report.js";

import { runBuild, type BuildResultJson } from "./build.js";
import type { ScanCommandOptions, ScanResultJson } from "./scan-types.js";

export type { ScanCommandOptions, ScanResultJson } from "./scan-types.js";

function findingsFromBuild(build: BuildResultJson): Finding[] {
  if (!build.bottleneck) {
    return [];
  }
  return [
    createFinding({
      id: "build-bottleneck",
      severity: build.bottleneck.durationMs > 10_000 ? "critical" : "warn",
      title: `Build bottleneck: ${build.bottleneck.label}`,
      evidence: `${build.bottleneck.label} took ${String(Math.round(build.bottleneck.durationMs))}ms (measured)`,
      why: "This step dominates wall-clock build time in the timed run.",
      fix: build.suggestions[0] ?? `Optimize "${build.bottleneck.label}".`,
      effort: "1 hour",
      impact: "high",
      confidence: "measured",
    }),
  ];
}

async function measureTypecheck(cwd: string): Promise<number | undefined> {
  if (!(await pathExists(`${cwd}/tsconfig.json`))) {
    return undefined;
  }
  const start = performance.now();
  try {
    await execa("npx", ["tsc", "--noEmit", "-p", "tsconfig.json"], {
      cwd,
      reject: false,
      stdout: "pipe",
      stderr: "pipe",
    });
    return performance.now() - start;
  } catch {
    return undefined;
  }
}

function useColor(): boolean {
  return process.env["NO_COLOR"] === undefined && process.stdout.isTTY;
}

function buildNextSteps(findings: Finding[], hasBuild: boolean): string[] {
  const steps: string[] = [];
  if (findings.some((f) => f.id.includes("build") || f.id.includes("tsconfig"))) {
    steps.push("Run `whyslow build` to measure which step actually dominates.");
  }
  if (findings.some((f) => f.id.includes("docker"))) {
    steps.push("Run `whyslow docker` for Dockerfile ordering and layer timings.");
  }
  if (findings.some((f) => f.id.includes("test") || f.id.includes("jest"))) {
    steps.push("Run `whyslow test` to list the slowest tests.");
  }
  if (!hasBuild) {
    steps.push("Optional: `whyslow scan --run` to merge a timed build into this report.");
  }
  steps.push("Generate a checklist with `whyslow scan --fix-plan`.");
  return steps.slice(0, 4);
}

export async function runScan(options: ScanCommandOptions = {}): Promise<ScanResultJson> {
  const cwd = options.cwd ?? process.cwd();
  const target = options.path ?? options.only;
  const color = useColor();
  const warnings: string[] = [];

  let measuredTypecheckMs: number | undefined;
  if (options.run) {
    measuredTypecheckMs = await measureTypecheck(cwd);
  }

  const staticResult = await runStaticScan(cwd, target, {
    includeTests: options.includeTests === true,
    ...(measuredTypecheckMs !== undefined ? { measuredTypecheckMs } : {}),
  });
  warnings.push(...staticResult.warnings);

  const projectRoot = staticResult.projectRoot;
  const workspace = await findWorkspaceRoot(projectRoot);
  const monorepoBanner = formatMonorepoBanner(workspace);

  if (workspace.isMonorepo && !workspace.isNestedApp && !target) {
    const msg =
      "Monorepo root detected, this measures all apps together. Use --only apps/<name> or run inside the app";
    console.log(color ? pc.yellow(msg) : msg);
    if (staticResult.context.apps.length > 0) {
      console.log(`Apps: ${staticResult.context.apps.join(", ")}`);
    }
  }

  let findings = [...staticResult.findings];
  let buildSummary: ScanResultJson["build"];

  if (options.run) {
    try {
      const build = await runBuild({
        cwd: projectRoot,
        silent: true,
        ...(options.passthrough ? { passthrough: options.passthrough } : {}),
      });
      findings = [...findings, ...findingsFromBuild(build)];
      buildSummary = {
        totalMs: build.totalMs,
        exitCode: build.exitCode,
        steps: build.steps,
      };
      if (build.exitCode !== 0) {
        process.exitCode = build.exitCode;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      warnings.push(`timed build skipped (${message})`);
    }
  }

  const rc = await loadWhySlowRc(projectRoot);
  findings = sortFindings(filterIgnored(findings, rc.ignore));
  const score = scoreFindings(findings);
  const nextSteps = buildNextSteps(findings, Boolean(buildSummary));

  let runId: string | undefined;
  try {
    const saved = await saveRun({
      cwd: projectRoot,
      command: "scan",
      totalMs: buildSummary?.totalMs ?? 0,
      steps: findings.slice(0, 20).map((f) => ({ label: f.id, durationMs: f.savingsMs })),
    });
    runId = saved.id;
  } catch {
    // best-effort
  }

  const result = withSchema({
    score,
    findings,
    topFixes: findings
      .filter((f) => f.relevant)
      .slice(0, 10)
      .map((f) => f.fix),
    mode: staticResult.mode,
    target: staticResult.target,
    scoreExplanation: scoreExplanation(),
    warnings,
    nextSteps,
    ...(staticResult.fileGraph
      ? {
          fileGraph: {
            entry: staticResult.fileGraph.entry,
            totalBytes: staticResult.fileGraph.totalBytes,
            bundleMs: staticResult.fileGraph.bundleMs,
            heaviest: staticResult.fileGraph.heaviest,
          },
        }
      : {}),
    ...(buildSummary ? { build: buildSummary } : {}),
    ...(staticResult.context.isMonorepo
      ? { monorepo: { apps: staticResult.context.apps, tools: [] } }
      : {}),
    ...(runId ? { runId } : {}),
  });

  if (options.fixPlan) {
    printFixPlan(findings);
    return result;
  }
  if (options.exportPrompt) {
    printExportPrompt(findings, result.target);
    return result;
  }

  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    printScanReport({
      score: result.score,
      findings: result.findings,
      mode: result.mode,
      target: result.target,
      verbose: options.verbose === true,
      showAllSuggestions: options.suggestions === "all",
      ...(monorepoBanner ? { monorepoBanner } : {}),
      nextSteps: result.nextSteps,
      ...(result.fileGraph
        ? {
            fileGraph: {
              totalBytes: result.fileGraph.totalBytes,
              bundleMs: result.fileGraph.bundleMs,
              heaviest: result.fileGraph.heaviest,
            },
          }
        : {}),
      ...(result.build
        ? { build: { totalMs: result.build.totalMs, exitCode: result.build.exitCode } }
        : {}),
    });
    for (const warning of warnings) {
      console.log(color ? pc.dim(warning) : warning);
    }
  }

  return result;
}
