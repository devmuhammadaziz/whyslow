import type { PhasePattern } from "./types.js";

export const railwayPatterns: PhasePattern[] = [
  {
    phase: "upload",
    patterns: [/uploading/i, /packing/i, /scheduling build/i, /build assigned/i],
  },
  {
    phase: "install",
    patterns: [/installing/i, /npm (?:ci|install)/i, /pnpm install/i, /yarn install/i],
  },
  {
    phase: "build",
    patterns: [/building/i, /npm run build/i, /railpack/i, /dockerfile/i],
  },
  {
    phase: "optimize",
    patterns: [/publishing/i, /exporting/i, /compressing/i, /snapshot/i],
  },
  {
    phase: "release",
    patterns: [/deploying/i, /deployment live/i, /healthcheck/i, /service is online/i, /success/i],
  },
];
