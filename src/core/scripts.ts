import path from "node:path";

import { detectPackageManager } from "./detect.js";
import { WhySlowError } from "./errors.js";
import { readPackageJson } from "./package-json.js";

export interface BuildSegment {
  label: string;
  command: string;
  kind: "prebuild" | "build" | "postbuild" | "custom";
}

/**
 * Split a shell script on top-level && (ignores && inside quotes).
 */
export function splitChainedScript(script: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;

  for (let i = 0; i < script.length; i += 1) {
    const ch = script.charAt(i);
    if (quote) {
      current += ch;
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "&" && script.charAt(i + 1) === "&") {
      const trimmed = current.trim();
      if (trimmed) {
        parts.push(trimmed);
      }
      current = "";
      i += 1;
      continue;
    }
    current += ch;
  }

  const trimmed = current.trim();
  if (trimmed) {
    parts.push(trimmed);
  }
  return parts;
}

function inferLabel(command: string, kind: BuildSegment["kind"], index: number): string {
  if (kind === "prebuild" || kind === "postbuild") {
    return kind;
  }
  if (kind === "custom") {
    return command.length > 48 ? `${command.slice(0, 45)}...` : command;
  }

  const lower = command.toLowerCase();
  if (/\btsc\b/.test(lower) || lower.includes("typescript")) {
    return "type-check";
  }
  if (lower.includes("vite")) {
    return "vite build";
  }
  if (lower.includes("next")) {
    return "next build";
  }
  if (lower.includes("webpack")) {
    return "webpack";
  }
  if (lower.includes("esbuild")) {
    return "esbuild";
  }
  if (lower.includes("rollup")) {
    return "rollup";
  }

  const first = command.split(/\s+/).find(Boolean) ?? `step-${String(index + 1)}`;
  return path.basename(first);
}

export async function resolveBuildSegments(
  cwd: string,
  passthrough: string[] = [],
): Promise<{ displayCommand: string; segments: BuildSegment[] }> {
  if (passthrough.length > 0) {
    const command = passthrough.join(" ");
    return {
      displayCommand: command,
      segments: [{ label: inferLabel(command, "custom", 0), command, kind: "custom" }],
    };
  }

  const pkg = await readPackageJson(cwd);
  const scripts = pkg?.scripts;
  const buildScript = scripts?.["build"];
  if (!scripts || !buildScript) {
    throw new WhySlowError(
      'No "build" script found in package.json. Pass a command after -- (e.g. whyslow build -- npm run build).',
      "NO_BUILD_SCRIPT",
    );
  }

  const segments: BuildSegment[] = [];
  const prebuild = scripts["prebuild"];
  if (prebuild) {
    segments.push({
      label: "prebuild",
      command: prebuild,
      kind: "prebuild",
    });
  }

  const parts = splitChainedScript(buildScript);
  parts.forEach((part, index) => {
    segments.push({
      label: inferLabel(part, "build", index),
      command: part,
      kind: "build",
    });
  });

  const postbuild = scripts["postbuild"];
  if (postbuild) {
    segments.push({
      label: "postbuild",
      command: postbuild,
      kind: "postbuild",
    });
  }

  const pm = await detectPackageManager(cwd);
  return {
    displayCommand: `${pm} run build`,
    segments,
  };
}

/**
 * Resolve the command used to start a development server.
 */
export async function resolveDevCommand(
  cwd: string,
  passthrough: string[] = [],
): Promise<{ displayCommand: string; command: string }> {
  if (passthrough.length > 0) {
    const command = passthrough.join(" ");
    return { displayCommand: command, command };
  }

  const pkg = await readPackageJson(cwd);
  const script = pkg?.scripts?.["dev"];
  if (!script) {
    throw new WhySlowError(
      'No "dev" script found in package.json. Pass a command after -- (e.g. whyslow dev -- npm run dev).',
      "NO_DEV_SCRIPT",
    );
  }
  const pm = await detectPackageManager(cwd);
  return { displayCommand: `${pm} run dev`, command: script };
}
