import { stat } from "node:fs/promises";
import path from "node:path";

import { WhySlowError } from "../core/errors.js";
import type { Finding } from "../core/finding.js";
import { pathExists } from "../core/fs-walk.js";
import { detectProjectContext, type ProjectContext } from "../core/project-context.js";
import { safeCall, withTimeout } from "../core/safe.js";

import { scanLargeAssets } from "./assets.js";
import { scanBarrelFiles } from "./barrels.js";
import { scanBuildTooling } from "./build-tooling.js";
import { scanCacheAndDocker } from "./cache-docker.js";
import { scanCodePatterns } from "./code-patterns.js";
import { scanDepsDuplicates } from "./deps-duplicates.js";
import { scanExtraChecks } from "./extra-checks.js";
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
  context: ProjectContext;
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
  ctx: ProjectContext,
  warnings: string[],
  measuredTypecheckMs?: number,
): Promise<Finding[]> {
  const tasks = [
    runOne("node_modules", () => scanNodeModules(projectRoot, ctx), warnings),
    runOne("heavy-deps", () => scanHeavyDeps(projectRoot, ctx), warnings),
    runOne("tsconfig", () => scanTsconfig(projectRoot, ctx, measuredTypecheckMs), warnings),
    runOne("sourcemaps", () => scanSourceMaps(projectRoot), warnings),
    runOne("cache-docker", () => scanCacheAndDocker(projectRoot, ctx), warnings),
    runOne("assets", () => scanLargeAssets(projectRoot, scope, ctx), warnings),
    runOne("barrels", () => scanBarrelFiles(projectRoot, scope, ctx), warnings),
    runOne("lockfiles", () => scanLockfiles(projectRoot), warnings),
    runOne("extra", () => scanExtraChecks(projectRoot, ctx), warnings),
    runOne("build-tooling", () => scanBuildTooling(projectRoot, ctx), warnings),
    runOne("deps-duplicates", () => scanDepsDuplicates(projectRoot, ctx), warnings),
    runOne("code-patterns", () => scanCodePatterns(projectRoot, ctx), warnings),
  ];
  return (await Promise.all(tasks)).flat();
}

export async function runStaticScan(
  cwd: string,
  targetPath?: string,
  options: { includeTests?: boolean; measuredTypecheckMs?: number } = {},
): Promise<StaticScanResult> {
  const warnings: string[] = [];
  const ctx = await detectProjectContext(cwd, {
    includeTests: options.includeTests === true,
  });

  if (!targetPath) {
    const findings = await runProjectChecks(
      cwd,
      undefined,
      ctx,
      warnings,
      options.measuredTypecheckMs,
    );
    return { findings, mode: "project", target: cwd, projectRoot: cwd, warnings, context: ctx };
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
      ...(await runOne("heavy-deps", () => scanHeavyDeps(cwd, ctx), warnings)),
      ...(await runOne("lockfiles", () => scanLockfiles(cwd), warnings)),
      ...(await runOne(
        "tsconfig",
        () => scanTsconfig(cwd, ctx, options.measuredTypecheckMs),
        warnings,
      )),
    );
    return {
      findings,
      mode: "file",
      target: targetPath,
      projectRoot: cwd,
      ...(fileGraph ? { fileGraph } : {}),
      warnings,
      context: ctx,
    };
  }

  if (st.isDirectory()) {
    const nestedPkg = path.join(absolute, "package.json");
    if (await pathExists(nestedPkg)) {
      const nestedCtx = await detectProjectContext(absolute, {
        includeTests: options.includeTests === true,
      });
      const findings = await runProjectChecks(
        absolute,
        undefined,
        nestedCtx,
        warnings,
        options.measuredTypecheckMs,
      );
      return {
        findings,
        mode: "folder",
        target: targetPath,
        projectRoot: absolute,
        warnings,
        context: nestedCtx,
      };
    }

    const findings = await runProjectChecks(
      cwd,
      targetPath,
      ctx,
      warnings,
      options.measuredTypecheckMs,
    );
    return {
      findings,
      mode: "folder",
      target: targetPath,
      projectRoot: cwd,
      warnings,
      context: ctx,
    };
  }

  throw new WhySlowError(`Scan path is not a file or folder: ${targetPath}`, "SCAN_PATH_INVALID");
}
