import { readFile } from "node:fs/promises";
import path from "node:path";

import { z } from "zod";

import { pathExists } from "../core/fs-walk.js";

export interface ModuleWeight {
  module: string;
  packageName: string | null;
  bytes: number;
  chunk: string;
}

const sourceMapSchema = z
  .object({
    sources: z.array(z.string()).optional(),
    sourcesContent: z.array(z.string().nullable()).optional(),
  })
  .passthrough();

const metafileSchema = z
  .object({
    inputs: z
      .record(
        z.object({
          bytes: z.number(),
          imports: z.array(z.unknown()).optional(),
        }),
      )
      .optional(),
    outputs: z
      .record(
        z.object({
          bytes: z.number().optional(),
          inputs: z.record(z.object({ bytesInOutput: z.number().optional() })).optional(),
        }),
      )
      .optional(),
  })
  .passthrough();

export function packageFromModulePath(modulePath: string): string | null {
  const normalized = modulePath.replace(/\\/g, "/");
  let rest: string | null = null;
  const idx = normalized.lastIndexOf("/node_modules/");
  if (idx !== -1) {
    rest = normalized.slice(idx + "/node_modules/".length);
  } else if (normalized.startsWith("node_modules/")) {
    rest = normalized.slice("node_modules/".length);
  }
  if (!rest) {
    return null;
  }
  const parts = rest.split("/").filter(Boolean);
  const first = parts[0];
  if (!first) {
    return null;
  }
  if (first.startsWith("@")) {
    const second = parts[1];
    return second ? `${first}/${second}` : first;
  }
  return first;
}

async function modulesFromSourceMap(mapPath: string, chunkRel: string): Promise<ModuleWeight[]> {
  try {
    const raw = await readFile(mapPath, "utf8");
    const parsed = sourceMapSchema.safeParse(JSON.parse(raw) as unknown);
    if (!parsed.success) {
      return [];
    }
    const sources = parsed.data.sources ?? [];
    const contents = parsed.data.sourcesContent ?? [];
    const rows: ModuleWeight[] = [];
    for (let i = 0; i < sources.length; i += 1) {
      const source = sources[i];
      if (!source) {
        continue;
      }
      const content = contents[i];
      const bytes = typeof content === "string" ? Buffer.byteLength(content) : 0;
      if (bytes <= 0 && !packageFromModulePath(source)) {
        continue;
      }
      rows.push({
        module: source,
        packageName: packageFromModulePath(source),
        bytes: bytes > 0 ? bytes : 1,
        chunk: chunkRel,
      });
    }
    return rows;
  } catch {
    return [];
  }
}

export async function modulesFromMetafile(metafilePath: string): Promise<ModuleWeight[]> {
  try {
    const raw = await readFile(metafilePath, "utf8");
    const parsed = metafileSchema.safeParse(JSON.parse(raw) as unknown);
    if (!parsed.success) {
      return [];
    }
    const rows: ModuleWeight[] = [];
    const outputs = parsed.data.outputs ?? {};
    for (const [chunk, info] of Object.entries(outputs)) {
      const inputs = info.inputs ?? {};
      for (const [mod, detail] of Object.entries(inputs)) {
        const bytes = detail.bytesInOutput ?? 0;
        rows.push({
          module: mod,
          packageName: packageFromModulePath(mod),
          bytes,
          chunk,
        });
      }
    }
    if (rows.length === 0 && parsed.data.inputs) {
      for (const [mod, info] of Object.entries(parsed.data.inputs)) {
        rows.push({
          module: mod,
          packageName: packageFromModulePath(mod),
          bytes: info.bytes,
          chunk: "(inputs)",
        });
      }
    }
    return rows.sort((a, b) => b.bytes - a.bytes);
  } catch {
    return [];
  }
}

export async function collectModuleWeights(
  bundleFiles: string[],
  cwd: string,
  metafilePath: string | null,
): Promise<ModuleWeight[]> {
  if (metafilePath) {
    const fromMeta = await modulesFromMetafile(metafilePath);
    if (fromMeta.length > 0) {
      return fromMeta;
    }
  }

  const rows: ModuleWeight[] = [];
  for (const absolute of bundleFiles) {
    if (!absolute.endsWith(".js") && !absolute.endsWith(".mjs") && !absolute.endsWith(".cjs")) {
      continue;
    }
    const mapPath = `${absolute}.map`;
    if (!(await pathExists(mapPath))) {
      continue;
    }
    const chunkRel = path.relative(cwd, absolute) || absolute;
    rows.push(...(await modulesFromSourceMap(mapPath, chunkRel)));
  }
  return rows.sort((a, b) => b.bytes - a.bytes);
}
