import path from "node:path";

import { z } from "zod";

import {
  applyBundleAdviceRules,
  formatAdviceLines,
  loadOptimizePackageImports,
} from "../bundle/advice-rules.js";
import { aggregatePackages, analyzePackages } from "../bundle/analyze.js";
import { classifyBundleFile, detectOutputKind } from "../bundle/classify.js";
import { discoverOutputDir, findMetafile, listBundleFiles } from "../bundle/discover.js";
import { collectModuleWeights } from "../bundle/modules.js";
import { measureFiles } from "../bundle/sizes.js";
import { WhySlowError } from "../core/errors.js";
import { listRunsByCommand, saveRun } from "../core/history.js";
import { filterIgnored, loadWhySlowRc } from "../core/whyslowrc.js";
import { printBundle } from "../ui/bundle-report.js";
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
  kind: string;
  clientBytes: number;
  clientGzipBytes: number;
  serverBytes: number;
  cssBytes: number;
  totalBytes: number;
  gzipBytes: number;
  files: Array<{ file: string; bytes: number; gzipBytes: number; role: string }>;
  modules: Array<{ module: string; packageName: string | null; bytes: number; chunk: string }>;
  duplicated: Array<{ name: string; bytes: number; chunks: string[] }>;
  oversized: Array<{ name: string; bytes: number }>;
  suggestions: string[];
  note?: string;
  deltaBytes: number | null;
  previousTotalBytes: number | null;
  runId?: string;
}

export async function runBundle(options: BundleCommandOptions = {}): Promise<BundleResultJson> {
  const cwd = options.cwd ?? process.cwd();
  const started = performance.now();
  const rc = await loadWhySlowRc(cwd);

  const outputDir = await discoverOutputDir(cwd, options.only);
  if (!outputDir) {
    throw new WhySlowError(
      "No build output folder found (looked for dist, .next, build, out). Pass --only <dir> or build first.",
      "BUNDLE_NO_OUTPUT",
    );
  }

  const filesAbs = await listBundleFiles(outputDir);
  const outputDirRel = path.relative(cwd, outputDir) || outputDir;
  const measured = await measureFiles(filesAbs, cwd);
  const filesWithRole = measured.files.map((f) => ({
    ...f,
    role: classifyBundleFile(f.file),
  }));
  const kind = detectOutputKind(
    outputDirRel,
    filesWithRole.map((f) => f.file),
  );

  if (kind === "dev-only") {
    const note = "Only a dev build was found. Run your production build first.";
    const result: BundleResultJson = {
      outputDir: outputDirRel,
      kind,
      clientBytes: 0,
      clientGzipBytes: 0,
      serverBytes: 0,
      cssBytes: 0,
      totalBytes: 0,
      gzipBytes: 0,
      files: [],
      modules: [],
      duplicated: [],
      oversized: [],
      suggestions: [],
      note,
      deltaBytes: null,
      previousTotalBytes: null,
    };
    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      printBundle(result);
    }
    return result;
  }

  if (kind === "backend") {
    const note = "Server output, not shipped to browsers. Bundle size advice not applicable.";
    const result: BundleResultJson = {
      outputDir: outputDirRel,
      kind,
      clientBytes: 0,
      clientGzipBytes: 0,
      serverBytes: measured.totalBytes,
      cssBytes: 0,
      totalBytes: measured.totalBytes,
      gzipBytes: measured.gzipBytes,
      files: filesWithRole.map((f) => ({ ...f, role: "server" })),
      modules: [],
      duplicated: [],
      oversized: [],
      suggestions: [],
      note,
      deltaBytes: null,
      previousTotalBytes: null,
    };
    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      printBundle(result);
    }
    return result;
  }

  const clientFiles = filesWithRole.filter((f) => f.role === "client");
  const serverFiles = filesWithRole.filter((f) => f.role === "server");
  const cssFiles = filesWithRole.filter((f) => f.role === "css");
  const clientBytes = clientFiles.reduce((s, f) => s + f.bytes, 0);
  const clientGzipBytes = clientFiles.reduce((s, f) => s + f.gzipBytes, 0);
  const serverBytes = serverFiles.reduce((s, f) => s + f.bytes, 0);
  const cssBytes = cssFiles.reduce((s, f) => s + f.bytes, 0);

  const metafilePath = await findMetafile(outputDir, cwd);
  const clientAbs = filesAbs.filter((abs) => {
    const rel = path.relative(cwd, abs) || abs;
    return classifyBundleFile(rel) === "client";
  });
  const modules = await collectModuleWeights(clientAbs, cwd, metafilePath);
  const insights = analyzePackages(modules);
  const clientPackages = aggregatePackages(modules);
  const routeChunks = new Set(modules.map((m) => m.chunk));
  const optimizePackageImports = await loadOptimizePackageImports(cwd);
  const alreadyConfigured: string[] = [];
  const advice = filterIgnored(
    applyBundleAdviceRules({
      cwd,
      clientPackages,
      clientModules: modules,
      routeChunkCount: routeChunks.size,
      optimizePackageImports,
      alreadyConfigured,
    }),
    rc.ignore,
  );
  let suggestions = formatAdviceLines(advice, alreadyConfigured);
  if (insights.frameworkInternalsNote) {
    suggestions = [
      `framework internals, normal — ${insights.frameworkInternalsNote}`,
      ...suggestions,
    ];
  }
  for (const dup of insights.duplicatedModules.slice(0, 2)) {
    suggestions.push(
      `[verified] Same module copied into ${String(dup.chunks.length)} chunks (${formatSize(dup.bytes)}): ${dup.module}`,
    );
  }

  const previous = (await listRunsByCommand("bundle", cwd))[0];
  let previousTotalBytes: number | null = null;
  let deltaBytes: number | null = null;
  if (previous?.meta) {
    const parsed = bundleMetaSchema.safeParse(previous.meta);
    if (parsed.success) {
      previousTotalBytes = parsed.data.totalBytes;
      deltaBytes = clientBytes - parsed.data.totalBytes;
    }
  }

  const elapsed = performance.now() - started;
  let runId: string | undefined;
  try {
    const saved = await saveRun({
      cwd,
      command: "bundle",
      totalMs: elapsed,
      steps: clientFiles.slice(0, 20).map((f) => ({ label: f.file, durationMs: f.bytes })),
      meta: {
        totalBytes: clientBytes,
        gzipBytes: clientGzipBytes,
        outputDir: outputDirRel,
      },
    });
    runId = saved.id;
  } catch {
    // best-effort
  }

  const result: BundleResultJson = {
    outputDir: outputDirRel,
    kind,
    clientBytes,
    clientGzipBytes,
    serverBytes,
    cssBytes,
    totalBytes: clientBytes,
    gzipBytes: clientGzipBytes,
    files: filesWithRole,
    modules: modules.slice(0, 50),
    duplicated: insights.duplicatedModules.map((d) => ({
      name: d.module,
      bytes: d.bytes,
      chunks: d.chunks,
    })),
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
