import { readFile } from "node:fs/promises";
import path from "node:path";

import { pathExists } from "./fs-walk.js";
import { readPackageJson } from "./package-json.js";

/**
 * Packages whyslow must never recommend removing, replacing, lazy-loading, or deduping.
 */
export const PROTECTED_PACKAGES = new Set([
  "react",
  "react-dom",
  "next",
  "vue",
  "nuxt",
  "@nuxt/kit",
  "svelte",
  "@sveltejs/kit",
  "astro",
  "remix",
  "@remix-run/react",
  "@remix-run/node",
  "vite",
  "webpack",
  "typescript",
  "tailwindcss",
  "postcss",
  "eslint",
  "prettier",
  "tslib",
  "scheduler",
  "styled-jsx",
]);

export function isProtectedPackageName(name: string): boolean {
  if (PROTECTED_PACKAGES.has(name)) {
    return true;
  }
  if (name.startsWith("next/")) {
    return true;
  }
  if (name.startsWith("@vite/")) {
    return true;
  }
  if (name.startsWith("@remix-run/")) {
    return true;
  }
  if (name.startsWith("@radix-ui/")) {
    return true;
  }
  return false;
}

/**
 * Collect peerDependency names declared by installed packages under node_modules.
 */
export async function collectPeerDependencyNames(cwd: string): Promise<Set<string>> {
  const peers = new Set<string>();
  const nm = path.join(cwd, "node_modules");
  if (!(await pathExists(nm))) {
    return peers;
  }
  const pkg = await readPackageJson(cwd);
  for (const name of Object.keys({
    ...(pkg?.dependencies ?? {}),
    ...(pkg?.devDependencies ?? {}),
  })) {
    const peerPath = path.join(nm, ...name.split("/"), "package.json");
    try {
      const raw = JSON.parse(await readFile(peerPath, "utf8")) as {
        peerDependencies?: Record<string, string>;
      };
      for (const peer of Object.keys(raw.peerDependencies ?? {})) {
        peers.add(peer);
      }
    } catch {
      // skip missing
    }
  }
  return peers;
}

export interface RemovalGateContext {
  /** Names that appear in source (import/require/dynamic). */
  importedNames: Set<string>;
  /** Names referenced in package.json scripts or config file text. */
  configReferencedNames: Set<string>;
  peerDependencyNames: Set<string>;
  /** Runtime package names present (for @types/* gating). */
  installedRuntimeNames: Set<string>;
}

/**
 * True only when uninstall/remove advice is allowed for this package.
 */
export function canSuggestPackageRemoval(name: string, ctx: RemovalGateContext): boolean {
  if (isProtectedPackageName(name)) {
    return false;
  }
  if (ctx.peerDependencyNames.has(name)) {
    return false;
  }
  if (ctx.importedNames.has(name)) {
    return false;
  }
  if (ctx.configReferencedNames.has(name)) {
    return false;
  }
  if (name.startsWith("@types/")) {
    const runtime = name.slice("@types/".length);
    // @types/node → node is ambient; block if any related runtime is installed
    if (ctx.installedRuntimeNames.has(runtime) || runtime === "node") {
      return false;
    }
  }
  return true;
}

const REMOVE_RE =
  /\b(npm|pnpm|yarn|bun)\s+(uninstall|remove)\b|\buninstall\b|\bremove\s+(the\s+)?package\b/i;

/**
 * Detect whether advice text suggests removing/uninstalling packages.
 */
export function adviceSuggestsRemoval(text: string): boolean {
  return REMOVE_RE.test(text);
}

/**
 * Extract package names mentioned after uninstall/remove commands.
 */
export function packagesMentionedInRemovalAdvice(text: string): string[] {
  const names: string[] = [];
  const re = /(?:npm|pnpm|yarn|bun)\s+(?:uninstall|remove)\s+([^\n;#]+)/gi;
  for (const match of text.matchAll(re)) {
    const args = match[1] ?? "";
    for (const token of args.split(/\s+/)) {
      if (!token || token.startsWith("-")) {
        continue;
      }
      names.push(token);
    }
  }
  return names;
}
