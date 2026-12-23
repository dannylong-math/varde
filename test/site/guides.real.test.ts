// Whole builds of sites with hand-written pages: links by name, embedded parts, backlinks and what stops a build.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createProject } from "./project.ts";
import type { Project } from "./project.ts";

let project: Project | null = null;
afterEach(() => {
  project?.delete();
  project = null;
});
const start = (config: string, files: Record<string, string>): Project => (project = createProject(config, { "include/a.hpp": HEADER, "examples/a.cpp": EXAMPLE, ...files }));

const COMPONENTS = `import { CppSnippet, CppSymbol } from ${JSON.stringify(fileURLToPath(new URL("../../src/astro/components/index.ts", import.meta.url)))};`;
const HEADER = `#pragma once
/// All about trees.
namespace lib {
/// A tree.
struct Tree {
  /// How high it is [m].
  double height;
};
/// Cuts a tree. See [below](#cut).
/// @param tree The tree.
void cut(Tree& tree);
/// Cuts a part of a tree.
/// @param tree The tree.
/// @param part How much.
/// @pre The part is positive.
void cut(Tree& tree, double part);
}
`;
const EXAMPLE = "int main() {\n  //! [cut]\n  lib::Tree tree{3};\n  lib::cut(tree);\n  //! [cut]\n}\n";
const OPTIONS = 'headers: ["include/*.hpp"], namespaces: ["lib"], examples: ["examples"]';
const starlight = (more = "", options = "", site = "") => `{ ${site} integrations: [starlight({ title: "Lib", ${more} plugins: [cppDocs({ ${OPTIONS} ${options} })] })] }`;
const guide = (title: string, body: string, more = "") => `---\ntitle: ${title}\n${more}---\n\n${body}\n`;
/** Titles and addresses below "Mentioned in". */
const mentioned = (html: string | null) => [...(html?.match(/<ul class="varde-backlinks"[^]*?<\/ul>/)?.[0] ?? "").matchAll(/<a href="([^"]*)">([^<]*)</g)].map((match) => `${match[2] ?? ""} ${match[1] ?? ""}`);
const content = (html: string | null) => html?.match(/<div class="sl-markdown-content">[^]*?<footer/)?.[0] ?? "";

const GUIDES = {
  "src/content/docs/index.mdx": guide("Start", `${COMPONENTS}\n\nSee [cutting](cpp:lib::cut(Tree&)) for $x_i$.\n\n<CppSymbol name="lib::cut" overload={2} show={["signature", "params"]} />\n\n<CppSnippet file="a.cpp" tag="cut" />`),
  "src/content/docs/guides/first.md": guide("First steps", "## A `lib::Tree`\n\n:::note\nIt costs $5 or $10, says [the start](/docs/#_top).\n:::\n\n$$\nx\n$$", "slug: go/first\n"),
  "src/content/docs/more/index.md": guide("More", "[Trees](cpp:Tree)"),
  "src/content/docs/draft.md": guide("Draft", "`lib::Tree` and [gone](cpp:lib::Gone)", "draft: true\n"),
  "src/content/docs/code.md": guide("Only code", "```cpp\nlib::Tree tree; // [x](cpp:lib::Tree)\n```\n\n```\nlib::Tree\n```"),
};

it("fills in links, formulas and embedded parts, and lists the guides on the API pages", () => {
  const { build } = start(starlight("", "", 'base: "/docs",'), GUIDES);
  const { status, output, read } = build({ CI: "true" });
  expect(status, output).toBe(0);
  const index = content(read("index.html"));
  expect(index).toMatch(/<a href="\/docs\/api\/lib\/cut\/#cut-[\da-f]{8}">cutting<\/a> for <span class="katex"/);
  expect(index.match(/varde-signature/g)).toHaveLength(1);
  expect(index).toContain("How much.");
  expect(index).not.toContain("Cuts a part");
  expect(index).toContain('<figcaption class="varde-source">a.cpp, line 3</figcaption>');
  const first = content(read("go/first/index.html"));
  expect(first).toContain('A <a href="/docs/api/lib/Tree/"><code dir="auto">lib::Tree</code></a></h2>');
  expect(first).toContain("It costs $5 or $10,");
  expect(first).toContain('class="varde-equation');
  expect(index + first).not.toMatch(/data-varde-|cpp:/);
  expect(mentioned(read("api/lib/Tree/index.html"))).toEqual(["First steps /docs/go/first/", "More /docs/more/"]);
  expect(mentioned(read("api/lib/cut/index.html"))).toEqual(["Start /docs/"]);
  expect(read("api/lib/index.html")).not.toContain("Mentioned in");
});

