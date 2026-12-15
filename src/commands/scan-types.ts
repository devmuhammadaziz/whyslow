import type { Finding } from "../core/finding.js";

import type { CommandOptions } from "./options.js";

export interface ScanCommandOptions extends CommandOptions {
  path?: string;
  run?: boolean;
  includeTests?: boolean;
  verbose?: boolean;
  fixPlan?: boolean;
  exportPrompt?: boolean;
}

export interface ScanResultJson {
  schemaVersion: number;
  score: number;
  findings: Finding[];
  topFixes: string[];
  mode: "project" | "folder" | "file";
  target: string;
  scoreExplanation: string;
  fileGraph?: {
    entry: string;
    totalBytes: number;
    bundleMs: number;
    heaviest: Array<{ path: string; bytes: number }>;
  };
  build?: {
    totalMs: number;
    exitCode: number;
    steps: Array<{ label: string; durationMs: number }>;
  };
  monorepo?: { apps: string[]; tools: string[] };
  warnings: string[];
  nextSteps: string[];
  runId?: string;
}
