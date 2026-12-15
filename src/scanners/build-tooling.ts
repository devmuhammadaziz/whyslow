import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { pathExists, readTextIfExists } from "../core/fs-walk.js";
import { readPackageJson } from "../core/package-json.js";
import type { ProjectContext } from "../core/project-context.js";

/**
 * Build tooling checks: Babel vs SWC, outdated majors, Tailwind globs, test parallelism.
 */
export async function scanBuildTooling(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  const findings: Finding[] = [];
  findings.push(...(await scanBabelVsSwc(cwd)));
  findings.push(...(await scanOutdatedMajors(cwd)));
  findings.push(...(await scanTailwindGlobs(cwd, ctx)));
  findings.push(...(await scanTestParallelism(cwd)));
  findings.push(...(await scanMinifyOff(cwd)));
  return findings;
}

async function scanBabelVsSwc(cwd: string): Promise<Finding[]> {
  const pkg = await readPackageJson(cwd);
  if (!pkg) {
    return [];
  }
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const hasBabel = "@babel/core" in deps || "babel-loader" in deps || "@babel/preset-env" in deps;
  const hasSwc = "@swc/core" in deps || "next" in deps || "vite" in deps;
  const hasBabelConfig =
    (await pathExists(path.join(cwd, ".babelrc"))) ||
    (await pathExists(path.join(cwd, "babel.config.js"))) ||
    (await pathExists(path.join(cwd, "babel.config.json")));

  if ((!hasBabel && !hasBabelConfig) || (!hasSwc && !("typescript" in deps))) {
    return [];
  }
  return [
    createFinding({
      id: "babel-when-swc-possible",
      severity: "warn",
      title: "Babel used when SWC/esbuild is available",
      evidence: hasBabelConfig
        ? "Babel config present alongside Vite/Next/SWC-capable toolchain"
        : "Babel packages in dependencies with a modern bundler available",
      why: "Babel is usually slower than SWC/esbuild for the same transpile work.",
      fix: "Prefer SWC (Next) or esbuild (Vite) and remove unused Babel presets.",
      fixSnippet: "npm uninstall @babel/core babel-loader @babel/preset-env",
      effort: "1 hour",
      impact: "medium",
      confidence: "heuristic",
    }),
  ];
}

async function scanOutdatedMajors(cwd: string): Promise<Finding[]> {
  const pkg = await readPackageJson(cwd);
  if (!pkg) {
    return [];
  }
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const rules: Array<{ name: string; minMajor: number; id: string }> = [
    { name: "vite", minMajor: 5, id: "outdated-vite" },
    { name: "next", minMajor: 14, id: "outdated-next" },
    { name: "webpack", minMajor: 5, id: "outdated-webpack" },
    { name: "typescript", minMajor: 5, id: "outdated-typescript" },
  ];
  const findings: Finding[] = [];
  for (const rule of rules) {
    const version = deps[rule.name];
    if (!version) {
      continue;
    }
    const major = Number(/^[\^~]?(\d+)/.exec(version)?.[1] ?? NaN);
    if (!Number.isFinite(major) || major >= rule.minMajor) {
      continue;
    }
    findings.push(
      createFinding({
        id: rule.id,
        severity: "info",
        title: `Outdated major: ${rule.name}@${version}`,
        evidence: `${rule.name} is on major ${String(major)}; recommended floor is ${String(rule.minMajor)}`,
        why: "Older majors miss performance defaults (faster compilers, better caching).",
        fix: `Plan an upgrade of ${rule.name} to major ${String(rule.minMajor)}+.`,
        fixSnippet: `npm install ${rule.name}@latest`,
        effort: "1 hour",
        impact: "medium",
        confidence: "verified",
      }),
    );
  }
  return findings;
}

async function scanTailwindGlobs(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  if (ctx?.kind === "cli-library" || ctx?.kind === "api") {
    return [];
  }
  const candidates = [
    "tailwind.config.js",
    "tailwind.config.ts",
    "tailwind.config.cjs",
    "tailwind.config.mjs",
  ];
  for (const name of candidates) {
    const raw = await readTextIfExists(path.join(cwd, name));
    if (!raw) {
      continue;
    }
    if (/content:\s*\[[^\]]*['"]\.\/\*\*/.test(raw) || /content:\s*\[[^\]]*['"]\*\*\//.test(raw)) {
      return [
        createFinding({
          id: "tailwind-broad-content",
          severity: "warn",
          title: "Tailwind content globs are very broad",
          evidence: `${name} content includes **/* style globs`,
          why: "Broad content globs force Tailwind to scan many unrelated files on every build.",
          fix: "Limit content to app source folders.",
          fixSnippet: "content: ['./src/**/*.{js,ts,jsx,tsx}']",
          effort: "10 minutes",
          impact: "medium",
          confidence: "verified",
        }),
      ];
    }
  }
  return [];
}

async function scanTestParallelism(cwd: string): Promise<Finding[]> {
  const pkg = await readPackageJson(cwd);
  if (!pkg) {
    return [];
  }
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  if (!("jest" in deps) && !("vitest" in deps)) {
    return [];
  }
  const vitestConfig =
    (await readTextIfExists(path.join(cwd, "vitest.config.ts"))) ??
    (await readTextIfExists(path.join(cwd, "vitest.config.js"))) ??
    "";
  const jestConfig =
    (await readTextIfExists(path.join(cwd, "jest.config.js"))) ??
    (await readTextIfExists(path.join(cwd, "jest.config.cjs"))) ??
    "";
  if (
    "vitest" in deps &&
    vitestConfig &&
    /fileParallelism|maxWorkers|poolOptions/.test(vitestConfig)
  ) {
    return [];
  }
  if ("jest" in deps && jestConfig && /maxWorkers|maxConcurrency/.test(jestConfig)) {
    return [];
  }
  return [
    createFinding({
      id: "tests-no-parallelism-config",
      severity: "info",
      title: "Test runner has no explicit parallelism config",
      evidence: "vitest/jest config missing maxWorkers / fileParallelism hints",
      why: "Default worker counts can under-utilize CPUs on large suites.",
      fix: "Set maxWorkers or fileParallelism for your runner.",
      fixSnippet: "export default { test: { fileParallelism: true, maxWorkers: '50%' } }",
      effort: "10 minutes",
      impact: "low",
      confidence: "heuristic",
    }),
  ];
}

async function scanMinifyOff(cwd: string): Promise<Finding[]> {
  const vite =
    (await readTextIfExists(path.join(cwd, "vite.config.ts"))) ??
    (await readTextIfExists(path.join(cwd, "vite.config.js"))) ??
    "";
  if (!vite) {
    return [];
  }
  if (!/minify\s*:\s*false/.test(vite)) {
    return [];
  }
  return [
    createFinding({
      id: "minify-off",
      severity: "warn",
      title: "Minify disabled in Vite config",
      evidence: "vite.config has minify: false",
      why: "Unminified production output is larger to download and parse.",
      fix: "Enable minify for production builds (default is esbuild).",
      fixSnippet: "build: { minify: 'esbuild' }",
      effort: "1 minute",
      impact: "medium",
      confidence: "verified",
    }),
  ];
}
