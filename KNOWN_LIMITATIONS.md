# Known limitations (whyslow trust)

Honest list of remaining weak spots after the TRUST pass. Prefer silence over wrong advice when these apply.

## Scoring and suggestions

- **Score counts `verified` only.** `measured` findings (e.g. build-log warnings) show in the default report but do not lower the score.
- **Heuristic findings are hidden by default.** Use `whyslow scan --suggestions all` for Ideas (unverified). They never appear under Quick wins and never affect the score.
- **`whyslow explain` catalog is partial.** Unknown ids get a generic “when NOT to apply” message rather than finding-specific text.

## Profiling and builds

- **`--cpu-prof-dir` cannot be set via `NODE_OPTIONS`** (Node rejects it). Turbo/Next worker CPU profiles are often empty; whyslow reports why instead of inventing a breakdown.
- **Live build logs are not collapsed.** Collapse applies to saved logs (`--save-logs`). Use `--verbose` for full uncollapsed saved output.
- **Package-manager unwrap for profiling** may fall back to `node-unprofiled` when the local CLI cannot be resolved (still Node — not “not a Node command”).

## Bundle analysis

- **Metafile module weights can disagree with on-disk chunk sizes** on synthetic fixtures. Prefer real production builds.
- **Multiple versions of the same package** (`duplicatedVersions`) still needs lockfile version-matrix wiring; abnormal same-module copies in 4+ chunks are reported instead.
- **Backend detection is heuristic** (no `index.html`, server-style entries). Unusual SPA layouts without HTML may be mislabeled.

## Monorepo and deps

- **Peer-dependency collection** reads direct dependency `package.json` files under `node_modules` only — deeply nested peers may be missed.
- **“Possibly unused” deps** use a shallow import scan. Always verify manually; uninstall advice is never emitted for protected packages.
- **CI / `.dockerignore` checks** look at the app folder and workspace root, not every package in the workspace.

## Compare

- **Runs with different step names** produce totals only (no IMPROVED/REGRESSED). Re-run `whyslow build` for a fresh baseline.
- **Deltas under 10% or 200ms** are treated as noise.
- **Cold vs warm / cached vs uncached** comparisons warn but still show a verdict when step schemas match — treat cautiously.

## Platform

- **macOS is the only supported OS for v1.** Other platforms may work but are untested.
