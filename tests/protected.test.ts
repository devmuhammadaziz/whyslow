import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { applyBundleAdviceRules } from "../src/bundle/advice-rules.js";
import { aggregatePackages, analyzePackages } from "../src/bundle/analyze.js";
import { modulesFromMetafile } from "../src/bundle/modules.js";
import {
  PROTECTED_PACKAGES,
  adviceSuggestsRemoval,
  canSuggestPackageRemoval,
  isProtectedPackageName,
  packagesMentionedInRemovalAdvice,
} from "../src/core/protected.js";
import { createFinding } from "../src/core/finding.js";
import { scanDepsDuplicates } from "../src/scanners/deps-duplicates.js";
import { scanHeavyDeps } from "../src/scanners/heavy-deps.js";
import { scanBuildTooling } from "../src/scanners/build-tooling.js";
import { detectProjectContext } from "../src/core/project-context.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const nextFix = path.join(root, "golden", "fixtures", "next16-turbopack");
const scanSlow = path.join(root, "fixtures", "scan-slow-project");

describe("protected packages", () => {
  it("lists required framework packages", () => {
    for (const name of [
      "react",
      "react-dom",
      "next",
      "vue",
      "nuxt",
      "svelte",
      "astro",
      "vite",
      "webpack",
      "typescript",
      "tailwindcss",
      "postcss",
      "eslint",
      "prettier",
      "tslib",
    ]) {
      expect(PROTECTED_PACKAGES.has(name) || isProtectedPackageName(name)).toBe(true);
    }
  });

  it("never allows removal of protected packages", () => {
    const empty = {
      importedNames: new Set<string>(),
      configReferencedNames: new Set<string>(),
      peerDependencyNames: new Set<string>(),
      installedRuntimeNames: new Set<string>(),
    };
    for (const name of PROTECTED_PACKAGES) {
      expect(canSuggestPackageRemoval(name, empty)).toBe(false);
    }
    expect(canSuggestPackageRemoval("react-dom", empty)).toBe(false);
  });

  it("property: no scanner/rule output suggests removing a protected package", async () => {
    const ctx = await detectProjectContext(nextFix);
    const findings = [
      ...(await scanDepsDuplicates(nextFix, ctx)),
      ...(await scanHeavyDeps(nextFix, ctx)),
      ...(await scanBuildTooling(nextFix, ctx)),
    ];

    const modules = await modulesFromMetafile(path.join(nextFix, "metafile.json"));
    const advice = applyBundleAdviceRules({
      cwd: nextFix,
      clientPackages: aggregatePackages(modules),
      routeChunkCount: 2,
      optimizePackageImports: [],
      alreadyConfigured: [],
    });
    analyzePackages(modules);

    const texts = [
      ...findings.map((f) => `${f.title} ${f.fix} ${f.fixSnippet ?? ""}`),
      ...advice.map((a) => `${a.why} ${a.fix} ${a.fixSnippet ?? ""}`),
    ];

    for (const text of texts) {
      if (!adviceSuggestsRemoval(text)) {
        continue;
      }
      for (const name of packagesMentionedInRemovalAdvice(text)) {
        expect(
          isProtectedPackageName(name),
          `must not suggest uninstall of protected package ${name} in: ${text}`,
        ).toBe(false);
      }
      for (const protectedName of PROTECTED_PACKAGES) {
        expect(text.toLowerCase()).not.toMatch(
          new RegExp(`(?:uninstall|remove)\\s+${protectedName.replace("/", "\\/")}\\b`),
        );
      }
    }
  });

  it("unused-deps finding never uninstalls react-dom on a Next fixture", async () => {
    const ctx = await detectProjectContext(nextFix);
    const findings = await scanDepsDuplicates(nextFix, ctx);
    const unused = findings.find((f) => f.id === "unused-dependencies");
    if (unused) {
      expect(unused.title.toLowerCase()).toMatch(/possibly unused|verify/);
      expect(unused.confidence).toBe("heuristic");
      expect(unused.fixSnippet ?? "").not.toMatch(/uninstall\s+react-dom/);
      expect(unused.fixSnippet ?? "").not.toMatch(/uninstall\s+react\b/);
      expect(unused.fixSnippet ?? "").not.toMatch(/uninstall\s+next\b/);
    }
  });

  it("createFinding rejects empty evidence", () => {
    expect(() =>
      createFinding({
        id: "bad",
        severity: "info",
        title: "x",
        evidence: "   ",
        why: "y",
        fix: "z",
        effort: "1 minute",
        impact: "low",
        confidence: "heuristic",
      }),
    ).toThrow(/evidence/i);
  });

  it("createFinding always sets doNotApplyWhen", () => {
    const f = createFinding({
      id: "ok",
      severity: "info",
      title: "t",
      evidence: "file.ts",
      why: "w",
      fix: "f",
      effort: "1 minute",
      impact: "low",
      confidence: "verified",
    });
    expect(f.doNotApplyWhen.length).toBeGreaterThan(0);
  });

  it("scan-slow unused advice stays heuristic", async () => {
    const ctx = await detectProjectContext(scanSlow);
    const findings = await scanDepsDuplicates(scanSlow, ctx);
    for (const f of findings.filter((x) => x.id === "unused-dependencies")) {
      expect(f.confidence).toBe("heuristic");
      expect(f.title.toLowerCase()).toMatch(/possibly unused|verify/);
    }
  });
});
