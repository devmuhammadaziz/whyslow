import type { CommandOptions } from "./options.js";

export function notImplemented(options: CommandOptions = {}): Promise<void> {
  if (options.json) {
    console.log(JSON.stringify({ status: "not implemented yet" }));
  } else {
    console.log("not implemented yet");
  }
  return Promise.resolve();
}
