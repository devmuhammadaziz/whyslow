import path from "node:path";

import { z } from "zod";

import type { TestCaseResult, TestFileResult, TestParseResult } from "./types.js";

const assertionSchema = z
  .object({
    ancestorTitles: z.array(z.string()).optional(),
    fullName: z.string().optional(),
    title: z.string().optional(),
    status: z.string().optional(),
    duration: z.number().optional(),
  })
  .passthrough();

const fileResultSchema = z
  .object({
    name: z.string().optional(),
    assertionResults: z.array(assertionSchema).optional(),
    startTime: z.number().optional(),
    endTime: z.number().optional(),
    status: z.string().optional(),
  })
  .passthrough();

const reportSchema = z
  .object({
    testResults: z.array(fileResultSchema).optional(),
    startTime: z.number().optional(),
    numTotalTests: z.number().optional(),
  })
  .passthrough();

function mapStatus(raw: string | undefined): TestCaseResult["status"] {
  switch ((raw ?? "").toLowerCase()) {
    case "passed":
    case "pass":
      return "passed";
    case "failed":
    case "fail":
      return "failed";
    case "pending":
      return "pending";
    default:
      return "skipped";
  }
}

/**
 * Parse Jest / Vitest JSON reporter output (compatible shapes).
 */
export function parseJestVitestJson(raw: string, cwd: string): TestParseResult {
  let json: unknown;
  try {
    // Some tools print warnings before JSON — take the last {...} block.
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    const slice = start >= 0 && end > start ? raw.slice(start, end + 1) : raw;
    json = JSON.parse(slice) as unknown;
  } catch {
    return {
      tests: [],
      files: [],
      totalMs: 0,
      setupMs: null,
      warning: "Could not parse test JSON reporter output; using wall-clock total only.",
    };
  }

  const parsed = reportSchema.safeParse(json);
  if (!parsed.success) {
    return {
      tests: [],
      files: [],
      totalMs: 0,
      setupMs: null,
      warning: "Test JSON report shape was unexpected; using wall-clock total only.",
    };
  }

  const tests: TestCaseResult[] = [];
  const files: TestFileResult[] = [];

  for (const file of parsed.data.testResults ?? []) {
    const filePath = file.name ? path.relative(cwd, file.name) || file.name : "(unknown file)";
    let fileDuration = 0;
    if (
      typeof file.startTime === "number" &&
      typeof file.endTime === "number" &&
      file.endTime >= file.startTime
    ) {
      fileDuration = file.endTime - file.startTime;
    }

    let assertionSum = 0;
    for (const assertion of file.assertionResults ?? []) {
      const durationMs = Math.max(0, assertion.duration ?? 0);
      assertionSum += durationMs;
      const name =
        assertion.fullName ??
        [...(assertion.ancestorTitles ?? []), assertion.title ?? "test"].filter(Boolean).join(" ");
      tests.push({
        name: name || "test",
        file: filePath,
        durationMs,
        status: mapStatus(assertion.status),
      });
    }

    files.push({
      file: filePath,
      durationMs: fileDuration > 0 ? fileDuration : assertionSum,
    });
  }

  const totalFromTests = tests.reduce((sum, t) => sum + t.durationMs, 0);
  const totalFromFiles = files.reduce((sum, f) => sum + f.durationMs, 0);
  const totalMs = Math.max(totalFromTests, totalFromFiles);

  return {
    tests: tests.sort((a, b) => b.durationMs - a.durationMs),
    files: files.sort((a, b) => b.durationMs - a.durationMs),
    totalMs,
    setupMs: null,
  };
}
