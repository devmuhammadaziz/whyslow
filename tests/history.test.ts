import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("execa", () => ({
  execa: vi.fn(() =>
    Promise.resolve({
      exitCode: 0,
      stdout: "abc123def456",
    }),
  ),
}));

import { HistoryError } from "../src/core/errors.js";
import { listRuns, loadRun, saveRun } from "../src/core/history.js";

describe("history", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    vi.useRealTimers();
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  async function tempCwd(): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), "whyslow-"));
    tempDirs.push(dir);
    return dir;
  }

  it("saves and loads a run with git commit", async () => {
    const cwd = await tempCwd();
    const saved = await saveRun({
      cwd,
      command: "build",
      totalMs: 1234,
      steps: [
        { label: "compile", durationMs: 800 },
        { label: "bundle", durationMs: 434 },
      ],
    });

    expect(saved.id).toBeTruthy();
    expect(saved.command).toBe("build");
    expect(saved.gitCommit).toBe("abc123def456");
    expect(saved.totalMs).toBe(1234);
    expect(saved.steps).toHaveLength(2);

    const filePath = path.join(cwd, ".whyslow", "runs", `${saved.id}.json`);
    const raw = await readFile(filePath, "utf8");
    expect(JSON.parse(raw)).toMatchObject({ id: saved.id, command: "build" });

    const loaded = await loadRun(saved.id, cwd);
    expect(loaded).toEqual(saved);
  });

  it("lists runs newest first", async () => {
    const cwd = await tempCwd();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-01-01T00:00:00.000Z"));
    const first = await saveRun({
      cwd,
      command: "build",
      totalMs: 100,
      steps: [],
    });
    vi.setSystemTime(new Date("2024-01-01T00:00:01.000Z"));
    const second = await saveRun({
      cwd,
      command: "test",
      totalMs: 200,
      steps: [],
    });
    vi.useRealTimers();

    const runs = await listRuns(cwd);
    expect(runs.map((r) => r.id)).toEqual([second.id, first.id]);
  });

  it("throws HistoryError for missing runs", async () => {
    const cwd = await tempCwd();
    await expect(loadRun("missing-id", cwd)).rejects.toBeInstanceOf(HistoryError);
  });

  it("returns empty list when no history exists", async () => {
    const cwd = await tempCwd();
    expect(await listRuns(cwd)).toEqual([]);
  });
});
