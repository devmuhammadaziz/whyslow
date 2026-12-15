import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { runBuild } from "../src/commands/build.js";
import { detectPackageManager } from "../src/core/detect.js";
import { resolveBuildSegments } from "../src/core/scripts.js";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

describe("build across package managers / monorepo / chains", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });

  it("detects lockfile package managers", async () => {
    expect(await detectPackageManager(path.join(fixtures, "bun-app"))).toBe("bun");
    expect(await detectPackageManager(path.join(fixtures, "pnpm-monorepo"))).toBe("pnpm");
    expect(await detectPackageManager(path.join(fixtures, "mini-vite-app"))).toMatch(
      /npm|yarn|pnpm|bun/,
    );
  });

  it("uses pnpm run build display for pnpm monorepo", async () => {
    const { displayCommand, segments } = await resolveBuildSegments(
      path.join(fixtures, "pnpm-monorepo"),
    );
    expect(displayCommand).toBe("pnpm run build");
    expect(segments.length).toBeGreaterThan(0);
  });

  it("uses bun run build display for bun fixture", async () => {
    const { displayCommand } = await resolveBuildSegments(path.join(fixtures, "bun-app"));
    expect(displayCommand).toBe("bun run build");
  });

  it("expands chained monorepo-style scripts into steps", async () => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), "whyslow-chain-"));
    dirs.push(cwd);
    await writeFile(
      path.join(cwd, "package.json"),
      JSON.stringify({
        scripts: {
          prebuild: "node -e \"console.log('pre')\"",
          build: "node -e \"console.log('a')\" && node -e \"console.log('b')\"",
          postbuild: "node -e \"console.log('post')\"",
        },
      }),
    );
    const { segments } = await resolveBuildSegments(cwd);
    expect(segments.map((s) => s.kind)).toEqual(["prebuild", "build", "build", "postbuild"]);
  });

  it("runs bun fixture build", async () => {
    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runBuild({
        cwd: path.join(fixtures, "bun-app"),
        silent: true,
        json: true,
      });
      expect(result.exitCode).toBe(0);
      expect(result.command).toMatch(/bun run build/);
      expect(result.steps.length).toBeGreaterThan(0);
    } finally {
      console.log = original;
    }
  }, 30_000);

  it("runs pnpm monorepo build", async () => {
    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runBuild({
        cwd: path.join(fixtures, "pnpm-monorepo"),
        silent: true,
        json: true,
      });
      expect(result.exitCode).toBe(0);
      expect(result.command).toMatch(/pnpm run build/);
    } finally {
      console.log = original;
    }
  }, 30_000);

  it("runs yarn when yarn.lock is present", async () => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), "whyslow-yarn-"));
    dirs.push(cwd);
    await writeFile(
      path.join(cwd, "package.json"),
      JSON.stringify({
        name: "yarn-app",
        scripts: { build: "node -e \"console.log('yarn-build')\"" },
      }),
    );
    await writeFile(path.join(cwd, "yarn.lock"), "# yarn lockfile v1\n");
    expect(await detectPackageManager(cwd)).toBe("yarn");
    const { displayCommand } = await resolveBuildSegments(cwd);
    expect(displayCommand).toBe("yarn run build");

    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runBuild({ cwd, silent: true, json: true });
      expect(result.exitCode).toBe(0);
      expect(result.command).toMatch(/yarn run build/);
    } finally {
      console.log = original;
    }
  }, 30_000);

  it("runs chained build and reports multiple steps", async () => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), "whyslow-chain-run-"));
    dirs.push(cwd);
    await writeFile(
      path.join(cwd, "package.json"),
      JSON.stringify({
        scripts: {
          build: "node -e \"console.log('one')\" && node -e \"console.log('two')\"",
        },
      }),
    );
    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runBuild({ cwd, silent: true, json: true });
      expect(result.exitCode).toBe(0);
      expect(result.steps.length).toBeGreaterThanOrEqual(2);
    } finally {
      console.log = original;
    }
  }, 30_000);

  it("supports --only without crashing on a source folder", async () => {
    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runBuild({
        cwd: path.join(fixtures, "mini-vite-app"),
        only: "src",
        silent: true,
        json: true,
      });
      expect(result.exitCode).toBe(0);
      expect(result.only === undefined || Array.isArray(result.only)).toBe(true);
    } finally {
      console.log = original;
    }
  }, 60_000);
});
