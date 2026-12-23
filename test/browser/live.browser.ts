// Live preview: a real development server, and headers that change while a page is open. SPEC.md section 11.7.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test as base } from "@playwright/test";
import type { Page } from "@playwright/test";
import { readAll } from "../../src/astro/loader.ts";
import { createProject } from "../site/project.ts";
import type { DevServer } from "../site/project.ts";
import { fugacityOptions } from "../support/fugacity.ts";
import { fugacity } from "../support/tools.ts";

const repo = fileURLToPath(new URL("../..", import.meta.url));

interface Site extends DevServer {
  read: (path: string) => string;
  /** Saves as most editors do: the new file takes the place of the old one. */
  save: (path: string, text: string) => void;
  /** Saves as others do: the file is emptied, and then written. */
  overwrite: (path: string, text: string) => void;
  edit: (path: string, from: string, to: string) => void;
  remove: (path: string) => void;
  move: (path: string, to: string) => void;
}

const STARLIGHT = '{ integrations: [starlight({ title: "Live", plugins: [cppDocs(options)] })] }';

/** Copies, so that nobody's headers change. */
async function withSite(options: string, folders: Record<string, string>, use: (site: Site) => Promise<void>, files: Record<string, string> = {}, config = STARLIGHT): Promise<void> {
  const project = createProject(config, {
    "varde.config.mjs": `export default ${options};\n`,
    "src/content/docs/index.md": "---\ntitle: Start\n---\nHello.\n",
    ...files,
  }, 'import options from "./varde.config.mjs";');
  try {
    for (const [to, from] of Object.entries(folders)) cpSync(from, join(project.folder, to), { recursive: true });
    const server = await project.dev();
    const at = (path: string): string => resolve(project.folder, path);
    const site: Site = {
      ...server,
      read: (path) => readFileSync(at(path), "utf8"),
      save(path, text) {
        mkdirSync(dirname(at(path)), { recursive: true });
        writeFileSync(at(`${path}.tmp~`), text);
        renameSync(at(`${path}.tmp~`), at(path));
      },
      overwrite: (path, text) => writeFileSync(at(path), text),
      edit(path, from, to) {
        const text = site.read(path);
        expect(text).toContain(from);
        site.save(path, text.replace(from, () => to));
      },
      remove: (path) => rmSync(at(path)),
      move: (path, to) => renameSync(at(path), at(to)),
    };
    try {
      await use(site);
    } catch (error) {
      console.log(server.output());
      throw error;
    } finally {
      await server.stop();
    }
  } finally {
    project.delete();
  }
}

const TREE = "include/orchard/tree.hpp";
const EXAMPLE = "examples/plant.cpp";
const GUIDE = "src/content/docs/guide.mdx";
const PLAYGROUND = '{ headers: ["include/**/*.hpp"], namespaces: ["orchard"], compile: { includes: ["include", "other"] } }';

/** Uses everything that a guide can take from the headers. */
const GUIDE_FILES = {
  [EXAMPLE]: "//! [plant]\nint apples = 1;\n//! [plant]\nint hidden = 2;\n",
  [GUIDE]: `---
title: Plant a tree
---
import { CppSnippet, CppSymbol } from "${join(repo, "src/astro/components/index.ts")}";

First \`orchard::Tree\`, then \`orchard::Bush\`.

<CppSymbol name="orchard::Tree" show={["signature", "summary"]} />

<CppSnippet file="${EXAMPLE}" tag="plant" />

<CppSnippet file="examples/late.cpp" />
`,
};

const test = base.extend<{ orchard: Site; guided: Site; fugacitySite: Site }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright reads the names of the fixtures from here
  orchard: ({}, use) =>
    withSite(PLAYGROUND, { include: join(repo, "playground/include") }, use),
  // eslint-disable-next-line no-empty-pattern -- the same
  guided: ({}, use) => withSite(PLAYGROUND, { include: join(repo, "playground/include") }, use, GUIDE_FILES),
  // eslint-disable-next-line no-empty-pattern -- the same
  fugacitySite: ({}, use) =>
    withSite(
      `{ headers: ["lib/include/**/*.hpp"], docs: ["lib/docs/api-groups.dox"], namespaces: ["fugacity"], compile: { includes: ["lib/include"], defines: ["FUGACITY_DOCUMENTATION"] } }`,
      { "lib/include": join(fugacity(), "include"), "lib/docs": join(fugacity(), "docs") }, use),
});
test.beforeEach(({ page }) => {
  test.setTimeout(120_000);
  // For a machine that has much else to do. What has to be quick is measured below.
  page.setDefaultTimeout(30_000);
});
const see = expect.configure({ timeout: 30_000 });

