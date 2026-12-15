import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

import { createFinding, type Finding } from "../core/finding.js";
import { pathExists, walkFiles } from "../core/fs-walk.js";
import type { ProjectContext } from "../core/project-context.js";

/** Duplicate packages, large JSON imports, and deploy ignore files. */
export async function scanDepsDuplicates(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  const findings: Finding[] = [];
  findings.push(...(await scanLargeJsonImports(cwd, ctx)));
  findings.push(...(await scanDuplicateReact(cwd)));
  findings.push(...(await scanVercelIgnore(cwd, ctx)));
  findings.push(...(await scanUnusedDepsHint(cwd, ctx)));
  return findings;
}

async function scanLargeJsonImports(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  const files = await walkFiles(cwd, {
    maxDepth: 6,
    extensions: new Set([".ts", ".tsx", ".js", ".jsx"]),
    projectRoot: cwd,
    ...(ctx?.ignore ? { ignore: ctx.ignore } : {}),
  });
  const hits: string[] = [];
  for (const file of files.slice(0, 800)) {
    let raw = "";
    try {
      raw = await readFile(file, "utf8");
    } catch {
      continue;
    }
    const match = /from\s+['"]([^'"]+\.json)['"]|require\(\s*['"]([^'"]+\.json)['"]\s*\)/.exec(raw);
    const jsonRel = match?.[1] ?? match?.[2];
    if (!jsonRel) {
      continue;
    }
    const jsonPath = path.resolve(path.dirname(file), jsonRel);
    try {
      const bytes = (await stat(jsonPath)).size;
      if (bytes > 100_000) {
        hits.push(
          `${path.relative(cwd, file)} → ${jsonRel} (${String(Math.round(bytes / 1024))}KB)`,
        );
      }
    } catch {
      // skip
    }
  }
  if (hits.length === 0) {
    return [];
  }
  return [
    createFinding({
      id: "large-json-import",
      severity: "warn",
      title: "Large JSON imported into source",
      evidence: hits.slice(0, 5).join("; "),
      why: "Large JSON imports inflate parse time and often land in the client bundle.",
      fix: "Load large JSON asynchronously or move it out of the critical path.",
      fixSnippet: "const data = await import('./big.json', { with: { type: 'json' } })",
      effort: "10 minutes",
      impact: "medium",
      confidence: "verified",
    }),
  ];
}

async function scanDuplicateReact(cwd: string): Promise<Finding[]> {
  const nm = path.join(cwd, "node_modules");
  if (!(await pathExists(nm))) {
    return [];
  }
  const names = ["react", "react-dom", "styled-components", "@emotion/react"];
  const findings: Finding[] = [];
  for (const name of names) {
    const versions = new Set<string>();
    const direct = path.join(nm, name, "package.json");
    if (await pathExists(direct)) {
      try {
        const raw = JSON.parse(await readFile(direct, "utf8")) as { version?: string };
        if (raw.version) {
          versions.add(raw.version);
        }
      } catch {
        // skip
      }
    }
    try {
      const entries = await readdir(nm, { withFileTypes: true });
      for (const ent of entries.slice(0, 80)) {
        if (!ent.isDirectory() || ent.name.startsWith(".")) {
          continue;
        }
        const nestedPkg = path.join(nm, ent.name, "node_modules", name, "package.json");
        if (!(await pathExists(nestedPkg))) {
          continue;
        }
        try {
          const raw = JSON.parse(await readFile(nestedPkg, "utf8")) as { version?: string };
          if (raw.version) {
            versions.add(raw.version);
          }
        } catch {
          // skip
        }
      }
    } catch {
      // skip
    }
    if (versions.size > 1) {
      findings.push(
        createFinding({
          id: `duplicate-${name.replace("@", "").replace("/", "-")}`,
          severity: "warn",
          title: `Duplicate versions of ${name}`,
          evidence: `Found versions: ${[...versions].join(", ")}`,
          why: "Duplicate UI runtime packages inflate bundles and can break hooks/context.",
          fix: `Align ${name} to a single version via package manager overrides/resolutions (do not remove the package).`,
          fixSnippet: `npm ls ${name}`,
          effort: "1 hour",
          impact: "high",
          confidence: "verified",
          doNotApplyWhen: `Never uninstall ${name}; only align versions. Skip if the duplicates are intentional for microfrontends.`,
        }),
      );
    }
  }
  return findings;
}

