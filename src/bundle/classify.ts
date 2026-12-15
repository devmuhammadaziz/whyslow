import path from "node:path";

export type BundleRole = "client" | "server" | "css" | "other";

const NEXT_EXCLUDE_SEGMENTS = new Set(["dev", "cache", "trace", "diagnostics", "types", "cache"]);

/**
 * True if a path under .next should be ignored for ship size.
 */
export function isNextExcludedPath(relPosix: string): boolean {
  const parts = relPosix.replaceAll("\\", "/").split("/");
  const nextIdx = parts.indexOf(".next");
  if (nextIdx === -1) {
    return false;
  }
  const after = parts[nextIdx + 1];
  if (!after) {
    return false;
  }
  if (NEXT_EXCLUDE_SEGMENTS.has(after)) {
    return true;
  }
  // .next/dev/** and nested cache folders
  if (parts.includes("cache") && parts.includes(".next")) {
    return true;
  }
  return false;
}

export function classifyBundleFile(relPath: string): BundleRole {
  const rel = relPath.replaceAll("\\", "/");
  const ext = path.posix.extname(rel).toLowerCase();
  if (ext === ".css") {
    return "css";
  }

  if (rel.includes("/.next/static/") || rel.includes(".next/static/")) {
    return "client";
  }
  if (rel.includes("/.next/server/") || rel.includes(".next/server/")) {
    return "server";
  }
  // Vite / generic: assets or hashed chunks in dist are client
  if (
    /\/(assets|static|_next\/static)\//.test(rel) ||
    /\.(client|browser)\.[cm]?js$/.test(rel) ||
    /\/chunks\/(app|pages|main)/.test(rel)
  ) {
    return "client";
  }
  if (/\.(server|rsc)\.[cm]?js$/.test(rel) || /\/server\//.test(rel)) {
    return "server";
  }
  if (ext === ".js" || ext === ".mjs" || ext === ".cjs" || ext === ".wasm") {
    // Default production dist JS → client for SPA; callers can override via kind
    return "client";
  }
  return "other";
}

export type OutputKind = "next" | "vite-spa" | "backend" | "dev-only" | "unknown";

export function detectOutputKind(outputDirRel: string, fileRels: string[]): OutputKind {
  const dir = outputDirRel.replaceAll("\\", "/");
  const files = fileRels.map((f) => f.replaceAll("\\", "/"));

  if (dir.includes(".next") || files.some((f) => f.includes(".next/"))) {
    const hasStatic = files.some((f) => f.includes(".next/static/"));
    const hasServer = files.some((f) => f.includes(".next/server/"));
    if (!hasStatic && !hasServer) {
      return "dev-only";
    }
    if (hasStatic || hasServer) {
      return "next";
    }
  }

  // Backend heuristic: no browser entry markers, only server-style entries
  const hasHtml = files.some((f) => f.endsWith(".html"));
  const hasBrowserAssets = files.some(
    (f) =>
      f.includes("/assets/") ||
      f.includes("/static/") ||
      /\.(client|browser)\.[cm]?js$/.test(f) ||
      f.endsWith(".css"),
  );
  const looksBackend =
    !hasHtml &&
    !hasBrowserAssets &&
    files.length > 0 &&
    files.length < 40 &&
    files.every((f) => {
      const base = path.posix.basename(f);
      return (
        base === "index.js" ||
        base === "server.js" ||
        base === "main.js" ||
        base.endsWith(".cjs") ||
        f.includes("/server/")
      );
    });
  if (looksBackend) {
    return "backend";
  }

  if (dir.endsWith("dist") || dir.endsWith("build") || dir.endsWith("out")) {
    return "vite-spa";
  }
  return "unknown";
}
