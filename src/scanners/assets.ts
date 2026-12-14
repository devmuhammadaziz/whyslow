import { stat } from "node:fs/promises";
import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { pathExists, walkFiles } from "../core/fs-walk.js";
import { formatSize } from "../ui/format.js";

const ASSET_EXT = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".avif",
  ".svg",
  ".mp4",
  ".webm",
  ".mov",
  ".mp3",
  ".wav",
  ".pdf",
  ".ico",
]);

const LIMIT = 500 * 1024;

export async function scanLargeAssets(cwd: string, scope?: string): Promise<Finding[]> {
  const roots: string[] = [];
  if (scope) {
    roots.push(path.resolve(cwd, scope));
  } else {
    for (const dir of ["public", "src", "assets", "static"]) {
      const full = path.join(cwd, dir);
      if (await pathExists(full)) {
        roots.push(full);
      }
    }
  }

  const large: Array<{ file: string; size: number }> = [];
  for (const root of roots) {
    const files = await walkFiles(root, { extensions: ASSET_EXT, maxDepth: 10 });
    for (const file of files) {
      try {
        const s = await stat(file);
        if (s.size > LIMIT) {
          large.push({ file: path.relative(cwd, file) || file, size: s.size });
        }
      } catch {
        // skip
      }
    }
  }

  large.sort((a, b) => b.size - a.size);
  if (large.length === 0) {
    return [];
  }

  const top = large.slice(0, 6);
  const evidence = top.map((f) => `${f.file} (${formatSize(f.size)})`).join(", ");

  return [
    createFinding({
      id: "large-assets",
      severity: large.some((f) => f.size > 2 * 1024 * 1024) ? "warn" : "info",
      title: "Large images/assets in the repo",
      evidence: `${String(large.length)} asset(s) over 500 KB: ${evidence}`,
      fix: "Compress images, use modern formats (webp/avif), and move huge media out of the hot build path.",
      savingsMs: Math.min(20_000, large.length * 2_000),
    }),
  ];
}
