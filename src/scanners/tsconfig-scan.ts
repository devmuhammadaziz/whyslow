import { readFile } from "node:fs/promises";
import path from "node:path";

import { z } from "zod";

import { createFinding, type Finding } from "../core/finding.js";
import { pathExists } from "../core/fs-walk.js";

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
    exclude: z.array(z.string()).optional(),
    files: z.array(z.string()).optional(),
  })
  .passthrough();

function stripJsonComments(raw: string): string {
  return raw
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/,\s*([\]}])/g, "$1");
}

export async function scanTsconfig(cwd: string): Promise<Finding[]> {
  const filePath = path.join(cwd, "tsconfig.json");
  if (!(await pathExists(filePath))) {
    return [];
  }

  let parsed;
  try {
    const raw = await readFile(filePath, "utf8");
    const json: unknown = JSON.parse(stripJsonComments(raw));
    parsed = tsconfigSchema.safeParse(json);
  } catch {
    return [];
  }
  if (!parsed.success) {
    return [];
  }

  const findings: Finding[] = [];
  const opts = parsed.data.compilerOptions ?? {};

  if (opts.incremental !== true && opts.composite !== true) {
    findings.push(
      createFinding({
        id: "tsconfig-incremental-off",
        severity: "warn",
        title: "TypeScript incremental builds are off",
        evidence: "tsconfig.json does not enable compilerOptions.incremental",
        fix: 'Set "incremental": true (or use project references) to cache typecheck work.',
        savingsMs: 10_000,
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
        fix: 'Set "skipLibCheck": true unless you must typecheck all declaration files.',
        savingsMs: 5_000,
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
        fix: "Narrow include to src/ (and tests if needed) and exclude build output folders.",
        savingsMs: 8_000,
      }),
    );
  }

  return findings;
}
