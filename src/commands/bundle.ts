import path from "node:path";

import pc from "picocolors";
import { z } from "zod";

import { analyzePackages, suggestBundleFixes } from "../bundle/analyze.js";
import { discoverOutputDir, findMetafile, listBundleFiles } from "../bundle/discover.js";
import { collectModuleWeights } from "../bundle/modules.js";
import { measureFiles } from "../bundle/sizes.js";
import { WhySlowError } from "../core/errors.js";
import { listRunsByCommand, saveRun } from "../core/history.js";
import { formatSize } from "../ui/format.js";

import type { CommandOptions } from "./options.js";

export interface BundleCommandOptions extends CommandOptions {
  cwd?: string;
}

const bundleMetaSchema = z.object({
  totalBytes: z.number(),
  gzipBytes: z.number(),
  outputDir: z.string(),
});

export interface BundleResultJson {
  outputDir: string;
  totalBytes: number;
  gzipBytes: number;
  files: Array<{ file: string; bytes: number; gzipBytes: number }>;
  modules: Array<{ module: string; packageName: string | null; bytes: number; chunk: string }>;
  duplicated: Array<{ name: string; bytes: number; chunks: string[] }>;
  oversized: Array<{ name: string; bytes: number }>;
  suggestions: string[];
  deltaBytes: number | null;
  previousTotalBytes: number | null;
  runId?: string;
}

function useColor(): boolean {
  if (process.env["NO_COLOR"] !== undefined) {
    return false;
  }
  return process.stdout.isTTY;
}

function printBundle(result: BundleResultJson): void {
  const color = useColor();
  console.log("");
  console.log(color ? pc.bold("whyslow bundle") : "whyslow bundle");
  console.log(`Output: ${result.outputDir}`);
  console.log(`Total:  ${formatSize(result.totalBytes)}  |  gzip ${formatSize(result.gzipBytes)}`);
  if (result.deltaBytes !== null && result.previousTotalBytes !== null) {
    const sign = result.deltaBytes > 0 ? "+" : "";
    const deltaText = `${sign}${formatSize(Math.abs(result.deltaBytes))} vs previous (${formatSize(result.previousTotalBytes)})`;
    const colored = !color
      ? deltaText
      : result.deltaBytes > 0
        ? pc.red(deltaText)
        : result.deltaBytes < 0
          ? pc.green(deltaText)
          : deltaText;
    console.log(`Change: ${colored}`);
  }
  console.log("");

  console.log(color ? pc.bold("Largest files") : "Largest files");
  for (const file of result.files.slice(0, 10)) {
    console.log(
      `  ${formatSize(file.bytes).padStart(8, " ")}  gzip ${formatSize(file.gzipBytes).padStart(8, " ")}  ${file.file}`,
    );
  }
  console.log("");

  if (result.modules.length > 0) {
    console.log(color ? pc.bold("Largest modules") : "Largest modules");
    for (const mod of result.modules.slice(0, 10)) {
      console.log(`  ${formatSize(mod.bytes).padStart(8, " ")}  ${mod.module}  (${mod.chunk})`);
    }
    console.log("");
  }

  if (result.duplicated.length > 0) {
    console.log(color ? pc.bold("Duplicated packages") : "Duplicated packages");
    for (const pkg of result.duplicated.slice(0, 8)) {
      console.log(
        `  ${pkg.name}  ${formatSize(pkg.bytes)}  in ${String(pkg.chunks.length)} chunks`,
      );
    }
    console.log("");
  }

  if (result.oversized.length > 0) {
    console.log(color ? pc.bold("Packages > 100 KB") : "Packages > 100 KB");
    for (const pkg of result.oversized.slice(0, 8)) {
      console.log(`  ${pkg.name}  ${formatSize(pkg.bytes)}`);
    }
    console.log("");
  }

  console.log(color ? pc.bold("Suggestions") : "Suggestions");
  result.suggestions.forEach((s, i) => {
    console.log(`  ${String(i + 1)}. ${s}`);
  });
  console.log("");
}

export async function runBundle(options: BundleCommandOptions = {}): Promise<BundleResultJson> {
  const cwd = options.cwd ?? process.cwd();
  const started = performance.now();

  const outputDir = await discoverOutputDir(cwd, options.only);
  if (!outputDir) {
    throw new WhySlowError(
      "No build output folder found (looked for dist, .next, build, out). Pass --only <dir> or build first.",
      "BUNDLE_NO_OUTPUT",
    );
  }

  const files = await listBundleFiles(outputDir);
  if (files.length === 0) {
    throw new WhySlowError(
      `No JS/CSS bundle files found under ${path.relative(cwd, outputDir) || outputDir}.`,
      "BUNDLE_EMPTY",
    );
  }

  const measured = await measureFiles(files, cwd);
  const metafilePath = await findMetafile(outputDir, cwd);
  const modules = await collectModuleWeights(files, cwd, metafilePath);
  const insights = analyzePackages(modules);
  const suggestions = suggestBundleFixes(insights, modules);

  const previous = (await listRunsByCommand("bundle", cwd))[0];
  let previousTotalBytes: number | null = null;
  let deltaBytes: number | null = null;
  if (previous?.meta) {
    const parsed = bundleMetaSchema.safeParse(previous.meta);
    if (parsed.success) {
      previousTotalBytes = parsed.data.totalBytes;
      deltaBytes = measured.totalBytes - parsed.data.totalBytes;
    }
  }

  const elapsed = performance.now() - started;
  let runId: string | undefined;
  try {
    const saved = await saveRun({
      cwd,
      command: "bundle",
      totalMs: elapsed,
      steps: measured.files.slice(0, 20).map((f) => ({
        label: f.file,
        durationMs: f.bytes,
      })),
      meta: {
        totalBytes: measured.totalBytes,
        gzipBytes: measured.gzipBytes,
        outputDir: path.relative(cwd, outputDir) || outputDir,
      },
    });
    runId = saved.id;
  } catch {
    // best-effort
  }

  const result: BundleResultJson = {
    outputDir: path.relative(cwd, outputDir) || outputDir,
    totalBytes: measured.totalBytes,
    gzipBytes: measured.gzipBytes,
    files: measured.files,
    modules: modules.slice(0, 50),
    duplicated: insights.duplicated,
    oversized: insights.oversized.map((p) => ({ name: p.name, bytes: p.bytes })),
    suggestions,
    deltaBytes,
    previousTotalBytes,
    ...(runId ? { runId } : {}),
  };

  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    printBundle(result);
  }

  return result;
}
