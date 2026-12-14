/**
 * Format a duration in milliseconds for terminal display.
 * Examples: 850ms, 4.2s, 1m 12s
 */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) {
    return "0ms";
  }

  if (ms < 1000) {
    return `${String(Math.round(ms))}ms`;
  }

  const totalSeconds = ms / 1000;
  if (totalSeconds < 60) {
    const rounded =
      totalSeconds >= 10 ? Math.round(totalSeconds) : Math.round(totalSeconds * 10) / 10;
    return `${String(rounded)}s`;
  }

  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.round(totalSeconds % 60);
  if (seconds === 0) {
    return `${String(minutes)}m`;
  }
  return `${String(minutes)}m ${String(seconds)}s`;
}

/**
 * Format a byte size for terminal display.
 * Examples: 842 KB, 1.4 MB
 */
export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "0 B";
  }

  if (bytes < 1024) {
    return `${String(Math.round(bytes))} B`;
  }

  const kb = bytes / 1024;
  if (kb < 1024) {
    const rounded = kb >= 100 ? Math.round(kb) : Math.round(kb * 10) / 10;
    return `${String(rounded)} KB`;
  }

  const mb = kb / 1024;
  if (mb < 1024) {
    const rounded = mb >= 100 ? Math.round(mb) : Math.round(mb * 10) / 10;
    return `${String(rounded)} MB`;
  }

  const gb = mb / 1024;
  const rounded = gb >= 100 ? Math.round(gb) : Math.round(gb * 10) / 10;
  return `${String(rounded)} GB`;
}

export function formatPercent(value: number, total: number): string {
  if (total <= 0 || !Number.isFinite(value) || !Number.isFinite(total)) {
    return "0%";
  }
  const pct = Math.round((value / total) * 100);
  return `${String(pct)}%`;
}
