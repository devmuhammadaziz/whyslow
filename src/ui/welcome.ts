import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import pc from "picocolors";

const MARKER = "welcomed";

export function configDir(): string {
  if (process.env["WHYSLOW_CONFIG_DIR"]) {
    return process.env["WHYSLOW_CONFIG_DIR"];
  }
  const xdg = process.env["XDG_CONFIG_HOME"];
  if (xdg) {
    return path.join(xdg, "whyslow");
  }
  return path.join(os.homedir(), ".config", "whyslow");
}

function markerPath(): string {
  return path.join(configDir(), MARKER);
}

function shouldSkipWelcome(): boolean {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    return false;
  }
  const skip = new Set(["-h", "--help", "-V", "-v", "--version", "--json"]);
  if (args.some((a) => skip.has(a))) {
    return true;
  }
  // Subcommand help: whyslow build -h
  if (args.includes("-h") || args.includes("--help")) {
    return true;
  }
  return false;
}

export async function hasWelcomed(): Promise<boolean> {
  try {
    await readFile(markerPath(), "utf8");
    return true;
  } catch {
    return false;
  }
}

export async function markWelcomed(): Promise<void> {
  const dir = configDir();
  await mkdir(dir, { recursive: true });
  await writeFile(markerPath(), `${new Date().toISOString()}\n`, "utf8");
}

export function printWelcome(): void {
  const color = process.env["NO_COLOR"] === undefined && process.stdout.isTTY;
  const title = color ? pc.bold("Welcome to whyslow") : "Welcome to whyslow";
  console.log("");
  console.log(title);
  console.log("Find out WHY a project is slow — builds, tests, Docker, deploys.");
  console.log("");
  console.log("Quick start:");
  console.log("  whyslow              scan this project");
  console.log("  whyslow build        profile your build");
  console.log("  whyslow doctor       check Node / git / Docker");
  console.log("  whyslow --help       list every command");
  console.log("");
  console.log("History stays local in .whyslow/runs/ (never leaves your machine).");
  console.log("");
}

/**
 * Show a one-time welcome on first interactive use. Safe to call every launch.
 */
export async function maybeShowWelcome(): Promise<void> {
  if (shouldSkipWelcome()) {
    return;
  }
  if (await hasWelcomed()) {
    return;
  }
  printWelcome();
  try {
    await markWelcomed();
  } catch {
    // Non-fatal: still show welcome next time if we cannot persist.
  }
}
