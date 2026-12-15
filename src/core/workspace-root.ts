import path from "node:path";

import { pathExists } from "./fs-walk.js";
import { readPackageJson } from "./package-json.js";

const WORKSPACE_MARKERS = ["pnpm-workspace.yaml", "turbo.json", "nx.json", "lerna.json"] as const;

export interface WorkspaceRootInfo {
  /** Absolute path of the workspace root (may equal cwd). */
  root: string;
  /** cwd relative to root, posix; "." when cwd is root. */
  appRel: string;
  isMonorepo: boolean;
  /** True when cwd is a nested package under the workspace root. */
  isNestedApp: boolean;
}

async function hasNpmWorkspaces(dir: string): Promise<boolean> {
  const pkg = await readPackageJson(dir);
  const workspaces = pkg?.["workspaces"];
  if (Array.isArray(workspaces) && workspaces.length > 0) {
    return true;
  }
  if (workspaces && typeof workspaces === "object" && "packages" in workspaces) {
    return true;
  }
  return false;
}

async function isWorkspaceRoot(dir: string): Promise<boolean> {
  for (const marker of WORKSPACE_MARKERS) {
    if (await pathExists(path.join(dir, marker))) {
      return true;
    }
  }
  return hasNpmWorkspaces(dir);
}

/**
 * Walk UP from startDir to find the nearest workspace root.
 * Stops at filesystem root. Falls back to startDir when no markers found.
 */
export async function findWorkspaceRoot(startDir: string): Promise<WorkspaceRootInfo> {
  const absolute = path.resolve(startDir);
  let current = absolute;
  let found: string | null = null;

  for (let i = 0; i < 32; i += 1) {
    if (await isWorkspaceRoot(current)) {
      found = current;
      break;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }

  const root = found ?? absolute;
  const appRel =
    root === absolute ? "." : path.relative(root, absolute).replaceAll("\\", "/") || ".";
  const isNestedApp = root !== absolute;
  const isMonorepo = found !== null;

  return {
    root,
    appRel,
    isMonorepo,
    isNestedApp,
  };
}

export function formatMonorepoBanner(info: WorkspaceRootInfo): string | null {
  if (!info.isNestedApp || !info.isMonorepo) {
    return null;
  }
  const fromApp = path.relative(path.join(info.root, info.appRel), info.root).replaceAll("\\", "/");
  const rootDisplay = fromApp || ".";
  return `Monorepo app: ${info.appRel} (workspace root: ${rootDisplay})`;
}

const LOCKFILE_NAMES = [
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lockb",
  "bun.lock",
] as const;

export async function findLockfilesUp(startDir: string, stopAt: string): Promise<string[]> {
  const found: string[] = [];
  let current = path.resolve(startDir);
  const stop = path.resolve(stopAt);
  for (let i = 0; i < 32; i += 1) {
    for (const name of LOCKFILE_NAMES) {
      if (await pathExists(path.join(current, name))) {
        found.push(path.resolve(path.join(current, name)));
      }
    }
    if (current === stop) {
      break;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return [...new Set(found)];
}
