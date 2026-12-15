import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { execa } from "execa";
import pc from "picocolors";

import { parseJestVitestJson } from "../analyzers/test/jest-vitest-json.js";
import { parsePytestDurations } from "../analyzers/test/pytest.js";
import { suggestTestFixes } from "../analyzers/test/suggest.js";
import type { TestParseResult } from "../analyzers/test/types.js";
import { detectTestRunners, type TestRunner } from "../core/detect.js";
import { WhySlowError } from "../core/errors.js";
import { saveRun } from "../core/history.js";
import { renderBarChart } from "../ui/chart.js";
import { formatDuration } from "../ui/format.js";
import { renderReportFooter } from "../ui/report.js";

import type { CommandOptions } from "./options.js";

export interface TestCommandOptions extends CommandOptions {
  cwd?: string;
  /** Injected for tests */
  exec?: typeof execa;
}

export interface TestResultJson {
  runner: TestRunner;
  totalMs: number;
  setupMs: number | null;
  slowTests: TestParseResult["tests"];
  slowFiles: TestParseResult["files"];
  slowOver1s: TestParseResult["tests"];
  suggestions: string[];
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

function withLocalBin(cwd: string): NodeJS.ProcessEnv {
  const bin = path.join(cwd, "node_modules", ".bin");
  const pathKey = process.platform === "win32" ? "Path" : "PATH";
  const current = process.env[pathKey] ?? process.env["PATH"] ?? "";
  return {
    ...process.env,
    [pathKey]: `${bin}${path.delimiter}${current}`,
  };
}

function pickRunner(runners: TestRunner[]): TestRunner {
  if (runners.includes("vitest")) {
    return "vitest";
  }
  if (runners.includes("jest")) {
    return "jest";
  }
  if (runners.includes("pytest")) {
    return "pytest";
  }
  throw new WhySlowError(
    "No test runner detected — add vitest, jest, or pytest (or a vitest/jest config / pytest.ini), then re-run `whyslow test`.",
    "NO_TEST_RUNNER",
  );
}

async function runAndParse(
  runner: TestRunner,
  cwd: string,
  only: string | undefined,
  exec: typeof execa,
): Promise<{ parsed: TestParseResult; exitCode: number; wallMs: number }> {
  const start = performance.now();
  const env = withLocalBin(cwd);
  const onlyArgs = only ? [only] : [];

  if (runner === "pytest") {
    const result = await exec("pytest", ["--durations=0", "-q", ...onlyArgs], {
      cwd,
      env,
      reject: false,
      all: true,
    });
    const parsed = parsePytestDurations(result.all || result.stdout || "");
    return {
      parsed,
      exitCode: result.exitCode ?? 1,
      wallMs: performance.now() - start,
    };
  }

  const tmp = await mkdtemp(path.join(os.tmpdir(), "whyslow-test-"));
  const outFile = path.join(tmp, "report.json");
  try {
    const args =
      runner === "vitest"
        ? ["run", "--reporter=json", "--outputFile", outFile, ...onlyArgs]
        : ["--json", `--outputFile=${outFile}`, ...onlyArgs];
    const file = runner === "vitest" ? "vitest" : "jest";
    const result = await exec(file, args, {
      cwd,
      env,
      reject: false,
      all: true,
    });

    let raw = "";
    try {
      raw = await readFile(outFile, "utf8");
    } catch {
      raw = result.all || result.stdout || "";
    }
    const parsed = parseJestVitestJson(raw, cwd);
    return {
      parsed,
      exitCode: result.exitCode ?? 1,
      wallMs: performance.now() - start,
    };
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

function printReport(result: TestResultJson): void {
  const color = useColor();
  console.log("");
  console.log(color ? pc.bold("whyslow test") : "whyslow test");
  console.log(`Runner: ${result.runner}`);
  console.log(`Total:  ${formatDuration(result.totalMs)}`);
  if (result.setupMs !== null) {
    console.log(
      `Setup:  ${formatDuration(result.setupMs)} (${String(Math.round((result.setupMs / Math.max(result.totalMs, 1)) * 100))}% of total)`,
    );
  }
  console.log("");

  console.log(color ? pc.bold("Slowest tests") : "Slowest tests");
  console.log(
    renderBarChart(
      result.slowTests.map((t) => ({
        label: t.name.length > 40 ? `${t.name.slice(0, 37)}...` : t.name,
        durationMs: t.durationMs,
      })),
      { useColor: color },
    ) || "  (none)",
  );
  console.log("");

  console.log(color ? pc.bold("Slowest test files") : "Slowest test files");
  console.log(
    renderBarChart(
      result.slowFiles.map((f) => ({ label: f.file, durationMs: f.durationMs })),
      { useColor: color },
    ) || "  (none)",
  );
  console.log("");

  if (result.slowOver1s.length > 0) {
    console.log(color ? pc.yellow("Tests slower than 1s:") : "Tests slower than 1s:");
    for (const t of result.slowOver1s.slice(0, 15)) {
      console.log(`  ${formatDuration(t.durationMs).padStart(8, " ")}  ${t.name}`);
    }
    console.log("");
  }

  const footerOpts = {
    useColor: color,
    suggestions: result.suggestions,
    skipFooterAdvice: result.suggestions.length === 0 && result.totalMs < 1000,
  };
  const footer = renderReportFooter(
    result.slowTests.slice(0, 5).map((t) => ({ label: t.name, durationMs: t.durationMs })),
    result.totalMs < 1000 ? { ...footerOpts, bottleneck: null } : footerOpts,
  );
  if (footer) {
    console.log(footer);
  }
  if (result.warning) {
    console.log(color ? pc.yellow(`Warning: ${result.warning}`) : `Warning: ${result.warning}`);
  }
  console.log(color ? pc.bold("Next steps") : "Next steps");
  console.log("  1. Focus the slowest test with `whyslow test --only <path>`.");
  console.log("  2. Run `whyslow scan` for suite-level config issues (parallelism, imports).");
  console.log("  3. Re-run `whyslow test` after splitting or mocking the slow cases.");
  console.log("");
}

export async function runTest(options: TestCommandOptions = {}): Promise<TestResultJson> {
  const cwd = options.cwd ?? process.cwd();
  const exec = options.exec ?? execa;
  const runners = await detectTestRunners(cwd);
  const runner = pickRunner(runners);

  const { parsed, exitCode, wallMs } = await runAndParse(runner, cwd, options.only, exec);
  const totalMs = parsed.totalMs > 0 ? parsed.totalMs : wallMs;
  const slowTests = parsed.tests.slice(0, 10);
  const slowFiles = parsed.files.slice(0, 10);
  const slowOver1s = parsed.tests.filter((t) => t.durationMs >= 1000);
  const suggestions = suggestTestFixes(slowTests, slowFiles, parsed.setupMs, totalMs);

  let runId: string | undefined;
  try {
    const saved = await saveRun({
      cwd,
      command: "test",
      totalMs,
      steps: slowTests.map((t) => ({ label: t.name, durationMs: t.durationMs })),
      meta: { runner, setupMs: parsed.setupMs },
    });
    runId = saved.id;
  } catch {
    // best-effort
  }

  const result: TestResultJson = {
    runner,
    totalMs,
    setupMs: parsed.setupMs,
    slowTests,
    slowFiles,
    slowOver1s,
    suggestions,
    exitCode,
    ...(parsed.warning ? { warning: parsed.warning } : {}),
    ...(runId ? { runId } : {}),
  };

  process.exitCode = exitCode;
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    printReport(result);
  }
  return result;
}
