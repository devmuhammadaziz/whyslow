/** After-help examples for each command (keep concise and copy-pasteable). */

export const ROOT_HELP = `
Examples:
  $ whyslow                         # scan the current project
  $ whyslow scan src/components     # scan one folder
  $ whyslow build                   # profile the build
  $ whyslow doctor                  # check local tooling
  $ whyslow --json                  # machine-readable output

Global options:
  --json            Print JSON instead of a human report
  --only <path>     Scope analysis to a folder or file
  --run             On scan: also time a build and merge findings
  --suggestions all Show Ideas (unverified heuristics); hidden by default

Score: 100 − penalties from verified Quick wins / Worth doing only.
Measured, heuristic, and not-relevant findings never lower the score.
`;

export const SCAN_HELP = `
Examples:
  $ whyslow                         # same as: whyslow scan
  $ whyslow scan
  $ whyslow scan src/App.tsx        # file graph for one entry
  $ whyslow scan --only src         # scope to a folder
  $ whyslow scan --run              # static scan + timed build
  $ whyslow scan --include-tests    # also scan tests/fixtures/docs
  $ whyslow scan --verbose          # expand not-relevant findings
  $ whyslow scan --suggestions all  # show Ideas (unverified)
  $ whyslow scan --fix-plan         # numbered checklist by impact/effort
  $ whyslow scan --export prompt    # pasteable AI coding prompt
  $ whyslow scan --json

Score: 100 − penalties from verified Quick wins / Worth doing only.
`;

export const BUILD_HELP = `
Examples:
  $ whyslow build                   # run package.json build script
  $ whyslow build --runs 3          # median of 3 timed builds
  $ whyslow build -- -- --mode prod # pass args after -- to the build
  $ whyslow build --only packages/web
  $ whyslow build --json

Tips:
  Uses a CPU profile (node --cpu-prof) when the build is Node-based.
  Results are saved under .whyslow/runs/ for later compare.
`;

export const DEV_HELP = `
Examples:
  $ whyslow dev                     # wrap the detected dev script
  $ whyslow dev -- -- --port 3001   # forward args to the dev server
  $ whyslow dev --json              # JSON summary after Ctrl+C

Tips:
  Starts a local reverse proxy, times routes/HMR, and prints a report
  when you stop the server (Ctrl+C). macOS-first for v1.
`;

export const COMPARE_HELP = `
Examples:
  $ whyslow compare                 # latest two saved runs
  $ whyslow compare <runA> <runB>   # two specific run ids
  $ whyslow compare <runB>          # runB vs previous same command
  $ whyslow compare --git HEAD~1    # worktree build vs current
  $ whyslow compare --fail-on-regression 10
  $ whyslow compare --json
`;

export const BUNDLE_HELP = `
Examples:
  $ whyslow bundle                  # analyze dist/ output
  $ whyslow bundle --only dist/assets
  $ whyslow bundle --json

Tips:
  Run a production build first so dist/ (or next/.next) exists.
`;

export const DEPLOY_HELP = `
Examples:
  $ whyslow deploy -- vercel --prod
  $ whyslow deploy -- fly deploy
  $ whyslow deploy -- netlify deploy --prod
  $ whyslow deploy --json -- vercel

Tips:
  Pass the real deploy CLI after --. Preflight estimates upload size
  and flags common ignore mistakes before timing phases.
`;

export const TEST_HELP = `
Examples:
  $ whyslow test                    # vitest, jest, or pytest
  $ whyslow test --only src/api
  $ whyslow test --only tests/auth.test.ts
  $ whyslow test --json

Tips:
  Shows the slowest 10 tests and files; flags anything over 1s.
`;

export const DOCKER_HELP = `
Examples:
  $ whyslow docker                  # static Dockerfile + timed build
  $ whyslow docker --only .         # same (project root)
  $ whyslow docker --json

Tips:
  Static analysis always runs. If Docker Desktop is not running,
  you still get Dockerfile findings; start Docker for layer timings.
`;

export const DOCTOR_HELP = `
Examples:
  $ whyslow doctor
  $ whyslow doctor --json

Tips:
  Read-only checks for Node (>=20), git, and Docker. Writes nothing.
`;
