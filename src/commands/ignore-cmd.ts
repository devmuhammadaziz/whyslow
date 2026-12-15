import { ignoreFinding } from "../core/whyslowrc.js";

import type { CommandOptions } from "./options.js";

export interface IgnoreCommandOptions extends CommandOptions {
  findingId?: string;
}

export async function runIgnore(options: IgnoreCommandOptions = {}): Promise<void> {
  const cwd = options.cwd ?? process.cwd();
  const id = options.findingId ?? options.passthrough?.[0];
  if (!id) {
    console.error("Usage: whyslow ignore <finding-id>");
    process.exitCode = 1;
    return;
  }
  const rc = await ignoreFinding(cwd, id);
  console.log(`Ignored "${id}" in .whyslowrc.json`);
  console.log(`Current ignore list (${String(rc.ignore.length)}): ${rc.ignore.join(", ")}`);
}
