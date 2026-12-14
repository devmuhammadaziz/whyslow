import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { parseNextOutput } from "../src/analyzers/next.js";
import { parseBuildOutput } from "../src/analyzers/phases.js";
import { parseViteOutput } from "../src/analyzers/vite.js";
import { parseWebpackOutput } from "../src/analyzers/webpack.js";

const logs = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "logs");

describe("framework log parsers", () => {
  it("parses vite phases from real-looking output", async () => {
    const output = await readFile(path.join(logs, "vite-build.txt"), "utf8");
    const result = parseViteOutput(output);
    expect(result.totalMs).toBe(1840);
    expect(result.phases.map((p) => p.label)).toEqual(
      expect.arrayContaining(["transform", "bundle", "optimize"]),
    );
    expect(result.phases.find((p) => p.label === "transform")?.durationMs).toBe(820);
  });

  it("parses next phases from real-looking output", async () => {
    const output = await readFile(path.join(logs, "next-build.txt"), "utf8");
    const result = parseNextOutput(output);
    expect(result.phases.map((p) => p.label)).toEqual(
      expect.arrayContaining(["compile", "type-check", "static generation", "optimize"]),
    );
    expect(result.phases.find((p) => p.label === "type-check")?.durationMs).toBe(4800);
  });

  it("parses webpack phases from real-looking output", async () => {
    const output = await readFile(path.join(logs, "webpack-build.txt"), "utf8");
    const result = parseWebpackOutput(output);
    expect(result.totalMs).toBe(4820);
    expect(result.phases.map((p) => p.label)).toEqual(
      expect.arrayContaining(["transform", "type-check", "optimize"]),
    );
  });

  it("falls back gracefully on garbage input", () => {
    const result = parseBuildOutput("not a build log", ["vite"]);
    expect(result.phases).toEqual([]);
    expect(result.warning).toMatch(/wall-clock total only/i);
  });
});
