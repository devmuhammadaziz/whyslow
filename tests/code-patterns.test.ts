import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { detectProjectContext } from "../src/core/project-context.js";
import { scanCodePatterns } from "../src/scanners/code-patterns.js";

const fixture = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "scan-patterns",
);

describe("code-patterns scanner", () => {
  it("detects cycles, dynamic-import opportunities, fonts, polyfills, tests importing app", async () => {
    const ctx = await detectProjectContext(fixture);
    const findings = await scanCodePatterns(fixture, ctx);
    const ids = findings.map((f) => f.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "circular-imports",
        "dynamic-import-opportunity",
        "unoptimized-fonts",
        "unnecessary-polyfills",
        "tests-import-whole-app",
        "lint-format-build-output",
      ]),
    );
    for (const f of findings) {
      expect(f.why.length).toBeGreaterThan(0);
      expect(f.confidence).toMatch(/measured|verified|heuristic/);
      expect(f.effort).toMatch(/minute|hour/);
    }
  });
});
