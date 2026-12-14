import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  detectDeployTargets,
  detectDockerfile,
  detectFrameworks,
  detectPackageManager,
  detectProject,
  detectTestRunners,
} from "../src/core/detect.js";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

describe("detect", () => {
  it("detects pnpm + vite + vitest", async () => {
    const cwd = path.join(fixtures, "vite-project");
    expect(await detectPackageManager(cwd)).toBe("pnpm");
    expect(await detectFrameworks(cwd)).toContain("vite");
    expect(await detectTestRunners(cwd)).toContain("vitest");
  });

  it("detects next + jest + vercel", async () => {
    const cwd = path.join(fixtures, "next-project");
    const project = await detectProject(cwd);
    expect(project.frameworks).toContain("next");
    expect(project.testRunners).toContain("jest");
    expect(project.deployTargets).toContain("vercel");
    expect(project.packageManager).toBe("npm");
  });

  it("detects webpack + jest", async () => {
    const cwd = path.join(fixtures, "jest-project");
    expect(await detectFrameworks(cwd)).toContain("webpack");
    expect(await detectTestRunners(cwd)).toContain("jest");
  });

  it("detects Dockerfile and fly deploy target", async () => {
    const cwd = path.join(fixtures, "docker-project");
    expect(await detectDockerfile(cwd)).toBe(true);
    expect(await detectDeployTargets(cwd)).toContain("fly");
  });
});