const content = (page: Page) => page.locator("main");
const sidebar = (page: Page) => page.locator("nav.sidebar");
/** Also in groups that are closed. */
const entry = (page: Page, name: string) => sidebar(page).locator("a").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) });
const notice = (page: Page) => page.locator("varde-notices");
/** Tells whether the page has been loaded again since. */
const mark = (page: Page) => page.evaluate(() => void Object.assign(window, { isMarked: true }));
const isMarked = (page: Page) => page.evaluate(() => "isMarked" in window);

test("a symbol is edited, added, renamed and deleted, and all pages follow", async ({ page, orchard, context }) => {
  await page.goto(`${orchard.url}/api/orchard/Tree/`);
  await see(content(page)).toContainText("A fruit tree.");
  const index = await context.newPage();
  await index.goto(`${orchard.url}/api/`);

  orchard.edit(TREE, "A fruit tree.", "A tree with apples, see @ref prune.");
  await see(content(page)).toContainText("A tree with apples, see prune.");
  await see(content(page).getByRole("link", { name: "prune" })).toHaveCount(0);

  orchard.edit(TREE, "/// @name Harvest", "/// @brief Cuts a tree.\nvoid prune(int count);\n\n/// @name Harvest");
  await see(content(page).getByRole("link", { name: "prune" })).toHaveAttribute("href", "/api/orchard/prune/#prune");
  await see(entry(page, "prune")).toHaveCount(1);
  await see(content(index).getByRole("link", { name: "prune" }).first()).toBeVisible();
  await content(page).getByRole("link", { name: "prune" }).click();
  await see(page.getByRole("heading", { level: 1 })).toHaveText("orchard::prune");

  orchard.edit(TREE, "void prune(int count)", "void trim(int count)");
  await see(entry(index, "trim")).toHaveCount(1);
  await see(entry(index, "prune")).toHaveCount(0);
  // The page that was open is gone, as it would be on a built site.
  await see.poll(async () => (await page.request.get(`${orchard.url}/api/orchard/prune/`)).status()).toBe(404);
  await page.goto(`${orchard.url}/api/orchard/trim/`);
  await see(content(page)).toContainText("Cuts a tree.");

  orchard.edit(TREE, "/// @brief Cuts a tree.\nvoid trim(int count);\n", "");
  await see(entry(index, "trim")).toHaveCount(0);
  await see(content(index).getByRole("link", { name: "trim" })).toHaveCount(0);
  expect((await page.request.get(`${orchard.url}/api/orchard/trim/`)).status()).toBe(404);
});

test("broken code leaves the page alone, with a notice, until it is repaired", async ({ page, orchard }) => {
  const good = orchard.read(TREE);
  await page.goto(`${orchard.url}/api/orchard/Tree/`);
  await see(content(page)).toContainText("A fruit tree.");
  await expect(notice(page)).toBeEmpty();
  await mark(page);
  orchard.save(TREE, good.replace("A fruit tree.", "A broken tree.").replace("class Tree {", "class Tree { int ="));
  await see(notice(page)).toContainText("The C++ code has errors.");
  await see(notice(page)).toContainText("include/orchard/tree.hpp:24: expected member name");
  await expect(content(page)).toContainText("A fruit tree.");
  expect(await isMarked(page)).toBe(true);
  // Pages that are opened now say it as well, hand-written ones too.
  await page.goto(orchard.url);
  await see(notice(page)).toContainText("The C++ code has errors.");
  await page.goto(`${orchard.url}/api/orchard/Tree/`);
  await see(notice(page)).toContainText("The C++ code has errors.");
  await expect(content(page)).toContainText("A fruit tree.");

  orchard.save(TREE, good.replace("A fruit tree.", "A repaired tree."));
  await see(content(page)).toContainText("A repaired tree.");
  await see(notice(page)).toBeEmpty();
  // Taken back, which needs no new page.
  orchard.save(TREE, `${good}\nclass {`);
  await see(notice(page)).toContainText("errors");
  await mark(page);
  orchard.save(TREE, good.replace("A fruit tree.", "A repaired tree."));
  await see(notice(page)).toBeEmpty();
  expect(await isMarked(page)).toBe(true);
});

