import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { runDoctor } from "../src/commands/doctor.js";
import { hasWelcomed, markWelcomed, maybeShowWelcome, printWelcome } from "../src/ui/welcome.js";

describe("runDoctor", () => {
  it("reports node/git/docker and writes nothing", async () => {
    const exec = vi.fn((file: string, args: string[] = []) => {
      if (file === "git") {
        return Promise.resolve({
          exitCode: 0,
          stdout: "git version 2.50.0",
          stderr: "",
        });
      }
      if (file === "docker" && args[0] === "version") {
        return Promise.resolve({ exitCode: 0, stdout: "27.0.0", stderr: "" });
      }
      if (file === "docker" && args[0] === "info") {
        return Promise.resolve({ exitCode: 1, stdout: "", stderr: "Cannot connect" });
      }
      return Promise.resolve({ exitCode: 1, stdout: "", stderr: "" });
    });

    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runDoctor({
        json: true,
        exec: exec as unknown as typeof import("execa").execa,
      });
      expect(result.checks.map((c) => c.id)).toEqual(["node", "git", "docker"]);
      expect(result.checks.find((c) => c.id === "node")?.ok).toBe(true);
      expect(result.checks.find((c) => c.id === "git")?.ok).toBe(true);
      expect(result.checks.find((c) => c.id === "docker")?.ok).toBe(false);
      expect(result.ok).toBe(true);
      expect(exec).toHaveBeenCalled();
    } finally {
      console.log = original;
    }
  });

  it("fails when git is missing", async () => {
    const exec = vi.fn(() => Promise.resolve({ exitCode: 1, stdout: "", stderr: "not found" }));
    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runDoctor({
        json: true,
        exec: exec as unknown as typeof import("execa").execa,
      });
      expect(result.checks.find((c) => c.id === "git")?.ok).toBe(false);
      expect(result.ok).toBe(false);
    } finally {
      console.log = original;
    }
  });
});

describe("welcome", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    delete process.env["WHYSLOW_CONFIG_DIR"];
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });

  it("persists a welcome marker under the config dir", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "whyslow-cfg-"));
    dirs.push(dir);
    process.env["WHYSLOW_CONFIG_DIR"] = dir;
    expect(await hasWelcomed()).toBe(false);
    await markWelcomed();
    expect(await hasWelcomed()).toBe(true);
  });

  it("maybeShowWelcome prints once then no-ops", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "whyslow-cfg-"));
    dirs.push(dir);
    process.env["WHYSLOW_CONFIG_DIR"] = dir;

    const lines: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => {
      lines.push(args.map(String).join(" "));
    };
    const argv = process.argv;
    try {
      process.argv = ["node", "whyslow"];
      await maybeShowWelcome();
      await maybeShowWelcome();
      expect(lines.join("\n")).toMatch(/Welcome to whyslow/);
      expect(lines.filter((l) => l.includes("Welcome to whyslow"))).toHaveLength(1);
      expect(await hasWelcomed()).toBe(true);
    } finally {
      console.log = original;
      process.argv = argv;
    }
  });

  it("printWelcome mentions doctor and local history", () => {
    const lines: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => {
      lines.push(args.map(String).join(" "));
    };
    try {
      printWelcome();
      const text = lines.join("\n");
      expect(text).toMatch(/doctor/i);
      expect(text).toMatch(/\.whyslow\/runs/);
    } finally {
      console.log = original;
    }
  });
});
