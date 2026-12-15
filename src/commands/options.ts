export interface CommandOptions {
  json?: boolean;
  only?: string;
  passthrough?: string[];
  cwd?: string;
  run?: boolean;
  path?: string;
  git?: string;
  failOnRegression?: number;
  runA?: string;
  runB?: string;
  commandHint?: string;
  runs?: number;
  saveLogs?: boolean;
  yes?: boolean;
  includeTests?: boolean;
  verbose?: boolean;
  fixPlan?: boolean;
  exportPrompt?: boolean;
  /** "all" shows heuristic Ideas (unverified). Default hides them. */
  suggestions?: "all" | "default";
}
