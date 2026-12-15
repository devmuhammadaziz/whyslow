import path from "node:path";

import { pathExists, walkFiles } from "../core/fs-walk.js";

import { isNextExcludedPath } from "./classify.js";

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

/**
 * List shippable bundle files. For Next, prefers .next/static + .next/server
 * and excludes .next/dev, cache, trace, diagnostics.
 */
export async function listBundleFiles(outputDir: string): Promise<string[]> {
  const base = path.basename(outputDir);
  let roots: string[] = [outputDir];

  if (base === ".next" || (await pathExists(path.join(outputDir, "static")))) {
    const staticDir = path.join(outputDir, "static");
    const serverDir = path.join(outputDir, "server");
    const nextRoots: string[] = [];
    if (await pathExists(staticDir)) {
      nextRoots.push(staticDir);
    }
    if (await pathExists(serverDir)) {
      nextRoots.push(serverDir);
    }
    if (nextRoots.length > 0) {
      roots = nextRoots;
    } else if (await pathExists(path.join(outputDir, "dev"))) {
      // Production folders missing — walk nothing shippable; caller detects dev-only.
      roots = [];
    }
  }

  const all: string[] = [];
  for (const root of roots) {
    const files = await walkFiles(root, {
      maxDepth: 16,
      extensions: BUNDLE_EXT,
      includeOutputDirs: true,
    });
    all.push(...files);
  }

  const filtered = all.filter((absolute) => {
    const rel = absolute.replaceAll("\\", "/");
    if (isNextExcludedPath(rel)) {
      return false;
    }
    if (rel.includes("/.next/dev/") || rel.includes("/.next/cache/")) {
      return false;
    }
    if (rel.includes("/.next/trace") || rel.includes("/.next/diagnostics/")) {
      return false;
    }
    return true;
  });

  return [...new Set(filtered)].sort((a, b) => a.localeCompare(b));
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
