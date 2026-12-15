import { createFinding, type Finding } from "../core/finding.js";
import { readPackageJson } from "../core/package-json.js";
import type { ProjectContext } from "../core/project-context.js";

interface HeavyRule {
  name: string;
  id: string;
  why: string;
  alternative: string;
  snippet: string;
  effort: "1 minute" | "10 minutes" | "1 hour";
  impact: "high" | "medium" | "low";
  severity: "critical" | "warn" | "info";
}

const HEAVY_RULES: HeavyRule[] = [
  {
    name: "moment",
    id: "heavy-moment",
    why: "moment ships a large locale bundle and resists tree-shaking, inflating install and parse time.",
    alternative: "Replace moment with dayjs or date-fns.",
    snippet: "npm uninstall moment && npm install dayjs",
    effort: "10 minutes",
    impact: "high",
    severity: "warn",
  },
  {
    name: "lodash",
    id: "heavy-lodash",
    why: "Importing full lodash pulls many unused helpers into the dependency graph.",
    alternative: "Use lodash-es per-function imports or native equivalents.",
    snippet: "import debounce from 'lodash-es/debounce'",
    effort: "10 minutes",
    impact: "medium",
    severity: "warn",
  },
  {
    name: "jquery",
    id: "heavy-jquery",
    why: "jQuery adds parse/weight cost when native DOM APIs suffice.",
    alternative: "Remove jQuery and use native DOM APIs.",
    snippet: "npm uninstall jquery",
    effort: "1 hour",
    impact: "medium",
    severity: "warn",
  },
  {
    name: "core-js",
    id: "heavy-corejs",
    why: "Full core-js polyfills ship code modern browsers already provide.",
    alternative: "Trim polyfills via browserslist modern targets.",
    snippet: 'npx browserslist ">0.5%, not dead"',
    effort: "10 minutes",
    impact: "medium",
    severity: "warn",
  },
];

export async function scanHeavyDeps(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  const pkg = await readPackageJson(cwd);
  if (!pkg) {
    return [];
  }

  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const findings: Finding[] = [];
  for (const rule of HEAVY_RULES) {
    if (!(rule.name in deps)) {
      continue;
    }
    const version = deps[rule.name] ?? "unknown";
    const isProd = Boolean(pkg.dependencies?.[rule.name]);
    let impact = rule.impact;
    if (!isProd && ctx?.kind === "cli-library") {
      impact = "low";
    }
    findings.push(
      createFinding({
        id: rule.id,
        severity: rule.severity,
        title: `Heavy dependency: ${rule.name}`,
        evidence: `${rule.name}@${version} in ${isProd ? "dependencies" : "devDependencies"}`,
        why: rule.why,
        fix: rule.alternative,
        fixSnippet: rule.snippet,
        effort: rule.effort,
        impact,
        confidence: "verified",
      }),
    );
  }

  return findings;
}
