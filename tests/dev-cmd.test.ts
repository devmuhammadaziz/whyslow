import http from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { WhySlowError } from "../src/core/errors.js";
import { detectPortFromOutput } from "../src/core/port-detect.js";
import {
  getRegisteredCount,
  killAllChildren,
  registerChild,
} from "../src/core/process-registry.js";
import { startProxy } from "../src/dev/proxy.js";
import { RequestRecorder } from "../src/dev/recorder.js";
import { runDev } from "../src/commands/dev.js";

async function listen(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
): Promise<{ server: http.Server; port: number }> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve();
    });
  });
  return { server, port: (server.address() as AddressInfo).port };
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });
  });
}

describe("whyslow dev edge cases", () => {
  const closers: Array<() => Promise<void>> = [];
  const dirs: string[] = [];

  afterEach(async () => {
    killAllChildren("SIGKILL");
    while (closers.length > 0) {
      const close = closers.pop();
      if (close) {
        await close();
      }
    }
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });

  it("detects Bun/Deno style port lines", () => {
    expect(detectPortFromOutput("Started server on http://0.0.0.0:3456")).toBe(3456);
    expect(detectPortFromOutput("Listening on http://127.0.0.1:8787")).toBe(8787);
  });

  it("times out and kills the child when no port appears in output", async () => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), "whyslow-dev-noport-"));
    dirs.push(cwd);
    await writeFile(
      path.join(cwd, "package.json"),
      JSON.stringify({
        name: "noport",
        scripts: {
          // Prints nothing about a port and just sleeps.
          dev: `${process.execPath} -e "setInterval(()=>{},1000)"`,
        },
      }),
    );

    const before = getRegisteredCount();
    await expect(runDev({ cwd, json: true, portTimeoutMs: 800 })).rejects.toBeInstanceOf(
      WhySlowError,
    );

    // Child must not remain registered after the failure path.
    expect(getRegisteredCount()).toBe(before);
  }, 15_000);

  it("falls back when preferred proxy listen port is already in use", async () => {
    const blocker = await listen((_req, res) => {
      res.end("busy");
    });
    closers.push(async () => closeServer(blocker.server));

    const upstream = await listen((_req, res) => {
      res.writeHead(200);
      res.end("ok");
    });
    closers.push(async () => closeServer(upstream.server));

    const recorder = new RequestRecorder();
    const proxy = await startProxy({
      targetPort: upstream.port,
      listenPort: blocker.port, // occupied → should fall back to ephemeral
      recorder,
    });
    closers.push(async () => proxy.close());

    expect(proxy.port).not.toBe(blocker.port);
    const res = await fetch(`${proxy.url}/`);
    expect(res.status).toBe(200);
  });

  it("honors --only route filter through the proxy", async () => {
    const upstream = await listen((req, res) => {
      res.writeHead(200);
      res.end(req.url ?? "/");
    });
    closers.push(async () => closeServer(upstream.server));

    const recorder = new RequestRecorder({ only: "/api" });
    const proxy = await startProxy({
      targetPort: upstream.port,
      listenPort: 0,
      recorder,
    });
    closers.push(async () => proxy.close());

    await fetch(`${proxy.url}/api/users`);
    await fetch(`${proxy.url}/about`);
    const stats = recorder.stats();
    expect(stats.every((s) => s.pattern.startsWith("/api"))).toBe(true);
    expect(stats).toHaveLength(1);
  });

  it("registers children so Ctrl+C cleanup can kill orphans", () => {
    const fake = {
      pid: process.pid,
      kill: () => true,
    };
    registerChild(fake);
    expect(getRegisteredCount()).toBeGreaterThan(0);
    killAllChildren("SIGTERM");
    expect(getRegisteredCount()).toBe(0);
  });
});