async function scanVercelIgnore(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  if (ctx?.kind === "cli-library" || ctx?.kind === "api") {
    return [];
  }
  const hasVercel =
    (await pathExists(path.join(cwd, "vercel.json"))) ||
    (await pathExists(path.join(cwd, ".vercel")));
  if (!hasVercel || (await pathExists(path.join(cwd, ".vercelignore")))) {
    return [];
  }
  return [
    createFinding({
      id: "missing-vercelignore",
      severity: "info",
      title: "Missing .vercelignore",
      evidence: "vercel.json or .vercel present without .vercelignore",
      why: "Large uploads (node_modules, coverage, docs) slow deploys when not ignored.",
      fix: "Add a .vercelignore that excludes node_modules, coverage, and tests.",
      fixSnippet: "node_modules\ncoverage\n.git\ntests",
      effort: "1 minute",
      impact: "medium",
      confidence: "heuristic",
    }),
  ];
}

async function scanUnusedDepsHint(cwd: string, ctx?: ProjectContext): Promise<Finding[]> {
  const pkgPath = path.join(cwd, "package.json");
  if (!(await pathExists(pkgPath))) {
    return [];
  }
  let pkg: {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    scripts?: Record<string, string>;
  };
  try {
    pkg = JSON.parse(await readFile(pkgPath, "utf8")) as typeof pkg;
  } catch {
    return [];
  }
  const deps = Object.keys(pkg.dependencies ?? {});
  if (deps.length === 0) {
    return [];
  }

  const { canSuggestPackageRemoval, collectPeerDependencyNames, isProtectedPackageName } =
    await import("../core/protected.js");
  const peers = await collectPeerDependencyNames(cwd);
  const installedRuntime = new Set([
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.devDependencies ?? {}),
  ]);
  const scriptsText = JSON.stringify(pkg.scripts ?? {});
  const configReferenced = new Set(
    deps.filter((name) => scriptsText.includes(name) || isProtectedPackageName(name)),
  );

  const files = await walkFiles(cwd, {
    maxDepth: 6,
    extensions: new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]),
    projectRoot: cwd,
    ...(ctx?.ignore ? { ignore: ctx.ignore } : {}),
  });
  const corpus: string[] = [];
  for (const file of files.slice(0, 400)) {
    try {
      corpus.push(await readFile(file, "utf8"));
    } catch {
      // skip
    }
  }
  const joined = corpus.join("\n");
  const imported = new Set<string>();
  for (const name of deps) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`['"]${escaped}(/|['"])`).test(joined) || joined.includes(`"${name}"`)) {
      imported.add(name);
    }
  }

  const possiblyUnused = deps.filter((name) =>
    canSuggestPackageRemoval(name, {
      importedNames: imported,
      configReferencedNames: configReferenced,
      peerDependencyNames: peers,
      installedRuntimeNames: installedRuntime,
    }),
  );
  // Extra: must not appear in import/require/dynamic scan
  const unused = possiblyUnused.filter((name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return !new RegExp(`['"]${escaped}(/|['"])`).test(joined);
  });
  if (unused.length === 0) {
    return [];
  }
  return [
    createFinding({
      id: "unused-dependencies",
      severity: "info",
      title: "Possibly unused dependencies (verify manually)",
      evidence: unused.slice(0, 8).join(", "),
      why: "These production deps were not seen in a shallow import scan — they may still be used in configs, peers, or unscoped files.",
      fix: "Possibly unused, verify manually before removing. Cross-check with depcheck or your package manager.",
      fixSnippet: `# verify first — do not blindly uninstall\nnpx depcheck`,
      effort: "10 minutes",
      impact: "low",
      confidence: "heuristic",
      doNotApplyWhen:
        "Never uninstall react, react-dom, next, framework peers, or anything still referenced in configs/scripts.",
    }),
  ];
}
