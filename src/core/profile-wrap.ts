import { access, readFile } from "node:fs/promises";
import path from "node:path";

import { tokenizeCommand } from "./tokenize.js";

export type ProfileKind = "profiled" | "node-unprofiled" | "non-node";

export interface ProfiledInvocation {
  file: string;
  args: string[];
  shell: boolean;
  profiled: boolean;
  kind: ProfileKind;
  reason?: string;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function isNodeBin(filePath: string): Promise<boolean> {
  if (!(await exists(filePath))) {
    return false;
  }
  try {
    const head = await readFile(filePath, "utf8");
    const firstLine = head.split("\n")[0] ?? "";
    return firstLine.includes("node") || head.includes("require(") || head.includes("import ");
  } catch {
    return false;
  }
}

function headTool(head: string): string {
  return path.basename(head).toLowerCase();
}

const NON_NODE = new Set(["bun", "deno", "python", "python3", "go", "cargo", "ruby", "php"]);

/**
 * Map a package script / pm command to a local Node CLI we can wrap with --cpu-prof.
 */
async function resolveLocalNodeCli(cwd: string, tool: string): Promise<string | null> {
  const candidates = [
    path.join(cwd, "node_modules", ".bin", tool),
    path.join(cwd, "node_modules", tool, "dist", "bin", `${tool}.js`),
    path.join(cwd, "node_modules", tool, "dist", "bin", tool),
    path.join(cwd, "node_modules", "next", "dist", "bin", "next"),
    path.join(cwd, "node_modules", "vite", "bin", "vite.js"),
    path.join(cwd, "node_modules", "webpack", "bin", "webpack.js"),
    path.join(cwd, "node_modules", "typescript", "bin", "tsc"),
  ];
  for (const c of candidates) {
    if (await isNodeBin(c)) {
      return c;
    }
  }
  return null;
}

async function scriptFromPackage(cwd: string, scriptName: string): Promise<string | null> {
  try {
    const raw = await readFile(path.join(cwd, "package.json"), "utf8");
    const pkg = JSON.parse(raw) as { scripts?: Record<string, string> };
    return pkg.scripts?.[scriptName] ?? null;
  } catch {
    return null;
  }
}

/**
 * Prefer `node --cpu-prof ... local-bin args` so profiling works
 * (--cpu-prof is not allowed in NODE_OPTIONS).
 */
export async function resolveProfiledInvocation(
  command: string,
  cwd: string,
  profileDir: string,
): Promise<ProfiledInvocation> {
  const tokens = tokenizeCommand(command);
  const head = tokens[0];
  if (!head) {
    return {
      file: command,
      args: [],
      shell: true,
      profiled: false,
      kind: "non-node",
      reason: "empty command",
    };
  }
  const rest = tokens.slice(1);
  const profArgs = ["--cpu-prof", `--cpu-prof-dir=${profileDir}`];
  const tool = headTool(head);

  if (NON_NODE.has(tool)) {
    return {
      file: command,
      args: [],
      shell: true,
      profiled: false,
      kind: "non-node",
      reason: `${tool} is not a Node command`,
    };
  }

  if (head === "node" || head === process.execPath) {
    return {
      file: process.execPath,
      args: [...profArgs, ...rest],
      shell: false,
      profiled: true,
      kind: "profiled",
    };
  }

  const localBin = path.join(cwd, "node_modules", ".bin", head);
  if (await isNodeBin(localBin)) {
    return {
      file: process.execPath,
      args: [...profArgs, localBin, ...rest],
      shell: false,
      profiled: true,
      kind: "profiled",
    };
  }

  // npm/pnpm/yarn/turbo run <script> → unwrap to the real Node CLI when possible
  if (tool === "npm" || tool === "npx" || tool === "pnpm" || tool === "yarn" || tool === "turbo") {
    let scriptName = "build";
    if (rest.includes("run")) {
      const i = rest.indexOf("run");
      scriptName = rest[i + 1] ?? "build";
    } else if (tool === "turbo" && rest[0] === "run") {
      scriptName = rest[1] ?? "build";
    } else if (rest[0] === "build") {
      scriptName = "build";
    }

    const script = (await scriptFromPackage(cwd, scriptName)) ?? "";
    const scriptTokens = tokenizeCommand(script);
    const scriptHead = scriptTokens[0] ? headTool(scriptTokens[0]) : "";
    const underlying =
      scriptHead && !NON_NODE.has(scriptHead) ? await resolveLocalNodeCli(cwd, scriptHead) : null;

    if (underlying) {
      return {
        file: process.execPath,
        args: [...profArgs, underlying, ...scriptTokens.slice(1)],
        shell: false,
        profiled: true,
        kind: "profiled",
      };
    }

    return {
      file: command,
      args: [],
      shell: true,
      profiled: false,
      kind: "node-unprofiled",
      reason: `Could not resolve ${tool} → ${scriptHead || scriptName} to a local Node CLI for --cpu-prof (turbo/next workers may still be unprofiled)`,
    };
  }

  return {
    file: command,
    args: [],
    shell: true,
    profiled: false,
    kind: "non-node",
    reason: `Unrecognized command head "${head}"`,
  };
}
