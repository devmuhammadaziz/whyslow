import { flyPatterns } from "./fly.js";
import { genericPatterns } from "./generic.js";
import { netlifyPatterns } from "./netlify.js";
import { railwayPatterns } from "./railway.js";
import type { DeployPlatform, PhasePattern } from "./types.js";
import { vercelPatterns } from "./vercel.js";

export function detectDeployPlatform(commandParts: string[]): DeployPlatform {
  const joined = commandParts.join(" ").toLowerCase();
  if (/\bvercel\b/.test(joined)) {
    return "vercel";
  }
  if (/\bnetlify\b/.test(joined)) {
    return "netlify";
  }
  if (/\bfly(?:ctl)?\b/.test(joined)) {
    return "fly";
  }
  if (/\brailway\b/.test(joined)) {
    return "railway";
  }
  return "generic";
}

export function patternsForPlatform(platform: DeployPlatform): PhasePattern[] {
  switch (platform) {
    case "vercel":
      return vercelPatterns;
    case "netlify":
      return netlifyPatterns;
    case "fly":
      return flyPatterns;
    case "railway":
      return railwayPatterns;
    default:
      return genericPatterns;
  }
}

export function ignoreFilesForPlatform(platform: DeployPlatform): string[] {
  const common = [".gitignore"];
  switch (platform) {
    case "vercel":
      return [...common, ".vercelignore"];
    case "netlify":
      return [...common, ".netlifyignore"];
    case "fly":
      return [...common, ".dockerignore", ".flyignore"];
    case "railway":
      return [...common, ".railwayignore", ".dockerignore"];
    default:
      return [...common, ".dockerignore"];
  }
}
