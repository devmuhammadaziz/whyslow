import { mkdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";

import { afterEach, describe, expect, it } from "vitest";

import { detectDeployPlatform } from "../src/analyzers/deploy/detect.js";
import { parseDeployPhases } from "../src/analyzers/deploy/parse.js";
import { compileIgnoreRules, isIgnored } from "../src/deploy/ignore.js";
import { runDeployPreflight } from "../src/deploy/preflight.js";
import { suggestDeployFixes } from "../src/deploy/suggestions.js";

const logs = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "logs");

describe("detectDeployPlatform", () => {
  it("detects known CLIs", () => {
    expect(detectDeployPlatform(["vercel", "--prod"])).toBe("vercel");
    expect(detectDeployPlatform(["fly", "deploy"])).toBe("fly");
    expect(detectDeployPlatform(["netlify", "deploy", "--prod"])).toBe("netlify");
    expect(detectDeployPlatform(["railway", "up"])).toBe("railway");
    expect(detectDeployPlatform(["git", "push", "heroku", "main"])).toBe("generic");
  });
});

describe("parseDeployPhases", () => {
  it("parses vercel sample logs into phases", async () => {
    const output = await readFile(path.join(logs, "vercel-deploy.txt"), "utf8");
    const result = parseDeployPhases(output, "vercel", 19000);
    expect(result.phases.map((p) => p.label)).toEqual(
      expect.arrayContaining(["upload", "install", "build", "optimize", "release"]),
    );
    expect(result.phases.every((p) => p.durationMs > 0)).toBe(true);
    const build = result.phases.find((p) => p.label === "build");
    expect(build?.durationMs).toBeGreaterThan(1000);
  });

  it("parses fly sample logs into phases", async () => {
    const output = await readFile(path.join(logs, "fly-deploy.txt"), "utf8");
    const result = parseDeployPhases(output, "fly", 25000);
    expect(result.phases.map((p) => p.label)).toEqual(
      expect.arrayContaining(["upload", "install", "build", "release"]),
    );
  });

  it("falls back to total time for generic logs without markers", async () => {
    const output = await readFile(path.join(logs, "generic-deploy.txt"), "utf8");
    const result = parseDeployPhases(output, "generic", 7000);
    expect(result.phases).toEqual([{ label: "deploy", durationMs: 7000 }]);
    expect(result.warning).toMatch(/total deploy time/i);
  });
});

describe("ignore + preflight", () => {
  const dirs: string[] = [];
  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });

  it("matches gitignore-style rules", () => {
    const rules = compileIgnoreRules("node_modules/\n*.log\n!keep.log\n");
    expect(isIgnored("node_modules/leftpad/index.js", rules)).toBe(true);
    expect(isIgnored("debug.log", rules)).toBe(true);
    expect(isIgnored("keep.log", rules)).toBe(false);
    expect(isIgnored("src/app.ts", rules)).toBe(false);
  });

  it("estimates upload size and warns about node_modules", async () => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), "whyslow-deploy-"));
    dirs.push(cwd);
    await writeFile(path.join(cwd, "index.js"), "console.log(1)\n");
    await mkdir(path.join(cwd, "node_modules", "pkg"), { recursive: true });
    await writeFile(path.join(cwd, "node_modules", "pkg", "index.js"), "x".repeat(2048));
    // no gitignore → node_modules uploadable
    const result = await runDeployPreflight(cwd, "vercel");
    expect(result.estimatedUploadBytes).toBeGreaterThan(2000);
    expect(result.warnings.some((w) => w.id === "upload-node-modules")).toBe(true);
  });
});

describe("suggestDeployFixes", () => {
  it("returns platform-specific tips for the slowest phase", () => {
    const tips = suggestDeployFixes("fly", [
      { label: "upload", durationMs: 1000 },
      { label: "build", durationMs: 9000 },
      { label: "release", durationMs: 500 },
    ]);
    expect(tips.join(" ")).toMatch(/Build took/i);
    expect(tips.join(" ")).toMatch(/Docker|cache|typecheck/i);
  });
});
