import { createFinding, type Finding } from "../core/finding.js";
import { readPackageJson } from "../core/package-json.js";

interface HeavyRule {
  name: string;
  id: string;
  alternative: string;
  savingsMs: number;
  severity: "critical" | "warn" | "info";
}

const HEAVY_RULES: HeavyRule[] = [
  {
    name: "moment",
    id: "heavy-moment",
    alternative: "Replace moment with dayjs or date-fns (tree-shakeable).",
    savingsMs: 8_000,
    severity: "warn",
  },
  {
    name: "lodash",
    id: "heavy-lodash",
    alternative: "Import lodash-es per-function or use native equivalents instead of full lodash.",
    savingsMs: 6_000,
    severity: "warn",
  },
  {
    name: "jquery",
    id: "heavy-jquery",
    alternative: "Remove jQuery and use native DOM APIs or a lighter framework helper.",
    savingsMs: 5_000,
    severity: "warn",
  },
  {
    name: "axios",
    id: "heavy-axios",
    alternative: "Consider fetch or a smaller client (ky/ofetch) if you only need basic HTTP.",
    savingsMs: 1_500,
    severity: "info",
  },
  {
    name: "rxjs",
    id: "heavy-rxjs",
    alternative: "Import individual rxjs operators or drop rxjs if unused in the critical path.",
    savingsMs: 4_000,
    severity: "info",
  },
  {
    name: "core-js",
    id: "heavy-corejs",
    alternative: "Rely on browserslist + modern targets instead of shipping full core-js.",
    savingsMs: 5_000,
    severity: "warn",
  },
];

export async function scanHeavyDeps(cwd: string): Promise<Finding[]> {
  const pkg = await readPackageJson(cwd);
  if (!pkg) {
    return [];
  }

  const deps = {
    ...pkg.dependencies,
    ...pkg.devDependencies,
  };

  const findings: Finding[] = [];
  for (const rule of HEAVY_RULES) {
    if (!(rule.name in deps)) {
      continue;
    }
    const version = deps[rule.name] ?? "unknown";
    findings.push(
      createFinding({
        id: rule.id,
        severity: rule.severity,
        title: `Heavy dependency: ${rule.name}`,
        evidence: `${rule.name}@${version} is listed in package.json`,
        fix: rule.alternative,
        savingsMs: rule.savingsMs,
      }),
    );
  }

  return findings;
}
