import path from "node:path";

import { createFinding, type Finding } from "../../core/finding.js";
import { pathExists, readTextIfExists } from "../../core/fs-walk.js";

export type DockerStaticFinding = Finding;

const LARGE_BASES = [
  /^FROM\s+ubuntu(?::|$)/i,
  /^FROM\s+debian(?::|$)/i,
  /^FROM\s+node(?::(?!.*(?:alpine|slim))\S*)?$/i,
  /^FROM\s+python(?::(?!.*(?:alpine|slim))\S*)?$/i,
  /^FROM\s+[^:\s]+(?::latest)?\s*$/i,
];

function stripContinuation(content: string): string[] {
  const logical: string[] = [];
  let buf = "";
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, "");
    if (!line || line.trimStart().startsWith("#")) {
      continue;
    }
    if (line.endsWith("\\")) {
      buf += `${line.slice(0, -1)} `;
      continue;
    }
    logical.push(`${buf}${line}`.trim());
    buf = "";
  }
  if (buf.trim()) {
    logical.push(buf.trim());
  }
  return logical;
}

export async function findDockerfile(cwd: string): Promise<string | null> {
  for (const name of ["Dockerfile", "dockerfile", "Dockerfile.dev"]) {
    const full = path.join(cwd, name);
    if (await pathExists(full)) {
      return full;
    }
  }
  return null;
}

/**
 * Static Dockerfile checks (no Docker daemon required).
 */
