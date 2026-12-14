import { describe, expect, it } from "vitest";

import { groupRoute, matchesOnlyPrefix } from "../src/core/routes.js";
import { RequestRecorder } from "../src/dev/recorder.js";

describe("groupRoute", () => {
  it("groups numeric, uuid, and hash segments", () => {
    expect(groupRoute("/api/users/123")).toBe("/api/users/:id");
    expect(groupRoute("/api/users/123/orders/9")).toBe("/api/users/:id/orders/:id");
    expect(groupRoute("/products/550e8400-e29b-41d4-a716-446655440000")).toBe("/products/:id");
    expect(groupRoute("/assets/abcdef0123456789abcdef0123456789")).toBe("/assets/:hash");
  });

  it("keeps static segments and strips query strings", () => {
    expect(groupRoute("/api/users?active=1")).toBe("/api/users");
    expect(groupRoute("/")).toBe("/");
  });
});

describe("matchesOnlyPrefix", () => {
  it("filters by prefix", () => {
    expect(matchesOnlyPrefix("/api/users", "/api")).toBe(true);
    expect(matchesOnlyPrefix("/health", "/api")).toBe(false);
    expect(matchesOnlyPrefix("/api", "/api")).toBe(true);
  });
});

describe("RequestRecorder", () => {
  it("aggregates avg/p95/slow counts by pattern", () => {
    const recorder = new RequestRecorder();
    recorder.record({
      method: "GET",
      url: "/api/users/1",
      status: 200,
      ttfbMs: 10,
      totalMs: 100,
      sizeBytes: 10,
    });
    recorder.record({
      method: "GET",
      url: "/api/users/2",
      status: 200,
      ttfbMs: 20,
      totalMs: 900,
      sizeBytes: 20,
    });
    recorder.record({
      method: "GET",
      url: "/health",
      status: 200,
      ttfbMs: 1,
      totalMs: 5,
      sizeBytes: 2,
    });

    const stats = recorder.stats();
    expect(stats[0]?.pattern).toBe("/api/users/:id");
    expect(stats[0]?.count).toBe(2);
    expect(stats[0]?.averageMs).toBe(500);
    expect(stats[0]?.slowCount).toBe(1);
    expect(stats[0]?.p95Ms).toBe(900);
  });

  it("honors --only prefix", () => {
    const recorder = new RequestRecorder({ only: "/api" });
    expect(
      recorder.record({
        method: "GET",
        url: "/health",
        status: 200,
        ttfbMs: 1,
        totalMs: 1,
        sizeBytes: 1,
      }),
    ).toBeNull();
    expect(
      recorder.record({
        method: "GET",
        url: "/api/x",
        status: 200,
        ttfbMs: 1,
        totalMs: 1,
        sizeBytes: 1,
      }),
    ).not.toBeNull();
    expect(recorder.all()).toHaveLength(1);
  });
});
