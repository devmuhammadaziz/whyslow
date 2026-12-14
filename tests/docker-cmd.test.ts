import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";

import { describe, expect, it, vi } from "vitest";

import { parseDockerBuildLog } from "../src/analyzers/docker/build-log.js";
import { parseDockerHistory, parseDockerSize } from "../src/analyzers/docker/history.js";
import { analyzeDockerfile, suggestDockerOrder } from "../src/analyzers/docker/static.js";
import { runDocker } from "../src/commands/docker.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const logs = path.join(root, "fixtures", "logs");
const badDocker = path.join(root, "fixtures", "docker-bad");
const goodDocker = path.join(root, "fixtures", "docker-project");

describe("docker parsers", () => {
  it("parses progress=plain step timings and cache hits", async () => {
    const raw = await readFile(path.join(logs, "docker-build-plain.txt"), "utf8");
    const layers = parseDockerBuildLog(raw);
    expect(layers[0]?.step).toMatch(/npm install/i);
    expect(layers[0]?.durationMs).toBe(12400);
    expect(layers.find((l) => /\]\s+FROM\s+/i.test(l.step))?.cache).toBe("hit");
    expect(layers.find((l) => /npm install/i.test(l.step))?.cache).toBe("miss");
  });

  it("parses docker history sizes", async () => {
    const raw = await readFile(path.join(logs, "docker-history.txt"), "utf8");
    const rows = parseDockerHistory(raw);
    expect(rows[0]?.sizeBytes).toBe(parseDockerSize("120MB"));
    expect(rows[0]?.createdBy).toMatch(/npm install/);
  });
});

describe("Dockerfile static analysis", () => {
  it("flags bad patterns in the fixture Dockerfile", async () => {
    const dockerfile = path.join(badDocker, "Dockerfile");
    const findings = await analyzeDockerfile(badDocker, dockerfile);
    const ids = findings.map((f) => f.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "no-multistage",
        "no-dockerignore",
        "copy-before-install",
        "apt-no-cleanup",
      ]),
    );
    expect(suggestDockerOrder(findings).join(" ")).toMatch(/order|multi-stage|dockerignore/i);
  });

  it("is calmer on a better Dockerfile that copies manifests first", async () => {
    const dockerfile = path.join(goodDocker, "Dockerfile");
    const findings = await analyzeDockerfile(goodDocker, dockerfile);
    expect(findings.some((f) => f.id === "copy-before-install")).toBe(false);
  });
});

describe("runDocker with mocked execa", () => {
  it("still returns static findings when Docker is not running", async () => {
    const exec = vi.fn((file: string) => {
      if (file === "docker") {
        return Promise.resolve({
          exitCode: 1,
          stdout: "",
          stderr: "Cannot connect",
          all: "Cannot connect",
        });
      }
      return Promise.resolve({ exitCode: 0, stdout: "", stderr: "", all: "" });
    });

    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runDocker({
        cwd: badDocker,
        json: true,
        exec: exec as unknown as typeof import("execa").execa,
      });
      expect(result.dockerAvailable).toBe(false);
      expect(result.findings.length).toBeGreaterThan(0);
      expect(result.warning).toMatch(/Docker Desktop|not running/i);
      expect(result.layers).toEqual([]);
    } finally {
      console.log = original;
    }
  });

  it("parses build output when docker info succeeds", async () => {
    const buildLog = await readFile(path.join(logs, "docker-build-plain.txt"), "utf8");
    const historyLog = await readFile(path.join(logs, "docker-history.txt"), "utf8");
    const exec = vi.fn((file: string, args: string[] = []) => {
      if (file === "docker" && args[0] === "info") {
        return Promise.resolve({ exitCode: 0, stdout: "Server", stderr: "", all: "Server" });
      }
      if (file === "docker" && args[0] === "build") {
        return Promise.resolve({ exitCode: 0, stdout: buildLog, stderr: "", all: buildLog });
      }
      if (file === "docker" && args[0] === "history") {
        return Promise.resolve({
          exitCode: 0,
          stdout: historyLog,
          stderr: "",
          all: historyLog,
        });
      }
      if (file === "docker" && args[0] === "rmi") {
        return Promise.resolve({ exitCode: 0, stdout: "", stderr: "", all: "" });
      }
      return Promise.resolve({ exitCode: 0, stdout: "", stderr: "", all: "" });
    });

    const original = console.log;
    console.log = () => undefined;
    try {
      const result = await runDocker({
        cwd: goodDocker,
        json: true,
        exec: exec as unknown as typeof import("execa").execa,
      });
      expect(result.dockerAvailable).toBe(true);
      expect(result.layers.length).toBeGreaterThan(0);
      expect(result.history.length).toBeGreaterThan(0);
      expect(result.exitCode).toBe(0);
    } finally {
      console.log = original;
    }
  });
});
