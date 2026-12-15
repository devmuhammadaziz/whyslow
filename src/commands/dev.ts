import { execa } from "execa";

import { WhySlowError } from "../core/errors.js";
import { parseHmrFromChunk, type HmrEvent } from "../core/hmr.js";
import { saveRun } from "../core/history.js";
import { waitForPort } from "../core/port-detect.js";
import { installProcessGuards, registerChild } from "../core/process-registry.js";
import { resolveDevCommand } from "../core/scripts.js";
import { startDashboard } from "../dev/dashboard.js";
import { startProxy, type ProxyServer } from "../dev/proxy.js";
import { RequestRecorder } from "../dev/recorder.js";
import { createSessionSummary, formatFinalReport, toDevResultJson } from "../dev/session.js";
import {
  forceKill,
  resolveTargetPort,
  withLocalBin,
  type KillableChild,
} from "../dev/spawn-helpers.js";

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

/**
 * Start the project dev server behind a profiling reverse proxy.
 */
export async function runDev(options: DevCommandOptions = {}): Promise<DevResultJson> {
  installProcessGuards();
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
    dashboardStop: () => undefined,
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
      ...(process.platform !== "win32" ? { detached: true } : {}),
    });
    const spawnedChild: KillableChild = {
      ...(spawned.pid !== undefined ? { pid: spawned.pid } : {}),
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
    child = spawnedChild;
    registerChild(spawnedChild);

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
    if (options.targetPort !== undefined) {
      targetPort = options.targetPort;
    } else {
      const timeoutMs = options.portTimeoutMs ?? 60_000;
      try {
        targetPort = await waitForPort(() => logBuffer, {
          timeoutMs,
          signal: abort.signal,
        });
      } catch (firstError) {
        // Only probe OS listen ports when logs look like a server started but omitted the port.
        const logs = logBuffer.toLowerCase();
        const maybeServer = /listen|ready|started|server|local:/.test(logs);
        if (!maybeServer || child?.pid === undefined) {
          throw firstError;
        }
        targetPort = await resolveTargetPort({
          logBuffer: () => logBuffer,
          childPid: child.pid,
          timeoutMs: Math.min(2_000, timeoutMs),
          signal: abort.signal,
        });
      }
    }
  } catch (error) {
    forceKill(child);
    const message = error instanceof Error ? error.message : String(error);
    throw new WhySlowError(message, "DEV_PORT_TIMEOUT");
  }

  const preferredListen = options.listenPort ?? targetPort + 1;
  try {
    proxy = await startProxy({
      targetPort,
      listenPort: preferredListen,
      recorder,
    });
  } catch (error) {
    forceKill(child);
    const message = error instanceof Error ? error.message : String(error);
    throw new WhySlowError(
      `Failed to start proxy on port ${String(preferredListen)}: ${message}. ` +
        "If the port is in use, stop the other process or re-run (whyslow will try an ephemeral port).",
      "DEV_PROXY_FAILED",
    );
  }

  const activeProxy = proxy;
  if (!options.json) {
    const busy =
      activeProxy.port !== preferredListen
        ? `Proxy port ${String(preferredListen)} was busy; using ${String(activeProxy.port)} instead.\n`
        : "";
    console.log(
      `${busy}\nwhyslow dev wrapping: ${displayCommand}\nOpen ${activeProxy.url} to profile` +
        (options.only ? `\nFiltering routes with --only ${options.only}` : "") +
        "\n",
    );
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
    const result = toDevResultJson(summary, runId);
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
