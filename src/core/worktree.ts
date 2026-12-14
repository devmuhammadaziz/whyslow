import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { execa } from "execa";

import { WhySlowError } from "./errors.js";
import { pathExists } from "./fs-walk.js";
import { detectPackageManager } from "./detect.js";

export interface WorktreeSession {
  dir: string;
  ref: string;
  cleanup: () => Promise<void>;
}

/**
 * Create a detached git worktree for `ref` under a temp directory.
 */
export async function createWorktree(cwd: string, ref: string): Promise<WorktreeSession> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "whyslow-wt-"));

  const add = await execa("git", ["worktree", "add", "--detach", dir, ref], {
    cwd,
    reject: false,
  });
  if (add.exitCode !== 0) {
    await rm(dir, { recursive: true, force: true });
    throw new WhySlowError(
      `Failed to create git worktree for "${ref}": ${add.stderr || add.stdout}`,
      "WORKTREE_FAILED",
    );
  }

  const cleanup = async (): Promise<void> => {
    await execa("git", ["worktree", "remove", "--force", dir], {
      cwd,
      reject: false,
    });
    await rm(dir, { recursive: true, force: true });
  };

  return { dir, ref, cleanup };
}

/**
 * Install dependencies in a worktree using the detected package manager.
 */
export async function installWorktreeDeps(worktreeDir: string): Promise<void> {
  const pm = await detectPackageManager(worktreeDir);
  const hasLock =
    (await pathExists(path.join(worktreeDir, "package-lock.json"))) ||
    (await pathExists(path.join(worktreeDir, "pnpm-lock.yaml"))) ||
    (await pathExists(path.join(worktreeDir, "yarn.lock"))) ||
    (await pathExists(path.join(worktreeDir, "bun.lockb")));

  let file = "npm";
  let args = hasLock ? ["ci"] : ["install"];
  if (pm === "pnpm") {
    file = "pnpm";
    args = ["install", "--frozen-lockfile"];
  } else if (pm === "yarn") {
    file = "yarn";
    args = ["install", "--frozen-lockfile"];
  } else if (pm === "bun") {
    file = "bun";
    args = ["install"];
  }

  const result = await execa(file, args, {
    cwd: worktreeDir,
    reject: false,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode !== 0) {
    // Fallback to a plain install if frozen/ci fails.
    const fallback = await execa(file, ["install"], {
      cwd: worktreeDir,
      reject: false,
    });
    if (fallback.exitCode !== 0) {
      throw new WhySlowError(
        `Failed to install dependencies in worktree: ${fallback.stderr || result.stderr}`,
        "WORKTREE_INSTALL_FAILED",
      );
    }
  }
}
