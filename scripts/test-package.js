// Checks the package as users get it: packs it, installs it with npm in empty folders outside the repo, and then
// runs `varde doctor` and builds sites there, with and without Starlight, all on plain Node.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const folder = mkdtempSync(join(tmpdir(), "varde-package-"));

/** @param {string} command @param {string[]} args @param {string} cwd */
const run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" });

/** @param {string} project @param {string} base */
function checkSite(project, base) {
  const page = join(project, "dist/api/fugacity/PengRobinson/index.html");
  if (!existsSync(page)) throw new Error(`${page} was not built`);
  const html = readFileSync(page, "utf8");
  // A link between pages, a formula, coloured code and the names of the functions.
  for (const part of [`href="${base}/api/fugacity/BaseCubic/"`, 'class="katex"', "--varde-shiki-token-", 'aria-labelledby="to_pure"']) {
    if (!html.includes(part)) throw new Error(`${page} does not contain ${part}`);
  }
  // Images, styles and scripts of the site itself also need the base.
  const loaded = [...html.matchAll(/<(?:script|img|link)\b[^>]*?\s(?:src|href)="([^"]*)"/g)].map((match) => String(match[1]));
  const wrong = loaded.filter((url) => !/^(data:|https:\/\/varde\.example\/)/.test(url) && !url.startsWith(`${base}/`));
  if (loaded.length === 0 || wrong.length > 0) throw new Error(`${page} loads from the wrong place: ${JSON.stringify(wrong)}`);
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
  const model = run("node", ["--input-type=module", "-e", 'import { demoModel } from "./test/model/index.ts"; console.log(JSON.stringify(demoModel));'], root);

  /** @param {string} name @param {string} page @param {string[]} files */
  const create = (name, page, files) => {
    const project = join(folder, name);
    for (const file of files) cpSync(join(playground, file), join(project, file), { recursive: true });
    mkdirSync(join(project, "src/pages/api"), { recursive: true });
    cpSync(join(root, "test/package", page), join(project, "src/pages/api/[...path].astro"));
    writeFileSync(join(project, "src/pages/model.json"), model);
    writeFileSync(join(project, "package.json"), JSON.stringify(manifest));
    run("npm", ["install", "--no-audit", "--no-fund"], project);
    return project;
  };

  const project = create("starlight", "api.astro", ["src", "include", "astro.config.mjs", "varde.config.mjs"]);
  console.log(run("npx", ["--no-install", "varde", "doctor"], project));
  run("npx", ["--no-install", "astro", "build", "--base", "/library/docs"], project);
  if (!existsSync(join(project, "dist/index.html"))) throw new Error("The site was not built");
  checkSite(project, "/library/docs");

  delete manifest.dependencies["@astrojs/starlight"];
  const plain = create("plain", "plain.astro", ["varde.config.mjs"]);
  if (existsSync(join(plain, "node_modules/@astrojs/starlight"))) throw new Error("Starlight should not be installed here");
  writeFileSync(
    join(plain, "astro.config.mjs"),
    `import { defineConfig } from "astro/config";
import { varde } from "varde/astro";
import options from "./varde.config.mjs";
export default defineConfig({ base: "/library/docs", integrations: [varde(options)] });
`,
  );
  run("npx", ["--no-install", "astro", "build"], plain);
  checkSite(plain, "/library/docs");
  console.log("The installed package works, with and without Starlight.");
} finally {
  rmSync(folder, { recursive: true, force: true });
}