test("of many quick saves the last one is shown", async ({ page, orchard }) => {
  const good = orchard.read(TREE);
  await page.goto(`${orchard.url}/api/orchard/Tree/`);
  for (let i = 1; i <= 30; i++) {
    const text = good.replace("A fruit tree.", `Tree number ${i}.`);
    if (i % 2 === 0) orchard.save(TREE, text);
    else orchard.overwrite(TREE, text);
    await new Promise((resolve) => setTimeout(resolve, (i * 37) % 150));
  }
  await see(content(page)).toContainText("Tree number 30.");
  // Nothing older comes after it.
  await page.waitForTimeout(1500);
  await expect(content(page)).toContainText("Tree number 30.");
});

test("a header is added, moved and deleted", async ({ page, orchard }) => {
  await page.goto(`${orchard.url}/api/`);
  await see(entry(page, "Tree")).toHaveCount(1);
  orchard.save("include/orchard/tools/saw.hpp", "#pragma once\nnamespace orchard {\n/// A saw.\nstruct Saw {};\n}\n");
  await see(entry(page, "Saw")).toHaveCount(1);
  orchard.move("include/orchard/tools", "include/orchard/shed");
  await page.goto(`${orchard.url}/api/orchard/Saw/`);
  await see(content(page)).toContainText("orchard/shed/saw.hpp");
  orchard.edit("include/orchard/shed/saw.hpp", "A saw.", "A sharp saw.");
  await see(content(page)).toContainText("A sharp saw.");
  await page.goto(`${orchard.url}/api/`);
  orchard.remove("include/orchard/shed/saw.hpp");
  await see(entry(page, "Saw")).toHaveCount(0);
  await see(entry(page, "Tree")).toHaveCount(1);
});

test("an included header that has no pages counts too, also when it is missing at first", async ({ page, orchard }) => {
  await page.goto(`${orchard.url}/api/orchard/Tree/`);
  await see(content(page)).toContainText("A fruit tree.");
  const good = orchard.read(TREE);
  orchard.save(TREE, good.replace("namespace orchard {", '#include "size.h"\nnamespace orchard {\n/// Size.\nSIZE size();\n'));
  await see(notice(page)).toContainText("'size.h' file not found");
  orchard.save("other/size.h", "#pragma once\n#define SIZE int\n");
  await see(entry(page, "size")).toHaveCount(1);
  // Twice, because the first save puts another file in the place of the one that was watched.
  for (const type of ["long", "short"]) {
    orchard.save("other/size.h", `#pragma once\n#define SIZE ${type}\nstruct Broken_${type} {\n`);
    await see(notice(page)).toContainText("errors");
    orchard.save("other/size.h", `#pragma once\n#define SIZE ${type}\n`);
    await see(notice(page)).toBeEmpty();
  }
});

test("the page stays where it was scrolled to", async ({ page, orchard }) => {
  await page.goto(`${orchard.url}/api/orchard/Tree/`);
  await page.locator("#fruits").evaluate((element) => element.scrollIntoView());
  const position = () => page.evaluate(() => Math.round(scrollY));
  const before = await position();
  expect(before).toBeGreaterThan(200);
  await mark(page);
  orchard.edit(TREE, "Number of fruits.", "Number of apples.");
  await see(content(page)).toContainText("Number of apples.");
  expect(await isMarked(page)).toBe(false);
  await see.poll(position).toBe(before);
});

test("sections stay as the reader has set them, also if the address leads to one", async ({ page, orchard }) => {
  await page.goto(`${orchard.url}/api/orchard/Tree/#part--member-functions`);
  const sections = page.locator(".varde-section");
  const button = page.locator(".varde-collapse-all");
  await see(button).toHaveText("Collapse all");
  await page.locator(".varde-section:has(#part--member-functions) > summary").click();
  const states = () => sections.evaluateAll((list) => list.map((section) => [section.querySelector("h2")?.id, section.hasAttribute("open")]));
  const before = await states();
  expect(new Set(before.map(([, isOpen]) => isOpen))).toEqual(new Set([true, false]));
  await page.evaluate(() => scrollTo(0, 150));
  await mark(page);
  orchard.edit(TREE, "A fruit tree.", "A tree with apples.");
  await see(content(page)).toContainText("A tree with apples.");
  expect(await isMarked(page)).toBe(false);
  await see(button).toHaveText("Collapse all");
  expect(await states()).toEqual(before);
  await see.poll(() => page.evaluate(() => Math.round(scrollY))).toBe(150);
  // Coming to the page again is another matter.
  await page.goto(`${orchard.url}/api/`);
  await page.goto(`${orchard.url}/api/orchard/Tree/#part--member-functions`);
  await see(page.locator(".varde-section:has(#part--member-functions)")).toHaveAttribute("open", "");
});

