import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { runBuild } from "../src/commands/build.js";

const fixture = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "mini-vite-app",
);

describe("whyslow build --runs", () => {
  it("reports median and range across 3 runs", async () => {
    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runBuild({ cwd: fixture, runs: 3, silent: true, json: true });
      expect(result.exitCode).toBe(0);
      expect(result.runs).toBe(3);
      expect(result.medianMs).toBeDefined();
      expect(result.rangeMs?.min).toBeLessThanOrEqual(result.rangeMs?.max ?? 0);
      expect(result.totalMs).toBe(result.medianMs);
    } finally {
      console.log = original;
    }
  }, 60_000);
});
