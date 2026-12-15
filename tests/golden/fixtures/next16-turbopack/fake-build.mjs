import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const log = readFileSync(join(root, "../../logs/next16-turbopack.txt"), "utf8");
process.stdout.write(log);
await new Promise((r) => setTimeout(r, 80));
