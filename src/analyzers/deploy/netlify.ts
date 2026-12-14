import type { PhasePattern } from "./types.js";

export const netlifyPatterns: PhasePattern[] = [
  {
    phase: "upload",
    patterns: [/uploading/i, /hashing/i, /different files to upload/i, /cdn diffing/i],
  },
  {
    phase: "install",
    patterns: [
      /installing dependencies/i,
      /npm install/i,
      /yarn install/i,
      /pnpm install/i,
      /v\d+\.\d+\.\d+ downloading/i,
    ],
  },
  {
    phase: "build",
    patterns: [/build command/i, /running build/i, /npm run build/i, /building site/i],
  },
  {
    phase: "optimize",
    patterns: [/optimizing assets/i, /post processing/i, /processing functions/i, /minify/i],
  },
  {
    phase: "release",
    patterns: [
      /deploy is live/i,
      /unique deploy url/i,
      /website url/i,
      /build succeeded/i,
      /done waiting/i,
    ],
  },
];
