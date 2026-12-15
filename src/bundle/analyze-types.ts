export interface PackageStat {
  name: string;
  bytes: number;
  chunks: string[];
}

export interface BundleInsights {
  /** Real finding: different versions (if known) or abnormal same-module copies. */
  duplicatedVersions: PackageStat[];
  /** Normal code-splitting note (same package in many chunks) — filtered. */
  multiChunkNormal: PackageStat[];
  /** Abnormal: same module path+size in 4+ client chunks and >50KB. */
  duplicatedModules: Array<{ module: string; bytes: number; chunks: string[] }>;
  oversized: PackageStat[];
  frameworkInternalsNote: string | null;
}
