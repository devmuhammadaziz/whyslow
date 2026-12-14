import { z } from "zod";

export const testCaseSchema = z.object({
  name: z.string(),
  file: z.string(),
  durationMs: z.number().nonnegative(),
  status: z.enum(["passed", "failed", "skipped", "pending"]),
});

export type TestCaseResult = z.infer<typeof testCaseSchema>;

export const testFileSchema = z.object({
  file: z.string(),
  durationMs: z.number().nonnegative(),
  setupMs: z.number().nonnegative().optional(),
});

export type TestFileResult = z.infer<typeof testFileSchema>;

export interface TestParseResult {
  tests: TestCaseResult[];
  files: TestFileResult[];
  totalMs: number;
  setupMs: number | null;
  warning?: string;
}