it("follows the headers when a guide comes from Astro's cache", () => {
  const { build, write } = start(starlight(), { "src/content/docs/index.md": guide("Start", "`lib::Tree` and [cut](cpp:lib::cut)") });
  expect(content(build().read("index.html"))).toContain('<a href="/api/lib/Tree/">');
  write({ "include/a.hpp": HEADER.replaceAll("Tree", "Bush") });
  const { status, output, read } = build();
  expect(status, output).toBe(0);
  expect(content(read("index.html"))).toContain('<p><code dir="auto">lib::Tree</code> and <a href="/api/lib/cut/#cut">');
  // Again, because the mistake is not in the guide that Astro would read again.
  for (const text of [output, build().output]) expect(text).toContain("src/content/docs/index.md:5: lib::Tree matches nothing (unresolved-link)");
});

it("lists a guide in several languages once", () => {
  const body = "`lib::Tree`";
  const { build } = start(starlight('defaultLocale: "root", locales: { root: { label: "English", lang: "en" }, fr: { label: "Français" } },'), {
    "src/content/docs/a.md": guide("A", body), "src/content/docs/fr/a.md": guide("A (fr)", body), "src/content/docs/fr/b.md": guide("B (fr)", body), "src/content/docs/index.md": guide("Start", ""),
  });
  const { status, output, read } = build({ CI: "true" });
  expect(status, output).toBe(0);
  expect(mentioned(read("api/lib/Tree/index.html"))).toEqual(["A /a/", "B (fr) /fr/b/"]);
  expect(content(read("fr/a/index.html"))).toContain('<a href="/api/lib/Tree/">');
});

it("has no false alarms on an ordinary site", () => {
  const site = 'base: "/docs", redirects: { "/old": "/docs/guides/a/", "/away": "https://example.org" },';
  const { build } = start(starlight('defaultLocale: "root", locales: { root: { label: "English", lang: "en" }, fr: { label: "Français", lang: "fr" } },', "", site), {
    "public/file.pdf": "x", "public/.well-known/a.txt": "x", "public/raw/index.html": '<html><body><p id="q">x</p></body></html>',
    "src/content/docs/index.md": guide("Start", `${["old/", "old", "away", "file.pdf", ".well-known/a.txt", "raw/#q", "sitemap-index.xml", "", "fr/", "fr/guides/a/", "my/page/", "guides/a/?x=1#two", "404", "café/", "caf%C3%A9/"].map((path) => `[x](/docs/${path})`).join(" ")} [root](/) [out](https://a.b/) [mail](mailto:a@b.c)`,
      "template: splash\nhero:\n  tagline: Hi\n  actions:\n    - text: Go\n      link: /docs/guides/a/\n    - text: Tree\n      link: cpp:lib::Tree\n"),
    "src/content/docs/guides/a.md": guide("A", '## Two\n\n<a name="place"></a>[x](#place) [y](#two) [z](../../) [top](#_top)\n\n[unused]: /docs/nowhere/\n\nNote[^1].\n\n[^1]: Hello `lib::Tree`.'),
    "src/content/docs/café.md": guide("Café", "x"), "src/content/docs/c.md": guide("C", "[a](../../guides/a/)", "slug: my/page\n"), "src/content/docs/fr/b.md": guide("B", "[x](/docs/fr/guides/a/)"),
  });
  const { status, output, read } = build({ CI: "true" });
  expect(status, output).toBe(0);
  expect(read("index.html")).toMatch(/<a [^>]*href="\/docs\/api\/lib\/Tree\/"/);
});

