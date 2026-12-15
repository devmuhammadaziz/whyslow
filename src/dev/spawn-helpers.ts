import path from "node:path";

import { listListeningPorts } from "../core/listen-ports.js";
import { detectPortFromOutput } from "../core/port-detect.js";
import { unregisterChild } from "../core/process-registry.js";

export interface KillableChild {
  pid?: number;
  kill: (signal?: NodeJS.Signals) => boolean;
  stdout: { on: (event: "data", cb: (chunk: Buffer | string) => void) => void };
  stderr: { on: (event: "data", cb: (chunk: Buffer | string) => void) => void };
  onExit: (cb: (exitCode: number) => void) => void;
}

export function withLocalBin(cwd: string): NodeJS.ProcessEnv {
  const bin = path.join(cwd, "node_modules", ".bin");
  const pathKey = process.platform === "win32" ? "Path" : "PATH";
  const current = process.env[pathKey] ?? process.env["PATH"] ?? "";
  return {
    ...process.env,
    [pathKey]: `${bin}${path.delimiter}${current}`,
  };
}

export function forceKill(child: KillableChild | null): void {
  if (!child) {
    return;
  }
  try {
    if (typeof child.pid === "number" && child.pid > 0 && process.platform !== "win32") {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        child.kill("SIGTERM");
      }
    } else {
      child.kill("SIGTERM");
    }
  } catch {
    // already dead
  }
  try {
    child.kill("SIGKILL");
  } catch {
    // ignore
  }
  unregisterChild(child);
}

export async function resolveTargetPort(input: {
  logBuffer: () => string;
  childPid?: number;
  timeoutMs: number;
  signal: AbortSignal;
}): Promise<number> {
  const deadline = performance.now() + input.timeoutMs;
  while (performance.now() < deadline) {
    if (input.signal.aborted) {
      throw new Error("Port detection aborted");
    }
    const fromLogs = detectPortFromOutput(input.logBuffer());
    if (fromLogs !== null) {
      return fromLogs;
    }
    if (input.childPid) {
      const ports = await listListeningPorts(input.childPid);
      const first = ports[0];
      if (first !== undefined) {
        return first;
      }
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(
    `Timed out waiting for the dev server port after ${String(input.timeoutMs)}ms. ` +
      "Ensure the server prints its URL/port, or pass an explicit port via your dev script.",
  );
}
