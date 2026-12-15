import { stat } from "node:fs/promises";
import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { pathExists, walkFiles } from "../core/fs-walk.js";
import type { ProjectContext } from "../core/project-context.js";
import { shouldIgnoreRelative } from "../core/scan-ignore.js";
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

const LIMIT = 200 * 1024;

export async function scanLargeAssets(
  cwd: string,
  scope?: string,
  ctx?: ProjectContext,
): Promise<Finding[]> {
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

  const large: Array<{ file: string; size: number; ext: string }> = [];
  for (const root of roots) {
    const files = await walkFiles(root, {
      extensions: ASSET_EXT,
      maxDepth: 10,
      projectRoot: cwd,
      ...(ctx?.ignore ? { ignore: ctx.ignore } : {}),
    });
    for (const file of files) {
      const rel = path.relative(cwd, file);
      if (shouldIgnoreRelative(rel, ctx?.ignore ?? {})) {
        continue;
      }
      try {
        const s = await stat(file);
        if (s.size > LIMIT) {
          large.push({ file: rel || file, size: s.size, ext: path.extname(file).toLowerCase() });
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
  const notModern = large.filter((f) => ![".webp", ".avif"].includes(f.ext));
  const findings: Finding[] = [
    createFinding({
      id: "large-assets",
      severity: large.some((f) => f.size > 2 * 1024 * 1024) ? "warn" : "info",
      title: "Large images/assets in the repo",
      evidence: `${String(large.length)} asset(s) over 200 KB: ${top.map((f) => `${f.file} (${formatSize(f.size)})`).join(", ")}`,
      why: "Large binary assets inflate installs, Docker contexts, and first-contentful paint when shipped.",
      fix: "Compress images and prefer webp/avif for photos.",
      fixSnippet: "npx @squoosh/cli --webp auto ./public/hero.png",
      effort: "10 minutes",
      impact: ctx?.kind === "web-app" || ctx?.kind === "small-site" ? "medium" : "low",
      confidence: "verified",
    }),
  ];

  if (notModern.length > 0 && (ctx?.kind === "web-app" || ctx?.kind === "small-site")) {
    findings.push(
      createFinding({
        id: "images-not-modern-format",
        severity: "info",
        title: "Large images not using webp/avif",
        evidence: notModern
          .slice(0, 5)
          .map((f) => `${f.file} (${f.ext}, ${formatSize(f.size)})`)
          .join(", "),
        why: "Legacy formats are larger on the wire than webp/avif at similar quality.",
        fix: "Convert oversized PNG/JPEG assets to webp or avif.",
        fixSnippet: "npx @squoosh/cli --webp auto ./public/*.png",
        effort: "10 minutes",
        impact: "low",
        confidence: "heuristic",
      }),
    );
  }

  return findings;
}
