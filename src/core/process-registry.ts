interface Killable {
  pid?: number | undefined;
  kill: (signal?: NodeJS.Signals) => boolean;
}

const children = new Set<Killable>();
let guardsInstalled = false;

export function registerChild(child: Killable): void {
  children.add(child);
}

export function unregisterChild(child: Killable): void {
  children.delete(child);
}

export function getRegisteredCount(): number {
  return children.size;
}

export function killAllChildren(signal: NodeJS.Signals = "SIGTERM"): void {
  for (const child of [...children]) {
    try {
      if (typeof child.pid === "number" && child.pid > 0 && process.platform !== "win32") {
        try {
          process.kill(-child.pid, signal);
        } catch {
          child.kill(signal);
        }
      } else {
        child.kill(signal);
      }
    } catch {
      // best-effort
    }
    children.delete(child);
  }
}

/**
 * Install once-per-process handlers so children die with the parent.
 */
export function installProcessGuards(cleanup?: () => void | Promise<void>): void {
  if (guardsInstalled) {
    return;
  }
  guardsInstalled = true;

  const run = (code?: number): void => {
    killAllChildren("SIGTERM");
    void Promise.resolve(cleanup?.()).finally(() => {
      if (code !== undefined) {
        process.exitCode = code;
      }
    });
  };

  process.on("SIGINT", () => {
    run(130);
  });
  process.on("SIGTERM", () => {
    run(143);
  });
  process.on("uncaughtException", () => {
    run(1);
  });
  process.on("exit", () => {
    killAllChildren("SIGKILL");
  });
}
