import { z } from "zod";

import type { CommandOptions } from "../commands/options.js";

export const globalOptionsSchema = z.object({
  json: z.boolean().optional(),
  only: z.string().optional(),
  run: z.boolean().optional(),
  runs: z.coerce.number().optional(),
  saveLogs: z.boolean().optional(),
  yes: z.boolean().optional(),
  includeTests: z.boolean().optional(),
  verbose: z.boolean().optional(),
  suggestions: z.enum(["default", "all"]).optional(),
  fixPlan: z.boolean().optional(),
  export: z.string().optional(),
});

export function passthroughArgs(): string[] {
  const idx = process.argv.indexOf("--");
  if (idx === -1) {
    return [];
  }
  return process.argv.slice(idx + 1);
}

export function toOptions(raw: unknown, extra: Partial<CommandOptions> = {}): CommandOptions {
  const parsed = globalOptionsSchema.parse(raw);
  const passthrough = passthroughArgs();
  return {
    ...(parsed.json ? { json: true } : {}),
    ...(parsed.only ? { only: parsed.only } : {}),
    ...(parsed.run ? { run: true } : {}),
    ...(parsed.runs !== undefined ? { runs: parsed.runs } : {}),
    ...(parsed.saveLogs ? { saveLogs: true } : {}),
    ...(parsed.yes ? { yes: true } : {}),
    ...(parsed.includeTests ? { includeTests: true } : {}),
    ...(parsed.verbose ? { verbose: true } : {}),
    ...(parsed.suggestions === "all" ? { suggestions: "all" as const } : {}),
    ...(parsed.fixPlan ? { fixPlan: true } : {}),
    ...(parsed.export === "prompt" ? { exportPrompt: true } : {}),
    ...(passthrough.length > 0 ? { passthrough } : {}),
    ...extra,
  };
}
