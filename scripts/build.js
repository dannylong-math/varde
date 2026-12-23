// Builds `dist`: compiled TypeScript, plus Astro components and styles, which are published as source.
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const src = join(root, "src");
const dist = join(root, "dist");

rmSync(dist, { recursive: true, force: true });
execFileSync(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "-p", "tsconfig.build.json"], {
  cwd: root,
  stdio: "inherit",
});

for (const path of globSync("**/*.{astro,css}", { cwd: src })) {
  const target = join(dist, path);
  mkdirSync(dirname(target), { recursive: true });
  if (path.endsWith(".astro")) {
    // `tsc` does this for the other files: the modules that a component imports are JavaScript in `dist`.
    const text = readFileSync(join(src, path), "utf8");
    writeFileSync(target, text.replace(/((?:from|import)\s*\(?\s*["']\.[^"']*)\.ts(["'])/g, "$1.js$2"));
  } else {
    cpSync(join(src, path), target);
  }
}

chmodSync(join(dist, "cli/main.js"), 0o755);
