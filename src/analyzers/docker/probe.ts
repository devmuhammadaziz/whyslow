import type { execa } from "execa";

export interface DockerProbe {
  available: boolean;
  warning?: string;
}

/**
 * Check whether the Docker CLI and daemon are usable. Never writes files.
 */
export async function probeDocker(exec: typeof execa): Promise<DockerProbe> {
  try {
    const result = await exec("docker", ["info"], {
      reject: false,
      stdout: "pipe",
      stderr: "pipe",
    });
    if (result.exitCode === 0) {
      return { available: true };
    }
    const err = `${result.stderr} ${result.stdout}`.toLowerCase();
    if (/not found|enoent|cannot find/i.test(err) || result.exitCode === 127) {
      return {
        available: false,
        warning:
          "docker CLI not found. Install Docker Desktop for macOS to profile build layers; static analysis completed.",
      };
    }
    return {
      available: false,
      warning:
        "Docker is not running. Start Docker Desktop to profile build layer timings; static analysis completed.",
    };
  } catch {
    return {
      available: false,
      warning:
        "docker CLI not found. Install Docker Desktop for macOS to profile build layers; static analysis completed.",
    };
  }
}
