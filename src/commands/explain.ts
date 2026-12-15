import { EXPLAIN_CATALOG } from "../core/explain-catalog.js";

import type { CommandOptions } from "./options.js";

export interface ExplainCommandOptions extends CommandOptions {
  findingId?: string;
}

export function runExplain(options: ExplainCommandOptions = {}): void {
  const id = options.findingId ?? options.passthrough?.[0];
  if (!id) {
    console.error("Usage: whyslow explain <finding-id>");
    process.exitCode = 1;
    return;
  }

  const entry =
    EXPLAIN_CATALOG[id] ??
    EXPLAIN_CATALOG[id.replace(/^icon-.+$/, "icon-*")] ??
    EXPLAIN_CATALOG[id.replace(/^lazy-.+$/, "lazy-*")] ??
    EXPLAIN_CATALOG[id.replace(/^shared-.+$/, "shared-*")];

  if (!entry) {
    console.log(`No explanation registered for "${id}".`);
    console.log(
      "Finding ids come from scan/bundle/build suggestions (e.g. heavy-moment, missing-dockerignore).",
    );
    console.log("Use `whyslow ignore <id>` to silence a finding permanently for this project.");
    console.log(
      "When NOT to apply (default): Verify the finding matches your framework and monorepo layout first.",
    );
    return;
  }

  console.log("");
  console.log(`whyslow explain ${id}`);
  console.log(`Confidence: ${entry.confidence}`);
  console.log(`Why: ${entry.why}`);
  console.log(`When NOT to apply: ${entry.whenNot}`);
  console.log(`Fix: ${entry.fix}`);
  console.log("");
}
