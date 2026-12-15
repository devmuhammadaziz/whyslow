import { mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { runStaticScan } from "../src/scanners/run-static.js";

describe("scan performance", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    for (const dir of dirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("stays under 3s on a 5,000-file synthetic tree", async () => {
    const root = path.join(os.tmpdir(), `whyslow-perf5k-${String(Date.now())}`);
    dirs.push(root);
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ name: "perf5k", private: true, scripts: { build: "echo ok" } }),
    );

    const batch = 5000;
    const groupCount = 50;
    // Write in parallel batches to keep setup fast.
    for (let g = 0; g < groupCount; g += 1) {
      const dir = path.join(root, "src", `g${String(g)}`);
      await mkdir(dir, { recursive: true });
      const perGroup = batch / groupCount;
      await Promise.all(
        Array.from({ length: perGroup }, async (_, j) => {
          const i = g * perGroup + j;
          await writeFile(
            path.join(dir, `f${String(i)}.ts`),
            `export const n${String(i)} = ${String(i)};\n`,
          );
        }),
      );
    }

    const start = performance.now();
    const result = await runStaticScan(root);
    const ms = performance.now() - start;
    expect(ms).toBeLessThan(3000);
    expect(Array.isArray(result.findings)).toBe(true);
    expect(result.warnings.every((w) => typeof w === "string")).toBe(true);
  }, 60_000);
});
