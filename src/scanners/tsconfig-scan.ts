import { readFile } from "node:fs/promises";
import path from "node:path";

import { z } from "zod";

import { createFinding, type Finding } from "../core/finding.js";
import { pathExists } from "../core/fs-walk.js";
import type { ProjectContext } from "../core/project-context.js";

const tsconfigSchema = z
  .object({
    compilerOptions: z
      .object({
        incremental: z.boolean().optional(),
        skipLibCheck: z.boolean().optional(),
        composite: z.boolean().optional(),
      })
      .passthrough()
      .optional(),
    include: z.array(z.string()).optional(),
  })
  .passthrough();

function stripJsonComments(raw: string): string {
  return raw
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/,\s*([\]}])/g, "$1");
}

export async function scanTsconfig(
  cwd: string,
  ctx?: ProjectContext,
  measuredTypecheckMs?: number,
): Promise<Finding[]> {
  const filePath = path.join(cwd, "tsconfig.json");
  if (!(await pathExists(filePath))) {
    return [];
  }

  let parsed;
  try {
    const raw = await readFile(filePath, "utf8");
    parsed = tsconfigSchema.safeParse(JSON.parse(stripJsonComments(raw)) as unknown);
  } catch {
    return [];
  }
  if (!parsed.success) {
    return [];
  }

  const findings: Finding[] = [];
  const opts = parsed.data.compilerOptions ?? {};

  if (opts.incremental !== true && opts.composite !== true) {
    let impact: "high" | "medium" | "low" = "medium";
    let confidence: "measured" | "verified" | "heuristic" = "verified";
    if (typeof measuredTypecheckMs === "number") {
      confidence = "measured";
      impact = measuredTypecheckMs > 3000 ? "high" : "medium";
    } else if (ctx?.kind === "cli-library" || ctx?.kind === "small-site") {
      impact = "low";
    }
    findings.push(
      createFinding({
        id: "tsconfig-incremental-off",
        severity: impact === "high" ? "warn" : "info",
        title: "TypeScript incremental builds are off",
        evidence:
          typeof measuredTypecheckMs === "number"
            ? `tsconfig.json has incremental unset; tsc --noEmit measured ${String(Math.round(measuredTypecheckMs))}ms`
            : "tsconfig.json does not enable compilerOptions.incremental",
        why: "Without incremental, TypeScript rechecks more work on every run instead of reusing .tsbuildinfo.",
        fix: 'Set "incremental": true in tsconfig.json compilerOptions.',
        fixSnippet: '{\n  "compilerOptions": {\n    "incremental": true\n  }\n}',
        effort: "1 minute",
        impact,
        confidence,
      }),
    );
  }

  if (opts.skipLibCheck !== true) {
    findings.push(
      createFinding({
        id: "tsconfig-skipLibCheck-false",
        severity: "info",
        title: "skipLibCheck is not enabled",
        evidence:
          opts.skipLibCheck === false
            ? "compilerOptions.skipLibCheck is explicitly false"
            : "compilerOptions.skipLibCheck is unset (defaults to false)",
        why: "Typechecking every .d.ts file adds CPU time without catching most app bugs.",
        fix: 'Set "skipLibCheck": true unless you must typecheck all declaration files.',
        fixSnippet: '"skipLibCheck": true',
        effort: "1 minute",
        impact: "low",
        confidence: "verified",
      }),
    );
  }

  const include = parsed.data.include ?? [];
  const huge = include.some(
    (pattern) =>
      pattern === "**/*" ||
      pattern === "./**/*" ||
      pattern.includes("node_modules") ||
      pattern === "**",
  );
  if (huge || include.length >= 8) {
    findings.push(
      createFinding({
        id: "tsconfig-huge-include",
        severity: "warn",
        title: "tsconfig include is very broad",
        evidence: `include = ${JSON.stringify(include)}`,
        why: "Over-broad include globs force TypeScript to discover and parse files you never ship.",
        fix: 'Narrow include to "src" (and tests only when needed).',
        fixSnippet: '{\n  "include": ["src"]\n}',
        effort: "10 minutes",
        impact: "medium",
        confidence: "verified",
      }),
    );
  }

  return findings;
}
