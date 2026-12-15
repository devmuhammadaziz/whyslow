import type { Command } from "commander";

import { runExplain } from "../commands/explain.js";
import { runIgnore } from "../commands/ignore-cmd.js";

import { withErrors } from "./with-errors.js";

/** Register explain / ignore trust commands. */
export function registerTrustCommands(program: Command): void {
  program
    .command("explain")
    .description("Explain a finding id and when NOT to apply it")
    .argument("<finding-id>", "Finding id from scan/bundle/build")
    .action((findingId: string) => {
      void withErrors(() => {
        runExplain({ findingId });
        return Promise.resolve();
      });
    });

  program
    .command("ignore")
    .description("Permanently silence a finding id via .whyslowrc.json")
    .argument("<finding-id>", "Finding id to ignore for this project")
    .action((findingId: string) => {
      void withErrors(async () => runIgnore({ findingId }));
    });
}
