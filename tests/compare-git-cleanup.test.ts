import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { execa } from "execa";
import { afterEach, describe, expect, it } from "vitest";

import { createWorktree } from "../src/core/worktree.js";

describe("git worktree cleanup", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    for (const dir of dirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("removes the worktree even when the caller aborts after create", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "whyslow-wt-"));
    dirs.push(root);
    await execa("git", ["init"], { cwd: root });
    await execa("git", ["config", "user.email", "t@example.com"], { cwd: root });
    await execa("git", ["config", "user.name", "t"], { cwd: root });
    await writeFile(path.join(root, "package.json"), '{"name":"t","scripts":{"build":"exit 1"}}');
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(path.join(root, "src", "index.js"), "export {}", { encoding: "utf8" });
    await execa("git", ["add", "."], { cwd: root });
    await execa("git", ["commit", "-m", "init"], { cwd: root });

    const session = await createWorktree(root, "HEAD");
    expect(session.dir.length).toBeGreaterThan(0);
    await session.cleanup();

    const listed = await execa("git", ["worktree", "list", "--porcelain"], { cwd: root });
    expect(listed.stdout).not.toContain(session.dir);
  });
});
