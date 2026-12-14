import path from "node:path";

import { execa } from "execa";

import { WhySlowError } from "../core/errors.js";
import { parseHmrFromChunk, type HmrEvent } from "../core/hmr.js";
import { saveRun } from "../core/history.js";
import { waitForPort } from "../core/port-detect.js";
import { resolveDevCommand } from "../core/scripts.js";
import { startDashboard } from "../dev/dashboard.js";
import { startProxy, type ProxyServer } from "../dev/proxy.js";
import { RequestRecorder } from "../dev/recorder.js";
import { createSessionSummary, formatFinalReport } from "../dev/session.js";

import type { CommandOptions } from "./options.js";

export interface DevCommandOptions extends CommandOptions {
  cwd?: string;
  passthrough?: string[];
  targetPort?: number;
  listenPort?: number;
  portTimeoutMs?: number;
}

export interface DevResultJson {
  proxyUrl: string;
  targetPort: number;
  durationMs: number;
  topRoutes: Array<{
    method: string;
    pattern: string;
    averageMs: number;
    p95Ms: number;
    slowCount: number;
    count: number;
  }>;
  suggestions: string[];
  requestCount: number;
  runId?: string;
}

interface KillableChild {
  kill: (signal?: NodeJS.Signals) => boolean;
  stdout: { on: (event: "data", cb: (chunk: Buffer | string) => void) => void };
  stderr: { on: (event: "data", cb: (chunk: Buffer | string) => void) => void };
  onExit: (cb: (exitCode: number) => void) => void;
}

function withLocalBin(cwd: string): NodeJS.ProcessEnv {
  const bin = path.join(cwd, "node_modules", ".bin");
  const pathKey = process.platform === "win32" ? "Path" : "PATH";
  const current = process.env[pathKey] ?? process.env["PATH"] ?? "";
  return {
    ...process.env,
    [pathKey]: `${bin}${path.delimiter}${current}`,
  };
}

function forceKill(child: KillableChild | null): void {
  if (!child) {
    return;
  }
  try {
    child.kill("SIGTERM");
  } catch {
    // already dead
  }
  try {
    child.kill("SIGKILL");
  } catch {
    // ignore
  }
}

/**
 * Start the project dev server behind a profiling reverse proxy.
 */
export async function runDev(options: DevCommandOptions = {}): Promise<DevResultJson> {
  const cwd = options.cwd ?? process.cwd();
  const { displayCommand, command } = await resolveDevCommand(cwd, options.passthrough ?? []);
  const recorder = new RequestRecorder({
    ...(options.only ? { only: options.only } : {}),
  });
  const hmrEvents: HmrEvent[] = [];
  const startedAt = performance.now();
  let logBuffer = "";
  let child: KillableChild | null = null;
  let proxy: ProxyServer | null = null;
  const state: { shuttingDown: boolean; dashboardStop: () => void } = {
    shuttingDown: false,
    dashboardStop: () => {
      /* noop until dashboard starts */
    },
  };
  const abort = new AbortController();

  if (options.targetPort === undefined) {
    const spawned = execa(command, {
      cwd,
      env: withLocalBin(cwd),
      shell: true,
      reject: false,
      stdout: "pipe",
      stderr: "pipe",
    });
    child = {
      kill: (signal) => spawned.kill(signal),
      stdout: spawned.stdout,
      stderr: spawned.stderr,
      onExit: (cb) => {
        void spawned.then((result) => {
          cb(result.exitCode ?? 0);
        });
        void spawned.catch(() => {
          cb(1);
        });
      },
    };

    const onChunk = (chunk: Buffer | string): void => {
      const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
      logBuffer += text;
      if (!options.json && !proxy) {
        process.stderr.write(text);
      }
      hmrEvents.push(...parseHmrFromChunk(text));
    };
    spawned.stdout.on("data", onChunk);
    spawned.stderr.on("data", onChunk);
  }

  let targetPort: number;
  try {
    targetPort =
      options.targetPort ??
      (await waitForPort(() => logBuffer, {
        timeoutMs: options.portTimeoutMs ?? 60_000,
        signal: abort.signal,
      }));
  } catch (error) {
    forceKill(child);
    const message = error instanceof Error ? error.message : String(error);
    throw new WhySlowError(message, "DEV_PORT_TIMEOUT");
  }

  const listenPort = options.listenPort ?? targetPort + 1;
  try {
    proxy = await startProxy({
      targetPort,
      listenPort,
      recorder,
    });
  } catch (error) {
    forceKill(child);
    const message = error instanceof Error ? error.message : String(error);
    throw new WhySlowError(
      `Failed to start proxy on port ${String(listenPort)}: ${message}`,
      "DEV_PROXY_FAILED",
    );
  }

  const activeProxy = proxy;

  if (!options.json) {
    console.log("");
    console.log(`whyslow dev wrapping: ${displayCommand}`);
    console.log(`Open ${activeProxy.url} to profile`);
    console.log("");
  }

  const dashboard = startDashboard(
    {
      proxyUrl: activeProxy.url,
      targetPort,
      recorder,
      hmrEvents,
      startedAt,
    },
    { json: options.json === true },
  );
  state.dashboardStop = dashboard.stop;

  const shutdown = async (exitCode = 0): Promise<DevResultJson> => {
    if (state.shuttingDown) {
      return {
        proxyUrl: activeProxy.url,
        targetPort,
        durationMs: performance.now() - startedAt,
        topRoutes: [],
        suggestions: [],
        requestCount: 0,
      };
    }
    state.shuttingDown = true;
    abort.abort();
    state.dashboardStop();

    try {
      await activeProxy.close();
    } catch {
      // ignore
    }
    forceKill(child);

    const summary = createSessionSummary({
      proxyUrl: activeProxy.url,
      targetPort,
      startedAt,
      recorder,
      hmrEvents,
    });

    let runId: string | undefined;
    try {
      const saved = await saveRun({
        cwd,
        command: "dev",
        totalMs: summary.durationMs,
        steps: summary.topRoutes.map((r) => ({
          label: `${r.method} ${r.pattern}`,
          durationMs: r.averageMs,
        })),
      });
      runId = saved.id;
    } catch {
      // best-effort
    }

    const result: DevResultJson = {
      proxyUrl: summary.proxyUrl,
      targetPort: summary.targetPort,
      durationMs: summary.durationMs,
      topRoutes: summary.topRoutes.map((r) => ({
        method: r.method,
        pattern: r.pattern,
        averageMs: r.averageMs,
        p95Ms: r.p95Ms,
        slowCount: r.slowCount,
        count: r.count,
      })),
      suggestions: summary.suggestions,
      requestCount: summary.requestCount,
      ...(runId ? { runId } : {}),
    };

    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(formatFinalReport(summary));
    }

    process.exitCode = exitCode;
    return result;
  };

  return await new Promise<DevResultJson>((resolve) => {
    const onSignal = (): void => {
      void shutdown(0).then(resolve);
    };
    process.once("SIGINT", onSignal);
    process.once("SIGTERM", onSignal);

    child?.onExit((exitCode) => {
      if (!state.shuttingDown) {
        void shutdown(exitCode).then(resolve);
      }
    });
  });
}
