// Builds the demo site of `playground/demo.config.mjs` with each preset, for the browser tests. Needs `dist`.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SITES } from "../test/demo/sites.js";

const root = fileURLToPath(new URL("..", import.meta.url));
for (const { preset, base } of SITES) {
  console.log(`Building the demo site with the preset ${preset}`);
  execFileSync(
    process.execPath,
    ["node_modules/astro/bin/astro.mjs", "build", "--root", "playground", "--config", "demo.config.mjs", "--silent"],
    { cwd: root, stdio: "inherit", env: { ...process.env, VARDE_DEMO_PRESET: preset, VARDE_DEMO_BASE: base } },
  );
}
