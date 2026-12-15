import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { z } from "zod";

import { pathExists } from "./fs-walk.js";

const rcSchema = z.object({
  ignore: z.array(z.string()).default([]),
});

export type WhySlowRc = z.infer<typeof rcSchema>;

export async function loadWhySlowRc(cwd: string): Promise<WhySlowRc> {
  const file = path.join(cwd, ".whyslowrc.json");
  if (!(await pathExists(file))) {
    return { ignore: [] };
  }
  try {
    const raw = JSON.parse(await readFile(file, "utf8")) as unknown;
    const parsed = rcSchema.safeParse(raw);
    return parsed.success ? parsed.data : { ignore: [] };
  } catch {
    return { ignore: [] };
  }
}

export async function ignoreFinding(cwd: string, findingId: string): Promise<WhySlowRc> {
  const current = await loadWhySlowRc(cwd);
  if (!current.ignore.includes(findingId)) {
    current.ignore.push(findingId);
  }
  const file = path.join(cwd, ".whyslowrc.json");
  await writeFile(file, `${JSON.stringify(current, null, 2)}\n`, "utf8");
  return current;
}

export function filterIgnored<T extends { id: string }>(items: T[], ignore: string[]): T[] {
  if (ignore.length === 0) {
    return items;
  }
  const set = new Set(ignore);
  return items.filter((i) => !set.has(i.id));
}
