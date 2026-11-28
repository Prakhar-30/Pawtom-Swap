// Bundle the documents the server exposes as resources, and the benchmark it serves, into docs/.
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..");
const out = join(here, "..", "docs");
mkdirSync(out, { recursive: true });
for (const [from, to] of [
  ["MECHANISM.md", "mechanism.md"],
  ["INTEGRATING.md", "integrating.md"],
  ["model/PREREGISTRATION.md", "preregistration.md"],
  ["deployments/unichain-sepolia/README.md", "deployments.md"],
  ["model/results/benchmark.json", "benchmark.json"],
]) {
  copyFileSync(join(root, from), join(out, to));
}
console.log("docs bundled");