/** Two classes with the same parts, and enough in them to scroll. */
const TWINS = `#pragma once
namespace orchard {
${["Apple", "Pear"].map((name) => `/// A fruit.
class ${name} {
public:
${Array.from({ length: 12 }, (_, i) => `  /// Slice ${i}.\n  void slice_${i}();`).join("\n")}
  /// The colour.
  int colour;
private:
${Array.from({ length: 12 }, (_, i) => `  /// Seed ${i}.\n  void seed_${i}();`).join("\n")}
};`).join("\n")}
}
`;

test("sections of one page say nothing about those of another", async ({ page }) => {
  await withSite(PLAYGROUND, {}, async ({ url }) => {
    await page.goto(`${url}/api/orchard/Apple/`);
    await see(page.locator(".varde-collapse-all")).toHaveText("Collapse all");
    await page.locator(".varde-section:has(#part--member-functions) > summary").click();
    // A page of the server about an error has no script that could keep anything.
    const other = `${url}/api/orchard/Pear/`;
    await page.route(other, (route) => route.fulfill({ status: 500, contentType: "text/html", body: "<p>Error</p>" }));
    await page.goto(`${other}#seed_3`);
    await see(page.getByText("Error")).toBeVisible();
    await page.unroute(other);
    await page.reload();
    await see(page.locator(".varde-collapse-all")).toHaveText("Collapse all");
    await see(page.locator(".varde-section:not([open])")).toHaveCount(0);
    await see(page.locator("#seed_3")).toBeVisible();
  }, { "include/twins.hpp": TWINS });
});

test("a page that is still being loaded during a change is not left behind", async ({ page, orchard, context }) => {
  // Vite keeps a message for later only while nobody is connected at all.
  const other = await context.newPage();
  await other.goto(`${orchard.url}/`);
  await other.waitForFunction(() => document.querySelector("varde-notices")?.shadowRoot?.childElementCount === 1);
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  // Without this script, a page hears nothing from the server.
  await page.route("**/@vite/client*", async (route) => {
    await released;
    await route.continue();
  });
  const address = `${orchard.url}/api/orchard/Tree/`;
  await page.goto(address, { waitUntil: "commit" });
  await see(content(page)).toContainText("A fruit tree.");
  orchard.edit(TREE, "A fruit tree.", "A tree with apples.");
  await see.poll(async () => (await page.request.get(address)).text()).toContain("A tree with apples.");
  await page.waitForTimeout(500);
  expect(await content(page).textContent()).toContain("A fruit tree.");
  release();
  await see(content(page)).toContainText("A tree with apples.");
  // Once is enough.
  await mark(page);
  await page.waitForTimeout(1000);
  expect(await isMarked(page)).toBe(true);
});

