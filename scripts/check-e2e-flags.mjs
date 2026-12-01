import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const startSite = await readFile(path.join(root, "e2e", "start-site.mjs"), "utf8");

if (!startSite.includes("--ignore-lock")) {
  console.error("e2e/start-site.mjs の astro preview に --ignore-lock が必要です");
  process.exit(1);
}

console.log("e2e の astro preview は --ignore-lock を付けています");
