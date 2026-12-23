import { describe, expect, it } from "vitest";
import { model as makeModel, page, symbol } from "../../test/model/build.ts";
import { fullIndex } from "../astro/outline.ts";
import { createUrls } from "../astro/urls.ts";
import type { Page } from "../core/model.ts";
import { placeSidebar, withAddresses } from "./place-sidebar.ts";
import { apiSidebar } from "./sidebar.ts";
import type { SidebarItem } from "./sidebar.ts";

const at: [string, number] = ["a.hpp", 1];
const cls = (id: string, parent: string | null = "lib") => symbol({ id, kind: "class", name: id.split("::").at(-1) ?? "", parent, signature: `class {X|${id}}`, at });
const fn = (id: string) => symbol({ id, kind: "function", name: id.split("::").at(-1) ?? "", parent: "lib", signature: `void {x|${id}}()`, at });
const pathOf = (id: string) => id.replaceAll("::", "/");
const classPage = (id: string, children: string[] = []) => page({ kind: "class", path: pathOf(id), title: id, symbol: id, children });
const functionPage = (id: string) => page({ kind: "function", path: pathOf(id), title: id, sections: [{ anchor: "x", title: "x", symbols: [id] }] });
const topic = (id: string, children: string[]) => page({ kind: "topic", path: `topics/${id}`, title: id, group: id, children });
const many = Array.from({ length: 13 }, (_, at) => `lib::f${at}`);

