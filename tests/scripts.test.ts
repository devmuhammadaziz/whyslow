import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { resolveBuildSegments, splitChainedScript } from "../src/core/scripts.js";

describe("splitChainedScript", () => {
  it("splits on top-level &&", () => {
    expect(splitChainedScript("tsc && vite build")).toEqual(["tsc", "vite build"]);
  });

  it("keeps && inside quotes", () => {
    expect(splitChainedScript('echo "a && b" && vite build')).toEqual([
      'echo "a && b"',
      "vite build",
    ]);
  });
});

describe("resolveBuildSegments", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });

  it("expands prebuild, chained build, and postbuild", async () => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), "whyslow-scripts-"));
    dirs.push(cwd);
    await writeFile(
      path.join(cwd, "package.json"),
      JSON.stringify({
        scripts: {
          prebuild: "node ./pre.js",
          build: "tsc && vite build",
          postbuild: "node ./post.js",
        },
      }),
    );

    const { segments } = await resolveBuildSegments(cwd);
    expect(segments.map((s) => s.label)).toEqual([
      "prebuild",
      "type-check",
      "vite build",
      "postbuild",
    ]);
  });

  it("uses passthrough custom command as a single segment", async () => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), "whyslow-scripts-"));
    dirs.push(cwd);
    const { segments, displayCommand } = await resolveBuildSegments(cwd, ["npm", "run", "build"]);
    expect(displayCommand).toBe("npm run build");
    expect(segments).toHaveLength(1);
    expect(segments[0]?.kind).toBe("custom");
  });
});