it("reports links in the front matter that lead nowhere, and lists the guide on the pages of the others", () => {
  const more = "template: splash\nhero:\n  actions:\n    - text: Go\n      link: /nowhere/\n    - text: Tree\n      link: cpp:lib::Tree\n    - text: cut\n      link: /api/lib/cut/\nnext:\n  link: /gone/\n  label: x\n";
  const { build } = start(starlight(), { "src/content/docs/index.md": guide("Start", "Hello.", more) });
  const { status, output, read } = build();
  expect(status, output).toBe(0);
  expect(output).toContain("src/content/docs/index.md:7: The link to /nowhere/ leads nowhere");
  expect(output).toContain("src/content/docs/index.md:13: The link to /gone/ leads nowhere");
  expect(mentioned(read("api/lib/Tree/index.html"))).toEqual(["Start /"]);
  expect(mentioned(read("api/lib/cut/index.html"))).toEqual(["Start /"]);
});

it("says that formulas have no styles", () => {
  const { build } = start(starlight("", ", math: { guides: false }"), {
    "src/content/docs/index.mdx": guide("Start", '<span class="katex"><span class="katex-html">x</span></span>'), "src/content/docs/a.md": guide("A", "$x$"),
    "include/a.hpp": HEADER.replace("A tree.", "A tree of \\f$x\\f$."),
  });
  const { output, read } = build();
  // Not those of the API, which bring their styles.
  expect(output).toContain("The formulas on the page / have no styles (math-invalid)");
  expect(content(read("a/index.html"))).toContain("<p>$x$</p>");
});

it("needs no search index when a plugin after varde has switched the search off", () => {
  const config = starlight().replace("] })] }", ', { name: "other", hooks: { "config:setup": ({ updateConfig }) => updateConfig({ pagefind: false }) } }] })] }');
  const { build } = start(config, { "src/content/docs/index.md": guide("Start", "x") });
  const { status, output, read } = build({ CI: "true" });
  expect(status, output).toBe(0);
  expect(read("pagefind/pagefind.js")).toBeNull();
});

it("makes a site when the headers have nothing to show yet", () => {
  const { build } = start('{ integrations: [starlight({ title: "Lib", plugins: [cppDocs({ headers: ["include/*.hpp"], namespaces: ["::"], include: { undocumented: false } })] })] }', {
    "include/a.hpp": "void f();\n", "src/content/docs/index.md": guide("Start", "Write \\[a tree\\](cpp:lib::Tree) to link."),
  });
  const { status, output, read } = build({ CI: "true" });
  expect(status, output).toBe(0);
  expect(read("api/index.html")).toContain("The headers contain nothing to show.");
  expect(read("index.html")).toContain("Write [a tree](cpp:lib::Tree) to link.");
});

it("resolves relative links as browsers do when addresses have no slash at the end", () => {
  const { build } = start(starlight("", "", 'trailingSlash: "never",'), {
    "src/content/docs/index.md": guide("Start", "[a](guides/a)"), "src/content/docs/guides/a.md": guide("A", "[b](b) [t](../api/lib/Tree) [gone](guides/b)"), "src/content/docs/guides/b.md": guide("B", "x"),
  });
  const { output, read } = build({ CI: "true" });
  expect(output).toContain("varde found 1 problem:\nsrc/content/docs/guides/a.md:5: The link to guides/b leads nowhere");
  expect(mentioned(read("api/lib/Tree/index.html"))).toEqual(["A /guides/a"]);
});

it("knows hidden names, which are not in what a server gets", () => {
  const header = HEADER.replace("namespace lib {", "namespace lib {\nnamespace detail { struct Secret { int inner; }; }");
  const { build } = start(starlight("", ", include: { undocumented: false }"), { "include/a.hpp": header, "src/content/docs/index.md": guide("Start", "`lib::detail::Secret` is ours.\n\n[x](cpp:lib::detail::Secret)") });
  const { status, output } = build({ CI: "true" });
  expect(status).not.toBe(0);
  expect(output).toContain("varde found 1 problem:\nsrc/content/docs/index.md:7: lib::detail::Secret is hidden, so nothing can link to it (unresolved-link)");
});

