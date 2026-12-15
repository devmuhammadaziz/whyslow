import path from "node:path";

import { readTextIfExists } from "../core/fs-walk.js";
import { isProtectedPackageName } from "../core/protected.js";

import { isFrameworkCorePackage } from "./package-name.js";

export interface AdviceRuleResult {
  id: string;
  confidence: "measured" | "verified" | "heuristic";
  why: string;
  fix: string;
  fixSnippet?: string;
}

/** Minimal package shape for advice rules (avoids coupling to analyze-types). */
export interface AdvicePackage {
  name: string;
  bytes: number;
  chunks: string[];
}

export interface AdviceContext {
  cwd: string;
  clientPackages: AdvicePackage[];
  routeChunkCount: number;
  optimizePackageImports?: string[];
  alreadyConfigured: string[];
}

const ICON_PACKAGES = new Set([
  "react-icons",
  "@fortawesome/fontawesome-free",
  "@fortawesome/fontawesome-svg-core",
  "lucide-react",
  "@heroicons/react",
  "iconsax-react",
  "@mui/icons-material",
]);

export async function loadOptimizePackageImports(cwd: string): Promise<string[]> {
  const candidates = ["next.config.js", "next.config.mjs", "next.config.ts", "next.config.cjs"];
  for (const name of candidates) {
    const raw = await readTextIfExists(path.join(cwd, name));
    if (!raw) {
      continue;
    }
    const match = /optimizePackageImports\s*:\s*\[([^\]]*)\]/s.exec(raw);
    if (!match?.[1]) {
      continue;
    }
    return [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1] ?? "").filter(Boolean);
  }
  return [];
}

/**
 * Rule engine: only emit advice that applies; never framework-core lazy-load.
 */
export function applyBundleAdviceRules(ctx: AdviceContext): AdviceRuleResult[] {
  const out: AdviceRuleResult[] = [];
  const chunkTotal = Math.max(1, ctx.routeChunkCount);

  for (const pkg of ctx.clientPackages) {
    if (isFrameworkCorePackage(pkg.name) || isProtectedPackageName(pkg.name)) {
      continue;
    }

    const share = pkg.chunks.length / chunkTotal;
    const isShared = share > 0.5 && pkg.chunks.length >= 2;

    // Icon libraries
    if (ICON_PACKAGES.has(pkg.name)) {
      const optimized = ctx.optimizePackageImports ?? [];
      if (optimized.includes(pkg.name)) {
        ctx.alreadyConfigured.push(
          `${pkg.name}: optimizePackageImports already enabled in next.config`,
        );
        continue;
      }
      out.push({
        id: `icon-${pkg.name}`,
        confidence: "verified",
        why: `${pkg.name} often pulls many unused icons into the client graph.`,
        fix: `Import individual icons, or add "${pkg.name}" to experimental.optimizePackageImports.`,
        fixSnippet: `experimental: { optimizePackageImports: ['${pkg.name}'] }`,
      });
      continue;
    }

    // Heavy known libs
    if (pkg.name === "moment" && pkg.bytes >= 20 * 1024) {
      out.push({
        id: "heavy-moment",
        confidence: "verified",
        why: "moment resists tree-shaking and inflates client JS.",
        fix: "Replace moment with dayjs or date-fns.",
        fixSnippet: "npm uninstall moment && npm install dayjs",
      });
      continue;
    }
    if (pkg.name === "lodash" && pkg.bytes >= 20 * 1024) {
      out.push({
        id: "heavy-lodash",
        confidence: "verified",
        why: "Full lodash imports pull unused helpers into the client bundle.",
        fix: "Use lodash-es per-function imports or native APIs.",
        fixSnippet: "import debounce from 'lodash-es/debounce'",
      });
      continue;
    }

    // Oversized client package — lazy-load only if NOT a shared dependency
    if (pkg.bytes >= 100 * 1024) {
      if (isShared) {
        out.push({
          id: `shared-${pkg.name}`,
          confidence: "heuristic",
          why: `${pkg.name} appears in ${String(pkg.chunks.length)}/${String(chunkTotal)} route chunks — it is a shared dependency, not a lazy-load candidate.`,
          fix: "Keep it shared (or split a true vendor chunk). Do not dynamic-import it per route.",
        });
      } else {
        out.push({
          id: `lazy-${pkg.name}`,
          confidence: "heuristic",
          why: `${pkg.name} is ${String(Math.round(pkg.bytes / 1024))} KB and limited to few chunks.`,
          fix: `Load ${pkg.name} with dynamic import() / next/dynamic on the routes that need it.`,
          fixSnippet: `const Mod = dynamic(() => import('${pkg.name}'))`,
        });
      }
    }
  }

  return out.slice(0, 8);
}

export function formatAdviceLines(
  results: AdviceRuleResult[],
  alreadyConfigured: string[],
): string[] {
  const lines = results.map((r) => {
    const snippet = r.fixSnippet?.split("\n")[0];
    const extra = snippet ? ` — ${snippet}` : "";
    return `[${r.confidence}] ${r.why} Fix: ${r.fix}${extra}`;
  });
  for (const note of alreadyConfigured) {
    lines.push(`Already configured: ${note}`);
  }
  return lines;
}
