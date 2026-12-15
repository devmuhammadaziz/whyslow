import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { applyBundleAdviceRules } from "../src/bundle/advice-rules.js";
import { analyzePackages, aggregatePackages } from "../src/bundle/analyze.js";
import { packageFromModulePath, modulesFromMetafile } from "../src/bundle/modules.js";
import { isFrameworkCorePackage } from "../src/bundle/package-name.js";
import { runBundle } from "../src/commands/bundle.js";

const fixture = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "bundle-app");

describe("bundle helpers", () => {
  it("extracts package names from module paths", () => {
    expect(packageFromModulePath("node_modules/moment/moment.js")).toBe("moment");
    expect(packageFromModulePath("/app/node_modules/@babel/core/lib/index.js")).toBe("@babel/core");
    expect(
      packageFromModulePath("/app/node_modules/.pnpm/lodash@4.17.21/node_modules/lodash/lodash.js"),
    ).toBe("lodash");
  });

  it("never treats framework core as lazy-load candidates", async () => {
    expect(isFrameworkCorePackage("next")).toBe(true);
    expect(isFrameworkCorePackage("react")).toBe(true);
    expect(isFrameworkCorePackage("@radix-ui/react-dialog")).toBe(true);

    const modules = await modulesFromMetafile(path.join(fixture, "dist", "metafile.json"));
    const insights = analyzePackages(modules);
    expect(insights.oversized.map((p) => p.name)).toEqual(
      expect.arrayContaining(["moment", "lodash"]),
    );
    const advice = applyBundleAdviceRules({
      cwd: fixture,
      clientPackages: aggregatePackages(modules),
      clientModules: modules,
      routeChunkCount: Math.max(1, new Set(modules.map((m) => m.chunk)).size),
      optimizePackageImports: [],
      alreadyConfigured: [],
    });
    expect(advice.some((a) => a.id.startsWith("lazy-next"))).toBe(false);
    expect(advice.some((a) => a.id.startsWith("lazy-react"))).toBe(false);
    expect(advice.map((a) => a.id).join(",")).toMatch(/heavy-moment|heavy-lodash|lazy-/);
  });
});

describe("runBundle", () => {
  it("analyzes the fixture dist folder", async () => {
    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runBundle({ cwd: fixture, json: true });
      expect(result.outputDir).toBe("dist");
      expect(result.clientBytes).toBeGreaterThan(0);
      expect(result.gzipBytes).toBeGreaterThan(0);
      expect(result.files.length).toBeGreaterThan(0);
      expect(
        result.files.every((f) => f.role === "client" || f.role === "css" || f.role === "other"),
      ).toBe(true);
      expect(result.oversized.map((p) => p.name)).toEqual(
        expect.arrayContaining(["moment", "lodash"]),
      );
    } finally {
      console.log = original;
    }
  });
});
