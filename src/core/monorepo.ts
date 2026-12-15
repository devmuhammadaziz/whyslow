import { readdir } from "node:fs/promises";
import path from "node:path";

import { pathExists, readTextIfExists } from "./fs-walk.js";
import { readPackageJson } from "./package-json.js";

export interface MonorepoInfo {
  isMonorepo: boolean;
  apps: string[];
  tools: string[];
}

async function packagesInGlob(cwd: string, glob: string): Promise<string[]> {
  // Support simple patterns like "apps/*" or "packages/*".
  const star = glob.indexOf("*");
  if (star === -1) {
    const full = path.join(cwd, glob);
    return (await pathExists(path.join(full, "package.json"))) ? [glob] : [];
  }
  const base = glob.slice(0, star).replace(/\/$/, "") || ".";
  const dir = path.join(cwd, base);
  if (!(await pathExists(dir))) {
    return [];
  }
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) {
      continue;
    }
    const rel = path.join(base, entry.name);
    if (await pathExists(path.join(cwd, rel, "package.json"))) {
      found.push(rel.replaceAll("\\", "/"));
    }
  }
  return found;
}

export async function detectMonorepo(cwd: string): Promise<MonorepoInfo> {
  const tools: string[] = [];
  const workspaceGlobs: string[] = [];

  if (await pathExists(path.join(cwd, "turbo.json"))) {
    tools.push("turbo");
  }
  if (await pathExists(path.join(cwd, "nx.json"))) {
    tools.push("nx");
  }

  const pnpmWs = await readTextIfExists(path.join(cwd, "pnpm-workspace.yaml"));
  if (pnpmWs) {
    tools.push("pnpm-workspace");
    for (const line of pnpmWs.split(/\r?\n/)) {
      const m = /^\s*-\s*['"]?([^'"\s]+)['"]?\s*$/.exec(line);
      if (m?.[1] && !m[1].startsWith("packages:")) {
        workspaceGlobs.push(m[1]);
      }
    }
  }

  const pkg = await readPackageJson(cwd);
  const workspaces = pkg?.["workspaces"];
  if (Array.isArray(workspaces)) {
    tools.push("npm-workspaces");
    for (const w of workspaces) {
      if (typeof w === "string") {
        workspaceGlobs.push(w);
      }
    }
  } else if (workspaces && typeof workspaces === "object" && "packages" in workspaces) {
    const packagesUnknown: unknown = Reflect.get(workspaces, "packages");
    if (Array.isArray(packagesUnknown)) {
      tools.push("npm-workspaces");
      for (const w of packagesUnknown) {
        if (typeof w === "string") {
          workspaceGlobs.push(w);
        }
      }
    }
  }

  const appsSet = new Set<string>();
  for (const glob of workspaceGlobs.slice(0, 20)) {
    for (const app of await packagesInGlob(cwd, glob)) {
      appsSet.add(app);
      if (appsSet.size >= 30) {
        break;
      }
    }
  }

  const apps = [...appsSet].sort();
  const isMonorepo = tools.length > 0 || apps.length > 1;
  return { isMonorepo, apps, tools };
}
