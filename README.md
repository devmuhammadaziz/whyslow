# whyslow

Find out **why** a project is slow — builds, tests, bundles, Docker, and deploys.

macOS-first Node.js CLI. Everything runs locally. Run history stays in `.whyslow/runs/` inside your project and is never sent over the network.

## Install

```bash
npm i -g @devmuhammadaziz/whyslow
whyslow --version   # 1.0.0
```

Requires **Node 20+**. Verify your machine:

```bash
whyslow doctor
```

```
whyslow doctor
Read-only checks. Writes nothing.

[ok]   node     v22.14.0 (requires >=20)
[ok]   git      git version 2.50.1
[warn] docker   Docker CLI found but daemon not running — start Docker Desktop

Ready.
```

## Quick start

```bash
cd your-project
whyslow              # static scan (score + findings)
whyslow build        # profile the build
whyslow --help       # every command with examples
```

On first run you get a short welcome; after that, commands go straight to work.

## Commands

Global flags (most commands):

| Flag | Meaning |
|------|---------|
| `--json` | Machine-readable JSON |
| `--only <path>` | Scope to a folder or file |

### `whyslow` / `whyslow scan`

Static scan for slowdown causes (heavy deps, big assets, lockfile issues, etc.). Pass a path to analyze one file or folder.

```bash
whyslow
whyslow scan src/App.tsx
whyslow scan --run          # also time a build and merge findings
whyslow scan --json
```

Example (human output):

```
whyslow scan
Score: 42/100

[critical] moment is a heavy date library
  evidence: dependencies include "moment"
  fix:      Prefer dayjs or native Intl when possible

Top fixes
  1. Replace moment with a lighter date library
  2. Add images to an optimized pipeline
```

### `whyslow build`

Runs your project build (from `package.json` scripts), times phases, and attributes CPU time when a Node CPU profile is available.

```bash
whyslow build
whyslow build -- -- --mode production
whyslow build --json
```

Example:

```
whyslow build
Total:  3.2s

transform ▇▇▇▇▇▇▇▇▇▇ 1.8s
generate  ▇▇▇▇ 0.9s
...
Bottleneck: transform
```

### `whyslow dev`

Wraps the dev server behind a local reverse proxy, times routes/HMR, and prints a report when you stop (Ctrl+C).

```bash
whyslow dev
whyslow dev -- -- --port 3001
```

### `whyslow compare`

Diff two saved runs, or build a git ref in a temporary worktree and compare.

```bash
whyslow compare
whyslow compare <runA> <runB>
whyslow compare --git HEAD~1
whyslow compare --fail-on-regression 10
```

### `whyslow bundle`

Analyze production build output size and composition (run a build first).

```bash
whyslow build && whyslow bundle
whyslow bundle --only dist/assets
whyslow bundle --json
```

Example:

```
whyslow bundle
Total JS:  412 KB

chunk-vendor.js  ▇▇▇▇▇▇▇▇ 280 KB
index.js         ▇▇▇ 90 KB
```

### `whyslow deploy`

Profile a real deploy CLI. Pass the command after `--`.

```bash
whyslow deploy -- vercel --prod
whyslow deploy -- fly deploy
whyslow deploy --json -- vercel
```

### `whyslow test`

Detects vitest, jest, or pytest; runs with a JSON/`--durations` reporter; charts the slowest tests and files; flags tests over 1s.

```bash
whyslow test
whyslow test --only src/api
whyslow test --json
```

Example:

```
whyslow test
Runner: vitest
Total:  4.1s

Slowest tests
api fetches users  ▇▇▇▇▇▇▇▇ 1.5s
api fetches orders ▇▇▇▇ 0.8s

Tests slower than 1s:
     1.5s  api fetches users
```

### `whyslow docker`

Static Dockerfile analysis (COPY order, `.dockerignore`, apt cleanup, multi-stage, base image), then `docker build --progress=plain` with layer timings and `docker history` sizes when the daemon is up.

```bash
whyslow docker
whyslow docker --json
```

If Docker is not running, you still get static findings:

```
Docker does not appear to be running. Start Docker Desktop, then re-run for build timings.
Static analysis below still applies.
```

### `whyslow doctor`

Read-only environment check (Node ≥20, git, Docker). **Writes nothing.**

```bash
whyslow doctor
whyslow doctor --json
```

## Local history

Successful profiling commands append JSON under:

```
.whyslow/runs/<uuid>.json
```

Only inside the project. Nothing is uploaded.

## Homebrew (tap — coming later)

A Homebrew formula will ship via a tap once v1 is tagged. Planned flow:

```bash
brew tap <owner>/whyslow
brew install whyslow
```

Until then, use npm:

```bash
npm i -g @devmuhammadaziz/whyslow
```

## Development

```bash
npm install
npm run build          # → dist/cli.js
npm link               # optional: use local binary as `whyslow`
npm run typecheck
npm run lint
npm test
```

## License

MIT
