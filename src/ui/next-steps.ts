import pc from "picocolors";

function useColor(): boolean {
  if (process.env["NO_COLOR"] !== undefined) {
    return false;
  }
  return process.stdout.isTTY;
}

/** Print a short Next steps footer shared by all commands. */
export function printNextSteps(steps: string[]): void {
  if (steps.length === 0) {
    return;
  }
  const color = useColor();
  console.log(color ? pc.bold("Next steps") : "Next steps");
  steps.forEach((step, i) => {
    console.log(`  ${String(i + 1)}. ${step}`);
  });
  console.log("");
}
