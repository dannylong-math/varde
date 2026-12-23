import { describe, expect, it } from "vitest";
import { model as makeModel, page, symbol } from "../../test/model/build.ts";
import { fullIndex } from "../astro/outline.ts";
import { createUrls } from "../astro/urls.ts";
import type { Page } from "../core/model.ts";
import { placeSidebar } from "./place-sidebar.ts";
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
  "items" in item ? [`${indent}${item.collapsed ? "+" : "-"} ${item.label}`, ...item.items.flatMap((one) => show(one, `${indent}  `))] : [`${indent}${item.label} > ${item.path}`];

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

  it("lets the arguments of a specialisation go to a new line, but not a lone >", () => {
    const special = { ...build([classPage("lib::Tree")], [], [cls("lib::Tree")]) };
    const page = special.pages["lib/Tree"];
    if (page) page.title = "lib::Tree<std::dynamic_extent, int>";
    expect(show(apiSidebar(special))).toContain("    Tree<\u200bstd::\u200bdynamic_extent,\u200b int> > lib/Tree");
  });

  it("has topics that are in each other, although none is the first", () => {
    const circle = build([topic("A", ["topics/B", "lib/Tree"]), topic("B", ["topics/A"]), classPage("lib::Tree")], [], [cls("lib::Tree")]);
    expect(show(apiSidebar(circle)).slice(0, 7)).toEqual(["- API reference", "  Overview > ", "  + A", "    Overview > topics/A", "    B > topics/B", "    Tree > lib/Tree", "  lib > lib"]);
    expect(fullIndex(circle)[0]?.pages.map(({ title }) => title)).toEqual(["A"]);
  });

  it("leaves out functions, and then everything but topics and namespaces, when it gets too long", () => {
    expect(show(apiSidebar(model, 12)).filter((line) => line.includes("f1"))).toEqual([]);
    expect(show(apiSidebar(model, 12))).toContain("    Tree > lib/Tree");
    expect(show(apiSidebar(model, 5))).toEqual(["- API reference", "  Overview > ", "  + Outer", "    Overview > topics/Outer", "    Inner > topics/Inner", "  lib > lib", "  Global scope > global"]);
  });
});

describe("its place", () => {
  const urls = createUrls("/docs", "/api");
  const place = (sidebar: Parameters<typeof placeSidebar>[0], pathname: string) => placeSidebar(sidebar, apiSidebar(model), (path) => urls.page(path), pathname);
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
