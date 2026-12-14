import type { PhasePattern } from "./types.js";

export const genericPatterns: PhasePattern[] = [
  {
    phase: "upload",
    patterns: [/upload/i, /pushing/i, /sending/i, /transfer/i],
  },
  {
    phase: "install",
    patterns: [/npm (?:ci|install)/i, /yarn install/i, /pnpm install/i, /installing dependencies/i],
  },
  {
    phase: "build",
    patterns: [/building/i, /npm run build/i, /compiling/i, /docker build/i],
  },
  {
    phase: "optimize",
    patterns: [/optimiz/i, /minify/i, /compress/i, /post-?process/i],
  },
  {
    phase: "release",
    patterns: [/deploy(?:ed|ment)?/i, /released?/i, /health\s*check/i, /live at/i, /propagat/i],
  },
];
