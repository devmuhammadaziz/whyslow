import path from "node:path";

import { execa } from "execa";
import pc from "picocolors";

import { parseDockerBuildLog, type DockerLayer } from "../analyzers/docker/build-log.js";
import { parseDockerHistory, type HistoryLayer } from "../analyzers/docker/history.js";
import { probeDocker } from "../analyzers/docker/probe.js";
import {
  analyzeDockerfile,
  findDockerfile,
  suggestDockerOrder,
} from "../analyzers/docker/static.js";
import { WhySlowError } from "../core/errors.js";
import type { Finding } from "../core/finding.js";
import { saveRun } from "../core/history.js";
import { renderBarChart } from "../ui/chart.js";
import { formatDuration, formatSize } from "../ui/format.js";
import { renderReportFooter } from "../ui/report.js";

import type { CommandOptions } from "./options.js";

export interface DockerCommandOptions extends CommandOptions {
  cwd?: string;
  exec?: typeof execa;
  /** Skip docker build (tests / offline). */
  skipBuild?: boolean;
}

export interface DockerResultJson {
  dockerfile: string;
  dockerAvailable: boolean;
  findings: Finding[];
  layers: DockerLayer[];
  history: HistoryLayer[];
  suggestions: string[];
  totalMs: number;
  exitCode: number;
  warning?: string;
  runId?: string;
}

function useColor(): boolean {
  if (process.env["NO_COLOR"] !== undefined) {
    return false;
  }
  return process.stdout.isTTY;
}

function printReport(result: DockerResultJson): void {
  const color = useColor();
  console.log("");
  console.log(color ? pc.bold("whyslow docker") : "whyslow docker");
  console.log(`Dockerfile: ${result.dockerfile}`);
  if (!result.dockerAvailable) {
    const msg =
      "Docker does not appear to be running. Start Docker Desktop, then re-run for build timings. Static analysis below still applies.";
    console.log(color ? pc.yellow(msg) : msg);
  }
  console.log("");

  console.log(color ? pc.bold("Static findings") : "Static findings");
  if (result.findings.length === 0) {
    console.log("  (none)");
  } else {
    for (const finding of result.findings) {
      const tag = `[${finding.severity}]`;
      const colored = !color
        ? tag
        : finding.severity === "critical"
          ? pc.red(tag)
          : finding.severity === "warn"
            ? pc.yellow(tag)
            : pc.cyan(tag);
      console.log(`\n${colored} ${finding.title}`);
      console.log(`  evidence:   ${finding.evidence}`);
      console.log(`  why:        ${finding.why}`);
      console.log(`  fix:        ${finding.fix}`);
      if (finding.fixSnippet) {
        const lines = finding.fixSnippet.split("\n");
        console.log(`  snippet:    ${lines[0] ?? ""}`);
        for (const line of lines.slice(1)) {
          console.log(`              ${line}`);
        }
      }
      console.log(
        `  impact:     ${finding.impact}  |  effort: ${finding.effort}  |  confidence: ${finding.confidence}`,
      );
    }
  }
  console.log("");

  if (result.layers.length > 0) {
    console.log(color ? pc.bold("Slowest layers") : "Slowest layers");
    console.log(
      renderBarChart(
        result.layers.slice(0, 12).map((l) => ({
          label:
            `${l.cache === "hit" ? "HIT " : l.cache === "miss" ? "MISS" : "????"} ${l.step}`.slice(
              0,
              48,
            ),
          durationMs: Math.max(l.durationMs, l.cache === "hit" ? 1 : l.durationMs),
        })),
        { useColor: color },
      ),
    );
    console.log("");
    for (const layer of result.layers.slice(0, 12)) {
      console.log(
        `  ${layer.cache.padEnd(7, " ")} ${formatDuration(layer.durationMs).padStart(8, " ")}  ${layer.step}`,
      );
    }
    console.log("");
  }

  if (result.history.length > 0) {
    console.log(color ? pc.bold("Image layer sizes (docker history)") : "Image layer sizes");
    for (const row of result.history.slice(0, 12)) {
      console.log(`  ${formatSize(row.sizeBytes).padStart(8, " ")}  ${row.createdBy.slice(0, 72)}`);
    }
    console.log("");
  }

  console.log(
    renderReportFooter(
      result.layers.slice(0, 5).map((l) => ({ label: l.step, durationMs: l.durationMs })),
      { useColor: color, suggestions: result.suggestions },
    ),
  );
  if (result.warning) {
    console.log(color ? pc.yellow(`Warning: ${result.warning}`) : `Warning: ${result.warning}`);
  }
  console.log(color ? pc.bold("Next steps") : "Next steps");
  console.log("  1. Fix Dockerfile findings, then re-run `whyslow docker`.");
  console.log("  2. Run `whyslow scan` for missing .dockerignore / cache issues.");
  console.log("  3. After a leaner image, time deploys with `whyslow deploy -- <cmd>`.");
  console.log("");
}

