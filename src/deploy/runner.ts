import path from "node:path";

import { execa } from "execa";

import { detectPhaseFromLine } from "../analyzers/deploy/parse.js";
import type { DeployPhaseName, DeployPlatform } from "../analyzers/deploy/types.js";

export interface DeployRunResult {
  output: string;
  totalMs: number;
  exitCode: number;
  timedLines: string[];
}

function withLocalBin(cwd: string): NodeJS.ProcessEnv {
  const bin = path.join(cwd, "node_modules", ".bin");
  const pathKey = process.platform === "win32" ? "Path" : "PATH";
  const current = process.env[pathKey] ?? process.env["PATH"] ?? "";
  return {
    ...process.env,
    [pathKey]: `${bin}${path.delimiter}${current}`,
  };
}

function formatStamp(elapsedMs: number, wall: Date): string {
  const hh = String(wall.getHours()).padStart(2, "0");
  const mm = String(wall.getMinutes()).padStart(2, "0");
  const ss = String(wall.getSeconds()).padStart(2, "0");
  const ms = String(wall.getMilliseconds()).padStart(3, "0");
  return `${hh}:${mm}:${ss}.${ms} +${String(Math.round(elapsedMs))}ms`;
}

/**
 * Run a deploy command, streaming timestamped lines and capturing output for phase parsing.
 */
export async function runDeployCommand(options: {
  cwd: string;
  commandParts: string[];
  platform: DeployPlatform;
  json?: boolean;
}): Promise<DeployRunResult> {
  const started = performance.now();
  const timedLines: string[] = [];
  let lineBuffer = "";

  const [file, ...args] = options.commandParts;
  if (!file) {
    return { output: "", totalMs: 0, exitCode: 1, timedLines: [] };
  }

  const child = execa(file, args, {
    cwd: options.cwd,
    env: withLocalBin(options.cwd),
    reject: false,
    stdout: "pipe",
    stderr: "pipe",
  });

  let currentPhase: DeployPhaseName | null = null;

  const handleChunk = (chunk: Buffer | string, stream: NodeJS.WriteStream): void => {
    const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
    lineBuffer += text;
    const parts = lineBuffer.split(/\r?\n/);
    lineBuffer = parts.pop() ?? "";
    for (const line of parts) {
      const elapsed = performance.now() - started;
      const wall = new Date();
      const stamped = `[${String(Math.round(elapsed))}ms] ${line}`;
      timedLines.push(stamped);
      const phase = detectPhaseFromLine(line, options.platform);
      if (phase && phase !== currentPhase) {
        currentPhase = phase;
      }
      if (!options.json) {
        stream.write(`[${formatStamp(elapsed, wall)}] ${line}\n`);
      }
    }
  };

  child.stdout.on("data", (chunk: Buffer | string) => {
    handleChunk(chunk, process.stdout);
  });
  child.stderr.on("data", (chunk: Buffer | string) => {
    handleChunk(chunk, process.stderr);
  });

  const onSignal = (signal: NodeJS.Signals): void => {
    child.kill(signal);
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  let result;
  try {
    result = await child;
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }

  if (lineBuffer.length > 0) {
    const elapsed = performance.now() - started;
    timedLines.push(`[${String(Math.round(elapsed))}ms] ${lineBuffer}`);
    if (!options.json) {
      process.stdout.write(`[${formatStamp(elapsed, new Date())}] ${lineBuffer}\n`);
    }
  }

  return {
    output: timedLines.join("\n"),
    totalMs: performance.now() - started,
    exitCode: result.exitCode ?? 1,
    timedLines,
  };
}
