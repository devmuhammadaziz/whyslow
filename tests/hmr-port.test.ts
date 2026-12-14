import { describe, expect, it } from "vitest";

import { parseHmrFromChunk } from "../src/core/hmr.js";
import { detectPortFromOutput } from "../src/core/port-detect.js";

describe("detectPortFromOutput", () => {
  it("parses common Vite/Next style URLs", () => {
    expect(detectPortFromOutput("  ➜  Local:   http://localhost:5173/\n")).toBe(5173);
    expect(detectPortFromOutput("ready - started server on 0.0.0.0:3000")).toBe(3000);
    expect(detectPortFromOutput("Listening on http://127.0.0.1:8080")).toBe(8080);
  });
});

describe("parseHmrFromChunk", () => {
  it("extracts HMR and rebuild timings", () => {
    const events = parseHmrFromChunk(
      "hmr update /src/App.tsx 12.5ms\n✓ rebuilt in 84ms\ncompiled successfully in 1.2s\n",
    );
    expect(events.length).toBeGreaterThanOrEqual(2);
    expect(events.some((e) => e.label === "hmr" && e.durationMs === 12.5)).toBe(true);
    expect(events.some((e) => e.durationMs === 84 || e.durationMs === 1200)).toBe(true);
  });
});
