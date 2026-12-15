import readline from "node:readline";

/**
 * Detect production-shaped deploy commands.
 */
export function isProductionDeploy(commandParts: string[]): boolean {
  const joined = commandParts.join(" ").toLowerCase();
  if (/(^|\s)--prod(\s|$)/.test(joined) || /(^|\s)--production(\s|$)/.test(joined)) {
    return true;
  }
  if (/(^|\s)production(\s|$)/.test(joined)) {
    return true;
  }
  if (/(^|\s)fly\s+deploy(\s|$)/.test(joined) || /(^|\s)railway\s+up(\s|$)/.test(joined)) {
    return true;
  }
  return false;
}

export async function confirmOrAbort(options: {
  command: string;
  yes?: boolean;
  stdin?: NodeJS.ReadableStream;
  stdout?: NodeJS.WritableStream;
}): Promise<boolean> {
  if (options.yes) {
    return true;
  }
  const stdin = options.stdin ?? process.stdin;
  const stdout = options.stdout ?? process.stdout;
  const stdinTty = (stdin as Partial<NodeJS.ReadStream>).isTTY ?? false;
  const stdoutTty = (stdout as Partial<NodeJS.WriteStream>).isTTY ?? false;
  const isTty = stdinTty && stdoutTty;

  stdout.write(`About to run: ${options.command}\n`);
  if (!isTty) {
    stdout.write("Non-interactive shell: pass --yes to confirm a production deploy.\n");
    return false;
  }

  stdout.write('Type "yes" to continue: ');
  const rl = readline.createInterface({ input: stdin, output: stdout });
  const answer = await new Promise<string>((resolve) => {
    rl.question("", (line) => {
      rl.close();
      resolve(line.trim());
    });
  });
  return answer.toLowerCase() === "yes";
}
