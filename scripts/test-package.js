// Checks the package as users get it: packs it, installs it with npm in empty folders outside the repo, and then
// runs `varde doctor` and builds sites there, with and without Starlight, all on plain Node.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const folder = mkdtempSync(join(tmpdir(), "varde-package-"));

/** @param {string} command @param {string[]} args @param {string} cwd */
const run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" });

/** @param {string} project @param {string} base */
function checkSite(project, base) {
  /** @param {string} path */
  const read = (path) => {
    if (!existsSync(join(project, "dist", path))) throw new Error(`${path} was not built in ${project}`);
    return readFileSync(join(project, "dist", path), "utf8");
  };
  const page = read("api/orchard/Tree/index.html");
  // A link between pages, a formula, coloured code and the names of the functions.
  for (const part of [`href="${base}/api/orchard/Measure/"`, 'class="katex"', "--varde-shiki-token-", 'aria-labelledby="height"']) {
    if (!page.includes(part)) throw new Error(`The page of orchard::Tree in ${project} does not contain ${part}`);
  }
  if (!read("api/index.html").includes(`href="${base}/api/orchard/Tree/"`)) throw new Error("The index has no link to orchard::Tree");
  // Images, styles and scripts of the site itself also need the base.
  const loaded = [...page.matchAll(/<(?:script|img|link)\b[^>]*?\s(?:src|href)="([^"]*)"/g)].map((match) => String(match[1]));
  const wrong = loaded.filter((url) => !/^(data:|https:\/\/varde\.example\/)/.test(url) && !url.startsWith(`${base}/`));
  if (loaded.length === 0 || wrong.length > 0) throw new Error(`The page of orchard::Tree loads from the wrong place: ${JSON.stringify(wrong)}`);
  const styles = globSync("dist/**/*.css", { cwd: project }).map((path) => readFileSync(join(project, path), "utf8")).join("\n");
  for (const part of ["--varde-color-accent", ".varde-symbol", "KaTeX_Main", "@font-face"]) {
    if (!styles.includes(part)) throw new Error(`The style sheets in ${project} do not contain ${part}`);
  }
  if (/url\(["']?(https?:)?\/\//.test(styles)) throw new Error(`The style sheets in ${project} load something from another server`);
}

try {
  run("node", ["scripts/build.js"], root);
  const [packed] = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", folder], root));
  console.log(`Packed ${packed.files.length} files`);
  const stray = packed.files.filter((/** @type {{ path: string }} */ { path }) => /\.test\.|^(src|test|playground)\//.test(path));
  if (stray.length > 0) throw new Error(`These don't belong in the package: ${JSON.stringify(stray)}`);

  const playground = join(root, "playground");
  const manifest = JSON.parse(readFileSync(join(playground, "package.json"), "utf8"));
  manifest.dependencies.varde = `file:../${packed.filename}`;

  /** @param {string} name @param {string[]} files Files of the playground. @param {Record<string, string>} others */
  const create = (name, files, others) => {
    const project = join(folder, name);
    for (const file of files) cpSync(join(playground, file), join(project, file), { recursive: true });
    for (const [path, text] of Object.entries({ "package.json": JSON.stringify(manifest), ...others })) {
      mkdirSync(dirname(join(project, path)), { recursive: true });
      writeFileSync(join(project, path), text);
    }
    run("npm", ["install", "--no-audit", "--no-fund"], project);
    return project;
  };

  const project = create("starlight", ["src", "include", "examples", "astro.config.mjs", "varde.config.mjs"], {});
  console.log(run("npx", ["--no-install", "varde", "doctor"], project));
  run("npx", ["--no-install", "astro", "build", "--base", "/library/docs"], project);
  if (!existsSync(join(project, "dist/index.html"))) throw new Error("The site was not built");
  checkSite(project, "/library/docs");
  const guide = readFileSync(join(project, "dist/harvest/index.html"), "utf8");
  for (const part of ['<a href="/library/docs/api/orchard/Tree/"><code dir="auto">orchard::Tree</code></a>', "varde-embed", "harvest.cpp, line 8", 'class="katex"']) {
    if (!guide.includes(part)) throw new Error(`The guide does not contain ${part}`);
  }
  if (guide.includes("data-varde-")) throw new Error("The middleware has not finished the guide");

  delete manifest.dependencies["@astrojs/starlight"];
  const plain = create("plain", ["include", "varde.config.mjs"], {
    "astro.config.mjs": `
import { defineConfig } from "astro/config";
import { varde } from "varde/astro";
import options from "./varde.config.mjs";
export default defineConfig({ base: "/library/docs", integrations: [varde(options)] });
`,
    "src/content.config.ts": `
import { defineCollection } from "astro:content";
import { cppLoader } from "varde/loader";
export const collections = { cpp: defineCollection({ loader: cppLoader() }) };
`,
    // The components can also be used in pages of one's own.
    "src/pages/names.astro": `---
import { Name } from "varde/components";
---
<html lang="en"><head><title>Names</title></head><body><Name name="orchard::Tree" /></body></html>
`,
  });
  if (existsSync(join(plain, "node_modules/@astrojs/starlight"))) throw new Error("Starlight should not be installed here");
  run("npx", ["--no-install", "astro", "build"], plain);
  checkSite(plain, "/library/docs");
  if (!existsSync(join(plain, "dist/names/index.html"))) throw new Error("The page with a component was not built");
  console.log("The installed package works, with and without Starlight.");
} finally {
  rmSync(folder, { recursive: true, force: true });
}
