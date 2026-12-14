import { Command } from "commander";
import { z } from "zod";

import {
  BUILD_HELP,
  BUNDLE_HELP,
  COMPARE_HELP,
  DEPLOY_HELP,
  DEV_HELP,
  DOCKER_HELP,
  DOCTOR_HELP,
  ROOT_HELP,
  SCAN_HELP,
  TEST_HELP,
} from "./cli/help-text.js";
import { runBuild } from "./commands/build.js";
import { runBundle } from "./commands/bundle.js";
import { runCompare } from "./commands/compare.js";
import { runDeploy } from "./commands/deploy.js";
import { runDev } from "./commands/dev.js";
import { runDocker } from "./commands/docker.js";
import { runDoctor } from "./commands/doctor.js";
import type { CommandOptions } from "./commands/options.js";
import { runScan } from "./commands/scan.js";
import { runTest } from "./commands/test.js";
import { WhySlowError } from "./core/errors.js";
import { maybeShowWelcome } from "./ui/welcome.js";

const globalOptionsSchema = z.object({
  json: z.boolean().optional(),
  only: z.string().optional(),
  run: z.boolean().optional(),
});

function passthroughArgs(): string[] {
  const idx = process.argv.indexOf("--");
  if (idx === -1) {
    return [];
  }
  return process.argv.slice(idx + 1);
}

function toOptions(raw: unknown, extra: Partial<CommandOptions> = {}): CommandOptions {
  const parsed = globalOptionsSchema.parse(raw);
  const passthrough = passthroughArgs();
  return {
    ...(parsed.json ? { json: true } : {}),
    ...(parsed.only ? { only: parsed.only } : {}),
    ...(parsed.run ? { run: true } : {}),
    ...(passthrough.length > 0 ? { passthrough } : {}),
    ...extra,
  };
}

async function withErrors(fn: () => Promise<unknown>): Promise<void> {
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

const program = new Command();

program
  .name("whyslow")
  .description("Find out WHY a project is slow")
  .version("0.1.0")
  .option("--json", "Machine-readable JSON output")
  .option("--only <path>", "Scope analysis to a folder or file")
  .option("--run", "Also execute a timed build and merge results")
  .addHelpText("after", ROOT_HELP)
  .action(async () => {
    await withErrors(async () => runScan(toOptions(program.opts())));
  });

program
  .command("scan")
  .description("Scan a project (or one path) for static slowdown causes")
  .argument("[path]", "Optional file or folder to scan")
  .option("--run", "Also execute a timed build and merge results")
  .addHelpText("after", SCAN_HELP)
  .action(async (scanPath: string | undefined, _opts: unknown, cmd: Command) => {
    await withErrors(async () =>
      runScan(
        toOptions(cmd.optsWithGlobals(), {
          ...(scanPath ? { path: scanPath } : {}),
        }),
      ),
    );
  });

program
  .command("build")
  .description("Profile the project build")
  .allowExcessArguments(true)
  .addHelpText("after", BUILD_HELP)
  .action(async (_args: unknown, cmd: Command) => {
    await withErrors(async () => runBuild(toOptions(cmd.optsWithGlobals())));
  });

program
  .command("dev")
  .description("Profile the development server via a reverse proxy")
  .allowExcessArguments(true)
  .addHelpText("after", DEV_HELP)
  .action(async (_args: unknown, cmd: Command) => {
    await withErrors(async () => runDev(toOptions(cmd.optsWithGlobals())));
  });

program
  .command("compare")
  .description("Compare whyslow runs (or build a git ref in a worktree)")
  .argument("[runA]", "Baseline run id (optional)")
  .argument("[runB]", "Newer run id (optional)")
  .option("--git <ref>", "Build this git ref in a temporary worktree and compare")
  .option(
    "--fail-on-regression <percent>",
    "Exit 1 if any step regresses by this percent or more",
    (value: string) => Number(value),
  )
  .addHelpText("after", COMPARE_HELP)
  .action(
    async (runA: string | undefined, runB: string | undefined, opts: unknown, cmd: Command) => {
      const local = z
        .object({
          git: z.string().optional(),
          failOnRegression: z.number().optional(),
        })
        .parse(opts);
      await withErrors(async () =>
        runCompare(
          toOptions(cmd.optsWithGlobals(), {
            ...(runA ? { runA } : {}),
            ...(runB ? { runB } : {}),
            ...(local.git ? { git: local.git } : {}),
            ...(local.failOnRegression !== undefined
              ? { failOnRegression: local.failOnRegression }
              : {}),
          }),
        ),
      );
    },
  );

program
  .command("bundle")
  .description("Analyze build output size and composition")
  .addHelpText("after", BUNDLE_HELP)
  .action(async (_args: unknown, cmd: Command) => {
    await withErrors(async () => runBundle(toOptions(cmd.optsWithGlobals())));
  });

program
  .command("deploy")
  .description("Profile a deploy command (pass after --)")
  .allowExcessArguments(true)
  .addHelpText("after", DEPLOY_HELP)
  .action(async (_args: unknown, cmd: Command) => {
    await withErrors(async () => runDeploy(toOptions(cmd.optsWithGlobals())));
  });

program
  .command("test")
  .description("Profile vitest/jest/pytest and list the slowest tests")
  .addHelpText("after", TEST_HELP)
  .action(async (_args: unknown, cmd: Command) => {
    await withErrors(async () => runTest(toOptions(cmd.optsWithGlobals())));
  });

program
  .command("docker")
  .description("Analyze Dockerfile and profile docker build layers")
  .addHelpText("after", DOCKER_HELP)
  .action(async (_args: unknown, cmd: Command) => {
    await withErrors(async () => runDocker(toOptions(cmd.optsWithGlobals())));
  });

program
  .command("doctor")
  .description("Check Node, git, and Docker (writes nothing)")
  .addHelpText("after", DOCTOR_HELP)
  .action(async (_args: unknown, cmd: Command) => {
    await withErrors(async () => runDoctor(toOptions(cmd.optsWithGlobals())));
  });

await maybeShowWelcome();
await program.parseAsync(process.argv);
