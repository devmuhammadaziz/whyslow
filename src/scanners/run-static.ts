import { stat } from "node:fs/promises";
import path from "node:path";

import { WhySlowError } from "../core/errors.js";
import type { Finding } from "../core/finding.js";
import { pathExists } from "../core/fs-walk.js";
import { safeCall, withTimeout } from "../core/safe.js";

import { scanLargeAssets } from "./assets.js";
import { scanBarrelFiles } from "./barrels.js";
import { scanCacheAndDocker } from "./cache-docker.js";
import { scanFileImportGraph, type FileGraphResult } from "./file-graph.js";
import { scanHeavyDeps } from "./heavy-deps.js";
import { scanLockfiles } from "./lockfiles.js";
import { scanNodeModules } from "./node-modules.js";
import { scanSourceMaps } from "./sourcemaps.js";
import { scanTsconfig } from "./tsconfig-scan.js";

const ANALYZER_TIMEOUT_MS = 1500;

export interface StaticScanResult {
  findings: Finding[];
  mode: "project" | "folder" | "file";
  target: string;
  projectRoot: string;
  fileGraph?: FileGraphResult;
  warnings: string[];
}

async function runOne(
  label: string,
  fn: () => Promise<Finding[]>,
  warnings: string[],
): Promise<Finding[]> {
  const timed = await withTimeout(safeCall(fn, label), ANALYZER_TIMEOUT_MS, label);
  if (!timed.ok) {
    warnings.push(timed.warning);
    return [];
  }
  if (!timed.value.ok) {
    warnings.push(timed.value.warning);
    return [];
  }
  return timed.value.value;
}

async function runProjectChecks(
  projectRoot: string,
  scope: string | undefined,
  warnings: string[],
): Promise<Finding[]> {
  const tasks = [
    runOne("node_modules", () => scanNodeModules(projectRoot), warnings),
    runOne("heavy-deps", () => scanHeavyDeps(projectRoot), warnings),
    runOne("tsconfig", () => scanTsconfig(projectRoot), warnings),
    runOne("sourcemaps", () => scanSourceMaps(projectRoot), warnings),
    runOne("cache-docker", () => scanCacheAndDocker(projectRoot), warnings),
    runOne("assets", () => scanLargeAssets(projectRoot, scope), warnings),
    runOne("barrels", () => scanBarrelFiles(projectRoot, scope), warnings),
    runOne("lockfiles", () => scanLockfiles(projectRoot), warnings),
  ];
  return (await Promise.all(tasks)).flat();
}

export async function runStaticScan(cwd: string, targetPath?: string): Promise<StaticScanResult> {
  const warnings: string[] = [];
  if (!targetPath) {
    const findings = await runProjectChecks(cwd, undefined, warnings);
    return { findings, mode: "project", target: cwd, projectRoot: cwd, warnings };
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
    const graphResult = await withTimeout(
      safeCall(() => scanFileImportGraph(cwd, targetPath), "file-graph"),
      ANALYZER_TIMEOUT_MS,
      "file-graph",
    );
    let fileGraph: FileGraphResult | undefined;
    const findings: Finding[] = [];
    if (!graphResult.ok) {
      warnings.push(graphResult.warning);
    } else if (!graphResult.value.ok) {
      warnings.push(graphResult.value.warning);
    } else {
      fileGraph = graphResult.value.value;
      findings.push(...fileGraph.findings);
    }
    findings.push(
      ...(await runOne("heavy-deps", () => scanHeavyDeps(cwd), warnings)),
      ...(await runOne("lockfiles", () => scanLockfiles(cwd), warnings)),
      ...(await runOne("tsconfig", () => scanTsconfig(cwd), warnings)),
    );
    return {
      findings,
      mode: "file",
      target: targetPath,
      projectRoot: cwd,
      ...(fileGraph ? { fileGraph } : {}),
      warnings,
    };
  }

  if (st.isDirectory()) {
    const nestedPkg = path.join(absolute, "package.json");
    if (await pathExists(nestedPkg)) {
      const findings = await runProjectChecks(absolute, undefined, warnings);
      return {
        findings,
        mode: "folder",
        target: targetPath,
        projectRoot: absolute,
        warnings,
      };
    }

    const findings = await runProjectChecks(cwd, targetPath, warnings);
    return {
      findings,
      mode: "folder",
      target: targetPath,
      projectRoot: cwd,
      warnings,
    };
  }

  throw new WhySlowError(`Scan path is not a file or folder: ${targetPath}`, "SCAN_PATH_INVALID");
}
