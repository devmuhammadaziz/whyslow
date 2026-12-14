import { z } from "zod";

export const phaseSchema = z.object({
  label: z.string(),
  durationMs: z.number().nonnegative(),
});

export type Phase = z.infer<typeof phaseSchema>;

export interface ParseResult {
  phases: Phase[];
  totalMs: number | null;
  warning?: string;
}
