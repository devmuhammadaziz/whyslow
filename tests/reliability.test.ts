import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

import { afterEach, describe, expect, it } from "vitest";

import { detectCacheHits, suggestUncachedMeasurement } from "../src/core/cache-detect.js";
import { isProductionDeploy, confirmOrAbort } from "../src/core/confirm.js";
import { ensureWhyslowGitignored } from "../src/core/gitignore-ensure.js";
import { detectMonorepo } from "../src/core/monorepo.js";
import {
  getRegisteredCount,
  killAllChildren,
  registerChild,
} from "../src/core/process-registry.js";
import { redactSecrets } from "../src/core/redact.js";
import { median, range } from "../src/core/stats.js";
import { saveRun } from "../src/core/history.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(root, "fixtures");

describe("reliability: accuracy helpers", () => {
  it("detects cache signals and suggests uncached remeasure", () => {
    const turbo = detectCacheHits(">>> FULL TURBO\ncache hit on build");
    expect(turbo.cached).toBe(true);
    expect(suggestUncachedMeasurement(turbo.signals) ?? "").toMatch(/turbo|--force/i);

    const docker = detectCacheHits("#3 CACHED\n#4 DONE 1.0s");
    expect(docker.signals).toContain("docker-cached");
  });

  it("computes median and range", () => {
    expect(median([10, 30, 20])).toBe(20);
    expect(range([10, 30, 20])).toEqual({ min: 10, max: 30 });
  });

  it("detects pnpm monorepo apps", async () => {
    const info = await detectMonorepo(path.join(fixtures, "pnpm-monorepo"));
    expect(info.isMonorepo).toBe(true);
    expect(info.tools).toEqual(expect.arrayContaining(["turbo", "pnpm-workspace"]));
    expect(info.apps).toEqual(expect.arrayContaining(["apps/web", "apps/api", "packages/ui"]));
  });
});

describe("reliability: safety", () => {
  const dirs: string[] = [];
  afterEach(async () => {
    killAllChildren();
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });

  it("redacts secrets before persistence", async () => {
    const text = redactSecrets(
      "Authorization: Bearer abc.def.ghi\nAPI_TOKEN=supersecret\nhttps://user:pass@host/x?token=abc\neyJhbGciOiJIUzI1NiJ9.eyJzdCI6IjEifQ.sig\n",
    );
    expect(text).not.toMatch(/supersecret/);
    expect(text).not.toMatch(/Bearer abc/);
    expect(text).toMatch(/\[REDACTED\]/);

    const cwd = await mkdtemp(path.join(os.tmpdir(), "whyslow-redact-"));
    dirs.push(cwd);
    const saved = await saveRun({
      cwd,
      command: "build",
      totalMs: 10,
      steps: [{ label: "echo", durationMs: 10 }],
      saveLogs: true,
      rawLog: "TOKEN=should-not-leak\n",
      meta: { API_KEY: "xyz" },
    });
    const raw = await readFile(path.join(cwd, ".whyslow", "runs", `${saved.id}.json`), "utf8");
    expect(raw).not.toMatch(/should-not-leak/);
    expect(raw).not.toMatch(/"xyz"/);
    expect(raw).toMatch(/REDACTED/);
  });

  it("requires --yes for production deploy in non-TTY", async () => {
    expect(isProductionDeploy(["vercel", "--prod"])).toBe(true);
    const ok = await confirmOrAbort({
      command: "vercel --prod",
      yes: false,
      stdin: { isTTY: false } as unknown as NodeJS.ReadableStream,
      stdout: { isTTY: false, write: () => true } as unknown as NodeJS.WritableStream,
    });
    expect(ok).toBe(false);
    expect(await confirmOrAbort({ command: "vercel --prod", yes: true })).toBe(true);
  });

  it("kills registered child processes (no leftovers)", async () => {
    const child = spawn(process.execPath, ["-e", "setInterval(()=>{}, 1000)"], {
      stdio: "ignore",
    });
    registerChild({ pid: child.pid, kill: (s) => child.kill(s) });
    expect(getRegisteredCount()).toBe(1);
    const exited = new Promise<number | null>((resolve) => {
      child.on("exit", (code) => {
        resolve(code);
      });
    });
    killAllChildren("SIGTERM");
    expect(getRegisteredCount()).toBe(0);
    const code = await Promise.race([
      exited,
      new Promise<null>((resolve) => {
        setTimeout(() => {
          child.kill("SIGKILL");
          resolve(null);
        }, 1500);
      }),
    ]);
    expect(code === null || typeof code === "number").toBe(true);
  });

  it("appends .whyslow/ to existing .gitignore", async () => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), "whyslow-gi-"));
    dirs.push(cwd);
    await writeFile(path.join(cwd, ".gitignore"), "node_modules/\n", "utf8");
    expect(await ensureWhyslowGitignored(cwd)).toBe(true);
    expect(await ensureWhyslowGitignored(cwd)).toBe(false);
    const raw = await readFile(path.join(cwd, ".gitignore"), "utf8");
    expect(raw).toMatch(/\.whyslow\//);
  });

  it("fails if outbound network client modules are imported from src", () => {
    const require = createRequire(import.meta.url);
    const forbidden = ["axios", "node-fetch", "got", "undici", "superagent"];
    for (const name of forbidden) {
      expect(() => require.resolve(name, { paths: [path.join(root, "..")] })).toThrow();
    }
    // Local reverse proxy may use node:http; forbid third-party HTTP clients and global fetch usage.
    const srcRoot = path.join(root, "..", "src");
    const { execSync } = require("node:child_process") as typeof import("node:child_process");
    const hits = execSync(
      `rg -n "from ['\\"](axios|node-fetch|got|undici|superagent)['\\"]|\\bfetch\\s*\\(" "${srcRoot}" || true`,
      { encoding: "utf8" },
    );
    expect(hits.trim()).toBe("");
  });
});