it("leaves the rest of a guide alone, in Markdown and in MDX", () => {
  const body = '## The $x_i$ axis\n\n"q" **$5** to **$10** and $a*b*c$, `$5`, `a{b}`.\n\n```sh\necho $HOME $PATH\n```';
  const { build } = start(starlight(), { "src/content/docs/index.md": guide("A", body), "src/content/docs/m.mdx": guide("B", body) });
  const { status, output, read } = build({ CI: "true" });
  expect(status, output).toBe(0);
  for (const path of ["index.html", "m/index.html"]) {
    const html = content(read(path));
    // As without varde: the address of a heading must not change.
    expect(html).toContain('<h2 id="the-x_i-axis">');
    expect(html).toContain("“q” <strong>$5</strong> to <strong>$10</strong> and <span");
    expect(html).toContain('<annotation encoding="application/x-tex">a*b*c</annotation>');
    expect(html).toContain('<code dir="auto">$5</code>, <code dir="auto">a{b}</code>');
    expect(html.replace(/<[^>]*>/g, "")).toContain("echo $HOME $PATH");
    expect(read(path)).toMatch(/<a href="#the-x_i-axis"[^>]*><span[^>]*>The x_i axis</);
  }
});

describe("mistakes", () => {
  it.each([
    ["a link to a name that does not exist", "[x](cpp:lib::Bush)", "lib::Bush matches nothing (unresolved-link)"],
    ["a name in backticks that does not exist", "`lib::Bush`", "lib::Bush matches nothing (unresolved-link)"],
    ["a link that Markdown does not take for one", "[x](<cpp:f(B<int>)>)", "This link to a C++ name is shown as text, because Markdown does not take it for a link (unresolved-link)"],
    ["a formula that KaTeX can't read", "$\\frac{1$", "KaTeX can't read this formula: Unexpected end of input in a macro argument, expected '}' (math-invalid)"],
    ["a link to a missing page", "[x](/nowhere/)", "The link to /nowhere/ leads nowhere: there is no such page (unresolved-link)"],
    ["a link to a missing part of a page", "[x](/#nope)", "The link to /#nope leads nowhere: there is no #nope on that page (unresolved-link)"],
  ])("stop a strict build: %s", (_, text, message) => {
    const { build } = start(starlight(), { "src/content/docs/index.md": guide("Start", `Text\n\n${text}`) });
    const { status, output } = build({ CI: "true" });
    expect(status).not.toBe(0);
    expect(output).toContain(`varde found 1 problem:\nsrc/content/docs/index.md:7: ${message}`);
  });

  it.each([
    ["an embedded name that does not exist", '<CppSymbol name="lib::Bush" />', "lib::Bush matches nothing (unresolved-link)"],
    ["a part that does not exist", '<CppSymbol name="lib::cut" show={["parms"]} />', '<CppSymbol> can\'t show "parms" (malformed-command)'],
    ["an overload that does not exist", '<CppSymbol name="lib::cut" overload={3} />', "lib::cut has no overload 3 (unresolved-link)"],
    ["an example file that does not exist", '<CppSnippet file="b.cpp" />', "There is no example file b.cpp (missing-snippet)"],
    ["an embedded example without a file", "<CppSnippet />", "<CppSnippet> needs a file (malformed-command)"],
    ["a file that is not the project's own", '<CppSnippet file="../../../../package.json" />', "The example file ../../../../package.json exists, but its folder is not among `examples` (missing-snippet)"],
    ["a region that does not exist", '<CppSnippet file="a.cpp" tag="saw" />', "a.cpp has no region [saw] (missing-snippet)"],
  ])("stop every build: %s", (_, text, message) => {
    const { build } = start(starlight("", ', strict: "never"'), { "src/content/docs/index.mdx": guide("Start", `${COMPONENTS}\n\n${text}`) });
    const { status, output } = build();
    expect(status).not.toBe(0);
    expect(output).toContain(`varde found 1 problem:\nsrc/content/docs/index.mdx:7: ${message}`);
  });
});

