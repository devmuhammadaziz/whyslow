import type { TestCaseResult, TestFileResult, TestParseResult } from "./types.js";

/**
 * Parse `pytest --durations=0` slowest-durations section.
 */
export function parsePytestDurations(output: string): TestParseResult {
  const tests: TestCaseResult[] = [];
  const fileMap = new Map<string, { durationMs: number; setupMs: number }>();

  const lines = output.split(/\r?\n/);
  let inSection = false;

  for (const line of lines) {
    if (/slowest .*durations/i.test(line) || /slowest durations/i.test(line)) {
      inSection = true;
      continue;
    }
    if (inSection && /^=+/.test(line) && !/slowest/i.test(line)) {
      break;
    }
    if (!inSection) {
      continue;
    }

    // 0.52s call     tests/test_api.py::test_list
    // 0.20s setup    tests/test_api.py::test_list
    const match =
      /^\s*([\d.]+)\s*s\s+(call|setup|teardown)\s+(\S+)/i.exec(line) ??
      /^\s*([\d.]+)\s*s\s+(\S+)/i.exec(line);
    if (!match) {
      continue;
    }

    const seconds = Number(match[1]);
    if (!Number.isFinite(seconds)) {
      continue;
    }
    const durationMs = seconds * 1000;

    let kind = "call";
    let nodeid = match[2] ?? "";
    if (match[3]) {
      kind = (match[2] ?? "call").toLowerCase();
      nodeid = match[3];
    }

    const file = nodeid.split("::")[0] ?? nodeid;
    const entry = fileMap.get(file) ?? { durationMs: 0, setupMs: 0 };

    if (kind === "setup") {
      entry.setupMs += durationMs;
      entry.durationMs += durationMs;
      fileMap.set(file, entry);
      continue;
    }
    if (kind === "teardown") {
      entry.durationMs += durationMs;
      fileMap.set(file, entry);
      continue;
    }

    entry.durationMs += durationMs;
    fileMap.set(file, entry);
    tests.push({
      name: nodeid,
      file,
      durationMs,
      status: "passed",
    });
  }

  const files: TestFileResult[] = [...fileMap.entries()].map(([file, value]) => ({
    file,
    durationMs: value.durationMs,
    ...(value.setupMs > 0 ? { setupMs: value.setupMs } : {}),
  }));

  const setupMs = files.reduce((sum, f) => sum + (f.setupMs ?? 0), 0);
  const totalMs = files.reduce((sum, f) => sum + f.durationMs, 0);

  if (tests.length === 0 && files.length === 0) {
    return {
      tests: [],
      files: [],
      totalMs: 0,
      setupMs: null,
      warning: "Could not parse pytest --durations output; using wall-clock total only.",
    };
  }

  return {
    tests: tests.sort((a, b) => b.durationMs - a.durationMs),
    files: files.sort((a, b) => b.durationMs - a.durationMs),
    totalMs,
    setupMs: setupMs > 0 ? setupMs : null,
  };
}
