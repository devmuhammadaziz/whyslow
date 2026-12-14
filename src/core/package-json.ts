import { access, readFile } from "node:fs/promises";
import path from "node:path";

import { z } from "zod";

export const packageJsonSchema = z
  .object({
    name: z.string().optional(),
    dependencies: z.record(z.string()).optional(),
    devDependencies: z.record(z.string()).optional(),
    scripts: z.record(z.string()).optional(),
  })
  .passthrough();

export type PackageJson = z.infer<typeof packageJsonSchema>;

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function readPackageJson(cwd: string): Promise<PackageJson | null> {
  const filePath = path.join(cwd, "package.json");
  if (!(await exists(filePath))) {
    return null;
  }
  try {
    const raw = await readFile(filePath, "utf8");
    const json: unknown = JSON.parse(raw);
    const parsed = packageJsonSchema.safeParse(json);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
