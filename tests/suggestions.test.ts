import { describe, expect, it } from "vitest";

import { buildSuggestions, isFastBuild, pickBottleneck } from "../src/ui/suggestions.js";
import { renderReportFooter } from "../src/ui/report.js";

describe("honest build advice", () => {
  it("treats sub-1s builds as already fast", () => {
    expect(isFastBuild(25)).toBe(true);
    expect(isFastBuild(999)).toBe(true);
    expect(isFastBuild(1000)).toBe(false);
  });

  it("skips bottleneck unless 2+ steps, >1s, and >30% of total", () => {
    expect(pickBottleneck([{ label: "only", durationMs: 5000 }], [], 5000)).toBeNull();

    expect(
      pickBottleneck(
        [
          { label: "a", durationMs: 800 },
          { label: "b", durationMs: 700 },
        ],
        [],
        1500,
      ),
    ).toBeNull();

    // Top step is over 1s but under 30% of total → no bottleneck.
    expect(
      pickBottleneck(
        [
          { label: "a", durationMs: 2500 },
          { label: "b", durationMs: 2500 },
          { label: "c", durationMs: 2500 },
          { label: "d", durationMs: 2500 },
        ],
        [],
        10_000,
      ),
    ).toBeNull();

    expect(
      pickBottleneck(
        [
          { label: "type-check", durationMs: 4000 },
          { label: "bundle", durationMs: 1000 },
        ],
        [],
        5000,
      ),
    ).toEqual({ label: "type-check", durationMs: 4000 });
  });

  it("only suggests causes it can name, never generic profile advice", () => {
    const typed = buildSuggestions({
      steps: [
        { label: "type-check", durationMs: 4000 },
        { label: "bundle", durationMs: 1000 },
      ],
      packages: [],
      totalMs: 5000,
    });
    expect(typed.join(" ")).toMatch(/Type-check/i);
    expect(typed.join(" ")).not.toMatch(/profile that step/i);

    const empty = buildSuggestions({
      steps: [
        { label: "compile", durationMs: 4000 },
        { label: "link", durationMs: 1000 },
      ],
      packages: [],
      totalMs: 5000,
    });
    expect(empty).toEqual([]);

    const fast = buildSuggestions({
      steps: [{ label: "echo", durationMs: 8 }],
      packages: [],
      totalMs: 8,
    });
    expect(fast).toEqual([]);
  });

  it("footer omits bottleneck and suggestions when none apply", () => {
    expect(
      renderReportFooter([{ label: "echo", durationMs: 8 }], {
        useColor: false,
        bottleneck: null,
        suggestions: [],
      }),
    ).toBe("");

    expect(
      renderReportFooter(
        [
          { label: "type-check", durationMs: 4000 },
          { label: "bundle", durationMs: 1000 },
        ],
        {
          useColor: false,
          bottleneck: { label: "type-check", durationMs: 4000 },
          suggestions: ["Type-check is expensive in-build."],
        },
      ),
    ).toMatchInlineSnapshot(`
      "Biggest bottleneck: type-check (4s)
      Suggestions:
        1. Type-check is expensive in-build."
    `);
  });
});
