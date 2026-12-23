// Builds the site `test/menu`, which has a long sidebar, for the browser tests. Needs `dist`.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

for (const name of ["plain", "router"]) {
  console.log(`Building the site with a long sidebar: ${name}`);
  execFileSync(process.execPath, ["node_modules/astro/bin/astro.mjs", "build", "--root", "test/menu", "--silent"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: "inherit", env: { ...process.env, VARDE_MENU_SITE: name },
  });
}
