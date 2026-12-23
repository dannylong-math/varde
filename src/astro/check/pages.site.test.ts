// Pages from comments and using declarations, from the headers of two fixtures to their HTML.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { modelOf } from "../../../test/support/build.ts";
import { renderAll } from "../../../test/support/render.ts";
import type { Model } from "../../core/model.ts";
import { apiSidebar } from "../../starlight/sidebar.ts";
import type { SidebarItem } from "../../starlight/sidebar.ts";
import { headings, indexHeadings, indexTitle, outline } from "../outline.ts";
import { createUrls } from "../urls.ts";
import { checkOutput } from "./check.ts";

const fixture = (name: string) => modelOf(readFileSync(new URL(`../../../test/fixtures/${name}/a.hpp`, import.meta.url), "utf8"));
const check = (model: Model, html: Map<string, string>) =>
  checkOutput({ model, base: "/", urls: createUrls("/", "/api"), html, files: html.keys(), fragments: null }).map(({ message }) => message);
const show = (item: SidebarItem, indent = ""): string[] =>
  "items" in item ? [`${indent}${item.label}`, ...item.items.flatMap((one) => show(one, `${indent}  `))] : [`${indent}${item.label} > ${item.path}`];
const linksOf = (html: string) => [...html.matchAll(/<a href="([^"]*)"[^>]*>(.*?)<\/a>/g)].map(([, url = "", text = ""]) => `${text.replace(/<[^>]*>/g, "")} > ${url}`);

