import path from "node:path";

import { pathExists, walkFiles } from "../core/fs-walk.js";

const CANDIDATE_DIRS = ["dist", ".next", "build", "out", ".output"];

const BUNDLE_EXT = new Set([".js", ".mjs", ".cjs", ".css", ".wasm"]);

export async function discoverOutputDir(cwd: string, only?: string): Promise<string | null> {
  if (only) {
    const absolute = path.resolve(cwd, only);
    if (await pathExists(absolute)) {
      return absolute;
    }
  }

  for (const name of CANDIDATE_DIRS) {
    const full = path.join(cwd, name);
    if (await pathExists(full)) {
      return full;
    }
  }
  return null;
}

export async function listBundleFiles(outputDir: string): Promise<string[]> {
  const files = await walkFiles(outputDir, {
    maxDepth: 14,
    extensions: BUNDLE_EXT,
    includeOutputDirs: true,
  });
  return files.sort((a, b) => a.localeCompare(b));
}

export async function findMetafile(outputDir: string, cwd: string): Promise<string | null> {
  const candidates = [
    path.join(outputDir, "metafile.json"),
    path.join(outputDir, "esbuild-meta.json"),
    path.join(cwd, "metafile.json"),
    path.join(cwd, "stats.json"),
  ];
  for (const file of candidates) {
    if (await pathExists(file)) {
      return file;
    }
  }
  return null;
}
