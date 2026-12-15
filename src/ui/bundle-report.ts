import pc from "picocolors";

import type { BundleResultJson } from "../commands/bundle.js";
import { formatSize } from "./format.js";

export const ADVICE_FOOTER = "Suggestions are heuristics. Verify before changing production code.";

function useColor(): boolean {
  return process.env["NO_COLOR"] === undefined && process.stdout.isTTY;
}

export function printBundle(result: BundleResultJson): void {
  const color = useColor();
  console.log("");
  console.log(color ? pc.bold("whyslow bundle") : "whyslow bundle");
  console.log(`Output: ${result.outputDir} (${result.kind})`);
  if (result.note) {
    console.log(color ? pc.yellow(result.note) : result.note);
    console.log("");
    return;
  }

  console.log(
    `JavaScript shipped to browsers: ${formatSize(result.clientBytes)} raw | ${formatSize(result.clientGzipBytes)} gzip`,
  );
  if (result.serverBytes > 0) {
    console.log(`Server output (not sent to users): ${formatSize(result.serverBytes)}`);
  }
  if (result.cssBytes > 0) {
    console.log(`CSS: ${formatSize(result.cssBytes)}`);
  }
  if (result.deltaBytes !== null && result.previousTotalBytes !== null) {
    const sign = result.deltaBytes > 0 ? "+" : "";
    console.log(
      `Change: ${sign}${formatSize(Math.abs(result.deltaBytes))} vs previous (${formatSize(result.previousTotalBytes)})`,
    );
  }
  console.log("");

  console.log(color ? pc.bold("Largest files") : "Largest files");
  for (const file of result.files.slice(0, 12)) {
    console.log(
      `  ${formatSize(file.bytes).padStart(8, " ")}  gzip ${formatSize(file.gzipBytes).padStart(8, " ")}  [${file.role}]  ${file.file}`,
    );
  }
  console.log("");

  if (result.modules.length > 0) {
    console.log(color ? pc.bold("Largest client modules") : "Largest client modules");
    for (const mod of result.modules.slice(0, 10)) {
      const pkg = mod.packageName ? `  (${mod.packageName})` : "";
      console.log(`  ${formatSize(mod.bytes).padStart(8, " ")}  ${mod.module}${pkg}`);
    }
    console.log("");
  }

  console.log(color ? pc.bold("Suggestions") : "Suggestions");
  if (result.suggestions.length === 0) {
    console.log("  Nothing worth fixing here — no client bundle rules matched.");
  } else {
    result.suggestions.forEach((s, i) => {
      console.log(`  ${String(i + 1)}. ${s}`);
    });
  }
  console.log(color ? pc.dim(`  ${ADVICE_FOOTER}`) : `  ${ADVICE_FOOTER}`);
  console.log("");
  console.log(color ? pc.bold("Next steps") : "Next steps");
  console.log("  1. Re-run `whyslow build` then `whyslow bundle` after size fixes.");
  console.log("  2. Run `whyslow scan` for dependency and config slowdowns.");
  console.log("");
}
