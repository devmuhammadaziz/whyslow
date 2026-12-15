export interface ExplainEntry {
  confidence: string;
  why: string;
  whenNot: string;
  fix: string;
}

export const EXPLAIN_CATALOG: Record<string, ExplainEntry> = {
  "unused-dependencies": {
    confidence: "heuristic",
    why: "A shallow import scan did not see these packages — they may still be used.",
    whenNot:
      "Never uninstall react, react-dom, next, peers, or anything referenced in configs/scripts. Always verify manually.",
    fix: "Run depcheck / manual review before removing anything.",
  },
  "no-lockfile": {
    confidence: "verified",
    why: "Installs without a lockfile are non-reproducible and break CI cache keys.",
    whenNot: "Do not apply when a lockfile exists at the workspace root above this app.",
    fix: "Commit one lockfile at the workspace root.",
  },
  "heavy-moment": {
    confidence: "verified",
    why: "moment ships locales and resists tree-shaking, so client JS grows quickly.",
    whenNot: "Do not apply if moment is server-only and never imported by client components.",
    fix: "Replace with dayjs or date-fns and update imports.",
  },
  "heavy-lodash": {
    confidence: "verified",
    why: "Importing lodash as a whole pulls many unused helpers.",
    whenNot: "Skip if you already use lodash-es per-method imports everywhere.",
    fix: "Switch to lodash-es/function imports or native APIs.",
  },
  "outdated-browserslist": {
    confidence: "measured",
    why: "Your build log reported outdated browserslist/caniuse data.",
    whenNot: "Skip if you intentionally pin an old browserslist for legacy targets.",
    fix: "npx update-browserslist-db@latest",
  },
  "missing-dockerignore": {
    confidence: "verified",
    why: "Without .dockerignore, Docker context often includes node_modules and .git.",
    whenNot: "Skip only if context is already a tiny pre-built directory.",
    fix: "Add .dockerignore excluding node_modules, .git, dist, coverage.",
  },
  "icon-*": {
    confidence: "verified",
    why: "Full icon packs often include thousands of glyphs.",
    whenNot: "Do not re-suggest if optimizePackageImports already lists the package.",
    fix: "Import icons individually or enable package import optimization.",
  },
  "lazy-*": {
    confidence: "heuristic",
    why: "A large client-only package limited to few routes can be deferred.",
    whenNot:
      "Never lazy-load next/react/vue/svelte/astro/vite runtime, and never lazy-load a package present in >50% of route chunks.",
    fix: "Use dynamic import() / next/dynamic on routes that need it.",
  },
  "shared-*": {
    confidence: "heuristic",
    why: "The package appears across most route chunks — it is shared, not route-local.",
    whenNot: "Do not dynamic-import shared dependencies; that usually makes things worse.",
    fix: "Keep it shared or extract a vendor chunk intentionally.",
  },
};
