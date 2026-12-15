import { describe, expect, it } from "vitest";

import { packageFromModulePath } from "../src/bundle/package-name.js";

describe("packageFromModulePath", () => {
  it("handles pnpm virtual store paths", () => {
    expect(
      packageFromModulePath(
        "/Users/x/proj/node_modules/.pnpm/react@19.0.0/node_modules/react/index.js",
      ),
    ).toBe("react");
    expect(
      packageFromModulePath(
        "node_modules/.pnpm/@scope+pkg@1.2.3_peer@2.0.0/node_modules/@scope/pkg/dist/index.js",
      ),
    ).toBe("@scope/pkg");
  });

  it("decodes URI-encoded scoped segments (Turbopack)", () => {
    expect(packageFromModulePath("node_modules/%40radix-ui/react-dialog/dist/index.mjs")).toBe(
      "@radix-ui/react-dialog",
    );
    expect(
      packageFromModulePath(
        "node_modules/.pnpm/%40babel+runtime@7.23.0/node_modules/%40babel/runtime/helpers/esm/extends.js",
      ),
    ).toBe("@babel/runtime");
  });

  it("never returns workspace path fragments", () => {
    expect(packageFromModulePath("packages/shared/src/index.ts")).toBeNull();
    expect(packageFromModulePath("apps/web/src/app/page.tsx")).toBeNull();
  });
});
