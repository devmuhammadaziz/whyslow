export interface HistoryLayer {
  sizeBytes: number;
  createdBy: string;
  id: string;
}

/**
 * Parse `docker history --no-trunc --format '{{.Size}}\t{{.CreatedBy}}\t{{.ID}}'`.
 */
export function parseDockerHistory(output: string): HistoryLayer[] {
  const rows: HistoryLayer[] = [];
  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }
    const [sizeRaw, createdBy, id] = line.split("\t");
    if (!sizeRaw || !createdBy) {
      continue;
    }
    const sizeBytes = parseDockerSize(sizeRaw.trim());
    rows.push({
      sizeBytes,
      createdBy: createdBy.trim(),
      id: (id ?? "").trim() || "(missing)",
    });
  }
  return rows;
}

export function parseDockerSize(raw: string): number {
  const match = /^([\d.]+)\s*(B|KB|MB|GB|TB)?$/i.exec(raw.trim());
  if (!match?.[1]) {
    return 0;
  }
  const value = Number(match[1]);
  if (!Number.isFinite(value)) {
    return 0;
  }
  const unit = (match[2] ?? "B").toUpperCase();
  switch (unit) {
    case "KB":
      return value * 1024;
    case "MB":
      return value * 1024 * 1024;
    case "GB":
      return value * 1024 * 1024 * 1024;
    case "TB":
      return value * 1024 * 1024 * 1024 * 1024;
    default:
      return value;
  }
}