describe("pages from comments", () => {
  let model: Model;
  let html: Map<string, string>;
  beforeAll(async () => {
    model = fixture("pages");
    html = await renderAll(model);
  });

  it("are complete, and the check notices what is missing", () => {
    expect(check(model, html)).toEqual([]);
    const without = (path: string, text: string) => {
      const page = html.get(path) ?? "";
      expect(page).toContain(text);
      return check(model, new Map(html).set(path, page.replace(text, "")));
    };
    expect(without("api/index.html", "First.")).toEqual(["/api/ lacks something that this comment says: First."]);
    expect(without("api/pages/guide/index.html", '<span id="guide_deep" class="varde-anchor"></span>')).toContainEqual(expect.stringContaining("there is no #guide_deep on that page"));
  });

  it("are in the lists, and the overview starts with the text of @mainpage", () => {
    const overview = html.get("api/index.html") ?? "";
    expect(overview.indexOf("Start here")).toBeLessThan(overview.indexOf(">Pages</h2>"));
    expect(linksOf(overview)).toContain("How to use it > /api/pages/guide/");
    // It is in others, which list it.
    expect(overview).not.toContain('<th role="rowheader" scope="row"><a href="/api/pages/glossary/">');
    expect(html.get("api/pages/guide/index.html")).toContain("<span>Page</span>");
    expect(linksOf(html.get("api/pages/glossary/index.html") ?? "").slice(1, 3)).toEqual(["Core > /api/topics/core/", "How to use it > /api/pages/guide/"]);
    expect(linksOf(html.get("api/topics/core/index.html") ?? "")).toContain("The library > /api/");
    expect(show(apiSidebar(model)).slice(0, 8)).toEqual([
      "API reference", "  Overview > ", "  How to use it", "    Overview > pages/guide", "    glossary > pages/glossary", "  Core", "    Overview > topics/core", "    glossary > pages/glossary",
    ]);
  });

  it("have their sections in the contents list, with the levels that the page shows", () => {
    expect(indexTitle(model)).toBe("The library");
    expect(indexHeadings(model).slice(0, 2)).toEqual([{ depth: 2, slug: "start", text: "Start here" }, { depth: 2, slug: "part--index-pages", text: "Pages" }]);
    const page = model.pages["pages/guide"];
    const list = page ? headings(model, page) : [];
    expect(list.map(({ depth, text }) => `${depth} ${text}`)).toEqual([
      "2 Boxes, f::Box and x^2", "3 Deeper things", "4 guide_deeper", "5 Deepest", "3 By Markdown", "3 By Markdown", "3 lonely", "2 Pages",
    ]);
    for (const { depth, slug } of list.slice(0, -1)) expect(html.get("api/pages/guide/index.html")).toContain(`<h${depth} class="varde-text-heading"><span id="${slug}"`);
    // Without a title, the overview keeps its own.
    expect(indexTitle({ ...model, mainPage: { title: "", docs: null } })).toBe("API reference");
  });

  it("get a list of their own in the sidebar when there are many", () => {
    const many = modelOf(`namespace f { int a; }\n${Array.from({ length: 13 }, (_, at) => `/// @page p${at}\n\n`).join("")}`);
    expect(show(apiSidebar(many)).slice(0, 4)).toEqual(["API reference", "  Overview > ", "  Pages", "    p0 > pages/p0"]);
  });
});

describe("using declarations", () => {
  let model: Model;
  let html: Map<string, string>;
  beforeAll(async () => {
    model = fixture("usings");
    html = await renderAll(model);
  });

  it("are complete, and the check notices what is missing", () => {
    expect(check(model, html)).toEqual([]);
    const page = html.get("api/f/A/index.html") ?? "";
    expect(check(model, new Map(html).set("api/f/A/index.html", page.replace("::operator=", "")))).toEqual(["/api/f/A/ does not show the using declaration of operator="]);
    expect(check(model, new Map(html).set("api/f/A/index.html", page.replace("Starts in", "")))).toEqual([expect.stringContaining("lacks something that this comment says: Starts")]);
  });

  it("have links to what they name, and its summary when they say nothing themselves", () => {
    const page = html.get("api/f/A/index.html") ?? "";
    const row = (name: string) => page.split("<tr").find((one) => one.includes(`using `) && one.includes(`>${name}</code>`) ) ?? "";
    expect(linksOf(row("go"))[0]).toBe("go > /api/f/Base/#go");
    expect(row("go")).toContain("Goes.");
    expect(linksOf(row("size"))[0]).toBe("size > /api/f/Base/#size");
    expect(row("type")).toContain("The type.");
    expect(row("Base")).toContain("Inherits the constructors of");
    expect(row("inner")).not.toMatch(/<a [^>]*><code>inner/);
  });

  it("are in the part of the page for their access or their block", () => {
    const parts = (key: string) => {
      const page = model.pages[key];
      return page ? outline(model, page).filter(({ usings }) => usings.length > 0).map(({ title, usings }) => `${title ?? ""}: ${usings.map(({ name }) => name).join(" ")}`) : [];
    };
    expect(parts("f/A")).toEqual(["Inherited members: Base go size type tell one operator= inner", "Protected members: help", "Private members: E one"]);
    expect(parts("f/B")).toEqual(["Inherited members: reinit value Table Parent", "Of the other: x operator="]);
  });

  it("are shown with their block for a class without a page", async () => {
    const block = (title: string, inside: string) => `/// @name ${title}\n/// About ${title}.\n/// @{\n\n${inside}\n/// @}\n`;
    const nameless = modelOf(`namespace f { struct A { int x; int y; int z; };\nstruct B { struct : A {\n${block("One", "using A::x;")}${block("Two", "using A::y; int own;")}using A::z;\n} b; }; }`);
    const pages = await renderAll(nameless);
    expect(check(nameless, pages)).toEqual([]);
    expect(pages.get("api/f/B/index.html")?.match(/About (One|Two)/g)).toEqual(["About Two", "About One"]);
  });

  it("are also shown for a class without a page", async () => {
    const nameless = modelOf("namespace f { struct A { int x; };\nstruct B { struct : A { /** Shown. */ using A::x; } b; }; }");
    const pages = await renderAll(nameless);
    expect(check(nameless, pages)).toEqual([]);
    expect(pages.get("api/f/B/index.html")).toContain("Shown.");
  });
});
