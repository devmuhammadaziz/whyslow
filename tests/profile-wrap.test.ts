import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { resolveProfiledInvocation } from "../src/core/profile-wrap.js";

describe("resolveProfiledInvocation", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });

  async function tempCwd(): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), "whyslow-prof-"));
    dirs.push(dir);
    return dir;
  }

  it("classifies bun and deno as non-node (skip profiling quietly)", async () => {
    const cwd = await tempCwd();
    const bun = await resolveProfiledInvocation("bun run build", cwd, "/tmp/p");
    expect(bun.kind).toBe("non-node");
    expect(bun.profiled).toBe(false);

    const deno = await resolveProfiledInvocation("deno task build", cwd, "/tmp/p");
    expect(deno.kind).toBe("non-node");
  });

  it("classifies npm as node-unprofiled", async () => {
    const cwd = await tempCwd();
    const npm = await resolveProfiledInvocation("npm run build", cwd, "/tmp/p");
    expect(npm.kind).toBe("node-unprofiled");
    expect(npm.profiled).toBe(false);
  });

  it("profiles local Node bins", async () => {
    const cwd = await tempCwd();
    const binDir = path.join(cwd, "node_modules", ".bin");
    await mkdir(binDir, { recursive: true });
    await writeFile(path.join(binDir, "vite"), "#!/usr/bin/env node\nconsole.log(1)\n", "utf8");
    const inv = await resolveProfiledInvocation("vite build", cwd, "/tmp/p");
    expect(inv.kind).toBe("profiled");
    expect(inv.profiled).toBe(true);
    expect(inv.args.some((a) => a.startsWith("--cpu-prof"))).toBe(true);
  });

  it("treats plain shell tools as non-node", async () => {
    const cwd = await tempCwd();
    const echo = await resolveProfiledInvocation("echo build", cwd, "/tmp/p");
    expect(echo.kind).toBe("non-node");
  });
});
