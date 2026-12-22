// Builds Fugacity's documentation for the tests, with each preset. Needs `dist` and `bun run fugacity`.
// With names of sites in `test/fugacity/sites.js` as arguments, only those.
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readProgram } from "../src/clang/read.ts";
import { writeGuides } from "../test/fugacity/guides.ts";
import { FUGACITY_SITES } from "../test/fugacity/sites.js";
import { fugacityOptions, tagFugacity } from "../test/support/fugacity.ts";
import { fugacity } from "../test/support/tools.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const names = process.argv.slice(2);
writeGuides();
for (const { name, isTagged } of FUGACITY_SITES) {
  if (names.length > 0 && !names.includes(name)) continue;
  console.log(`Building Fugacity's site "${name}"`);
  const headers = isTagged ? tagFugacity(readProgram(fugacityOptions(), fugacity())) : fugacity();
  try {
    execFileSync(process.execPath, ["node_modules/astro/bin/astro.mjs", "build", "--root", "test/fugacity", "--silent"], {
      cwd: root, stdio: "inherit", env: { ...process.env, VARDE_SITE: name, VARDE_SITE_HEADERS: headers },
    });
  } finally {
    // The pinned copy stays as it is.
    if (isTagged) rmSync(headers, { recursive: true });
  }
}
