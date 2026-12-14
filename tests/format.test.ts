import { describe, expect, it } from "vitest";

import { formatDuration, formatPercent, formatSize } from "../src/ui/format.js";

describe("formatDuration", () => {
  it("formats milliseconds under one second", () => {
    expect(formatDuration(850)).toBe("850ms");
    expect(formatDuration(0)).toBe("0ms");
  });

  it("formats seconds", () => {
    expect(formatDuration(4200)).toBe("4.2s");
    expect(formatDuration(10500)).toBe("11s");
  });

  it("formats minutes and seconds", () => {
    expect(formatDuration(72000)).toBe("1m 12s");
    expect(formatDuration(60000)).toBe("1m");
  });

  it("handles invalid input", () => {
    expect(formatDuration(-5)).toBe("0ms");
    expect(formatDuration(Number.NaN)).toBe("0ms");
  });
});

describe("formatSize", () => {
  it("formats bytes", () => {
    expect(formatSize(512)).toBe("512 B");
  });

  it("formats kilobytes", () => {
    expect(formatSize(842 * 1024)).toBe("842 KB");
  });

  it("formats megabytes", () => {
    expect(formatSize(1.4 * 1024 * 1024)).toBe("1.4 MB");
  });

  it("handles invalid input", () => {
    expect(formatSize(-1)).toBe("0 B");
  });
});

describe("formatPercent", () => {
  it("rounds percentages", () => {
    expect(formatPercent(30, 100)).toBe("30%");
    expect(formatPercent(1, 3)).toBe("33%");
  });

  it("handles zero total", () => {
    expect(formatPercent(10, 0)).toBe("0%");
  });
});
