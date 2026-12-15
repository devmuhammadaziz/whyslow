import { WhySlowError } from "../core/errors.js";

export async function withErrors(fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (error) {
    if (error instanceof WhySlowError) {
      console.error(error.message);
      process.exitCode = 1;
      return;
    }
    throw error;
  }
}

export function printOsNote(): void {
  if (process.platform === "darwin") {
    return;
  }
  console.error("Note: whyslow v1 is tested on macOS only; continuing anyway on this OS.");
}
