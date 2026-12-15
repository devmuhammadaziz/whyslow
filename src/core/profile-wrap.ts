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
    return { file: command, args: [], shell: true, profiled: false, kind: "non-node" };
  }
  const rest = tokens.slice(1);
  const profArgs = ["--cpu-prof", `--cpu-prof-dir=${profileDir}`];
  const tool = headTool(head);

  if (
    tool === "bun" ||
    tool === "deno" ||
    tool === "python" ||
    tool === "python3" ||
    tool === "go" ||
    tool === "cargo" ||
    tool === "ruby" ||
    tool === "php"
  ) {
    return { file: command, args: [], shell: true, profiled: false, kind: "non-node" };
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

  // Package managers are Node-based but we cannot wrap --cpu-prof through them safely.
  if (tool === "npm" || tool === "npx" || tool === "pnpm" || tool === "yarn") {
    return {
      file: command,
      args: [],
      shell: true,
      profiled: false,
      kind: "node-unprofiled",
    };
  }

  return { file: command, args: [], shell: true, profiled: false, kind: "non-node" };
}
