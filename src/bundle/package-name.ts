/**
 * Resolve an npm package name from a module path (webpack/Turbopack/pnpm/vite).
 * Always takes the last node_modules segment; never returns path fragments.
 */
export function packageFromModulePath(modulePath: string): string | null {
  let normalized = modulePath.replace(/\\/g, "/");
  try {
    normalized = decodeURIComponent(normalized);
  } catch {
    // keep raw if malformed escape
  }

  // pnpm virtual store: .../.pnpm/name@version_peers/node_modules/real-name/...
  const pnpmMatch = /\/\.pnpm\/[^/]+\/node_modules\/(@[^/]+\/[^/]+|[^/]+)/.exec(normalized);
  if (pnpmMatch?.[1]) {
    return sanitizeName(pnpmMatch[1]);
  }

  const marker = "/node_modules/";
  let idx = normalized.lastIndexOf(marker);
  let rest: string | null = null;
  if (idx !== -1) {
    rest = normalized.slice(idx + marker.length);
  } else if (normalized.startsWith("node_modules/")) {
    rest = normalized.slice("node_modules/".length);
  } else {
    idx = normalized.lastIndexOf("node_modules/");
    if (idx !== -1) {
      rest = normalized.slice(idx + "node_modules/".length);
    }
  }
  if (!rest) {
    return null;
  }

  const nestedPnpm = /^\.pnpm\/[^/]+\/node_modules\/(.+)$/.exec(rest);
  if (nestedPnpm?.[1]) {
    rest = nestedPnpm[1];
  }

  const parts = rest.split("/").filter(Boolean);
  const first = parts[0];
  if (!first || first === "." || first === "..") {
    return null;
  }

  // Workspace folder mistaken for package (e.g. .../packages/shared/src)
  if (
    (first === "shared" || first === "src" || first === "app" || first === "pages") &&
    !first.startsWith("@")
  ) {
    return null;
  }

  if (first.startsWith("@")) {
    const second = parts[1];
    if (!second) {
      return null;
    }
    return sanitizeName(`${first}/${second}`);
  }
  return sanitizeName(first);
}

function sanitizeName(name: string): string | null {
  let n = name;
  try {
    n = decodeURIComponent(n);
  } catch {
    // keep
  }
  // Drop leaked version: lodash@4.17.21 or @scope/pkg@1.0.0
  if (n.startsWith("@")) {
    const m = /^(@[^/]+\/[^@/]+)/.exec(n);
    n = m?.[1] ?? n;
  } else {
    n = n.split("@")[0] ?? n;
  }
  if (!n || n.includes("..") || /\.(js|ts|mjs|cjs|tsx|jsx)$/.test(n)) {
    return null;
  }
  return n;
}

/** Framework / runtime packages that must never get lazy-load / dedupe-chunk advice. */
export const FRAMEWORK_CORE_PACKAGES = new Set([
  "next",
  "react",
  "react-dom",
  "react-server-dom-webpack",
  "react-server-dom-turbopack",
  "vue",
  "nuxt",
  "svelte",
  "astro",
  "vite",
  "tslib",
  "scheduler",
  "styled-jsx",
]);

export function isFrameworkCorePackage(name: string): boolean {
  if (FRAMEWORK_CORE_PACKAGES.has(name)) {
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
  if (name.startsWith("svelte/")) {
    return true;
  }
  // Radix primitives are shared UI — never suggest lazy-load / chunk dedupe.
  if (name.startsWith("@radix-ui/")) {
    return true;
  }
  return false;
}
