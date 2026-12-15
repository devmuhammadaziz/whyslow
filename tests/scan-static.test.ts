import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { runScan } from "../src/commands/scan.js";
import { scanHeavyDeps } from "../src/scanners/heavy-deps.js";
import { scanLockfiles } from "../src/scanners/lockfiles.js";
import { scanLargeAssets } from "../src/scanners/assets.js";
import { scanBarrelFiles } from "../src/scanners/barrels.js";
import { scanSourceMaps } from "../src/scanners/sourcemaps.js";
import { scanTsconfig } from "../src/scanners/tsconfig-scan.js";
import { scanCacheAndDocker } from "../src/scanners/cache-docker.js";
import { scanFileImportGraph } from "../src/scanners/file-graph.js";

const fixture = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "scan-slow-project",
);

describe("static scanners on fixture project", () => {
  it("detects heavy dependencies", async () => {
    const findings = await scanHeavyDeps(fixture);
    expect(findings.map((f) => f.id)).toEqual(
      expect.arrayContaining(["heavy-moment", "heavy-lodash"]),
    );
  });

  it("detects tsconfig issues", async () => {
    const findings = await scanTsconfig(fixture);
    expect(findings.map((f) => f.id)).toEqual(
      expect.arrayContaining([
        "tsconfig-incremental-off",
        "tsconfig-skipLibCheck-false",
        "tsconfig-huge-include",
      ]),
    );
  });

  it("detects sourcemaps, dockerignore, lockfiles, barrels, assets", async () => {
    const [maps, docker, locks, barrels, assets] = await Promise.all([
      scanSourceMaps(fixture),
      scanCacheAndDocker(fixture),
      scanLockfiles(fixture),
      scanBarrelFiles(fixture),
      scanLargeAssets(fixture),
    ]);

    expect(maps.some((f) => f.id.startsWith("sourcemap-"))).toBe(true);
    expect(docker.map((f) => f.id)).toEqual(
      expect.arrayContaining(["missing-dockerignore", "missing-build-cache"]),
    );
    expect(locks.map((f) => f.id)).toContain("multiple-lockfiles");
    expect(barrels.map((f) => f.id)).toContain("barrel-files");
    expect(assets.map((f) => f.id)).toContain("large-assets");
  });

  it("builds a single-file import graph with esbuild", async () => {
    const graph = await scanFileImportGraph(fixture, "src/App.tsx");
    expect(graph.totalBytes).toBeGreaterThan(100_000);
    expect(graph.heaviest[0]?.path).toMatch(/heavy/);
    expect(graph.bundleMs).toBeGreaterThan(0);
    expect(graph.findings.length).toBeGreaterThan(0);
  });
});

describe("runScan command", () => {
  it("returns a scored JSON result for the fixture", async () => {
    const logs: string[] = [];
    const original = console.log;
    console.log = (msg?: unknown) => {
      logs.push(String(msg));
    };
    try {
      const result = await runScan({ cwd: fixture, json: true });
      expect(result.score).toBeGreaterThanOrEqual(0);
      expect(result.score).toBeLessThan(100);
      expect(result.findings.length).toBeGreaterThan(3);
      expect(result.topFixes.length).toBeGreaterThan(0);
      expect(result.topFixes.length).toBeLessThanOrEqual(10);
      expect(result.scoreExplanation).toMatch(/Score = 100|verified/i);
      expect(result.nextSteps.length).toBeGreaterThan(0);
      expect(result.findings.every((f) => f.why.length > 0 && f.effort.length > 0)).toBe(true);
      expect(result.findings[0]?.savingsMs ?? 0).toBeGreaterThanOrEqual(
        result.findings.at(-1)?.savingsMs ?? 0,
      );
      expect(logs.join("\n")).toContain('"score"');
    } finally {
      console.log = original;
    }
  });

  it("supports file mode via path", async () => {
    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runScan({ cwd: fixture, path: "src/App.tsx", json: true });
      expect(result.mode).toBe("file");
      expect(result.fileGraph?.totalBytes).toBeGreaterThan(0);
    } finally {
      console.log = original;
    }
  });
});
