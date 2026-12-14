import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";

export interface BundleFileSize {
  file: string;
  bytes: number;
  gzipBytes: number;
}

export async function measureFiles(
  files: string[],
  cwd: string,
): Promise<{ files: BundleFileSize[]; totalBytes: number; gzipBytes: number }> {
  const rows: BundleFileSize[] = [];
  let totalBytes = 0;
  let gzipBytes = 0;

  for (const absolute of files) {
    try {
      const s = await stat(absolute);
      if (!s.isFile()) {
        continue;
      }
      const raw = await readFile(absolute);
      const gz = gzipSync(raw);
      const rel = path.relative(cwd, absolute) || absolute;
      rows.push({ file: rel, bytes: s.size, gzipBytes: gz.byteLength });
      totalBytes += s.size;
      gzipBytes += gz.byteLength;
    } catch {
      // skip unreadable
    }
  }

  rows.sort((a, b) => b.bytes - a.bytes);
  return { files: rows, totalBytes, gzipBytes };
}