export async function analyzeDockerfile(cwd: string, dockerfilePath: string): Promise<Finding[]> {
  const raw = (await readTextIfExists(dockerfilePath)) ?? "";
  const lines = stripContinuation(raw);
  const findings: Finding[] = [];

  const fromCount = lines.filter((l) => /^FROM\s+/i.test(l)).length;
  if (fromCount < 2) {
    findings.push(
      createFinding({
        id: "no-multistage",
        severity: "warn",
        title: "No multi-stage build",
        evidence: `Found ${String(fromCount)} FROM instruction(s)`,
        why: "A single stage often ships compilers, caches, and build tools in the final image.",
        fix: "Use a builder stage plus a slim runtime stage to avoid shipping compilers and caches.",
        fixSnippet:
          "FROM node:20-alpine AS build\nWORKDIR /app\nCOPY package*.json .\nRUN npm ci\nCOPY . .\nRUN npm run build\n\nFROM node:20-alpine\nCOPY --from=build /app/dist ./dist",
        effort: "1 hour",
        impact: "medium",
        confidence: "verified",
      }),
    );
  }

  if (!(await pathExists(path.join(cwd, ".dockerignore")))) {
    findings.push(
      createFinding({
        id: "no-dockerignore",
        severity: "warn",
        title: "Missing .dockerignore",
        evidence: "No .dockerignore next to the Dockerfile",
        why: "Docker sends the whole tree as context, so node_modules/.git bloat every build upload.",
        fix: "Add a .dockerignore excluding node_modules, .git, dist, and local caches.",
        fixSnippet: "node_modules\n.git\ndist\ncoverage\n.whyslow",
        effort: "1 minute",
        impact: "high",
        confidence: "verified",
      }),
    );
  }

  const copyAllIndex = lines.findIndex((l) => /^COPY\s+(\.|\.\/)\s+(\.|\.\/)\s*$/i.test(l));
  const installIndex = lines.findIndex((l) =>
    /^(RUN\s+).*\b(npm|pnpm|yarn|pip|apt-get|apk)\b.*\b(install|ci|add)\b/i.test(l),
  );
  if (copyAllIndex >= 0 && installIndex >= 0 && copyAllIndex < installIndex) {
    findings.push(
      createFinding({
        id: "copy-before-install",
        severity: "critical",
        title: "COPY . . before dependency install",
        evidence: `Line-ish order: COPY . . at step ${String(copyAllIndex + 1)} before install at ${String(installIndex + 1)}`,
        why: "Any source change invalidates the dependency install layer, forcing full reinstalls.",
        fix: "Copy package manifests first, run install, then COPY the rest so dependency layers stay cached.",
        fixSnippet: "COPY package.json package-lock.json ./\nRUN npm ci\nCOPY . .",
        effort: "10 minutes",
        impact: "high",
        confidence: "verified",
      }),
    );
  }

  const aptLines = lines.filter((l) => /apt-get\s+install/i.test(l));
  for (const line of aptLines) {
    if (!/rm\s+-rf\s+\/var\/lib\/apt\/lists/i.test(line)) {
      findings.push(
        createFinding({
          id: "apt-no-cleanup",
          severity: "warn",
          title: "apt-get without cleanup",
          evidence: line.slice(0, 120),
          why: "Leaving apt lists in the layer permanently inflates image size.",
          fix: "Chain `rm -rf /var/lib/apt/lists/*` in the same RUN as apt-get install.",
          fixSnippet:
            "RUN apt-get update && apt-get install -y curl && rm -rf /var/lib/apt/lists/*",
          effort: "1 minute",
          impact: "medium",
          confidence: "verified",
        }),
      );
      break;
    }
  }

  for (const line of lines) {
    if (!/^FROM\s+/i.test(line)) {
      continue;
    }
    if (/\b(alpine|slim|distroless|scratch)\b/i.test(line)) {
      continue;
    }
    if (LARGE_BASES.some((re) => re.test(line))) {
      findings.push(
        createFinding({
          id: "large-base",
          severity: "info",
          title: "Possibly large base image",
          evidence: line,
          why: "Fat base images increase pull time and final image weight.",
          fix: "Prefer alpine/slim/distroless tags when possible to shrink image size and pull time.",
          fixSnippet: "FROM node:20-alpine",
          effort: "10 minutes",
          impact: "low",
          confidence: "heuristic",
        }),
      );
      break;
    }
  }

  const hasManifestCopy = lines.some(
    (l) => /^COPY\s+.*package(-lock)?\.json/i.test(l) || /^COPY\s+.*pnpm-lock/i.test(l),
  );
  const hasInstall = installIndex >= 0;
  if (hasInstall && !hasManifestCopy && copyAllIndex >= 0) {
    findings.push(
      createFinding({
        id: "unordered-layers",
        severity: "warn",
        title: "Layer order is not cache-friendly",
        evidence: "Dependencies install without a dedicated package manifest COPY",
        why: "Without a dedicated manifest COPY, dependency layers rarely stay cached across builds.",
        fix: "Order: FROM → WORKDIR → COPY manifests → RUN install → COPY source → CMD.",
        fixSnippet: "COPY package.json pnpm-lock.yaml ./\nRUN pnpm install --frozen-lockfile",
        effort: "10 minutes",
        impact: "high",
        confidence: "verified",
      }),
    );
  }

  return findings;
}

export function suggestDockerOrder(findings: Finding[]): string[] {
  const suggestions: string[] = [];
  if (findings.some((f) => f.id === "copy-before-install" || f.id === "unordered-layers")) {
    suggestions.push(
      "Suggested order: FROM → WORKDIR → COPY package.json lockfile → RUN install → COPY . → CMD/ENTRYPOINT.",
    );
  }
  if (findings.some((f) => f.id === "no-multistage")) {
    suggestions.push(
      "Add a multi-stage build: compile in a builder image, copy artifacts into a slim runtime.",
    );
  }
  if (findings.some((f) => f.id === "no-dockerignore")) {
    suggestions.push("Create .dockerignore with node_modules, .git, dist, coverage, and .env*.");
  }
  if (suggestions.length === 0) {
    suggestions.push(
      "Dockerfile structure looks cache-friendly. Keep manifests above source copies.",
    );
  }
  return suggestions.slice(0, 3);
}
