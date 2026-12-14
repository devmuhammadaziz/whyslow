import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";

import { describe, expect, it, vi } from "vitest";

import { parseJestVitestJson } from "../src/analyzers/test/jest-vitest-json.js";
import { parsePytestDurations } from "../src/analyzers/test/pytest.js";
import { suggestTestFixes } from "../src/analyzers/test/suggest.js";
import { runTest } from "../src/commands/test.js";

const logs = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "logs");
const jestProject = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "jest-project",
);

describe("test parsers", () => {
  it("parses vitest/jest JSON reporter output", async () => {
    const raw = await readFile(path.join(logs, "vitest-json.json"), "utf8");
    const parsed = parseJestVitestJson(raw, "/proj");
    expect(parsed.tests[0]?.name).toBe("api fetches users");
    expect(parsed.tests[0]?.durationMs).toBe(1500);
    expect(parsed.files[0]?.file.replaceAll("\\", "/")).toMatch(/slow\.test\.ts$/);
    expect(parsed.tests.filter((t) => t.durationMs >= 1000)).toHaveLength(1);
  });

  it("parses pytest --durations output including setup", async () => {
    const raw = await readFile(path.join(logs, "pytest-durations.txt"), "utf8");
    const parsed = parsePytestDurations(raw);
    expect(parsed.tests[0]?.name).toContain("test_list_users");
    expect(parsed.setupMs).toBeGreaterThan(0);
    expect(parsed.files.some((f) => f.file.includes("test_api.py"))).toBe(true);
  });

  it("suggests parallelize/mock/split guidance", () => {
    const tips = suggestTestFixes(
      [{ name: "slow", file: "a.test.ts", durationMs: 2000, status: "passed" }],
      [{ file: "a.test.ts", durationMs: 5000 }],
      2000,
      5000,
    );
    expect(tips.join(" ")).toMatch(/1s|mock|Split|parallel|Setup/i);
  });
});

describe("runTest with mocked execa", () => {
  it("runs jest JSON flow for the jest fixture project", async () => {
    const report = await readFile(path.join(logs, "vitest-json.json"), "utf8");
    const exec = vi.fn(async (_file: string, args: string[]) => {
      const outArg = args.find((a) => a.startsWith("--outputFile="));
      const outFile = outArg?.slice("--outputFile=".length);
      if (outFile) {
        const { writeFile, mkdir } = await import("node:fs/promises");
        await mkdir(path.dirname(outFile), { recursive: true });
        await writeFile(outFile, report, "utf8");
      }
      return { exitCode: 0, stdout: "", stderr: "", all: "" };
    });

    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runTest({
        cwd: jestProject,
        json: true,
        exec: exec as unknown as typeof import("execa").execa,
      });
      expect(result.runner).toBe("jest");
      expect(result.slowTests.length).toBeGreaterThan(0);
      expect(result.slowOver1s.length).toBeGreaterThan(0);
      expect(result.exitCode).toBe(0);
      expect(exec).toHaveBeenCalled();
    } finally {
      console.log = original;
    }
  });
});
