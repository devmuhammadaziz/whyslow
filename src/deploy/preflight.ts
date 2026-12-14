import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import type { DeployPlatform } from "../analyzers/deploy/types.js";
import { ignoreFilesForPlatform } from "../analyzers/deploy/detect.js";
import { pathExists } from "../core/fs-walk.js";
import { formatSize } from "../ui/format.js";

import { isIgnored, loadIgnoreRules } from "./ignore.js";

export interface PreflightWarning {
  id: string;
  message: string;
}

export interface PreflightResult {
  platform: DeployPlatform;
  estimatedUploadBytes: number;
  fileCount: number;
  warnings: PreflightWarning[];
  bigFiles: Array<{ file: string; bytes: number }>;
}

const BIG_FILE_BYTES = 5 * 1024 * 1024;

async function walkUploadCandidates(
  cwd: string,
  rules: Array<{ negate: boolean; regex: RegExp }>,
): Promise<Array<{ file: string; bytes: number }>> {
  const files: Array<{ file: string; bytes: number }> = [];
  let visited = 0;

  async function walk(dir: string): Promise<void> {
    if (visited > 40_000) {
      return;
    }
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(cwd, full).replace(/\\/g, "/");
      if (isIgnored(rel, rules) || isIgnored(`${rel}/`, rules)) {
        continue;
      }
      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      visited += 1;
      try {
        const s = await stat(full);
        files.push({ file: rel, bytes: s.size });
      } catch {
        // skip
      }
    }
  }

  await walk(cwd);
  return files;
}

export async function runDeployPreflight(
  cwd: string,
  platform: DeployPlatform,
): Promise<PreflightResult> {
  const ignoreFiles = ignoreFilesForPlatform(platform);
  const rules = await loadIgnoreRules(cwd, ignoreFiles);
  const files = await walkUploadCandidates(cwd, rules);
  const estimatedUploadBytes = files.reduce((sum, f) => sum + f.bytes, 0);
  const bigFiles = files.filter((f) => f.bytes >= BIG_FILE_BYTES).sort((a, b) => b.bytes - a.bytes);

  const warnings: PreflightWarning[] = [];

  const nodeModulesWouldUpload = files.some(
    (f) => f.file === "node_modules" || f.file.startsWith("node_modules/"),
  );
  if (nodeModulesWouldUpload) {
    warnings.push({
      id: "upload-node-modules",
      message: `node_modules appears uploadable (${formatSize(
        files.filter((f) => f.file.startsWith("node_modules/")).reduce((s, f) => s + f.bytes, 0),
      )}). Add it to ${ignoreFiles.join(" / ")}.`,
    });
  }

  if (bigFiles.length > 0) {
    const top = bigFiles
      .slice(0, 5)
      .map((f) => `${f.file} (${formatSize(f.bytes)})`)
      .join(", ");
    warnings.push({
      id: "big-files",
      message: `Large files may slow upload: ${top}. Consider ignoring or compressing them.`,
    });
  }

  const hasCache =
    (await pathExists(path.join(cwd, "turbo.json"))) ||
    (await pathExists(path.join(cwd, "nx.json"))) ||
    (await pathExists(path.join(cwd, ".turbo")));
  if (!hasCache && (platform === "vercel" || platform === "netlify" || platform === "railway")) {
    warnings.push({
      id: "missing-cache",
      message:
        "No remote build cache config detected (turbo/nx). Enable caching to speed install/build phases.",
    });
  }

  if (estimatedUploadBytes > 200 * 1024 * 1024) {
    warnings.push({
      id: "huge-upload",
      message: `Estimated upload size is ${formatSize(estimatedUploadBytes)} — tighten ignore rules before deploying.`,
    });
  }

  return {
    platform,
    estimatedUploadBytes,
    fileCount: files.length,
    warnings,
    bigFiles: bigFiles.slice(0, 10),
  };
}
