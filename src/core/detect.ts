import { access, readFile } from "node:fs/promises";
import path from "node:path";

import { z } from "zod";

export const packageManagerSchema = z.enum(["npm", "pnpm", "yarn", "bun"]);
export type PackageManager = z.infer<typeof packageManagerSchema>;

export const frameworkSchema = z.enum(["vite", "next", "webpack", "nuxt", "astro"]);
export type Framework = z.infer<typeof frameworkSchema>;

export const testRunnerSchema = z.enum(["vitest", "jest", "pytest"]);
export type TestRunner = z.infer<typeof testRunnerSchema>;

export const deployTargetSchema = z.enum(["vercel", "netlify", "fly", "railway"]);
export type DeployTarget = z.infer<typeof deployTargetSchema>;

export interface ProjectDetection {
  packageManager: PackageManager;
  frameworks: Framework[];
  testRunners: TestRunner[];
  hasDockerfile: boolean;
  deployTargets: DeployTarget[];
}

const packageJsonSchema = z
  .object({
    dependencies: z.record(z.string()).optional(),
    devDependencies: z.record(z.string()).optional(),
    scripts: z.record(z.string()).optional(),
  })
  .passthrough();

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readPackageJson(cwd: string): Promise<z.infer<typeof packageJsonSchema> | null> {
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

function dependencyNames(pkg: z.infer<typeof packageJsonSchema> | null): Set<string> {
  if (!pkg) {
    return new Set();
  }
  return new Set([
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.devDependencies ?? {}),
  ]);
}

export async function detectPackageManager(cwd = process.cwd()): Promise<PackageManager> {
  if ((await exists(path.join(cwd, "bun.lockb"))) || (await exists(path.join(cwd, "bun.lock")))) {
    return "bun";
  }
  if (await exists(path.join(cwd, "pnpm-lock.yaml"))) {
    return "pnpm";
  }
  if (await exists(path.join(cwd, "yarn.lock"))) {
    return "yarn";
  }
  if (await exists(path.join(cwd, "package-lock.json"))) {
    return "npm";
  }
  return "npm";
}

export async function detectFrameworks(cwd = process.cwd()): Promise<Framework[]> {
  const pkg = await readPackageJson(cwd);
  const deps = dependencyNames(pkg);
  const found: Framework[] = [];

  const checks: Array<{ name: Framework; files: string[]; packages: string[] }> = [
    {
      name: "next",
      files: ["next.config.js", "next.config.mjs", "next.config.ts"],
      packages: ["next"],
    },
    {
      name: "nuxt",
      files: ["nuxt.config.js", "nuxt.config.ts", "nuxt.config.mjs"],
      packages: ["nuxt"],
    },
    {
      name: "astro",
      files: ["astro.config.js", "astro.config.mjs", "astro.config.ts"],
      packages: ["astro"],
    },
    {
      name: "vite",
      files: ["vite.config.js", "vite.config.ts", "vite.config.mjs"],
      packages: ["vite"],
    },
    {
      name: "webpack",
      files: ["webpack.config.js", "webpack.config.ts", "webpack.config.mjs"],
      packages: ["webpack"],
    },
  ];

  for (const check of checks) {
    const hasFile = (await Promise.all(check.files.map((f) => exists(path.join(cwd, f))))).some(
      Boolean,
    );
    const hasPkg = check.packages.some((p) => deps.has(p));
    if (hasFile || hasPkg) {
      found.push(check.name);
    }
  }

  return found;
}

export async function detectTestRunners(cwd = process.cwd()): Promise<TestRunner[]> {
  const pkg = await readPackageJson(cwd);
  const deps = dependencyNames(pkg);
  const found: TestRunner[] = [];

  if (
    deps.has("vitest") ||
    (await exists(path.join(cwd, "vitest.config.ts"))) ||
    (await exists(path.join(cwd, "vitest.config.js"))) ||
    (await exists(path.join(cwd, "vitest.config.mjs")))
  ) {
    found.push("vitest");
  }

  if (
    deps.has("jest") ||
    (await exists(path.join(cwd, "jest.config.js"))) ||
    (await exists(path.join(cwd, "jest.config.ts"))) ||
    (await exists(path.join(cwd, "jest.config.mjs")))
  ) {
    found.push("jest");
  }

  if (
    (await exists(path.join(cwd, "pytest.ini"))) ||
    (await exists(path.join(cwd, "pyproject.toml"))) ||
    (await exists(path.join(cwd, "conftest.py")))
  ) {
    found.push("pytest");
  }

  return found;
}

export async function detectDockerfile(cwd = process.cwd()): Promise<boolean> {
  return (
    (await exists(path.join(cwd, "Dockerfile"))) ||
    (await exists(path.join(cwd, "dockerfile"))) ||
    (await exists(path.join(cwd, "Dockerfile.dev")))
  );
}

export async function detectDeployTargets(cwd = process.cwd()): Promise<DeployTarget[]> {
  const found: DeployTarget[] = [];

  if ((await exists(path.join(cwd, "vercel.json"))) || (await exists(path.join(cwd, ".vercel")))) {
    found.push("vercel");
  }
  if (
    (await exists(path.join(cwd, "netlify.toml"))) ||
    (await exists(path.join(cwd, ".netlify")))
  ) {
    found.push("netlify");
  }
  if ((await exists(path.join(cwd, "fly.toml"))) || (await exists(path.join(cwd, ".fly")))) {
    found.push("fly");
  }
  if (
    (await exists(path.join(cwd, "railway.json"))) ||
    (await exists(path.join(cwd, "railway.toml"))) ||
    (await exists(path.join(cwd, ".railway")))
  ) {
    found.push("railway");
  }

  return found;
}

export async function detectProject(cwd = process.cwd()): Promise<ProjectDetection> {
  const [packageManager, frameworks, testRunners, hasDockerfile, deployTargets] = await Promise.all(
    [
      detectPackageManager(cwd),
      detectFrameworks(cwd),
      detectTestRunners(cwd),
      detectDockerfile(cwd),
      detectDeployTargets(cwd),
    ],
  );

  return {
    packageManager,
    frameworks,
    testRunners,
    hasDockerfile,
    deployTargets,
  };
}
