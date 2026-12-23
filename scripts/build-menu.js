// Builds the site `test/menu`, which has a long sidebar, for the browser tests. Needs `dist`.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

console.log("Building the site with a long sidebar");
execFileSync(process.execPath, ["node_modules/astro/bin/astro.mjs", "build", "--root", "test/menu", "--silent"], {
  cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: "inherit",
});
