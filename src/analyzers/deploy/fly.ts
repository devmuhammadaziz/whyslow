import type { PhasePattern } from "./types.js";

export const flyPatterns: PhasePattern[] = [
  {
    phase: "upload",
    patterns: [/sending build context/i, /pushing.*image/i, /uploading/i, /--> pushing/i],
  },
  {
    phase: "install",
    patterns: [
      /run npm (?:ci|install)/i,
      /run yarn install/i,
      /run pnpm install/i,
      /fetching.*packages/i,
      /#\d+\s+\[.*?install/i,
    ],
  },
  {
    phase: "build",
    patterns: [
      /building image/i,
      /run npm run build/i,
      /compiling/i,
      /docker build/i,
      /#\d+\s+\[.*?build/i,
    ],
  },
  {
    phase: "optimize",
    patterns: [/exporting to image/i, /writing image sha/i, /compressing/i, /unpacking image/i],
  },
  {
    phase: "release",
    patterns: [
      /updating existing machines/i,
      /machine .* started/i,
      /health checks/i,
      /waiting for.*healthy/i,
      /visit your newly deployed app/i,
      /deployed successfully/i,
    ],
  },
];
