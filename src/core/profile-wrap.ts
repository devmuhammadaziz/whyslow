import { access, readFile } from "node:fs/promises";
import path from "node:path";

import { tokenizeCommand } from "./tokenize.js";

export interface ProfiledInvocation {
  file: string;
  args: string[];
  shell: boolean;
  profiled: boolean;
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

/**
 * Prefer `node --cpu-prof ... local-bin args` so profiling works
 * ( --cpu-prof is not allowed in NODE_OPTIONS ).
 */
export async function resolveProfiledInvocation(
  command: string,
  cwd: string,
  profileDir: string,
): Promise<ProfiledInvocation> {
  const tokens = tokenizeCommand(command);
  const head = tokens[0];
  if (!head) {
    return { file: command, args: [], shell: true, profiled: false };
  }
  const rest = tokens.slice(1);
  const profArgs = ["--cpu-prof", `--cpu-prof-dir=${profileDir}`];

  if (head === "node" || head === process.execPath) {
    return {
      file: process.execPath,
      args: [...profArgs, ...rest],
      shell: false,
      profiled: true,
    };
  }

  const localBin = path.join(cwd, "node_modules", ".bin", head);
  if (await isNodeBin(localBin)) {
    return {
      file: process.execPath,
      args: [...profArgs, localBin, ...rest],
      shell: false,
      profiled: true,
    };
  }

  // npx / npm: profile the npm CLI process (children may still show up if they are node).
  if (head === "npm" || head === "npx" || head === "pnpm" || head === "yarn" || head === "bun") {
    return { file: command, args: [], shell: true, profiled: false };
  }

  return { file: command, args: [], shell: true, profiled: false };
}
