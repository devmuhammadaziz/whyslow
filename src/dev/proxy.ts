import http from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import net from "node:net";
import type { Duplex } from "node:stream";

import type { RequestRecorder } from "./recorder.js";

export interface ProxyServer {
  port: number;
  url: string;
  server: Server;
  close: () => Promise<void>;
}

export interface StartProxyOptions {
  targetHost?: string;
  targetPort: number;
  /** Local proxy port. Use 0 to let the OS assign an ephemeral port. */
  listenPort: number;
  recorder: RequestRecorder;
}

function collectHeaders(req: IncomingMessage): http.OutgoingHttpHeaders {
  const headers: http.OutgoingHttpHeaders = { ...req.headers };
  delete headers["accept-encoding"];
  return headers;
}

function proxyHttp(
  req: IncomingMessage,
  res: ServerResponse,
  targetHost: string,
  targetPort: number,
  recorder: RequestRecorder,
): void {
  const start = performance.now();
  let ttfbMs: number | null = null;
  let sizeBytes = 0;

  const upstream = http.request(
    {
      protocol: "http:",
      hostname: targetHost,
      port: targetPort,
      path: req.url,
      method: req.method,
      headers: collectHeaders(req),
    },
    (upRes) => {
      ttfbMs = performance.now() - start;
      res.writeHead(upRes.statusCode ?? 502, upRes.headers);
      upRes.on("data", (chunk: Buffer | string) => {
        const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
        sizeBytes += buf.byteLength;
        res.write(buf);
      });
      upRes.on("end", () => {
        res.end();
        recorder.record({
          method: req.method ?? "GET",
          url: req.url ?? "/",
          status: upRes.statusCode ?? 0,
          ttfbMs: ttfbMs ?? performance.now() - start,
          totalMs: performance.now() - start,
          sizeBytes,
        });
      });
    },
  );

  upstream.on("error", (error) => {
    if (!res.headersSent) {
      res.writeHead(502, { "content-type": "text/plain" });
    }
    res.end(`whyslow proxy error: ${error.message}`);
  });

  req.pipe(upstream);
}

/**
 * Pass WebSocket (and other) upgrades through as raw TCP so HMR keeps working.
 */
function proxyUpgrade(
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  targetHost: string,
  targetPort: number,
): void {
  const upstream = net.connect(targetPort, targetHost);

  upstream.on("connect", () => {
    const lines = [`${req.method ?? "GET"} ${req.url ?? "/"} HTTP/1.1`];
    let sawHost = false;
    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined) {
        continue;
      }
      if (key.toLowerCase() === "host") {
        lines.push(`host: ${targetHost}:${String(targetPort)}`);
        sawHost = true;
        continue;
      }
      if (Array.isArray(value)) {
        for (const item of value) {
          lines.push(`${key}: ${item}`);
        }
      } else {
        lines.push(`${key}: ${value}`);
      }
    }
    if (!sawHost) {
      lines.push(`host: ${targetHost}:${String(targetPort)}`);
    }
    lines.push("", "");
    upstream.write(lines.join("\r\n"));
    if (head.length > 0) {
      upstream.write(head);
    }
    upstream.pipe(socket);
    socket.pipe(upstream);
  });

  upstream.on("error", () => {
    socket.destroy();
  });
  socket.on("error", () => {
    upstream.destroy();
  });
}

export async function startProxy(options: StartProxyOptions): Promise<ProxyServer> {
  const targetHost = options.targetHost ?? "127.0.0.1";
  const server = http.createServer((req, res) => {
    proxyHttp(req, res, targetHost, options.targetPort, options.recorder);
  });

  server.on("upgrade", (req, socket, head) => {
    proxyUpgrade(req, socket, head, targetHost, options.targetPort);
  });

  const tryListen = (port: number): Promise<void> =>
    new Promise((resolve, reject) => {
      const onError = (error: Error): void => {
        server.off("listening", onListening);
        reject(error);
      };
      const onListening = (): void => {
        server.off("error", onError);
        resolve();
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(port, "127.0.0.1");
    });

  try {
    await tryListen(options.listenPort);
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? String((error as { code?: unknown }).code)
        : "";
    // Port already in use → fall back to an ephemeral port so HMR still works.
    if (code === "EADDRINUSE" && options.listenPort !== 0) {
      await tryListen(0);
    } else {
      throw error;
    }
  }

  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : options.listenPort;

  return {
    port,
    url: `http://localhost:${String(port)}`,
    server,
    close: async () =>
      new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      }),
  };
}