test("a guide follows the headers and its examples, and API pages follow the guide", async ({ page, guided, context }) => {
  await page.goto(`${guided.url}/guide/`);
  const embed = content(page).locator(".varde-embed");
  await see(embed).toContainText("A fruit tree.");
  await see(content(page).getByRole("link", { name: "orchard::Tree" }).first()).toHaveAttribute("href", "/api/orchard/Tree/");
  await expect(content(page).getByRole("link", { name: "orchard::Bush" })).toHaveCount(0);

  guided.edit(TREE, "A fruit tree.", "A tree with apples.");
  await see(embed).toContainText("A tree with apples.");

  guided.edit(TREE, "/// @name Harvest", "/// @brief A small tree.\nstruct Bush {};\n\n/// @name Harvest");
  await see(content(page).getByRole("link", { name: "orchard::Bush" })).toHaveAttribute("href", "/api/orchard/Bush/");
  const other = await context.newPage();
  await other.goto(`${guided.url}/api/orchard/Bush/`);
  const backlinkOn = (one: Page) => one.locator(".varde-backlinks").getByRole("link", { name: "Plant a tree" });
  await see(backlinkOn(other)).toHaveAttribute("href", "/guide/");

  guided.edit(TREE, "struct Bush {};", "struct Hedge {};");
  await see(content(page).getByRole("link", { name: "orchard::Bush" })).toHaveCount(0);
  const hedge = await context.newPage();
  await hedge.goto(`${guided.url}/api/orchard/Hedge/`);
  await see(content(hedge)).toContainText("A small tree.");
  await expect(backlinkOn(hedge)).toHaveCount(0);
  guided.edit(GUIDE, "`orchard::Bush`", "`orchard::Hedge`");
  await see(content(page).getByRole("link", { name: "orchard::Hedge" })).toHaveAttribute("href", "/api/orchard/Hedge/");
  await see(backlinkOn(hedge)).toHaveCount(1);
  guided.edit(GUIDE, ", then `orchard::Hedge`", "");
  await see(backlinkOn(hedge)).toHaveCount(0);

  await see(content(page)).toContainText("int apples = 1;");
  guided.edit(EXAMPLE, "apples = 1", "apples = 3");
  await see(content(page)).toContainText("int apples = 3;");
  guided.overwrite(EXAMPLE, "//! [plant]\nint pears = 4;\n//! [plant]\n");
  await see(content(page)).toContainText("int pears = 4;");
  // It was missing when the guide was shown.
  guided.save("examples/late.cpp", "int late = 5;\n");
  await see(content(page)).toContainText("int late = 5;");
});

test("new options need a restart, which is said", async ({ page, orchard }) => {
  await page.goto(`${orchard.url}/api/`);
  orchard.edit("varde.config.mjs", "headers", "route: '/reference', headers");
  await see(notice(page)).toContainText("varde.config.mjs has changed. Stop the development server");
  expect(orchard.output()).toContain("varde.config.mjs has changed");
});

test("a restart by Astro keeps the good pages, and the preview goes on", async ({ page, orchard }) => {
  await page.goto(`${orchard.url}/api/orchard/Tree/`);
  const good = orchard.read(TREE);
  orchard.save(TREE, good.replace("class Tree {", "class Tree { int ="));
  await see(notice(page)).toContainText("errors");
  orchard.edit("astro.config.mjs", 'title: "Live"', 'title: "Restarted"');
  await see(page.locator("header.header")).toContainText("Restarted");
  await see(content(page)).toContainText("A fruit tree.");
  await see(notice(page)).toContainText("errors");
  orchard.save(TREE, good.replace("A fruit tree.", "A repaired tree."));
  await see(content(page)).toContainText("A repaired tree.");
  await see(notice(page)).toBeEmpty();
});

test("the notice about new options survives a restart by Astro, which does not use them either", async ({ page, orchard }) => {
  await page.goto(`${orchard.url}/api/`);
  orchard.edit("varde.config.mjs", "headers", "route: '/reference', headers");
  await see(notice(page)).toContainText("varde.config.mjs has changed.");
  orchard.edit("astro.config.mjs", 'title: "Live"', 'title: "Restarted"');
  await see(page.locator("header.header")).toContainText("Restarted");
  expect((await page.request.get(`${orchard.url}/reference/`)).status()).toBe(404);
  await see(notice(page)).toContainText("varde.config.mjs has changed.");
});

test("a mistake in Astro's configuration does not end the preview", async ({ page }) => {
  const config = `{ integrations: [
    starlight({ title: "Live", plugins: [cppDocs(options)] }),
    { name: "other", hooks: { "astro:config:setup": () => { /* here */ } } },
  ] }`;
  await withSite(PLAYGROUND, { include: join(repo, "playground/include") }, async (site) => {
    await page.goto(`${site.url}/api/orchard/Tree/`);
    site.edit("astro.config.mjs", "/* here */", 'throw new Error("A mistake");');
    await see.poll(site.output).toContain("Continuing with previous valid configuration");
    site.edit(TREE, "A fruit tree.", "A tree with apples.");
    await see(content(page)).toContainText("A tree with apples.");
    site.edit("astro.config.mjs", 'throw new Error("A mistake");', "");
    await see.poll(() => site.output().split("server restarted").length).toBe(2);
    site.edit(TREE, "A tree with apples.", "A tree with pears.");
    await see(content(page)).toContainText("A tree with pears.");
  }, {}, config);
});

