/** Parse tokens like 850ms, 1.2s, 2m into milliseconds. */
export function parseDurationToken(raw: string): number | null {
  const trimmed = raw.trim().toLowerCase();
  const match = /^([\d.]+)\s*(ms|s|m)?$/.exec(trimmed);
  if (!match) {
    return null;
  }
  const value = Number(match[1]);
  if (!Number.isFinite(value)) {
    return null;
  }
  const unit = match[2] ?? "ms";
  if (unit === "s") {
    return value * 1000;
  }
  if (unit === "m") {
    return value * 60_000;
  }
  return value;
}
