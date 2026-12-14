import { z } from "zod";

export const deployPlatformSchema = z.enum(["vercel", "netlify", "fly", "railway", "generic"]);
export type DeployPlatform = z.infer<typeof deployPlatformSchema>;

export const deployPhaseNameSchema = z.enum(["upload", "install", "build", "optimize", "release"]);
export type DeployPhaseName = z.infer<typeof deployPhaseNameSchema>;

export interface PhasePattern {
  phase: DeployPhaseName;
  patterns: RegExp[];
}

export interface DeployPhase {
  label: DeployPhaseName | "deploy";
  durationMs: number;
}

export interface DeployParseResult {
  platform: DeployPlatform;
  phases: DeployPhase[];
  totalMs: number | null;
  warning?: string;
}