test("what a build makes outside of the site can be deleted and made again", async ({ page }) => {
  const outside = mkdtempSync(join(tmpdir(), "varde-outside-"));
  const database = join(outside, "build/deep/compile_commands.json");
  const define = (name: string): string => JSON.stringify([{ directory: outside, file: "a.cpp", arguments: ["c++", `-D${name}`, "-c", "a.cpp"] }]);
  const header = (name: string): string => `#ifdef ${name}\n/// Made for ${name}.\nstruct ${name}_tree {};\n#endif\n`;
  try {
    mkdirSync(dirname(database), { recursive: true });
    writeFileSync(database, define("SMALL"));
    mkdirSync(join(outside, "include"));
    writeFileSync(join(outside, "include/a.hpp"), `#pragma once\nnamespace orchard {\n${header("SMALL")}${header("LARGE")}}\n`);
    const options = `{ headers: ["${outside}/include/*.hpp"], namespaces: ["orchard"], compile: { compileCommands: "${database}" } }`;
    await withSite(options, {}, async (site) => {
      await page.goto(`${site.url}/api/`);
      await see(entry(page, "SMALL_tree")).toHaveCount(1);
      rmSync(join(outside, "build"), { recursive: true });
      await see(notice(page)).toContainText("The headers can't be read.");
      site.save(database, define("LARGE"));
      await see(entry(page, "LARGE_tree")).toHaveCount(1);
      await see(notice(page)).toBeEmpty();
      site.save(database, define("SMALL"));
      await see(entry(page, "SMALL_tree")).toHaveCount(1);
    });
  } finally {
    rmSync(outside, { recursive: true });
  }
});

test("notices also appear where Astro's client router changes the pages", async ({ page }) => {
  const layout = `---\nimport { ClientRouter } from "astro:transitions";\nconst { title, indexUrl } = Astro.props;\n---
<html lang="en"><head><title>{title}</title><ClientRouter /></head><body><a class="up" href={indexUrl}>Up</a><main><h1>{title}</h1><slot /></main></body></html>`;
  await withSite(PLAYGROUND, { include: join(repo, "playground/include") }, async (site) => {
    await page.goto(`${site.url}/api/orchard/Tree/`);
    await expect(notice(page)).toHaveCount(1);
    await mark(page);
    await page.locator("a.up").click();
    await see(page.getByRole("heading", { level: 1 })).toHaveText("API reference");
    expect(await isMarked(page)).toBe(true);
    // The sections of the new page work too, and so do links into them.
    const button = page.locator(".varde-collapse-all");
    await button.click();
    await see(button).toHaveText("Expand all");
    await see(page.locator(".varde-section[open]")).toHaveCount(0);
    await page.evaluate(() => {
      const link = document.createElement("a");
      link.href = "#part--index-classes";
      link.textContent = "Go";
      document.body.prepend(link);
    });
    await page.getByRole("link", { name: "Go", exact: true }).click();
    await see(page.locator(".varde-section[open]")).toHaveCount(1);
    expect(await isMarked(page)).toBe(true);
    site.edit(TREE, "class Tree {", "class Tree { int =");
    await see(notice(page)).toContainText("The C++ code has errors.");
  }, { "src/Mine.astro": layout, "src/pages/index.astro": "<p>Start</p>" }, '{ integrations: [varde(options, { layout: "src/Mine.astro" })] }');
});

test("with Astro's client router, a link opens the section on the next page, and Back leads to where the reader was", async ({ page }) => {
  const layout = `---\nimport { ClientRouter } from "astro:transitions";\nconst { title } = Astro.props;\n---
<html lang="en"><head><title>{title}</title><ClientRouter /></head><body><nav style="position: fixed; z-index: 9"><a href="/api/orchard/Pear/#part--private-members">Pear</a></nav><main><h1>{title}</h1><slot /></main></body></html>`;
  await withSite(PLAYGROUND, {}, async ({ url }) => {
    const heading = page.locator("#part--private-members");
    const position = () => page.evaluate(() => Math.round(scrollY));
    for (const place of ["#slice_2", "#seed_9"]) {
      // Otherwise the second time would only be a jump on the same page.
      await page.goto("about:blank");
      await page.goto(`${url}/api/orchard/Apple/#part--private-members`);
      await see(heading).toBeInViewport();
      await page.locator(place).evaluate((element) => element.scrollIntoView({ block: "center" }));
      await mark(page);
      const before = await position();
      await page.getByRole("link", { name: "Pear", exact: true }).click();
      await see(page.getByRole("heading", { level: 1 })).toContainText("Pear");
      await see(heading).toBeInViewport();
      await see(page.locator(".varde-section:not([open])")).toHaveCount(0);
      await page.goBack();
      await see(page.getByRole("heading", { level: 1 })).toContainText("Apple");
      await see(page.locator(".varde-section:not([open])")).toHaveCount(0);
      await see.poll(position, place).toBe(before);
      expect(await isMarked(page)).toBe(true);
    }
  }, { "include/twins.hpp": TWINS, "src/Mine.astro": layout, "src/pages/index.astro": "<p>Start</p>" }, '{ integrations: [varde(options, { layout: "src/Mine.astro" })] }');
});

