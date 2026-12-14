import { describe, expect, it } from "vitest";

import { renderBarChart } from "../src/ui/chart.js";

describe("renderBarChart", () => {
  it("renders slowest first with durations and percentages", () => {
    const output = renderBarChart(
      [
        { label: "compile", durationMs: 2000 },
        { label: "install", durationMs: 5000 },
        { label: "link", durationMs: 500 },
      ],
      { useColor: false, width: 10 },
    );

    expect(output).toMatchInlineSnapshot(`
      "install  ██████████        5s   67%
      compile  ████░░░░░░        2s   27%
      link     █░░░░░░░░░     500ms    7%"
    `);
  });

  it("returns empty string for no items", () => {
    expect(renderBarChart([])).toBe("");
  });

  it("respects explicit totalMs", () => {
    const output = renderBarChart([{ label: "step", durationMs: 250 }], {
      useColor: false,
      width: 4,
      totalMs: 1000,
    });
    expect(output).toContain("25%");
  });
});
