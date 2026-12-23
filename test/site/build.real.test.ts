// Whole builds with Astro: the integration, the loader, the routes and what stops a build.
import { afterEach, expect, it } from "vitest";
import { createProject } from "./project.ts";
import type { Project } from "./project.ts";

let project: Project | null = null;
afterEach(() => {
  project?.delete();
  project = null;
});
const start = (...args: Parameters<typeof createProject>): Project => (project = createProject(...args));

const HEADER = `#pragma once
/// All about trees.
namespace lib {
/// A tree.
struct Tree {
  /// How high it is [m].
  double height;
};
/// Cuts a tree, like @ref Tree.
/// @param tree The tree.
void cut(Tree& tree);
}
`;
const OPTIONS = 'headers: ["include/*.hpp"], namespaces: ["lib"]';

it("adds the pages to a site without Starlight, below a base and without slashes at the end", () => {
  const { build } = start(`{ base: "/docs", trailingSlash: "never", integrations: [varde({ ${OPTIONS}, route: "/reference/cpp" })] }`, { "include/a.hpp": HEADER });
  const { status, output, read } = build({ CI: "true" });
  expect(status, output).toBe(0);
  expect(read("reference/cpp/index.html")).toContain('href="/docs/reference/cpp/lib/Tree"');
  const page = read("reference/cpp/lib/cut/index.html");
  expect(page).toContain("<title>lib::cut</title>");
  expect(page).toMatch(/<a href="\/docs\/reference\/cpp"[^>]*>API reference<\/a>/);
  expect(page).toMatch(/like <a href="\/docs\/reference\/cpp\/lib\/Tree">Tree<\/a>/);
});

it("links each function to its line in the source", () => {
  const { build } = start(`{ integrations: [varde({ ${OPTIONS}, repo: "https://github.com/a/b", ref: "v1", repoRoot: "." })] }`, { "include/a.hpp": HEADER });
  const { status, output, read } = build();
  expect(status, output).toBe(0);
  expect(read("api/lib/cut/index.html")).toContain('href="https://github.com/a/b/blob/v1/include/a.hpp#L11"');
  expect(read("api/lib/Tree/index.html")).toContain('href="https://github.com/a/b/blob/v1/include/a.hpp#L5"');
});

it("takes a layout of the site, and makes files as Astro is told to", () => {
  const layout = `---\nconst { title, isName, indexUrl, headings } = Astro.props;\n---\n<html><body><h1>{isName ? "Name" : "Words"}: {title}</h1><a href={indexUrl}>{headings.length}</a><slot /></body></html>`;
  const { build } = start(`{ build: { format: "file" }, integrations: [varde({ ${OPTIONS} }, { layout: "src/Mine.astro" })] }`, { "include/a.hpp": HEADER, "src/Mine.astro": layout });
  const { status, output, read } = build();
  expect(status, output).toBe(0);
  expect(read("api/lib/cut.html")).toContain('<h1>Name: lib::cut</h1><a href="/api.html">1</a>');
  expect(read("api.html")).toContain('href="/api/lib/Tree.html"');
});

it("makes and links files as Astro does with `preserve`, where only index files have a folder", () => {
  const { build } = start(`{ build: { format: "preserve" }, integrations: [starlight({ title: "Lib", plugins: [cppDocs({ ${OPTIONS} })] })] }`, {
    "include/a.hpp": HEADER, "src/content/docs/index.md": "---\ntitle: Start\n---\nHello.",
  });
  const { status, output, read } = build();
  expect(status, output).toBe(0);
  const page = read("api/lib/cut.html");
  expect(page).toContain('href="/api/lib/Tree.html"');
  expect(page).toMatch(/<a href="\/api\/lib\/cut\.html" aria-current="page"/);
});