const PENG = "lib/include/fugacity/residual_models/peng_robinson.hpp";

test("Fugacity: an edit is seen within two seconds", async ({ page, fugacitySite }) => {
  await page.goto(`${fugacitySite.url}/api/fugacity/PengRobinson/`);
  const text = fugacitySite.read(PENG);
  const tries: { seen: number; limit: number }[] = [];
  // One good try is enough: the others may have had to share the computer. But something slow never has one.
  for (let i = 1; i <= 5 && !tries.some(({ seen, limit }) => seen < limit); i++) {
    await see(content(page)).toBeVisible();
    const started = performance.now();
    fugacitySite.save(PENG, text.replaceAll("Peng-Robinson residual model.", `Peng-Robinson, edit ${i}.`));
    await page.waitForFunction((words) => document.querySelector("main")?.textContent.includes(words), `Peng-Robinson, edit ${i}.`, { polling: 20 });
    const seen = performance.now() - started;
    // Two seconds on a computer that reads Fugacity in one, as ours do. A slower or busier one gets twice its own time.
    readAll(fugacityOptions(), fugacity());
    tries.push({ seen, limit: Math.max(2000, 2 * (performance.now() - started - seen)) });
  }
  const report = tries.map(({ seen, limit }) => `seen after ${seen.toFixed(0)} ms, limit ${limit.toFixed(0)} ms`).join("; ");
  test.info().annotations.push({ type: "time", description: report });
  console.log(report);
  expect(tries.some(({ seen, limit }) => seen < limit), report).toBe(true);
});

test("Fugacity: someone who saves without a pause still sees something", async ({ page, fugacitySite }) => {
  const address = `${fugacitySite.url}/api/fugacity/PengRobinson/`;
  await page.goto(address);
  const text = fugacitySite.read(PENG);
  let saves = 0;
  // Faster than the headers can be read, on any computer.
  const timer = setInterval(() => fugacitySite.save(PENG, text.replaceAll("Peng-Robinson residual model.", `Peng-Robinson, edit ${++saves}.`)), 200);
  try {
    await see(content(page)).toContainText(/Peng-Robinson, edit \d+\./);
  } finally {
    clearInterval(timer);
  }
  await see(content(page)).toContainText(`Peng-Robinson, edit ${saves}.`);
});

test("Fugacity: a symbol is added, renamed and deleted, and broken code is survived", async ({ page, fugacitySite }) => {
  await page.goto(`${fugacitySite.url}/api/fugacity/PengRobinson/`);
  const good = fugacitySite.read(PENG);
  const count = await sidebar(page).locator("a").count();
  const added = (name: string) => good.replace("namespace fugacity {", `namespace fugacity {\n/// Made up.\ninline int ${name}(int a) { return a; }\n`);
  fugacitySite.save(PENG, added("made_up"));
  await see(entry(page, "made_up")).toHaveCount(1);
  fugacitySite.save(PENG, added("made_down"));
  await see(entry(page, "made_down")).toHaveCount(1);
  await expect(entry(page, "made_up")).toHaveCount(0);
  // Not in its body: varde shows nothing of that, so a mistake there does not make the pages wrong.
  fugacitySite.save(PENG, added("made_wrong").replace("(int a)", "(int a = b +)"));
  await see(notice(page)).toContainText("errors");
  await expect(entry(page, "made_down")).toHaveCount(1);
  fugacitySite.save(PENG, good);
  await see(entry(page, "made_down")).toHaveCount(0);
  await expect(sidebar(page).locator("a")).toHaveCount(count);
  await see(notice(page)).toBeEmpty();
});
