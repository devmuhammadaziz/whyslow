import { describe, expect, it } from "vitest";

import { aggregateProfile, packageFromUrl, toPackageSelfTimes } from "../src/core/cpuprofile.js";

describe("packageFromUrl", () => {
  it("extracts scoped and unscoped packages", () => {
    expect(packageFromUrl("/app/node_modules/typescript/lib/tsc.js")).toBe("typescript");
    expect(packageFromUrl("/app/node_modules/@babel/core/lib/index.js")).toBe("@babel/core");
  });

  it("maps project files to your code", () => {
    expect(packageFromUrl("/Users/me/app/src/main.ts", "/Users/me/app")).toBe("your code");
  });

  it("ignores node internals", () => {
    expect(packageFromUrl("node:internal/process")).toBeNull();
    expect(packageFromUrl("native")).toBeNull();
  });
});

describe("aggregateProfile", () => {
  it("aggregates hit counts by package", () => {
    const hits = aggregateProfile(
      {
        nodes: [
          {
            id: 1,
            hitCount: 38,
            callFrame: { url: "/proj/node_modules/typescript/lib/tsc.js" },
          },
          {
            id: 2,
            hitCount: 12,
            callFrame: { url: "/proj/node_modules/sharp/lib/index.js" },
          },
          {
            id: 3,
            hitCount: 4,
            callFrame: { url: "/proj/node_modules/esbuild/lib/main.js" },
          },
          {
            id: 4,
            hitCount: 20,
            callFrame: { url: "/proj/src/index.ts" },
          },
        ],
      },
      "/proj",
    );

    const rows = toPackageSelfTimes(hits, 1000);
    expect(rows[0]?.label).toBe("typescript");
    expect(Math.round(rows[0]?.percent ?? 0)).toBe(51);
    expect(rows.find((r) => r.label === "your code")?.hitCount).toBe(20);
  });
});