it("puts the pages where the site's own sidebar has a link to them", () => {
  const sidebar = '[{ label: "C++", link: "/api/" }, { label: "End", link: "/api/lib/" }]';
  const { build } = start(`{ integrations: [starlight({ title: "Lib", sidebar: ${sidebar}, plugins: [cppDocs({ ${OPTIONS} })] })] }`, {
    "include/a.hpp": HEADER,
    "src/content/docs/index.md": "---\ntitle: Start\n---\nSee [cutting](/api/lib/cut/#cut).",
  });
  const { status, output, read } = build();
  expect(status, output).toBe(0);
  // On hand-written pages too.
  for (const path of ["index.html", "api/lib/cut/index.html"]) {
    const labels = [...(read(path)?.match(/<nav class="sidebar[^]*?<\/nav>/)?.[0] ?? "").matchAll(/<span[^>]*>([^<>]+)<\/span>/g)].map((match) => match[1]);
    // Without the words "Menu" and "Select theme" around it.
    expect(labels.slice(1, -1), path).toEqual(["C++", "Overview", "lib", "Overview", "Tree", "cut", "End"]);
  }
});

const MISTAKES = HEADER.replace("How high", "\\f$x_\\f$ How high").replace("@ref Tree", "@ref Bush, [here](/nowhere/) and \\f$\\frac{1\\f$");

it("shows what is said about a block of classes or of functions with their own pages, once on each page", () => {
  const blocks = `#pragma once
/// @file
/// Trees. See ![Phase diagram](/tree.png).
namespace lib {
/// @name Models
/// The wooden ones.
/// @{

/// An oak.
struct Oak {};
/// A birch.
struct Birch {};
/// @}

/// @name Actions
/// What one does with them.
/// @{

/// Cuts.
void cut();
/// Limit of $h$.
extern int limit;
/// @}
}
/// @name Loose
/// Those outside.
/// @{

/// A stone.
struct Stone {};
/// @}
`;
  const { build } = start(`{ integrations: [varde({ headers: ["include/*.hpp"], namespaces: ["::"], families: { names: false } })] }`, { "include/a.hpp": blocks, "public/tree.png": "" });
  const { status, output, read } = build({ CI: "true" });
  expect(status, output).toBe(0);
  const lib = read("api/lib/index.html") ?? "";
  for (const text of ["The wooden ones.", "What one does with them."]) expect(lib.split(text)).toHaveLength(2);
  expect(read("api/global/index.html")).toContain("Those outside.");
});

it("does not blame itself for links and labels that the site has around the pages", () => {
  const sidebar = '[{ label: "Percent", link: "https://example.org/?q=100%" }, { label: "Coverage", link: "/coverage/" }, { label: "Our secret", link: "/api/lib/cut/" }, { label: "Old", link: "/api/old/" }]';
  const header = HEADER.replace("double height;", "double height;\nprivate:\n  int secret;");
  const { build } = start(`{ integrations: [starlight({ title: "Lib", sidebar: ${sidebar}, plugins: [cppDocs({ ${OPTIONS}, include: { private: false } })] })] }`, { "include/a.hpp": header });
  const { status, output } = build();
  expect(status, output).toBe(0);
  expect(output).not.toContain("invariant");
  expect(output).not.toContain("/coverage/");
  // Once, and not for every page.
  expect(output.match(/links to \/api\/old\/, but there is no such page \(unresolved-link\)/g)).toHaveLength(1);
});

it("finds links of other pages to the API that lack the base", () => {
  const { build } = start(`{ base: "/docs", integrations: [starlight({ title: "Lib", plugins: [cppDocs({ ${OPTIONS} })] })] }`, {
    "include/a.hpp": HEADER, "src/content/docs/index.md": "---\ntitle: Start\n---\n[Cut](/api/lib/cut/) and [other](/elsewhere/).",
  });
  const { status, output } = build({ CI: "true" });
  expect(status).not.toBe(0);
  expect(output).toMatch(/index\.md:4: The link to \/api\/lib\/cut\/ leads nowhere: there is no such page.*\n +Write \/docs\/api\/lib\/cut\/: /);
  expect(output).toContain("varde found 1 problem:");
});

it("puts the pages in the sidebar of each language", () => {
  const { build } = start(`{ integrations: [starlight({ title: "Lib", locales: { root: { label: "English", lang: "en" }, fr: { label: "Français" } }, sidebar: [{ label: "C++", link: "/api/" }], plugins: [cppDocs({ ${OPTIONS} })] })] }`, {
    "include/a.hpp": HEADER, "src/content/docs/index.md": "---\ntitle: Start\n---\nHello.", "src/content/docs/fr/index.md": "---\ntitle: Salut\n---\nSalut.",
  });
  const { status, output, read } = build();
  expect(status, output).toBe(0);
  const sidebar = read("fr/index.html")?.match(/<nav class="sidebar[^]*?<\/nav>/)?.[0];
  expect(sidebar).not.toContain("/fr/api/");
  expect(sidebar?.match(/href="\/api\/lib\/cut\/"/g)).toHaveLength(1);
});

it("lists all mistakes in the comments with their places, and stops a build only in CI", () => {
  const { build } = start(`{ integrations: [varde({ ${OPTIONS} })] }`, { "include/a.hpp": MISTAKES });
  const ci = build({ CI: "true" });
  expect(ci.status).not.toBe(0);
  const mistakes = [
    /include\/a\.hpp:9: Bush matches nothing \(unresolved-link\)/, /include\/a\.hpp:9: The link to \/nowhere\/ leads nowhere: there is no such page \(unresolved-link\)/,
    /include\/a\.hpp:6: .* \(math-invalid\)/, /include\/a\.hpp:9: .* \(math-invalid\)/,
  ];
  for (const mistake of mistakes) expect(ci.output).toMatch(mistake);
  const local = build();
  expect(local.status, local.output).toBe(0);
  for (const mistake of mistakes) expect(local.output).toMatch(mistake);
  // Once each, although the model and several pages find them.
  expect(local.output.match(/math-invalid/g)).toHaveLength(ci.output.match(/math-invalid/g)?.length ?? 0);
  expect(local.output.match(/Bush matches nothing/g)).toHaveLength(1);
});

it("never stops a build because of code or colours that need not be wrong", () => {
  const { build } = start(`{ integrations: [varde({ ${OPTIONS}, strict: "always", theme: { colors: { light: { accent: "#eeeeee" } } } })] }`, {
    "include/a.hpp": HEADER.replace("/// Cuts", "/// A saw.\nstruct Saw : Tree { using Tree::height; };\n/// Cuts"),
  });
  const { status, output } = build({ CI: "true" });
  expect(status, output).toBe(0);
  for (const rule of ["unhandled-declaration", "low-contrast"]) expect(output).toContain(`(${rule})`);
});

it("stops everywhere because of an error, also when `strict` is off", () => {
  const { build } = start(`{ integrations: [varde({ ${OPTIONS}, strict: "never" })] }`, { "include/a.hpp": HEADER.replace("Tree& tree", "Tre& tree") });
  const { status, output } = build();
  expect(status).not.toBe(0);
  expect(output).toMatch(/include\/a\.hpp:11: .*\(clang-error\)/);
});

it("stops a strict build of Fugacity because of exactly the two mistakes in its comments", () => {
  const folder = "../../../../.cache/fugacity";
  const { build } = start(`{ integrations: [varde({
    headers: ["${folder}/include/**/*.hpp"], docs: ["${folder}/docs/api-groups.dox"], namespaces: ["fugacity"], include: { undocumented: false, private: false },
    compile: { std: "c++23", includes: ["${folder}/include"], defines: ["FUGACITY_DOCUMENTATION"] },
  })] }`, {});
  const { status, output } = build({ CI: "true" });
  expect(status).not.toBe(0);
  const problems = [...output.matchAll(/include\/(fugacity\/\S+\.hpp:\d+): .* \((\S+)\)$/gm)].map((match) => `${match[2] ?? ""} ${match[1] ?? ""}`);
  expect(problems, output).toEqual(["param-missing fugacity/core/eos_pair.hpp:57", "param-missing fugacity/core/eos_pair.hpp:60"]);
  expect(output).toContain("varde found 2 problems:");
});

it("does not show the pages of the last build when the headers can't be read", () => {
  const { build, write } = start(`{ integrations: [varde({ ${OPTIONS}, libclang: process.env.MY_CLANG })] }`, { "include/a.hpp": HEADER });
  expect(build().status).toBe(0);
  write({ "nothing.txt": "" });
  const { status, output } = build({ MY_CLANG: "./nothing.txt" });
  expect(status).not.toBe(0);
  expect(output).toContain("nothing.txt");
});

it("says what to do when the site has no collection for the pages", () => {
  const { build } = start(`{ integrations: [varde({ ${OPTIONS} })] }`, { "include/a.hpp": HEADER, "src/content.config.ts": "export const collections = {};" });
  const { status, output } = build();
  expect(status).not.toBe(0);
  expect(output).toContain("cpp: defineCollection({ loader: cppLoader() })");
});

const RICH = `#pragma once
/// All about trees.
namespace lib {
/// A tree, as in @cite oak.
///
/// @image html oak.svg "An oak"
/// <table><caption>Kinds</caption><tr><td colspan="2">$x_1$<tr><td>a<td><b>b</b></table>
///
/// @license{MIT}
struct Tree {};
/// Cuts.
/// @relates Tree
void cut();
}
`;
const RICH_FILES = {
  "include/a.hpp": RICH, "pictures/oak.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"/>',
  "refs.bib": "@book{oak, author={Tree, Ann}, title={Oaks}, publisher={Wood}, year=2001, url={https://example.org/oaks}}\n@book{elm, title={Elms}}",
};
const RICH_OPTIONS = `${OPTIONS}, comments: { dollars: true, images: ["pictures"], bibliography: "refs.bib", aliases: { license: "@note Under \\\\1." } }`;

it.each([
  ["with Starlight", `{ base: "/docs", integrations: [starlight({ title: "Lib", plugins: [cppDocs({ ${RICH_OPTIONS} })] })] }`],
  ["without it, and with files that end in .html", `{ base: "/docs", build: { format: "file" }, integrations: [varde({ ${RICH_OPTIONS} })] }`],
])("puts pictures and references into a site %s", (name, config) => {
  const { build } = start(config, { ...RICH_FILES, "src/content/docs/index.md": "---\ntitle: Start\n---\nHello." });
  const { status, output, read } = build({ CI: "true" });
  expect(status, output).toBe(0);
  const isFile = name.includes(".html");
  const page = read(isFile ? "api/lib/Tree.html" : "api/lib/Tree/index.html") ?? "";
  expect(page).toContain('<img src="/docs/api/_images/oak.svg" alt="An oak" width="30" height="20" loading="lazy">');
  expect(page).toContain(`<a href="/docs/api/references${isFile ? ".html" : "/"}#cite-oak" class="varde-citation">[1]</a>`);
  expect(page).toContain("Under MIT.");
  expect(page).toContain("Operators and friends");
  expect(read("api/_images/oak.svg")).toBe(RICH_FILES["pictures/oak.svg"]);
  const references = read(isFile ? "api/references.html" : "api/references/index.html") ?? "";
  expect(references).toMatch(/<li id="cite-oak" value="1">\s*Ann Tree\. <em>Oaks<\/em>\. Wood, 2001\. <a href="https:\/\/example\.org\/oaks">/);
  expect(references).not.toContain("Elms");
});

it("shows pictures in the development server, also a new one", async () => {
  const { dev, write } = start(`{ trailingSlash: "always", integrations: [varde({ ${RICH_OPTIONS} })] }`, RICH_FILES);
  const server = await dev();
  try {
    expect(await (await fetch(`${server.url}/api/lib/Tree/`)).text()).toContain('src="/api/_images/oak.svg"');
    const picture = await fetch(`${server.url}/api/_images/oak.svg`);
    expect([picture.status, picture.headers.get("content-type"), await picture.text()]).toEqual([200, "image/svg+xml", RICH_FILES["pictures/oak.svg"]]);
    expect((await fetch(`${server.url}/api/_images/none.svg`)).status).toBe(404);
    write({ "pictures/elm.svg": '<svg width="1" height="2"/>', "include/a.hpp": RICH.replace("oak.svg", "elm.svg") });
    await expect.poll(async () => (await fetch(`${server.url}/api/_images/elm.svg`)).status, { timeout: 30_000, interval: 300 }).toBe(200);
    expect(await (await fetch(`${server.url}/api/lib/Tree/`)).text()).toContain('<img src="/api/_images/elm.svg" alt="An oak" width="1" height="2"');
  } finally {
    await server.stop();
  }
}, 60_000);

it("stops when the bibliography is missing", () => {
  const { "refs.bib": _, ...files } = RICH_FILES;
  const { status, output } = start(`{ integrations: [varde({ ${RICH_OPTIONS} })] }`, files).build();
  expect(status).not.toBe(0);
  expect(output).toMatch(/Cannot read the bibliography .*refs\.bib/);
});
