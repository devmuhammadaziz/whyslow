import { mkdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { execa } from "execa";

import { parseCpuProfiles, type PackageSelfTime } from "./cpuprofile.js";
import { installProcessGuards, registerChild, unregisterChild } from "./process-registry.js";
import { resolveProfiledInvocation } from "./profile-wrap.js";
import type { BuildSegment } from "./scripts.js";

export interface TimedStep {
  label: string;
  durationMs: number;
  exitCode: number;
  output: string;
}

export interface RunBuildResult {
  steps: TimedStep[];
  totalMs: number;
  exitCode: number;
  output: string;
  packages: PackageSelfTime[];
  profileDir: string;
  warnings: string[];
  /** Quiet informational lines (not warnings), e.g. CPU profiling skipped. */
  notes: string[];
  interrupted: boolean;
}

export interface RunBuildOptions {
  cwd: string;
  segments: BuildSegment[];
  env?: NodeJS.ProcessEnv;
  /**
   * When true, stream child stdout/stderr to stderr only so stdout stays
   * clean for `--json` machine output.
   */
  jsonMode?: boolean;
  /** Reserved: full uncollapsed child logs (default streams live as produced). */
  verbose?: boolean;
}

interface Killable {
  kill: (signal?: NodeJS.Signals) => boolean;
}

function withLocalBin(cwd: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const bin = path.join(cwd, "node_modules", ".bin");
  const pathKey = process.platform === "win32" ? "Path" : "PATH";
  const current = env[pathKey] ?? env["PATH"] ?? "";
  return {
    ...env,
    [pathKey]: `${bin}${path.delimiter}${current}`,
  };
}

async function createProfileDir(): Promise<string> {
  const dir = path.join(os.tmpdir(), `whyslow-cpu-${String(process.hrtime.bigint())}`);
  await mkdir(dir, { recursive: true });
  return dir;
}

/**
 * Run build segments with CPU profiling, streaming output and capturing logs.
 */
export async function runBuildSegments(options: RunBuildOptions): Promise<RunBuildResult> {
  installProcessGuards();
  const profileDir = await createProfileDir();
  const baseEnv = withLocalBin(options.cwd, {
    ...process.env,
    ...options.env,
  });

  const steps: TimedStep[] = [];
  let combinedOutput = "";
  let exitCode = 0;
  const state = { interrupted: false };
  let currentChild: Killable | null = null;
  const warnings: string[] = [];
  const notes: string[] = [];
  let anyProfiled = false;
  let anyNodeUnprofiled = false;
  let anyNonNode = false;
  let lastProfileReason: string | undefined;

  const onSignal = (signal: NodeJS.Signals): void => {
    state.interrupted = true;
    currentChild?.kill(signal);
  };

  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  const wallStart = performance.now();

  try {
    for (const segment of options.segments) {
      if (state.interrupted) {
        break;
      }

      const invocation = await resolveProfiledInvocation(segment.command, options.cwd, profileDir);
      if (invocation.reason) {
        lastProfileReason = invocation.reason;
      }
      if (invocation.kind === "profiled") {
        anyProfiled = true;
      } else if (invocation.kind === "node-unprofiled") {
        anyNodeUnprofiled = true;
      } else {
        anyNonNode = true;
      }

      // Note: --cpu-prof-dir cannot go in NODE_OPTIONS (Node rejects it).
      // Profiling attaches via CLI args on the resolved Node entrypoint only.
      const start = performance.now();
      const child = invocation.shell
        ? execa(invocation.file, {
            cwd: options.cwd,
            env: baseEnv,
            shell: true,
            reject: false,
            stdout: "pipe",
            stderr: "pipe",
          })
        : execa(invocation.file, invocation.args, {
            cwd: options.cwd,
            env: baseEnv,
            reject: false,
            stdout: "pipe",
            stderr: "pipe",
          });
      currentChild = child;
      registerChild(child);

      let output = "";
      const live = options.jsonMode ? process.stderr : process.stdout;
      child.stdout.on("data", (chunk: Buffer | string) => {
        const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
        output += text;
        live.write(text);
      });
      child.stderr.on("data", (chunk: Buffer | string) => {
        const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
        output += text;
        process.stderr.write(text);
      });

      const result = await child;
      unregisterChild(child);
      currentChild = null;

      const durationMs = performance.now() - start;
      const code = result.exitCode ?? 1;
      steps.push({
        label: segment.label,
        durationMs,
        exitCode: code,
        output,
      });
      combinedOutput += output;

      if (code !== 0) {
        exitCode = code;
        break;
      }
    }
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }

  const totalMs = performance.now() - wallStart;
  if (state.interrupted && exitCode === 0) {
    exitCode = 130;
  }

  const parsed = await parseCpuProfiles(profileDir, options.cwd, totalMs);

  if (anyProfiled) {
    warnings.push(...parsed.warnings);
    if (parsed.packages.length === 0 && parsed.warnings.length === 0) {
      warnings.push(
        lastProfileReason ??
          "Could not attach CPU profiling (need a resolvable local Node CLI). Dependency breakdown may be empty.",
      );
    }
  } else if (anyNodeUnprofiled) {
    warnings.push(
      lastProfileReason ??
        "Could not attach CPU profiling (need a resolvable local Node CLI). Dependency breakdown may be empty.",
    );
  } else if (anyNonNode) {
    notes.push(
      lastProfileReason
        ? `CPU profiling skipped: ${lastProfileReason}`
        : "CPU profiling skipped (not a Node command)",
    );
  }

  return {
    steps,
    totalMs,
    exitCode,
    output: combinedOutput,
    packages: parsed.packages,
    profileDir,
    warnings,
    notes,
    interrupted: state.interrupted,
  };
}

export async function cleanupProfileDir(profileDir: string): Promise<void> {
  try {
    await rm(profileDir, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup.
  }
}
