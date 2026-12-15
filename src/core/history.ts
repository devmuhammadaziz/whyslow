import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { execa } from "execa";
import { z } from "zod";

import { ensureWhyslowGitignored } from "./gitignore-ensure.js";
import { HistoryError } from "./errors.js";
import { redactUnknown } from "./redact.js";

const runStepSchema = z.object({
  label: z.string(),
  durationMs: z.number().nonnegative(),
});

const runRecordSchema = z.object({
  id: z.string().min(1),
  timestamp: z.string().datetime(),
  command: z.string().min(1),
  gitCommit: z.string().nullable(),
  totalMs: z.number().nonnegative(),
  steps: z.array(runStepSchema),
  meta: z.record(z.unknown()).optional(),
});

export type RunStep = z.infer<typeof runStepSchema>;
export type RunRecord = z.infer<typeof runRecordSchema>;

export interface SaveRunInput {
  command: string;
  totalMs: number;
  steps: RunStep[];
  cwd?: string;
  meta?: Record<string, unknown>;
  /** Full logs only when explicitly requested. */
  rawLog?: string;
  saveLogs?: boolean;
}

function runsDir(cwd: string): string {
  return path.join(cwd, ".whyslow", "runs");
}

async function resolveGitCommit(cwd: string): Promise<string | null> {
  try {
    const result = await execa("git", ["rev-parse", "HEAD"], {
      cwd,
      reject: false,
    });
    if (result.exitCode !== 0) {
      return null;
    }
    return result.stdout.trim() || null;
  } catch {
    return null;
  }
}

export async function saveRun(input: SaveRunInput): Promise<RunRecord> {
  const cwd = input.cwd ?? process.cwd();
  const dir = runsDir(cwd);

  try {
    await mkdir(dir, { recursive: true });
    await ensureWhyslowGitignored(cwd);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new HistoryError(`Failed to create history directory: ${message}`);
  }

  const meta: Record<string, unknown> = { ...(input.meta ?? {}) };
  if (input.saveLogs && input.rawLog) {
    meta["log"] = redactUnknown(input.rawLog);
  }

  const record: RunRecord = {
    id: randomUUID(),
    timestamp: new Date().toISOString(),
    command: input.command,
    gitCommit: await resolveGitCommit(cwd),
    totalMs: input.totalMs,
    steps: input.steps.map((s) => ({
      label: String(redactUnknown(s.label)),
      durationMs: s.durationMs,
    })),
    ...(Object.keys(meta).length > 0
      ? { meta: redactUnknown(meta) as Record<string, unknown> }
      : {}),
  };

  const parsed = runRecordSchema.safeParse(record);
  if (!parsed.success) {
    throw new HistoryError(`Invalid run record: ${parsed.error.message}`);
  }

  const filePath = path.join(dir, `${parsed.data.id}.json`);
  try {
    await writeFile(filePath, `${JSON.stringify(parsed.data, null, 2)}\n`, "utf8");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new HistoryError(`Failed to write run history: ${message}`);
  }

  return parsed.data;
}

export async function loadRun(id: string, cwd = process.cwd()): Promise<RunRecord> {
  const filePath = path.join(runsDir(cwd), `${id}.json`);
  let raw: string;
  try {
    raw = await readFile(filePath, "utf8");
  } catch {
    throw new HistoryError(`Run not found: ${id}`);
  }

  let json: unknown;
  try {
    json = JSON.parse(raw) as unknown;
  } catch {
    throw new HistoryError(`Corrupt run file: ${id}`);
  }

  const parsed = runRecordSchema.safeParse(json);
  if (!parsed.success) {
    throw new HistoryError(`Invalid run file ${id}: ${parsed.error.message}`);
  }

  return parsed.data;
}

export async function listRuns(cwd = process.cwd()): Promise<RunRecord[]> {
  const dir = runsDir(cwd);
  let files: string[];
  try {
    files = await readdir(dir);
  } catch {
    return [];
  }

  const runs: RunRecord[] = [];
  for (const file of files) {
    if (!file.endsWith(".json")) {
      continue;
    }
    const id = path.basename(file, ".json");
    try {
      runs.push(await loadRun(id, cwd));
    } catch {
      // Skip corrupt files rather than failing the whole list.
    }
  }

  return runs.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export async function listRunsByCommand(
  command: string,
  cwd = process.cwd(),
): Promise<RunRecord[]> {
  const runs = await listRuns(cwd);
  return runs.filter((run) => run.command === command);
}

export function metaFlag(run: RunRecord, key: string): unknown {
  return run.meta?.[key];
}

export async function resolveComparePair(
  cwd: string,
  runA?: string,
  runB?: string,
  commandHint?: string,
): Promise<{ before: RunRecord; after: RunRecord }> {
  if (runA && runB) {
    return { before: await loadRun(runA, cwd), after: await loadRun(runB, cwd) };
  }

  if (runA && !runB) {
    const after = await loadRun(runA, cwd);
    const previous = (await listRunsByCommand(after.command, cwd)).filter((r) => r.id !== after.id);
    const before = previous[0];
    if (!before) {
      throw new HistoryError(`Need a previous "${after.command}" run to compare against ${runA}.`);
    }
    return { before, after };
  }

  const all = await listRuns(cwd);
  const hint = commandHint ?? all[0]?.command ?? "build";
  const same = await listRunsByCommand(hint, cwd);
  if (same.length >= 2) {
    const after = same[0];
    const before = same[1];
    if (!after || !before) {
      throw new HistoryError(`Need at least two "${hint}" runs to compare.`);
    }
    return { before, after };
  }

  if (all.length >= 2) {
    const after = all[0];
    const before = all[1];
    if (!after || !before) {
      throw new HistoryError("Need at least two saved runs to compare.");
    }
    return { before, after };
  }

  throw new HistoryError(
    `Need at least two saved runs to compare. Run \`whyslow ${hint}\` twice first.`,
  );
}
