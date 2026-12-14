import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { analyzePackages, suggestBundleFixes } from "../src/bundle/analyze.js";
import { packageFromModulePath, modulesFromMetafile } from "../src/bundle/modules.js";
import { runBundle } from "../src/commands/bundle.js";

const fixture = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "bundle-app");

describe("bundle helpers", () => {
  it("extracts package names from module paths", () => {
    expect(packageFromModulePath("node_modules/moment/moment.js")).toBe("moment");
    expect(packageFromModulePath("/app/node_modules/@babel/core/lib/index.js")).toBe("@babel/core");
  });

  it("flags duplicated and oversized packages from metafile modules", async () => {
    const modules = await modulesFromMetafile(path.join(fixture, "dist", "metafile.json"));
    const insights = analyzePackages(modules);
    expect(insights.duplicated.map((p) => p.name)).toContain("moment");
    expect(insights.oversized.map((p) => p.name)).toEqual(
      expect.arrayContaining(["moment", "lodash"]),
    );
    const suggestions = suggestBundleFixes(insights, modules);
    expect(suggestions.join(" ")).toMatch(/moment|lodash|dynamic import/i);
  });
});

describe("runBundle", () => {
  it("analyzes the fixture dist folder", async () => {
    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runBundle({ cwd: fixture, json: true });
      expect(result.outputDir).toBe("dist");
      expect(result.totalBytes).toBeGreaterThan(0);
      expect(result.gzipBytes).toBeGreaterThan(0);
      expect(result.files.length).toBeGreaterThan(0);
      expect(result.suggestions.length).toBeGreaterThan(0);
      expect(result.oversized.map((p) => p.name)).toEqual(
        expect.arrayContaining(["moment", "lodash"]),
      );
    } finally {
      console.log = original;
    }
  });
});
