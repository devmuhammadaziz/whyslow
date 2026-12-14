import { execa } from "execa";
import pc from "picocolors";

import type { CommandOptions } from "./options.js";

export interface DoctorCheck {
  id: string;
  name: string;
  ok: boolean;
  required: boolean;
  detail: string;
}

export interface DoctorResultJson {
  ok: boolean;
  checks: DoctorCheck[];
}

export interface DoctorCommandOptions extends CommandOptions {
  exec?: typeof execa;
}

function useColor(): boolean {
  if (process.env["NO_COLOR"] !== undefined) {
    return false;
  }
  return process.stdout.isTTY;
}

function parseNodeMajor(version: string): number | null {
  const match = /^v?(\d+)\./.exec(version.trim());
  if (!match?.[1]) {
    return null;
  }
  const major = Number(match[1]);
  return Number.isFinite(major) ? major : null;
}

async function checkGit(exec: typeof execa): Promise<DoctorCheck> {
  try {
    const result = await exec("git", ["--version"], {
      reject: false,
      stdout: "pipe",
      stderr: "pipe",
    });
    if (result.exitCode === 0) {
      return {
        id: "git",
        name: "git",
        ok: true,
        required: true,
        detail: (result.stdout || result.stderr).trim() || "git available",
      };
    }
  } catch {
    // fall through
  }
  return {
    id: "git",
    name: "git",
    ok: false,
    required: true,
    detail: "git not found on PATH (needed for compare --git and commit metadata)",
  };
}

async function checkDocker(exec: typeof execa): Promise<DoctorCheck> {
  try {
    const which = await exec("docker", ["version", "--format", "{{.Client.Version}}"], {
      reject: false,
      stdout: "pipe",
      stderr: "pipe",
    });
    if (which.exitCode !== 0) {
      return {
        id: "docker",
        name: "docker",
        ok: false,
        required: false,
        detail: "docker CLI not found (optional; needed for `whyslow docker` timings)",
      };
    }
    const info = await exec("docker", ["info"], {
      reject: false,
      stdout: "pipe",
      stderr: "pipe",
    });
    if (info.exitCode === 0) {
      const version = which.stdout.trim() || "unknown";
      return {
        id: "docker",
        name: "docker",
        ok: true,
        required: false,
        detail: `Docker ${version} — daemon reachable`,
      };
    }
    return {
      id: "docker",
      name: "docker",
      ok: false,
      required: false,
      detail: "Docker CLI found but daemon not running — start Docker Desktop",
    };
  } catch {
    return {
      id: "docker",
      name: "docker",
      ok: false,
      required: false,
      detail: "docker not available (optional)",
    };
  }
}

function checkNode(): DoctorCheck {
  const version = process.version;
  const major = parseNodeMajor(version);
  const ok = major !== null && major >= 20;
  return {
    id: "node",
    name: "node",
    ok,
    required: true,
    detail: ok
      ? `${version} (requires >=20)`
      : `${version} — Node 20+ required (found major ${String(major ?? "?")})`,
  };
}

function printReport(result: DoctorResultJson): void {
  const color = useColor();
  console.log("");
  console.log(color ? pc.bold("whyslow doctor") : "whyslow doctor");
  console.log("Read-only checks. Writes nothing.");
  console.log("");
  for (const check of result.checks) {
    const mark = check.ok ? "ok" : check.required ? "FAIL" : "warn";
    const tagged = !color
      ? `[${mark}]`
      : check.ok
        ? pc.green(`[${mark}]`)
        : check.required
          ? pc.red(`[${mark}]`)
          : pc.yellow(`[${mark}]`);
    console.log(`${tagged} ${check.name.padEnd(8, " ")} ${check.detail}`);
  }
  console.log("");
  if (result.ok) {
    console.log(color ? pc.green("Ready.") : "Ready.");
  } else {
    console.log(
      color
        ? pc.red("Fix required checks above, then re-run `whyslow doctor`.")
        : "Fix required checks above, then re-run `whyslow doctor`.",
    );
  }
}

/**
 * Environment health check. Intentionally writes no files.
 */
export async function runDoctor(options: DoctorCommandOptions = {}): Promise<DoctorResultJson> {
  const exec = options.exec ?? execa;
  const checks: DoctorCheck[] = [checkNode(), await checkGit(exec), await checkDocker(exec)];
  const ok = checks.filter((c) => c.required).every((c) => c.ok);
  const result: DoctorResultJson = { ok, checks };

  process.exitCode = ok ? 0 : 1;
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    printReport(result);
  }
  return result;
}
