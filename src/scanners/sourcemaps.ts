import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { pathExists, readTextIfExists } from "../core/fs-walk.js";

const CONFIG_CANDIDATES = [
  "vite.config.ts",
  "vite.config.js",
  "vite.config.mjs",
  "next.config.js",
  "next.config.mjs",
  "next.config.ts",
  "webpack.config.js",
  "webpack.config.ts",
  "webpack.config.mjs",
  "rollup.config.js",
  "astro.config.mjs",
  "astro.config.ts",
];

function looksLikeProdSourcemap(source: string): boolean {
  if (/sourcemap\s*:\s*['"]inline['"]/i.test(source)) {
    return true;
  }
  if (/sourcemap\s*:\s*true/i.test(source)) {
    return true;
  }
  if (/productionSourceMap\s*:\s*true/i.test(source)) {
    return true;
  }
  if (/devtool\s*:\s*['"]source-map['"]/i.test(source)) {
    return true;
  }
  if (/devtool\s*:\s*['"]inline-source-map['"]/i.test(source)) {
    return true;
  }
  return false;
}

export async function scanSourceMaps(cwd: string): Promise<Finding[]> {
  const findings: Finding[] = [];

  for (const file of CONFIG_CANDIDATES) {
    const full = path.join(cwd, file);
    if (!(await pathExists(full))) {
      continue;
    }
    const source = await readTextIfExists(full);
    if (!source || !looksLikeProdSourcemap(source)) {
      continue;
    }
    findings.push(
      createFinding({
        id: `sourcemap-${file}`,
        severity: "warn",
        title: "Source maps enabled in build config",
        evidence: `${file} appears to enable sourcemaps for production builds`,
        fix: "Disable production sourcemaps (or upload them privately) to speed minify/upload steps.",
        savingsMs: 6_000,
      }),
    );
  }

  return findings;
}
