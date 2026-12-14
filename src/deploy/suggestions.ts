import type { DeployPhase, DeployPlatform } from "../analyzers/deploy/types.js";
import { formatDuration } from "../ui/format.js";

export function suggestDeployFixes(platform: DeployPlatform, phases: DeployPhase[]): string[] {
  const slowest = [...phases].sort((a, b) => b.durationMs - a.durationMs)[0];
  if (!slowest) {
    return ["Re-run with a known platform CLI (vercel/netlify/fly/railway) for richer phase tips."];
  }

  const suggestions: string[] = [];
  const label = slowest.label;
  const time = formatDuration(slowest.durationMs);

  if (label === "upload") {
    suggestions.push(
      `Upload took ${time} — shrink the deploy payload with tighter ignore files and avoid shipping node_modules/artifacts.`,
    );
    if (platform === "vercel") {
      suggestions.push(
        "Add bulky folders to .vercelignore (e.g. coverage, storybook-static, *.mp4).",
      );
    } else if (platform === "fly") {
      suggestions.push("Use a .dockerignore so Docker build context stays small.");
    }
  } else if (label === "install") {
    suggestions.push(
      `Install took ${time} — lock dependencies and enable the platform's dependency cache.`,
    );
    if (platform === "vercel" || platform === "netlify") {
      suggestions.push("Commit a lockfile and prefer pnpm/yarn for faster cached installs.");
    }
  } else if (label === "build") {
    suggestions.push(
      `Build took ${time} — move typecheck out of the deploy build and enable incremental/turborepo caching.`,
    );
    if (platform === "fly") {
      suggestions.push(
        "Cache Docker layers: copy package manifests before source for install reuse.",
      );
    }
  } else if (label === "optimize") {
    suggestions.push(
      `Optimize took ${time} — reduce static generation work or skip unused image/asset optimization.`,
    );
  } else if (label === "release") {
    suggestions.push(
      `Release/health checks took ${time} — speed up boot (lazy init) and tighten health check endpoints.`,
    );
    if (platform === "fly" || platform === "railway") {
      suggestions.push(
        "Ensure the health check path is cheap and does not hit the database on cold start.",
      );
    }
  } else {
    suggestions.push(
      `Slowest phase was ${label} (${time}) — inspect deploy logs around that window.`,
    );
  }

  if (suggestions.length < 2) {
    suggestions.push(
      "Compare against a previous deploy with `whyslow compare` after the next run.",
    );
  }

  return suggestions.slice(0, 3);
}
