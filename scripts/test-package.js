// Checks the package as users get it: packs it, installs it with npm in empty folders outside the repo, and then
// runs `varde doctor`, builds sites there, with and without Starlight, and tries the live preview, all on plain Node.
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, existsSync, globSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const folder = mkdtempSync(join(tmpdir(), "varde-package-"));
// Not there: Astro 7.5.3 can't read components from a link when the two folders have nothing in common but `/`.
const besideRoot = mkdtempSync(join(root, "../varde-linked-"));

/** @param {string} command @param {string[]} args @param {string} cwd */
const run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" });

/** @param {string} project @param {string} base */
function checkSite(project, base) {
  /** @param {string} path */
  const read = (path) => {
    if (!existsSync(join(project, "dist", path))) throw new Error(`${path} was not built in ${project}, only ${JSON.stringify(globSync("dist/**/*.html", { cwd: project }))}`);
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

/**
 * The example of README.md, with every file and command exactly as written there, except for the path of the package.
 * @param {string} heading "With Starlight" or "Without Starlight". @param {string} packed Path of the package.
 */
function buildReadme(heading, packed) {
  const readme = readFileSync(join(root, "README.md"), "utf8");
  const example = readme.split("\n## ").find((part) => part.startsWith("A complete example")) ?? "";
  const [shared = "", ...variants] = example.split("\n### ");
  const own = variants.find((part) => part.startsWith(`${heading}\n`)) ?? "";
  const project = join(folder, `readme-${heading.replaceAll(" ", "-")}`);
  const files = [...(shared + own).matchAll(/^`([^`\n]+)`[^\n]*:\n\n```\w+\n([^]*?)^```$/gm)].map((match) => [String(match[1]), String(match[2])]);
  const names = ["include/tank.hpp", "website/varde.config.mjs", "website/astro.config.mjs", "website/src/content.config.ts", ...(heading === "With Starlight" ? ["website/src/content/docs/index.md"] : [])];
  if (JSON.stringify(files.map(([name]) => name)) !== JSON.stringify(names)) throw new Error(`README.md has other files than expected: ${JSON.stringify(files.map(([name]) => name))}`);
  for (const [name = "", text = ""] of files) {
    mkdirSync(dirname(join(project, name)), { recursive: true });
    writeFileSync(join(project, name), text);
  }
  const website = join(project, "website");
  const install = /^In `website\/`:\n\n```sh\n([^]*?)^```$/m.exec(own)?.[1];
  const use = /^```sh\n([^]*?)^```$/m.exec(variants.find((part) => part.startsWith("Look at it")) ?? "")?.[1];
  if (!install?.includes("/path/to/varde-0.0.0.tgz") || !use) throw new Error("README.md does not say how to install varde and to build the site");
  run("sh", ["-e", "-c", install.replace("/path/to/varde-0.0.0.tgz", packed)], website);
  // As in CI, where warnings count too. The development server would not end.
  execFileSync("sh", ["-e", "-c", use.replace(/^npx astro dev.*$/m, "")], { cwd: website, stdio: "inherit", env: { ...process.env, CI: "true" } });
  const read = (/** @type {string} */ path) => readFileSync(join(website, "dist", path), "utf8");
  if (!read("api/tank/volume/index.html").includes('href="/api/tank/Tank/"')) throw new Error("The page of tank::volume has no link to tank::Tank");
  if (heading === "Without Starlight") return;
  const guide = read("index.html");
  for (const part of [/<a href="\/api\/tank\/Tank\/"><code[^>]*>tank::Tank</, /<a href="\/api\/tank\/volume\/#volume-[\da-f]+">One function</, /class="katex"/]) {
    if (!part.test(guide)) throw new Error(`The guide of README.md does not contain ${part}`);
  }
}

/**
 * The style sheets of a page, in their order: it decides which rules win. Only the hash of what is in them: the rest of
 * the name comes from one of the modules that load it.
 * @param {string} project @param {string} path
 */
const stylesOf = (project, path) =>
  [...readFileSync(join(project, "dist", path), "utf8").matchAll(/<link rel="stylesheet" href="[^"]*?([^."]+\.css)"/g)].map((match) => String(match[1]));

/**
 * The development server: a change in a header has to reach the page. See test/browser/live.browser.ts for the rest.
 * @param {string} project
 */
async function checkLive(project) {
  const url = `http://localhost:${Number(process.env["VARDE_TEST_PORT"] ?? 4329) + 20}`;
  // `--ignore-lock` keeps it in the foreground: see playwright.config.ts.
  const server = spawn("node", ["node_modules/astro/bin/astro.mjs", "dev", "--port", new URL(url).port, "--ignore-lock"], { cwd: project, stdio: "inherit" });
  const exit = once(server, "exit");
  /** @param {string} path @param {string} text */
  const wait = async (path, text) => {
    for (const end = Date.now() + 60_000; Date.now() < end; await setTimeout(200)) {
      if (server.exitCode !== null) throw new Error("The development server has stopped");
      const found = await globalThis.fetch(url + path).then((response) => response.text(), () => "");
      if (found.includes(text)) return found;
    }
    throw new Error(`${path} does not show "${text}" in the development server`);
  };
  try {
    await wait("/api/orchard/Tree/", "A fruit tree.");
    // Fonts can be outside the project, where Vite serves nothing unless it is told to.
    const page = await wait("/api/orchard/Tree/", "KaTeX_Main");
    const fonts = [...page.matchAll(/url\(["']?([^"')]+\.woff2)/g)].map((match) => String(match[1]));
    for (const name of ["KaTeX_Main", "source-serif-4", "inter", "jetbrains-mono"]) {
      const font = fonts.find((one) => one.includes(name));
      const { status } = await globalThis.fetch(new URL(font ?? `/no-font-${name}`, url));
      if (status !== 200) throw new Error(`The development server answers ${status} for the font ${name} (${font ?? "not on the page"})`);
    }
    const header = join(project, "include/orchard/tree.hpp");
    writeFileSync(header, readFileSync(header, "utf8").replace("A fruit tree.", "A tree that has been edited."));
    await wait("/api/orchard/Tree/", "A tree that has been edited.");
    // What shows errors in the browser.
    const script = await wait("/@id/astro:scripts/page.js", "notice.js");
    await wait(/import "([^"]*notice\.js[^"]*)"/.exec(script)?.[1] ?? "/no-notice", "varde:hello");
  } finally {
    server.kill();
    await exit;
  }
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

  /** @param {string} name @param {string[]} files Files of the playground. @param {Record<string, string>} others @param {string} [parent] */
  const create = (name, files, others, parent = folder) => {
    const project = join(parent, name);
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
  // Nothing of the development server is in a built site.
  const scripts = globSync("dist/**/*.{js,html}", { cwd: project }).filter((path) => readFileSync(join(project, path), "utf8").includes("varde:notices"));
  if (scripts.length > 0) throw new Error(`These belong only in the development server: ${JSON.stringify(scripts)}`);
  await checkLive(project);

  // As a link to the folder of varde, which has a Starlight of its own. The site must look the same.
  const linked = create("linked", ["src", "include", "examples", "astro.config.mjs", "varde.config.mjs"], {
    "package.json": JSON.stringify({ ...manifest, dependencies: { ...manifest.dependencies, varde: `file:${root}` } }),
  }, besideRoot);
  if (!lstatSync(join(linked, "node_modules/varde")).isSymbolicLink()) throw new Error("npm has not made a link to varde");
  run("npx", ["--no-install", "astro", "build", "--base", "/library/docs"], linked);
  checkSite(linked, "/library/docs");
  for (const path of ["index.html", "harvest/index.html", "api/orchard/Tree/index.html"]) {
    const [expected, found] = [project, linked].map((folder) => JSON.stringify(stylesOf(folder, path)));
    if (expected !== found) throw new Error(`${path} has other style sheets when varde is linked: ${found} instead of ${expected}`);
  }
  await checkLive(linked);

  for (const heading of ["With Starlight", "Without Starlight"]) buildReadme(heading, join(folder, packed.filename));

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
  for (const one of [folder, besideRoot]) rmSync(one, { recursive: true, force: true });
}
