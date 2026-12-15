/**
 * Extract a listening port from common dev-server log lines.
 * Bun/Deno/Vite/Next/webpack-dev-server styles are covered.
 */
export function detectPortFromOutput(chunk: string): number | null {
  const patterns = [
    /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|[\w.-]+):(\d{2,5})/i,
    /(?:localhost|127\.0\.0\.1|0\.0\.0\.0):(\d{2,5})/i,
    /(?:local|network|local server|dev server|listening(?:\s+on)?|ready(?:\s+-)?(?:\s+started server on)?)[^\n]*?:(\d{2,5})/i,
    /(?:port)\s*[:=]?\s*(\d{2,5})/i,
    /Started server on .*:(\d{2,5})/i,
    /Bun\.serve.*port[:\s]+(\d{2,5})/i,
    /Deno\.serve.*:(\d{2,5})/i,
  ];

  for (const re of patterns) {
    const match = re.exec(chunk);
    if (!match?.[1]) {
      continue;
    }
    const port = Number(match[1]);
    if (Number.isInteger(port) && port > 0 && port <= 65535) {
      return port;
    }
  }
  return null;
}

export function waitForPort(
  getBuffer: () => string,
  options: { timeoutMs?: number; pollMs?: number; signal?: AbortSignal } = {},
): Promise<number> {
  const timeoutMs = options.timeoutMs ?? 60_000;
  const pollMs = options.pollMs ?? 100;
  const start = performance.now();

  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      if (options.signal?.aborted) {
        clearInterval(timer);
        reject(new Error("Port detection aborted"));
        return;
      }
      const port = detectPortFromOutput(getBuffer());
      if (port !== null) {
        clearInterval(timer);
        resolve(port);
        return;
      }
      if (performance.now() - start >= timeoutMs) {
        clearInterval(timer);
        reject(
          new Error(
            `Timed out waiting for the dev server port after ${String(timeoutMs)}ms. Ensure the server prints its URL/port.`,
          ),
        );
      }
    }, pollMs);
  });
}
