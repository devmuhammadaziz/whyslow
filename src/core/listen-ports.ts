import { execa } from "execa";

/**
 * Best-effort: list TCP listen ports for a pid (macOS/Linux via lsof).
 */
export async function listListeningPorts(pid: number): Promise<number[]> {
  if (!Number.isInteger(pid) || pid <= 0) {
    return [];
  }
  try {
    const result = await execa("lsof", ["-nP", `-p${String(pid)}`, "-iTCP", "-sTCP:LISTEN"], {
      reject: false,
      stdout: "pipe",
      stderr: "pipe",
    });
    if (result.exitCode !== 0 || !result.stdout) {
      return [];
    }
    const ports = new Set<number>();
    for (const line of result.stdout.split(/\r?\n/)) {
      const match = /:(\d{2,5})\s+\(LISTEN\)/.exec(line);
      if (!match?.[1]) {
        continue;
      }
      const port = Number(match[1]);
      if (Number.isInteger(port) && port > 0 && port <= 65535) {
        ports.add(port);
      }
    }
    return [...ports];
  } catch {
    return [];
  }
}
