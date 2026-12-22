// Whole builds of sites with hand-written pages: links by name, embedded parts, backlinks and what stops a build.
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
  "src/content/docs/code.md": guide("Only code", "```cpp\nlib::Tree tree; // [x](cpp:lib::Tree)\n```"),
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

describe("mistakes", () => {
  it.each([
    ["a link to a name that does not exist", "[x](cpp:lib::Bush)", "lib::Bush matches nothing (unresolved-link)"],
    ["a name in backticks that does not exist", "`lib::Bush`", "lib::Bush matches nothing (unresolved-link)"],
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
import { getCollection, render } from "astro:content";
export const getStaticPaths = async () => (await getCollection("guides")).map((entry) => ({ params: { id: entry.id }, props: { entry } }));
const { Content } = await render(Astro.props.entry);
---
<html lang="en"><head><title>x</title></head><body><Content /></body></html>`,
    "guides/one.md": guide("One", "`lib::Tree`, $x$ and [cut](cpp:lib::cut)"),
  });
  const { status, output, read } = build({ CI: "true" });
  expect(status, output).toBe(0);
  const page = read("guides/one/index.html") ?? "";
  // Once, although the integration would add the plugin too.
  expect(page.match(/<a href="\/api\/lib\/Tree\/"><code>lib::Tree<\/code><\/a>/g)).toHaveLength(1);
  expect(page).toContain('<span class="katex"');
  expect(mentioned(read("api/lib/cut/index.html"))).toEqual(["One /guides/one/"]);
});
