import { readFile } from "node:fs/promises";
import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { readTextIfExists, walkFiles } from "../core/fs-walk.js";
import { readPackageJson } from "../core/package-json.js";
import type { ProjectContext } from "../core/project-context.js";
import { shouldIgnoreRelative } from "../core/scan-ignore.js";

import { scanTestsImportApp } from "./test-app-imports.js";

/** Fonts, polyfills, type-aware ESLint, prettier-on-dist, next/image. */
export async function scanLintAndFonts(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  const findings: Finding[] = [];
  findings.push(...(await scanFonts(cwd, ctx)));
  findings.push(...(await scanPolyfills(cwd, ctx)));
  findings.push(...(await scanEslintTypeAware(cwd)));
  findings.push(...(await scanPrettierOnDist(cwd)));
  findings.push(...(await scanMissingImageOpt(cwd, ctx)));
  findings.push(...(await scanTestsImportApp(cwd, ctx)));
  return findings;
}

async function scanFonts(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  if (ctx?.kind === "cli-library" || ctx?.kind === "api") {
    return [];
  }
  const htmlFiles = await walkFiles(cwd, {
    maxDepth: 5,
    extensions: new Set([".html", ".tsx", ".jsx"]),
    projectRoot: cwd,
    ...(ctx?.ignore ? { ignore: ctx.ignore } : {}),
  });
  const issues: string[] = [];
  let usesNextFont = false;
  for (const file of htmlFiles.slice(0, 80)) {
    const rel = path.relative(cwd, file);
    if (shouldIgnoreRelative(rel, ctx?.ignore ?? {})) {
      continue;
    }
    let raw = "";
    try {
      raw = await readFile(file, "utf8");
    } catch {
      continue;
    }
    if (/from\s+['"]next\/font/.test(raw)) {
      usesNextFont = true;
    }
    if (/fonts\.googleapis\.com/i.test(raw) && !/display=swap/i.test(raw)) {
      issues.push(`${rel}: Google Fonts without display=swap`);
    }
    if (/@font-face/i.test(raw) && /\.(ttf|otf)\b/i.test(raw) && !/\.(woff2?)\b/i.test(raw)) {
      issues.push(`${rel}: @font-face without woff2`);
    }
  }
  const pkg = await readPackageJson(cwd);
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  if ("next" in deps && issues.some((i) => i.includes("Google Fonts")) && !usesNextFont) {
    issues.push("Next.js app loads Google Fonts via <link> instead of next/font");
  }
  if (issues.length === 0) {
    return [];
  }
  return [
    createFinding({
      id: "unoptimized-fonts",
      severity: "info",
      title: "Unoptimized font loading",
      evidence: issues.slice(0, 5).join("; "),
      why: "Blocking or oversized fonts delay text render and inflate page weight.",
      fix: "Use font-display: swap / next/font, and prefer woff2.",
      fixSnippet: "import { Inter } from 'next/font/google'",
      effort: "10 minutes",
      impact: "medium",
      confidence: "heuristic",
    }),
  ];
}

async function scanPolyfills(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  const pkg = await readPackageJson(cwd);
  if (!pkg) {
    return [];
  }
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  if (!("core-js" in deps) && !("polyfill-library" in deps) && !("@babel/polyfill" in deps)) {
    return [];
  }
  let browsers = (await readTextIfExists(path.join(cwd, ".browserslistrc"))) ?? "";
  if (!browsers) {
    const bl = pkg["browserslist"];
    if (typeof bl === "string") {
      browsers = bl;
    } else if (Array.isArray(bl)) {
      browsers = bl.filter((x): x is string => typeof x === "string").join(",");
    }
  }
  const name =
    "core-js" in deps
      ? "core-js"
      : "@babel/polyfill" in deps
        ? "@babel/polyfill"
        : "polyfill-library";
  return [
    createFinding({
      id: "unnecessary-polyfills",
      severity: "warn",
      title: "Polyfills may be unnecessary for modern browserslist",
      evidence: `${name} present; browserslist=${browsers || "(default / unset)"}`,
      why: "Shipping full polyfill packs for modern targets adds parse/download cost.",
      fix: "Tighten polyfills to your browserslist or remove unused core-js entry imports.",
      fixSnippet: 'npx browserslist ">0.5%, not dead, not op_mini all"',
      effort: "10 minutes",
      impact: ctx?.kind === "web-app" ? "medium" : "low",
      confidence: "heuristic",
    }),
  ];
}

async function scanEslintTypeAware(cwd: string): Promise<Finding[]> {
  const candidates = [
    "eslint.config.js",
    "eslint.config.mjs",
    "eslint.config.ts",
    ".eslintrc.cjs",
    ".eslintrc.js",
    ".eslintrc.json",
  ];
  for (const name of candidates) {
    const raw = await readTextIfExists(path.join(cwd, name));
    if (!raw) {
      continue;
    }
    const typeAware =
      /parserOptions\s*:\s*\{[^}]*project\s*:/s.test(raw) ||
      /projectService\s*:\s*true/.test(raw) ||
      /@typescript-eslint\/.*?type-checked/.test(raw);
    if (!typeAware) {
      return [];
    }
    const scoped =
      /files\s*:\s*\[[^\]]*(src|app)/.test(raw) ||
      /ignores\s*:\s*\[[^\]]*(test|spec|dist)/.test(raw);
    if (scoped) {
      return [];
    }
    return [
      createFinding({
        id: "eslint-type-aware-everything",
        severity: "warn",
        title: "Type-aware ESLint appears enabled project-wide",
        evidence: `${name} enables parserOptions.project / type-checked rules without narrow files/ignores`,
        why: "Type-aware lint on the whole tree re-typechecks many files and dominates CI lint time.",
        fix: "Limit type-checked rules to src/ and ignore tests/dist.",
        fixSnippet: "files: ['src/**/*.{ts,tsx}'], ignores: ['**/*.test.ts', 'dist/**']",
        effort: "10 minutes",
        impact: "medium",
        confidence: "heuristic",
      }),
    ];
  }
  return [];
}

async function scanPrettierOnDist(cwd: string): Promise<Finding[]> {
  const pkg = await readPackageJson(cwd);
  const scripts = pkg?.scripts ?? {};
  const hits: string[] = [];
  for (const [name, cmd] of Object.entries(scripts)) {
    if (/(prettier|eslint).*\b(dist|build|\.next)\b/.test(cmd) && !/--ignore|ignores/.test(cmd)) {
      hits.push(`${name}: ${cmd}`);
    }
  }
  const prettierIgnore = await readTextIfExists(path.join(cwd, ".prettierignore"));
  if (hits.length > 0 && prettierIgnore && /dist|\.next|build/.test(prettierIgnore)) {
    return [];
  }
  if (hits.length === 0) {
    return [];
  }
  return [
    createFinding({
      id: "lint-format-build-output",
      severity: "info",
      title: "Prettier/ESLint scripts may run on build output",
      evidence: hits.slice(0, 4).join("; "),
      why: "Formatting generated output wastes CI time and can fight the compiler.",
      fix: "Exclude dist/.next/build via .prettierignore / ESLint ignores.",
      fixSnippet: "dist\nbuild\n.next",
      effort: "1 minute",
      impact: "low",
      confidence: "heuristic",
    }),
  ];
}

async function scanMissingImageOpt(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  if (!ctx?.frameworks.includes("next")) {
    return [];
  }
  const files = await walkFiles(cwd, {
    maxDepth: 8,
    extensions: new Set([".tsx", ".jsx", ".ts", ".js"]),
    projectRoot: cwd,
    ignore: ctx.ignore,
  });
  let imgTag = 0;
  let nextImage = 0;
  for (const file of files.slice(0, 200)) {
    let raw = "";
    try {
      raw = await readFile(file, "utf8");
    } catch {
      continue;
    }
    if (/from\s+['"]next\/image['"]/.test(raw)) {
      nextImage += 1;
    }
    if (/<img\b/i.test(raw)) {
      imgTag += 1;
    }
  }
  if (imgTag === 0 || nextImage > 0) {
    return [];
  }
  return [
    createFinding({
      id: "missing-image-optimization",
      severity: "warn",
      title: "Next.js app uses <img> without next/image",
      evidence: `Found ${String(imgTag)} <img> usage(s) and no next/image imports in scanned sources`,
      why: "Unoptimized images skip automatic resizing/modern formats that next/image provides.",
      fix: "Replace hot-path <img> tags with next/image.",
      fixSnippet:
        "import Image from 'next/image'\n<Image src={src} alt=\"\" width={800} height={600} />",
      effort: "1 hour",
      impact: "medium",
      confidence: "heuristic",
    }),
  ];
}