it("works without Starlight, with the guides that the site names, and with the plugin added by hand", () => {
  const config = `{ trailingSlash: "always", markdown: { processor: satteri({ mdastPlugins: [cppLinks()] }) }, integrations: [varde({ ${OPTIONS} }, { guides: { collection: "guides", path: "guides" } })] }`;
  const { build } = start(config, {
    "src/content.config.ts": `
import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { cppLoader } from ${JSON.stringify(join(fileURLToPath(new URL("../../src", import.meta.url)), "astro/collection.ts"))};
export const collections = { guides: defineCollection({ loader: glob({ base: "guides", pattern: "*.md" }) }), cpp: defineCollection({ loader: cppLoader() }) };`,
    "src/pages/guides/[id].astro": `---
import "virtual:varde/theme";
import { getCollection, render } from "astro:content";
export const getStaticPaths = async () => (await getCollection("guides")).map((entry) => ({ params: { id: entry.id }, props: { entry } }));
const { Content } = await render(Astro.props.entry);
---
<html lang="en"><head><title>x</title></head><body><Content /></body></html>`,
    "guides/one.md": guide("One", "`lib::Tree`, $x$ and [cut](cpp:lib::cut)", "prev:\nnext:\nhero:\n  actions:\n    -\n"),
  });
  const { status, output, read } = build({ CI: "true" });
  expect(status, output).toBe(0);
  const page = read("guides/one/index.html") ?? "";
  // Once, although the integration would add the plugin too.
  expect(page.match(/<a href="\/api\/lib\/Tree\/"><code>lib::Tree<\/code><\/a>/g)).toHaveLength(1);
  expect(page).toContain('<span class="katex"');
  expect(mentioned(read("api/lib/cut/index.html"))).toEqual(["One /guides/one/"]);
});

it("makes the same site on several cores, and finds the same problems", () => {
  const files = {
    ...GUIDES,
    "src/content/docs/wrong.md": guide("Wrong", "[gone](cpp:lib::Gone), `lib::Tree` and [there](/docs/nowhere/)"),
    "include/a.hpp": HEADER.replace("A tree.", "A tree, as @ref Nothing and\n/// \\f$\\notacommand\\f$ say. \\image html oak.svg"),
    "pictures/oak.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"/>',
  };
  const { build, write, folder } = start(starlight("", ', comments: { images: ["pictures"] }', 'base: "/docs",'), files);
  // Without what depends on time.
  const site = (): Record<string, string> => Object.fromEntries(readdirSync(join(folder, "dist"), { recursive: true, encoding: "utf8" })
    .filter((path) => /\.(?:html|json|svg|css)$/.test(path) && !path.startsWith("pagefind")).map((path) => [path, readFileSync(join(folder, "dist", path), "utf8")]));
  const problems = (output: string): string[] => output.split("\n").filter((line) => /\([a-z]+(?:-[a-z]+)+\)|varde found/.test(line)).map((line) => line.replace(/^[\d:]+ /, "")).sort();
  const one = build();
  expect(one.status, one.output).toBe(0);
  const [pages, found] = [site(), problems(one.output)];
  expect(found.length).toBeGreaterThan(3);
  expect(Object.keys(pages)).toContain("api/_images/oak.svg");
  expect(mentioned(pages["api/lib/Tree/index.html"] ?? "").map((one) => one.split(" /")[0]).sort()).toEqual(["First steps", "More", "Wrong"]);

  write({ "astro.config.mjs": readFileSync(join(folder, "astro.config.mjs"), "utf8").replace("const site = {", "const site = { experimental: { parallelPrerender: { workers: 3 } },") });
  const several = build();
  expect(several.status, several.output).toBe(0);
  expect(problems(several.output)).toEqual(found);
  expect(site()).toEqual(pages);
  // Those of the workers can stop a build too.
  const strict = build({ CI: "true" });
  expect(strict.status).not.toBe(0);
  expect(strict.output).toContain("lib::Gone");
}, 90_000);
