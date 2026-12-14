import type { PhasePattern } from "./types.js";

export const vercelPatterns: PhasePattern[] = [
  {
    phase: "upload",
    patterns: [/uploading/i, /queued/i, /deploying outputs/i, /retrieving project/i],
  },
  {
    phase: "install",
    patterns: [
      /installing dependencies/i,
      /running "npm install/i,
      /running "pnpm install/i,
      /running "yarn install/i,
      /cloned github repository/i,
      /cloning github/i,
    ],
  },
  {
    phase: "build",
    patterns: [
      /running "npm run build/i,
      /running "pnpm (?:run )?build/i,
      /running "yarn (?:run )?build/i,
      /compiled successfully/i,
      /creating an optimized production build/i,
    ],
  },
  {
    phase: "optimize",
    patterns: [
      /collecting page data/i,
      /generating static pages/i,
      /finalizing page optimization/i,
      /tracing/i,
      /build completed/i,
    ],
  },
  {
    phase: "release",
    patterns: [
      /deployment completed/i,
      /production:/i,
      /aliased to/i,
      /aliased:/i,
      /✓\s+deployed/i,
      /ready! deployed/i,
    ],
  },
];
