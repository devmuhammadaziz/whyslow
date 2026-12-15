import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { applyBundleAdviceRules } from "../../src/bundle/advice-rules.js";
import { aggregatePackages } from "../../src/bundle/analyze.js";
import { isNextExcludedPath, detectOutputKind } from "../../src/bundle/classify.js";
import { listBundleFiles } from "../../src/bundle/discover.js";
import { modulesFromMetafile } from "../../src/bundle/modules.js";
import { packageFromModulePath } from "../../src/bundle/package-name.js";
import { diffRuns } from "../../src/core/compare-runs.js";
import { scoreFindings, createFinding } from "../../src/core/finding.js";
import type { RunRecord } from "../../src/core/history.js";
import { resolveProfiledInvocation } from "../../src/core/profile-wrap.js";
import { findWorkspaceRoot, formatMonorepoBanner } from "../../src/core/workspace-root.js";
import { runBundle } from "../../src/commands/bundle.js";
import { scanLockfiles } from "../../src/scanners/lockfiles.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(root, "..", "fixtures");
const golden = path.join(root, "fixtures");
const pnpmMono = path.join(fixtures, "pnpm-monorepo");
const webApp = path.join(pnpmMono, "apps", "web");
const next16 = path.join(golden, "next16-turbopack");

function fakeRun(
  id: string,
  command: string,
  steps: Array<{ label: string; durationMs: number }>,
  totalMs: number,
): RunRecord {
  return {
    id,
    timestamp: "2024-01-01T00:00:00.000Z",
    command,
    totalMs,
    steps,
    gitCommit: null,
    meta: { runKind: "warm" },
  };
}

describe("trust regressions from real feedback", () => {
  it("never counts .next/dev toward bundle size (125MB class bug)", async () => {
    expect(isNextExcludedPath(".next/dev/static/chunks/dev-only.js")).toBe(true);
    const files = await listBundleFiles(path.join(next16, ".next"));
    const rels = files.map((f) => f.replaceAll("\\", "/"));
    expect(rels.some((r) => r.includes("/.next/dev/"))).toBe(false);
    expect(rels.some((r) => r.includes("/.next/cache/"))).toBe(false);

    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runBundle({ cwd: next16, json: true });
      // Fixture files are tiny; the regression is "dev counted" not absolute MB.
      expect(result.files.every((f) => !f.file.includes(".next/dev"))).toBe(true);
      expect(result.clientBytes).toBeLessThan(1024 * 1024);
    } finally {
      console.log = original;
    }
  });

  it("never reports no-lockfile inside a pnpm monorepo app", async () => {
    const findings = await scanLockfiles(webApp);
    expect(findings.some((f) => f.id === "no-lockfile")).toBe(false);
    const ws = await findWorkspaceRoot(webApp);
    expect(ws.isNestedApp).toBe(true);
    expect(formatMonorepoBanner(ws)).toMatch(/Monorepo app: apps\/web/);
  });

  it("never suggests uninstall react-dom in a Next app", async () => {
    const modules = await modulesFromMetafile(path.join(next16, "metafile.json"));
    const advice = applyBundleAdviceRules({
      cwd: next16,
      clientPackages: aggregatePackages(modules),
      routeChunkCount: 2,
      optimizePackageImports: [],
      alreadyConfigured: [],
    });
    const text = advice.map((a) => `${a.id} ${a.fix} ${a.fixSnippet ?? ""}`).join("\n");
    expect(text).not.toMatch(/uninstall\s+react-dom/i);
    expect(text).not.toMatch(/uninstall\s+react\b/i);
    expect(text).not.toMatch(/uninstall\s+next\b/i);
  });

  it("never suggests dynamic-import next or dedupe next across chunks", async () => {
    const modules = await modulesFromMetafile(path.join(next16, "metafile.json"));
    const advice = applyBundleAdviceRules({
      cwd: next16,
      clientPackages: aggregatePackages(modules),
      routeChunkCount: 2,
      optimizePackageImports: [],
      alreadyConfigured: [],
    });
    const text = advice
      .map((a) => `${a.id} ${a.fix} ${a.fixSnippet ?? ""}`)
      .join("\n")
      .toLowerCase();
    expect(text).not.toMatch(/lazy-next|import\(['"]next['"]\)/);
    expect(text).not.toMatch(/dedupe.*next|next.*across chunks/);
    expect(advice.some((a) => a.id.startsWith("lazy-next"))).toBe(false);
    expect(advice.some((a) => a.id.startsWith("lazy-react"))).toBe(false);
  });

  it("decodes %40radix-ui and never treats shared as a package", () => {
    expect(packageFromModulePath("node_modules/%40radix-ui/react-dialog/dist/index.js")).toBe(
      "@radix-ui/react-dialog",
    );
    expect(packageFromModulePath("packages/shared/src/utils.ts")).toBeNull();
  });

  it("compare refuses per-step deltas when step names differ", () => {
    const before = fakeRun("a", "build", [{ label: "compile", durationMs: 1000 }], 1000);
    const after = fakeRun("b", "build", [{ label: "type-check", durationMs: 2000 }], 2000);
    const diff = diffRuns(before, after);
    expect(diff.stepsDiffer).toBe(true);
    expect(diff.steps).toEqual([]);
    expect(diff.verdict).toMatch(/no speed verdict|informational/i);
    expect(diff.verdict).not.toMatch(/Verdict: (IMPROVED|REGRESSION)/);
    expect(diff.stepsDifferNote ?? "").toMatch(/not comparable|fresh baseline/i);
  });

  it("does not call Next builds 'not a Node command'", async () => {
    const inv = await resolveProfiledInvocation(
      "npm run build",
      next16,
      path.join(next16, ".whyslow-prof"),
    );
    // Fixture has no local next bin — may be node-unprofiled, but not "not a Node command"
    if (inv.kind === "non-node") {
      expect(inv.reason ?? "").not.toMatch(/not a Node command/i);
    } else {
      expect(["profiled", "node-unprofiled"]).toContain(inv.kind);
    }
  });

  it("tsc remains a valid bottleneck label for Node backend-style builds", async () => {
    // Keep working: honest-steps / phases still surface type-check when present
    const log = await readFile(path.join(root, "logs", "next16-turbopack.txt"), "utf8");
    expect(log.toLowerCase()).toMatch(/typescript/);
    const backend = detectOutputKind("dist", ["dist/index.js"]);
    expect(backend).toBe("backend");
  });

  it("score ignores heuristic findings", () => {
    const verified = createFinding({
      id: "v1",
      severity: "warn",
      title: "v",
      evidence: "e",
      why: "w",
      fix: "f",
      effort: "1 minute",
      impact: "high",
      confidence: "verified",
    });
    const heuristic = createFinding({
      id: "h1",
      severity: "warn",
      title: "h",
      evidence: "e",
      why: "w",
      fix: "f",
      effort: "1 minute",
      impact: "high",
      confidence: "heuristic",
    });
    expect(scoreFindings([heuristic])).toBe(100);
    expect(scoreFindings([verified])).toBeLessThan(100);
    expect(scoreFindings([verified, heuristic])).toBe(scoreFindings([verified]));
  });
});
