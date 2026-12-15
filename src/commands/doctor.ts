import { access, mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";

import { execa } from "execa";
import pc from "picocolors";

import { detectPackageManager } from "../core/detect.js";
import { withSchema } from "../core/schema.js";

import type { CommandOptions } from "./options.js";

export interface DoctorCheck {
  id: string;
  name: string;
  ok: boolean;
  required: boolean;
  detail: string;
}

export interface DoctorResultJson {
  schemaVersion: number;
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

async function whichOk(exec: typeof execa, bin: string): Promise<string | null> {
  try {
    const result = await exec(bin, ["--version"], {
      reject: false,
      stdout: "pipe",
      stderr: "pipe",
    });
    if (result.exitCode === 0) {
      return (result.stdout || result.stderr).trim().split(/\r?\n/)[0] ?? bin;
    }
  } catch {
    // missing
  }
  return null;
}

async function checkWritableWhyslow(cwd: string): Promise<DoctorCheck> {
  const dir = path.join(cwd, ".whyslow", ".doctor-write-test");
  try {
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, "ok.txt");
    await writeFile(file, "ok\n", "utf8");
    await access(file);
    await rm(dir, { recursive: true, force: true });
    return {
      id: "whyslow-dir",
      name: ".whyslow",
      ok: true,
      required: true,
      detail: "writable project .whyslow/ folder",
    };
  } catch {
    return {
      id: "whyslow-dir",
      name: ".whyslow",
      ok: false,
      required: true,
      detail: "cannot write .whyslow/ in this project (check permissions)",
    };
  }
}

function printReport(result: DoctorResultJson): void {
  const color = useColor();
  console.log("");
  console.log(color ? pc.bold("whyslow doctor") : "whyslow doctor");
  console.log("Read-only checks (except a tiny write probe under .whyslow/).");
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
    console.log(`${tagged} ${check.name.padEnd(12, " ")} ${check.detail}`);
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
  console.log("");
  console.log(color ? pc.bold("Next steps") : "Next steps");
  console.log("  1. Run `whyslow scan` for static slowdown findings.");
  console.log("  2. Run `whyslow build` to measure the real build bottleneck.");
  console.log("  3. Run `whyslow --help` for command examples.");
  console.log("");
}

/**
 * Environment health check. Does not persist runs; only probes .whyslow writability.
 */
export async function runDoctor(options: DoctorCommandOptions = {}): Promise<DoctorResultJson> {
  const exec = options.exec ?? execa;
  const cwd = options.cwd ?? process.cwd();
  const checks: DoctorCheck[] = [];

  const major = parseNodeMajor(process.version);
  checks.push({
    id: "node",
    name: "node",
    ok: major !== null && major >= 20,
    required: true,
    detail:
      major !== null && major >= 20
        ? `${process.version} (requires >=20)`
        : `${process.version} — Node 20+ required`,
  });

  const git = await whichOk(exec, "git");
  checks.push({
    id: "git",
    name: "git",
    ok: git !== null,
    required: true,
    detail: git ?? "git not found on PATH",
  });

  const pm = await detectPackageManager(cwd);
  const pmVersion = await whichOk(exec, pm);
  checks.push({
    id: "package-manager",
    name: "pkg",
    ok: pmVersion !== null,
    required: true,
    detail: pmVersion ? `${pm} — ${pmVersion}` : `${pm} not found on PATH`,
  });

  if (pm !== "bun") {
    const bun = await whichOk(exec, "bun");
    checks.push({
      id: "bun",
      name: "bun",
      ok: bun !== null,
      required: false,
      detail: bun ?? "bun not found (optional)",
    });
  }

  try {
    const dockerVer = await exec("docker", ["version", "--format", "{{.Client.Version}}"], {
      reject: false,
      stdout: "pipe",
      stderr: "pipe",
    });
    if (dockerVer.exitCode !== 0) {
      checks.push({
        id: "docker",
        name: "docker",
        ok: false,
        required: false,
        detail: "docker CLI not found (optional)",
      });
    } else {
      const info = await exec("docker", ["info"], {
        reject: false,
        stdout: "pipe",
        stderr: "pipe",
      });
      checks.push({
        id: "docker",
        name: "docker",
        ok: info.exitCode === 0,
        required: false,
        detail:
          info.exitCode === 0
            ? `Docker ${dockerVer.stdout.trim()} — daemon reachable`
            : "Docker CLI found but daemon not running — start Docker Desktop",
      });
    }
  } catch {
    checks.push({
      id: "docker",
      name: "docker",
      ok: false,
      required: false,
      detail: "docker not available (optional)",
    });
  }

  checks.push(await checkWritableWhyslow(cwd));

  const ok = checks.filter((c) => c.required).every((c) => c.ok);
  const result = withSchema({ ok, checks });

  process.exitCode = ok ? 0 : 1;
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    printReport(result);
  }
  return result;
}
