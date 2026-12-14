import { stat } from "node:fs/promises";
import path from "node:path";

import { WhySlowError } from "../core/errors.js";
import type { Finding } from "../core/finding.js";
import { pathExists } from "../core/fs-walk.js";

import { scanLargeAssets } from "./assets.js";
import { scanBarrelFiles } from "./barrels.js";
import { scanCacheAndDocker } from "./cache-docker.js";
import { scanFileImportGraph, type FileGraphResult } from "./file-graph.js";
import { scanHeavyDeps } from "./heavy-deps.js";
import { scanLockfiles } from "./lockfiles.js";
import { scanNodeModules } from "./node-modules.js";
import { scanSourceMaps } from "./sourcemaps.js";
import { scanTsconfig } from "./tsconfig-scan.js";

export interface StaticScanResult {
  findings: Finding[];
  mode: "project" | "folder" | "file";
  target: string;
  projectRoot: string;
  fileGraph?: FileGraphResult;
}

async function runProjectChecks(projectRoot: string, scope?: string): Promise<Finding[]> {
  return (
    await Promise.all([
      scanNodeModules(projectRoot),
      scanHeavyDeps(projectRoot),
      scanTsconfig(projectRoot),
      scanSourceMaps(projectRoot),
      scanCacheAndDocker(projectRoot),
      scanLargeAssets(projectRoot, scope),
      scanBarrelFiles(projectRoot, scope),
      scanLockfiles(projectRoot),
    ])
  ).flat();
}

export async function runStaticScan(cwd: string, targetPath?: string): Promise<StaticScanResult> {
  if (!targetPath) {
    const findings = await runProjectChecks(cwd);
    return { findings, mode: "project", target: cwd, projectRoot: cwd };
  }

  const absolute = path.resolve(cwd, targetPath);
  let st;
  try {
    st = await stat(absolute);
  } catch {
    throw new WhySlowError(
      `Scan path not found: ${targetPath}. Pass an existing file or folder.`,
      "SCAN_PATH_MISSING",
    );
  }

  if (st.isFile()) {
    const fileGraph = await scanFileImportGraph(cwd, targetPath);
    const projectFindings = (
      await Promise.all([scanHeavyDeps(cwd), scanLockfiles(cwd), scanTsconfig(cwd)])
    ).flat();
    return {
      findings: [...fileGraph.findings, ...projectFindings],
      mode: "file",
      target: targetPath,
      projectRoot: cwd,
      fileGraph,
    };
  }

  if (st.isDirectory()) {
    // Nested project root (has package.json) vs folder scope inside current project.
    const nestedPkg = path.join(absolute, "package.json");
    if (await pathExists(nestedPkg)) {
      const findings = await runProjectChecks(absolute);
      return {
        findings,
        mode: "folder",
        target: targetPath,
        projectRoot: absolute,
      };
    }

    const findings = await runProjectChecks(cwd, targetPath);
    return {
      findings,
      mode: "folder",
      target: targetPath,
      projectRoot: cwd,
    };
  }

  throw new WhySlowError(`Scan path is not a file or folder: ${targetPath}`, "SCAN_PATH_INVALID");
}
