// Checks the package as users get it: packs it, installs it with npm in an empty folder outside the repo, and
// then runs `varde doctor` and builds the playground there, all on plain Node.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const project = mkdtempSync(join(tmpdir(), "varde-package-"));

/** @param {string} command @param {string[]} args @param {string} cwd */
const run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" });

try {
  run("node", ["scripts/build.js"], root);
  const [packed] = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", project], root));
  console.log(`Packed ${packed.files.length} files`);
  const stray = packed.files.filter((/** @type {{ path: string }} */ { path }) => /\.test\.|^(src|test|playground)\//.test(path));
  if (stray.length > 0) throw new Error(`These don't belong in the package: ${JSON.stringify(stray)}`);

  const playground = join(root, "playground");
  for (const name of ["src", "include", "astro.config.mjs", "varde.config.mjs"]) {
    cpSync(join(playground, name), join(project, name), { recursive: true });
  }
  const manifest = JSON.parse(readFileSync(join(playground, "package.json"), "utf8"));
  manifest.dependencies.varde = `file:./${packed.filename}`;
  writeFileSync(join(project, "package.json"), JSON.stringify(manifest));
  run("npm", ["install", "--no-audit", "--no-fund"], project);

  console.log(run("npx", ["--no-install", "varde", "doctor"], project));
  run("npx", ["--no-install", "astro", "build"], project);
  if (!existsSync(join(project, "dist/index.html"))) throw new Error("The site was not built");
  console.log("The installed package works.");
} finally {
  rmSync(project, { recursive: true, force: true });
}
