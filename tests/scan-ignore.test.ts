import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { runScan } from "../src/commands/scan.js";
import { shouldIgnoreRelative } from "../src/core/scan-ignore.js";
import { scanExtraChecks } from "../src/scanners/extra-checks.js";
import { scanBuildTooling } from "../src/scanners/build-tooling.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixture = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "scan-slow-project",
);

describe("scan ignore rules", () => {
  it("ignores fixtures/tests/docs by default", () => {
    expect(shouldIgnoreRelative("tests/fixtures/foo.ts")).toBe(true);
    expect(shouldIgnoreRelative("fixtures/barrel.ts")).toBe(true);
    expect(shouldIgnoreRelative("docs/guide.md")).toBe(true);
    expect(shouldIgnoreRelative("coverage/lcov.info")).toBe(true);
    expect(shouldIgnoreRelative("src/index.ts")).toBe(false);
  });

  it("includes tests when includeTests is set", () => {
    expect(shouldIgnoreRelative("tests/a.ts", { includeTests: true })).toBe(false);
    expect(shouldIgnoreRelative("fixtures/a.ts", { includeTests: true })).toBe(true);
  });

  it("self-scan never reports findings under tests/fixtures", async () => {
    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runScan({ cwd: root, json: true });
      const evidence = result.findings.map((f) => f.evidence).join("\n");
      expect(evidence).not.toMatch(/tests\/fixtures/);
      expect(evidence).not.toMatch(/fixtures\/scan-slow/);
    } finally {
      console.log = original;
    }
  }, 20_000);
});

describe("extra scanners", () => {
  it("runs on the slow fixture without throwing", async () => {
    const [extra, tooling] = await Promise.all([
      scanExtraChecks(fixture),
      scanBuildTooling(fixture),
    ]);
    expect(Array.isArray(extra)).toBe(true);
    expect(Array.isArray(tooling)).toBe(true);
    for (const f of [...extra, ...tooling]) {
      expect(f.why.length).toBeGreaterThan(0);
      expect(f.confidence).toMatch(/measured|verified|heuristic/);
    }
  });
});
