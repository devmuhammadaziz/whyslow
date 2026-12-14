import {
  createFinding,
  scoreFindings,
  sortFindings,
  topFixes,
  type Finding,
} from "../core/finding.js";
import { saveRun } from "../core/history.js";
import { runStaticScan } from "../scanners/run-static.js";
import { printScanReport } from "../ui/scan-report.js";

import { runBuild, type BuildResultJson } from "./build.js";
import type { CommandOptions } from "./options.js";

export interface ScanCommandOptions extends CommandOptions {
  path?: string;
  run?: boolean;
}

export interface ScanResultJson {
  score: number;
  findings: Finding[];
  topFixes: string[];
  mode: "project" | "folder" | "file";
  target: string;
  fileGraph?: {
    entry: string;
    totalBytes: number;
    bundleMs: number;
    heaviest: Array<{ path: string; bytes: number }>;
  };
  build?: {
    totalMs: number;
    exitCode: number;
    steps: Array<{ label: string; durationMs: number }>;
  };
  runId?: string;
}

function findingsFromBuild(build: BuildResultJson): Finding[] {
  const findings: Finding[] = [];
  if (build.bottleneck) {
    findings.push(
      createFinding({
        id: "build-bottleneck",
        severity: build.bottleneck.durationMs > 10_000 ? "critical" : "warn",
        title: `Build bottleneck: ${build.bottleneck.label}`,
        evidence: `${build.bottleneck.label} took the most time in a timed build (${String(Math.round(build.bottleneck.durationMs))}ms)`,
        fix: build.suggestions[0] ?? `Investigate and optimize "${build.bottleneck.label}".`,
        savingsMs: Math.round(build.bottleneck.durationMs * 0.5),
      }),
    );
  }
  for (const dep of build.dependencies.slice(0, 3)) {
    if (dep.percent < 15) {
      continue;
    }
    findings.push(
      createFinding({
        id: `build-dep-${dep.label}`,
        severity: dep.percent >= 30 ? "warn" : "info",
        title: `CPU-heavy package during build: ${dep.label}`,
        evidence: `${dep.label} used ~${String(Math.round(dep.percent))}% of profiled self-time`,
        fix: `Profile or replace ${dep.label}; cache its work if it is an image/compiler plugin.`,
        savingsMs: Math.round(dep.durationMs * 0.4),
      }),
    );
  }
  return findings;
}

export async function runScan(options: ScanCommandOptions = {}): Promise<ScanResultJson> {
  const cwd = options.cwd ?? process.cwd();
  const target = options.path ?? options.only;

  const staticResult = await runStaticScan(cwd, target);
  const projectRoot = staticResult.projectRoot;
  let findings = [...staticResult.findings];
  let buildSummary: ScanResultJson["build"];

  if (options.run) {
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
  }

  findings = sortFindings(findings);
  const score = scoreFindings(findings);
  const fixes = topFixes(findings, 3);

  let runId: string | undefined;
  try {
    const saved = await saveRun({
      cwd: projectRoot,
      command: "scan",
      totalMs: buildSummary?.totalMs ?? 0,
      steps: findings.slice(0, 20).map((f) => ({
        label: f.id,
        durationMs: f.savingsMs,
      })),
    });
    runId = saved.id;
  } catch {
    // History is best-effort for scan.
  }

  const result: ScanResultJson = {
    score,
    findings,
    topFixes: fixes,
    mode: staticResult.mode,
    target: staticResult.target,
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
    ...(runId ? { runId } : {}),
  };

  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    printScanReport({
      score: result.score,
      findings: result.findings,
      topFixes: result.topFixes,
      mode: result.mode,
      target: result.target,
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
  }

  return result;
}