const lib = symbol({ id: "lib", kind: "namespace", name: "lib", signature: "namespace {lib|lib}", at });
function build(pages: Page[], functions: string[] = [], classes: ReturnType<typeof cls>[] = []) {
  return makeModel({ symbols: [lib, ...classes, ...functions.map(fn)], pages: [page({ kind: "namespace", path: "global", title: "Global scope" }), page({ kind: "namespace", path: "lib", title: "lib", symbol: "lib", children: [...classes.map(({ id }) => pathOf(id)), ...functions.map(pathOf)] }), ...pages] });
}
/** `Label > path`, with two spaces for each level, and `+` for a closed group. */
const show = (item: SidebarItem, indent = ""): string[] =>
  "items" in item ? [`${indent}${item.collapsed ? "+" : "-"} ${item.label}`, ...item.items.flatMap((one) => show(one, `${indent}  `))] : [`${indent}${item.label} > ${item.path}${item.anchor === undefined ? "" : `#${item.anchor}`}`];

const classes = [cls("lib::Tree"), cls("lib::Tree::Node", "lib::Tree"), cls("lib::Rest")];
const model = build(
  [topic("Outer", ["topics/Inner", "lib/Tree", ...many.map(pathOf)]), topic("Inner", ["lib/f0"]), classPage("lib::Tree", ["lib/Tree/Node"]), classPage("lib::Tree::Node"), classPage("lib::Rest"), ...many.map(functionPage)],
  many, classes,
);

describe("the sidebar", () => {
  it("has topics, then what is in none of them by namespace, with long lists closed", () => {
    expect(show(apiSidebar(model))).toEqual([
      "- API reference", "  Overview > ",
      "  + Outer", "    Overview > topics/Outer",
      "    + Inner", "      Overview > topics/Inner", "      f0 > lib/f0",
      "    Tree > lib/Tree", "    Tree::Node > lib/Tree/Node",
      "    + Functions", ...many.map((id) => `      ${id.slice(5)} > ${pathOf(id)}`),
      "  + lib", "    Overview > lib", "    Rest > lib/Rest",
      "  Global scope > global",
    ]);
  });

  it("has a group for namespaces if there are several, which is closed below topics and pages", () => {
    const other = symbol({ id: "lib::in", kind: "namespace", name: "in", parent: "lib", signature: "namespace {in|lib::in}", at });
    const zoo = symbol({ id: "zoo", kind: "namespace", name: "zoo", signature: "namespace {zoo|zoo}", at });
    const of = (...pages: Page[]) => {
      const made = build([page({ kind: "namespace", path: "zoo", title: "zoo", symbol: "zoo" }), page({ kind: "namespace", path: "lib/in", title: "lib::in", symbol: "lib::in" }), classPage("lib::Tree"), ...pages], [], [cls("lib::Tree")]);
      return { ...made, symbols: { ...made.symbols, [other.id]: other, zoo } };
    };
    const inside = ["    + lib", "      Overview > lib", "      Tree > lib/Tree", "    lib::\u200bin > lib/in", "    zoo > zoo", "    Global scope > global"];
    expect(show(apiSidebar(of(topic("A", []))))).toEqual(["- API reference", "  Overview > ", "  A > topics/A", "  + Namespaces", ...inside]);
    expect(show(apiSidebar(of()))).toEqual(["- API reference", "  Overview > ", "  - Namespaces", ...inside]);
  });

  it("ends with the references, if there are any", () => {
    expect(show(apiSidebar({ ...model, references: [{ key: "a", number: 1, text: [] }] })).at(-1)).toBe("  References > references");
  });

  it("lets the arguments of a specialisation go to a new line, but not a lone >", () => {
    const special = { ...build([classPage("lib::Tree")], [], [cls("lib::Tree")]) };
    const page = special.pages["lib/Tree"];
    if (page) page.title = "lib::Tree<std::dynamic_extent, int>";
    expect(show(apiSidebar(special))).toContain("    Tree<\u200bstd::\u200bdynamic_extent,\u200b int> > lib/Tree");
  });

  it("has topics that are in each other, although none is the first", () => {
    const circle = build([topic("A", ["topics/B", "lib/Tree"]), topic("B", ["topics/A"]), classPage("lib::Tree")], [], [cls("lib::Tree")]);
    expect(show(apiSidebar(circle)).slice(0, 7)).toEqual(["- API reference", "  Overview > ", "  + A", "    Overview > topics/A", "    B > topics/B", "    Tree > lib/Tree", "  lib > lib"]);
    expect(fullIndex(circle)[0]?.items.map((item) => "title" in item && item.title)).toEqual(["A"]);
  });

  it("leaves the namespace out of names also beside an enum without a name", () => {
    const inside = (id: string, kind: "enum" | "variable", parent: string, name: string) => symbol({ id, kind, name, parent, qualifiedName: name === "" ? parent : `${parent}::${name}`, isAnonymous: name === "", signature: `const {x|${id}}`, at });
    const of = (symbols: ReturnType<typeof inside>[]) => makeModel({ symbols: [lib, ...symbols], pages: [
      page({ kind: "namespace", path: "lib", title: "lib", symbol: "lib" }),
      page({ kind: "topic", path: "topics/A", title: "A", group: "A", sections: symbols.map(({ id }) => ({ anchor: id, title: id, symbols: [id] })) }),
    ] });
    expect(show(apiSidebar(of([inside("e", "enum", "lib", ""), inside("v", "variable", "lib", "limit")])))).toContain("    limit > topics/A#v");
    // It once looked forever for what these have in common.
    expect(show(apiSidebar(of([inside("e", "enum", "a", ""), inside("v", "variable", "b", "limit")])))).toContain("    limit > topics/A#v");
  });

  it("has enums, constants and others without a page of their own, which lead to their place", () => {
    const one = (id: string, kind: "enum" | "variable" | "type-alias" | "macro", parent: string | null = "lib") => symbol({ id, kind, name: id.split("::").at(-1) ?? "", parent, signature: `const {x|${id}}`, at });
    const small = [one("lib::Kind", "enum"), one("lib::Row", "type-alias"), one("lib::pi", "variable"), one("MAX", "macro", null)];
    const made = build([classPage("lib::Tree"), functionPage("lib::cut")], ["lib::cut"], [cls("lib::Tree")]);
    for (const { id, name, ...rest } of small) {
      made.symbols[id] = { id, name, ...rest };
      const home = rest.parent === null ? "global" : "lib";
      made.pages[home]?.sections.push({ anchor: name, title: name, symbols: [id] });
      made.placements[id] = { page: home, anchor: name, section: name };
    }
    expect(show(apiSidebar(made))).toEqual([
      "- API reference", "  Overview > ",
      "  + lib", "    Overview > lib", "    Tree > lib/Tree", "    Kind > lib#Kind", "    Row > lib#Row", "    cut > lib/cut", "    pi > lib#pi",
      "  + Global scope", "    Overview > global", "    MAX > global#MAX",
    ]);
    // Without functions when it is long, but types stay as long as classes do.
    expect(show(apiSidebar(made, 6)).slice(2)).toEqual(["  + lib", "    Overview > lib", "    Tree > lib/Tree", "    Kind > lib#Kind", "    Row > lib#Row", "  Global scope > global"]);
    const placed = placeSidebar([], withAddresses(apiSidebar(made), (path, anchor) => createUrls("/docs", "/api").page(path, anchor)), "/docs/api/", "/docs/api/lib/");
    expect(JSON.stringify(placed)).toContain('"label":"Kind","href":"/docs/api/lib/#Kind","isCurrent":false');
    expect(JSON.stringify(placed)).toContain('"label":"Overview","href":"/docs/api/lib/","isCurrent":true');
  });

  it("leaves out functions, and then everything but topics and namespaces, when it gets too long", () => {
    expect(show(apiSidebar(model, 12)).filter((line) => line.includes("f1"))).toEqual([]);
    expect(show(apiSidebar(model, 12))).toContain("    Tree > lib/Tree");
    expect(show(apiSidebar(model, 5))).toEqual(["- API reference", "  Overview > ", "  + Outer", "    Overview > topics/Outer", "    Inner > topics/Inner", "  lib > lib", "  Global scope > global"]);
  });
});

describe("its place", () => {
  const urls = createUrls("/docs", "/api");
  const place = (sidebar: Parameters<typeof placeSidebar>[0], pathname: string) => placeSidebar(sidebar, withAddresses(apiSidebar(model), (path) => urls.page(path)), urls.page(""), pathname);
  const link = (label: string, href: string) => ({ type: "link" as const, label, href, isCurrent: false, badge: undefined, attrs: {} });

  it("is last, or where the site has a link to the first page", () => {
    expect(place([link("Start", "/docs/")], "/docs/").map(({ label }) => label)).toEqual(["Start", "API reference"]);
    const nested = place([{ type: "group", label: "Reference", entries: [link("C++", "/docs/api")], collapsed: false, badge: undefined }, link("End", "/docs/end/")], "/docs/");
    expect(nested.map(({ label }) => label)).toEqual(["Reference", "End"]);
    expect(nested[0]).toMatchObject({ entries: [{ type: "group", label: "C++" }] });
  });

  it("does not mind addresses that can't be decoded, as in a link to another site", () => {
    expect(place([link("Other", "https://example.org/100%")], "/docs/").map(({ label }) => label)).toEqual(["Other", "API reference"]);
  });

  it("marks the page that is open, however its address is written", () => {
    for (const path of ["/docs/api/lib/Tree/", "/docs/api/lib/Tree", "/docs/api/lib/Tree.html", "/docs/api/lib/Tree.html/", "/docs/api/lib/Tree/index.html"]) {
      const marked = JSON.stringify(place([], path)).match(/"label":"[^"]*","href":"[^"]*","isCurrent":true/g);
      expect(marked).toEqual(['"label":"Tree","href":"/docs/api/lib/Tree/","isCurrent":true']);
    }
  });
});
