import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { extractBuildLogWarnings } from "../../src/analyzers/build-warnings.js";
import { parseNextTurbopackOutput } from "../../src/analyzers/next-turbopack.js";
import {
  applyBundleAdviceRules,
  loadOptimizePackageImports,
} from "../../src/bundle/advice-rules.js";
import { analyzePackages, aggregatePackages } from "../../src/bundle/analyze.js";
import { detectOutputKind, isNextExcludedPath } from "../../src/bundle/classify.js";
import { listBundleFiles } from "../../src/bundle/discover.js";
import { modulesFromMetafile } from "../../src/bundle/modules.js";
import { packageFromModulePath } from "../../src/bundle/package-name.js";
import { reconcileStepsToTotal } from "../../src/core/honest-steps.js";
import { runBundle } from "../../src/commands/bundle.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)));
const nextFix = path.join(root, "fixtures", "next16-turbopack");
const botFix = path.join(root, "fixtures", "telegram-bot");
const logFile = path.join(root, "logs", "next16-turbopack.txt");

describe("golden: package names", () => {
  it("decodes pnpm and Turbopack-style paths", () => {
    expect(
      packageFromModulePath("node_modules/.pnpm/moment@2.29.4/node_modules/moment/moment.js"),
    ).toBe("moment");
    expect(
      packageFromModulePath(
        "node_modules/.pnpm/%40babel+core@7.23.0/node_modules/%40babel/core/lib/index.js",
      ),
    ).toBe("@babel/core");
    expect(packageFromModulePath("node_modules/%40radix-ui/react-dialog/dist/index.js")).toBe(
      "@radix-ui/react-dialog",
    );
    expect(packageFromModulePath("packages/shared/src/utils.ts")).toBeNull();
  });
});

describe("golden: next measure only what ships", () => {
  it("never counts .next/dev or cache", async () => {
    expect(isNextExcludedPath(".next/dev/static/chunks/dev-only.js")).toBe(true);
    expect(isNextExcludedPath(".next/cache/webpack/cache.js")).toBe(true);
    const files = await listBundleFiles(path.join(nextFix, ".next"));
    const rels = files.map((f) => path.relative(nextFix, f).replaceAll("\\", "/"));
    expect(rels.some((r) => r.includes(".next/dev/"))).toBe(false);
    expect(rels.some((r) => r.includes(".next/cache/"))).toBe(false);
    expect(rels.some((r) => r.includes(".next/static/"))).toBe(true);
    expect(rels.some((r) => r.includes(".next/server/"))).toBe(true);
  });
});

describe("golden: advice denylist", () => {
  it("never suggests lazy-loading next, react, @radix-ui, or iconsax-react", async () => {
    const modules = await modulesFromMetafile(path.join(nextFix, "metafile.json"));
    const clientPackages = aggregatePackages(modules);
    const optimize = await loadOptimizePackageImports(nextFix);
    const advice = applyBundleAdviceRules({
      cwd: nextFix,
      clientPackages,
      clientModules: modules,
      routeChunkCount: 2,
      optimizePackageImports: optimize,
      alreadyConfigured: [],
    });
    const text = advice
      .map((a) => `${a.id} ${a.fix}`)
      .join("\n")
      .toLowerCase();
    expect(text).not.toMatch(/lazy-next|lazy-react\b|dynamic\(\(\) => import\('next/);
    expect(text).not.toMatch(/lazy-@radix|import\('@radix-ui/);
    expect(advice.some((a) => a.id.startsWith("lazy-next"))).toBe(false);
    expect(advice.some((a) => a.id.startsWith("lazy-react"))).toBe(false);
    expect(advice.some((a) => a.id.includes("radix"))).toBe(false);
    // iconsax gets icon advice, never lazy-*
    expect(advice.some((a) => a.id === "lazy-iconsax-react")).toBe(false);
    expect(advice.some((a) => a.id === "icon-iconsax-react")).toBe(true);
    const insights = analyzePackages(modules);
    expect(insights.frameworkInternalsNote).toBeTruthy();
  });
});

describe("golden: turbopack steps + warnings", () => {
  it("parses Next 16 Turbopack log; steps reconcile; warnings detected", async () => {
    const log = await readFile(logFile, "utf8");
    const parsed = parseNextTurbopackOutput(log);
    expect(parsed.phases.map((p) => p.label)).toEqual(
      expect.arrayContaining(["compile", "type-check", "collect-page-data", "static-pages"]),
    );
    const wall = 8200;
    const steps = reconcileStepsToTotal(parsed.phases, wall);
    const sum = steps.reduce((a, s) => a + s.durationMs, 0);
    expect(Math.abs(sum - wall) / wall).toBeLessThanOrEqual(0.05);

    const warnings = extractBuildLogWarnings(log);
    expect(warnings.some((w) => w.id === "outdated-browserslist")).toBe(true);
    expect(warnings.some((w) => w.id === "next-middleware-to-proxy")).toBe(true);
    expect(warnings.some((w) => w.fix.includes("update-browserslist-db"))).toBe(true);
  });
});

describe("golden: backend + next bundle command", () => {
  it("labels telegram-bot dist as not shipped", async () => {
    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runBundle({ cwd: botFix, json: true });
      expect(result.kind).toBe("backend");
      expect(result.note).toMatch(/not shipped to browsers/i);
      expect(result.suggestions).toEqual([]);
    } finally {
      console.log = original;
    }
  });

  it("reports client vs server for Next fixture and excludes dev", async () => {
    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runBundle({ cwd: nextFix, json: true });
      expect(result.kind).toBe("next");
      expect(result.note).toBeUndefined();
      expect(result.clientBytes).toBeGreaterThan(0);
      expect(result.serverBytes).toBeGreaterThan(0);
      expect(result.files.every((f) => !f.file.includes(".next/dev/"))).toBe(true);
      const joined = result.suggestions.join("\n").toLowerCase();
      expect(joined).not.toMatch(/lazy-load next|dynamic\(\(\) => import\('react'\)/);
      expect(joined).not.toMatch(/lazy-iconsax|lazy-@radix/);
    } finally {
      console.log = original;
    }
  });

  it("detects backend output kind heuristically", () => {
    expect(detectOutputKind("dist", ["dist/index.js"])).toBe("backend");
  });
});
