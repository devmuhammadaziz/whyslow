import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

function loadVersion(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const rel of ["../package.json", "../../package.json"] as const) {
    try {
      const raw = readFileSync(join(here, rel), "utf8");
      const pkg = JSON.parse(raw) as { version?: unknown };
      if (typeof pkg.version === "string" && pkg.version.length > 0) {
        return pkg.version;
      }
    } catch {
      // try next candidate (dist/ vs src/core/)
    }
  }
  throw new Error("whyslow: could not read package version from package.json");
}

/** Semver from package.json (keeps CLI --version in sync with npm). */
export const VERSION = loadVersion();
