import { mkdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { analyzeImportSizes } from "../src/core/imports.js";

describe("analyzeImportSizes", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });

  it("ranks files in a folder by import tree size", async () => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), "whyslow-imports-"));
    dirs.push(cwd);
    const src = path.join(cwd, "src");
    await mkdir(src, { recursive: true });
    await writeFile(path.join(src, "big.ts"), `${"x".repeat(5000)};\nexport const big = 1;\n`);
    await writeFile(
      path.join(src, "app.ts"),
      `import { big } from "./big.js";\nexport const app = big;\n`,
    );
    await writeFile(path.join(src, "tiny.ts"), `export const tiny = 1;\n`);

    const rows = await analyzeImportSizes("src", cwd);
    expect(rows[0]?.file.replaceAll("\\", "/")).toMatch(/app\.ts$/);
    expect(rows[0]?.importSizeBytes ?? 0).toBeGreaterThan(rows.at(-1)?.importSizeBytes ?? 0);
  });
});
