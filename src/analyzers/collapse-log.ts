/**
 * Collapse repeated identical lines: show first + "xN".
 */
export function collapseBuildLog(output: string, verbose = false): string {
  if (verbose) {
    return output;
  }
  const lines = output.split(/\r?\n/);
  const out: string[] = [];
  let prev = "";
  let count = 0;

  const flush = (): void => {
    if (!prev) {
      return;
    }
    if (count > 1) {
      out.push(`${prev}  (x${String(count)})`);
    } else {
      out.push(prev);
    }
  };

  for (const line of lines) {
    if (line === prev) {
      count += 1;
      continue;
    }
    flush();
    prev = line;
    count = 1;
  }
  flush();
  return out.join("\n");
}
