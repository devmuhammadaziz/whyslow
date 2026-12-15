import path from "node:path";

import * as esbuild from "esbuild";
import { z } from "zod";

import { WhySlowError } from "../core/errors.js";
import { createFinding, type Finding } from "../core/finding.js";
import { formatDuration, formatSize } from "../ui/format.js";

const metafileSchema = z.object({
  inputs: z.record(
    z.object({
      bytes: z.number(),
      imports: z.array(z.object({ path: z.string() }).passthrough()).optional(),
    }),
  ),
  outputs: z.record(z.unknown()).optional(),
});

export interface FileGraphResult {
  findings: Finding[];
  entry: string;
  totalBytes: number;
  bundleMs: number;
  heaviest: Array<{ path: string; bytes: number }>;
}

export async function scanFileImportGraph(
  cwd: string,
  entryPath: string,
): Promise<FileGraphResult> {
  const absolute = path.resolve(cwd, entryPath);
  const start = performance.now();

  let result: esbuild.BuildResult;
  try {
    result = await esbuild.build({
      absWorkingDir: cwd,
      entryPoints: [absolute],
      bundle: true,
      write: false,
      metafile: true,
      format: "esm",
      platform: "browser",
      jsx: "automatic",
      logLevel: "silent",
      loader: {
        ".png": "dataurl",
        ".jpg": "dataurl",
        ".jpeg": "dataurl",
        ".svg": "dataurl",
        ".css": "css",
        ".json": "json",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new WhySlowError(
      `Failed to bundle ${entryPath} with esbuild: ${message}`,
      "FILE_GRAPH_FAILED",
    );
  }

  const bundleMs = performance.now() - start;
  const parsed = metafileSchema.safeParse(result.metafile);
  if (!parsed.success) {
    throw new WhySlowError("esbuild metafile was unreadable", "FILE_GRAPH_METAFILE");
  }

  const inputs = Object.entries(parsed.data.inputs).map(([inputPath, info]) => ({
    path: inputPath,
    bytes: info.bytes,
  }));
  const totalBytes = inputs.reduce((sum, row) => sum + row.bytes, 0);
  const heaviest = [...inputs].sort((a, b) => b.bytes - a.bytes).slice(0, 10);

  const findings: Finding[] = [
    createFinding({
      id: "file-graph-weight",
      severity: totalBytes > 500_000 ? "warn" : "info",
      title: `Import graph weight for ${entryPath}`,
      evidence: `esbuild traced ${String(inputs.length)} modules, ${formatSize(totalBytes)} total input; analysis took ${formatDuration(bundleMs)}`,
      why: "A heavy import graph means more modules to parse, transform, and ship for this entry.",
      fix: "Split heavy imports and lazy-load rare routes.",
      fixSnippet: "const Heavy = lazy(() => import('./Heavy'))",
      effort: "1 hour",
      impact: totalBytes > 500_000 ? "high" : "medium",
      confidence: "measured",
      savingsMs: Math.min(25_000, Math.round(totalBytes / 50)),
    }),
  ];

  if (heaviest[0] && heaviest[0].bytes > 100_000) {
    findings.push(
      createFinding({
        id: "file-graph-heaviest",
        severity: "warn",
        title: "Heaviest module in import graph",
        evidence: heaviest
          .slice(0, 5)
          .map((h) => `${h.path} (${formatSize(h.bytes)})`)
          .join(", "),
        why: "One oversized module dominates this entry's parse and transform cost.",
        fix: `Start with ${heaviest[0].path}: replace or lazy-load that dependency.`,
        fixSnippet: `const mod = await import('${heaviest[0].path}')`,
        effort: "10 minutes",
        impact: "medium",
        confidence: "measured",
        savingsMs: Math.min(15_000, Math.round(heaviest[0].bytes / 40)),
      }),
    );
  }

  return {
    findings,
    entry: entryPath,
    totalBytes,
    bundleMs,
    heaviest,
  };
}