export async function runDocker(options: DockerCommandOptions = {}): Promise<DockerResultJson> {
  const cwd = options.cwd ?? process.cwd();
  const exec = options.exec ?? execa;
  const dockerfilePath = await findDockerfile(cwd);
  if (!dockerfilePath) {
    throw new WhySlowError(
      "No Dockerfile found — add a Dockerfile (or Dockerfile.dev) at the project root, then re-run `whyslow docker`.",
      "NO_DOCKERFILE",
    );
  }

  const findings = await analyzeDockerfile(cwd, dockerfilePath);
  const suggestions = suggestDockerOrder(findings);
  const relDocker = path.relative(cwd, dockerfilePath) || dockerfilePath;

  const probe = options.skipBuild ? { available: false as const } : await probeDocker(exec);
  const dockerAvailable = probe.available;
  let layers: DockerLayer[] = [];
  let history: HistoryLayer[] = [];
  let exitCode = 0;
  let totalMs = 0;
  let warning: string | undefined = probe.warning;

  if (dockerAvailable && !options.skipBuild) {
    const tag = `whyslow-tmp-${String(process.hrtime.bigint())}`;
    const start = performance.now();
    const build = await exec(
      "docker",
      ["build", "--progress=plain", "-t", tag, "-f", dockerfilePath, "."],
      {
        cwd,
        reject: false,
        all: true,
      },
    );
    totalMs = performance.now() - start;
    exitCode = build.exitCode ?? 1;
    const log = build.all || `${build.stdout}\n${build.stderr}`;
    layers = parseDockerBuildLog(log);
    if (layers.length === 0) {
      warning = "Could not parse docker build step timings; showing static findings only.";
    }

    if (exitCode === 0) {
      const hist = await exec(
        "docker",
        ["history", "--no-trunc", "--format", "{{.Size}}\t{{.CreatedBy}}\t{{.ID}}", tag],
        { reject: false, all: true },
      );
      history = parseDockerHistory(hist.stdout || hist.all || "");
      await exec("docker", ["rmi", tag], { reject: false });
    }
  }

  let runId: string | undefined;
  try {
    const saved = await saveRun({
      cwd,
      command: "docker",
      totalMs,
      steps: layers.slice(0, 20).map((l) => ({
        label: l.step.slice(0, 80),
        durationMs: l.durationMs,
      })),
      meta: {
        findings: findings.map((f) => f.id),
        dockerAvailable,
      },
    });
    runId = saved.id;
  } catch {
    // best-effort
  }

  const result: DockerResultJson = {
    dockerfile: relDocker,
    dockerAvailable,
    findings,
    layers,
    history,
    suggestions,
    totalMs,
    exitCode: dockerAvailable ? exitCode : 0,
    ...(warning ? { warning } : {}),
    ...(runId ? { runId } : {}),
  };

  process.exitCode = result.exitCode;
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    printReport(result);
  }
  return result;
}
