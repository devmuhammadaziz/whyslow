import http from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { startProxy, type ProxyServer } from "../src/dev/proxy.js";
import { RequestRecorder } from "../src/dev/recorder.js";

async function listen(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
): Promise<{ server: http.Server; port: number }> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve();
    });
  });
  const address = server.address() as AddressInfo;
  return { server, port: address.port };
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

describe("dev proxy", () => {
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closers.length > 0) {
      const close = closers.pop();
      if (close) {
        await close();
      }
    }
  });

  it("forwards requests and records timing metrics", async () => {
    const upstream = await listen((req, res) => {
      if (req.url?.startsWith("/api/users/")) {
        setTimeout(() => {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
        }, 25);
        return;
      }
      res.writeHead(404);
      res.end("nope");
    });
    closers.push(async () => closeServer(upstream.server));

    const recorder = new RequestRecorder();
    const proxy: ProxyServer = await startProxy({
      targetPort: upstream.port,
      listenPort: 0,
      recorder,
    });
    closers.push(async () => proxy.close());

    const response = await fetch(`${proxy.url}/api/users/42`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });

    const stats = recorder.stats();
    expect(stats).toHaveLength(1);
    expect(stats[0]?.pattern).toBe("/api/users/:id");
    expect(stats[0]?.method).toBe("GET");
    expect(stats[0]?.averageMs).toBeGreaterThanOrEqual(20);
    expect(stats[0]?.count).toBe(1);
  });

  it("passes through WebSocket upgrades", async () => {
    const upstream = http.createServer((_req, res) => {
      res.writeHead(200);
      res.end("ok");
    });
    upstream.on("upgrade", (_req, socket, head) => {
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
      );
      if (head.length) {
        socket.write(head);
      }
      socket.write("pong");
      socket.end();
    });
    await new Promise<void>((resolve) => {
      upstream.listen(0, "127.0.0.1", () => {
        resolve();
      });
    });
    const upPort = (upstream.address() as AddressInfo).port;
    closers.push(async () => closeServer(upstream));

    const recorder = new RequestRecorder();
    const proxy = await startProxy({
      targetPort: upPort,
      listenPort: 0,
      recorder,
    });
    closers.push(async () => proxy.close());

    const got = await new Promise<string>((resolve, reject) => {
      const req = http.request({
        hostname: "127.0.0.1",
        port: proxy.port,
        path: "/hmr",
        method: "GET",
        headers: {
          host: `127.0.0.1:${String(proxy.port)}`,
          Connection: "Upgrade",
          Upgrade: "websocket",
          "Sec-WebSocket-Version": "13",
          "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
        },
      });
      req.on("upgrade", (_res, socket, head) => {
        let data = head.toString("utf8");
        socket.on("data", (chunk) => {
          data += chunk.toString("utf8");
        });
        socket.on("end", () => {
          resolve(data);
        });
        socket.on("error", reject);
        // Upstream may have already ended after writing the payload into `head`.
        if (socket.readableEnded || data.includes("pong")) {
          resolve(data);
        }
      });
      req.on("error", reject);
      req.end();
    });

    expect(got).toContain("pong");
  });
});
