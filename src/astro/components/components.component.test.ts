import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { beforeAll, describe, expect, it } from "vitest";
import { cpp, docs, equation, note, p, place, resolved, text, unresolved } from "../../../test/model/build.ts";
import { demoModel } from "../../../test/model/index.ts";
import type { Block, Page, Problem } from "../../core/model.ts";
import { headings, outline } from "../outline.ts";
import { createSite } from "../site.ts";
import type { SiteOptions } from "../site.ts";
import ApiPage from "./ApiPage.astro";
import Blocks from "./Blocks.astro";
import Documentation from "./Documentation.astro";
import Inlines from "./Inlines.astro";
import Signature from "./Signature.astro";
import SymbolSection from "./SymbolSection.astro";

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

const siteWith = (options: Partial<SiteOptions> = {}) =>
  createSite({ model: demoModel, base: "/", route: "/api", strict: false, ...options });
const site = siteWith();
const render = (component: Parameters<AstroContainer["renderToString"]>[0], props: Record<string, unknown>) =>
  container.renderToString(component, { props: { site, ...props } });

/** What a browser would show, without looking at CSS. */
const visible = (html: string) =>
  html
    .replace(/<(style|script)\b[^]*?<\/\1>/g, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&lt;|&#x3C;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
const pageAt = (path: string): Page => {
  const page = demoModel.pages[path];
  if (!page) throw new Error(`No page ${path}`);
  return page;
};
const count = (html: string, pattern: RegExp) => html.match(pattern)?.length ?? 0;

describe("signatures", () => {
  const symbols = Object.values(demoModel.symbols);

  it.each(symbols.map((symbol) => [symbol.id, symbol] as const))("%s has exactly the text of its tokens", async (_, symbol) => {
    const html = await render(Signature, { symbol });
    expect(visible(html).trim()).toBe(symbol.signature.map((token) => token.text).join(""));
  });

  it("links to other symbols, but not to itself or to what has no page", async () => {
    const symbol = site.symbol("fugacity::calc_pressure~container");
    const html = await render(Signature, { symbol });
    expect([...html.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((match) => [match[2], match[1]])).toEqual([
      ["IdealEoS", "/api/fugacity/IdealEoS/"],
      ["ResidualEoS", "/api/fugacity/ResidualEoS/"],
      ["EoS", "/api/fugacity/EoS/"],
    ]);
    const unknown = { ...symbol, signature: cpp("{Hidden|fugacity::detail::Hidden} {f|" + symbol.id + "}()") };
    expect(await render(Signature, { symbol: unknown })).not.toContain("<a ");
  });

  it("puts the base in front of links", async () => {
    const html = await render(Signature, {
      site: siteWith({ base: "/fugacity" }),
      symbol: site.symbol("fugacity::PengRobinson::PengRobinson~array"),
    });
    expect(html).toContain('href="/fugacity/api/fugacity/PengRobinson/#SpeciesInput"');
  });
});

describe("running text", () => {
  const inline = (inlines: Parameters<typeof p>[0] & object) => render(Inlines, { inlines });

  it("adds and removes no spaces around inline elements", async () => {
    const html = await inline([
      ...text("a"),
      { type: "emphasis", children: text("b") },
      { type: "strong", children: text(" c") },
      ...text(" `d` e"),
      { type: "strikethrough", children: text("f") },
    ]);
    expect(visible(html)).toBe("ab c d ef");
    expect(html).toMatch(/<em>b<\/em><strong> c<\/strong> <code>d<\/code> e<del>f<\/del>/);
  });

  it("links names that are known, and shows the others as they are", async () => {
    const known = resolved("EoS", "fugacity::EoS");
    expect(await inline([{ type: "code", text: "EoS", ref: known }])).toBe('<a href="/api/fugacity/EoS/"><code>EoS</code></a>');
    expect(await inline([{ type: "symbol", ref: known, children: text("the pair") }])).toBe('<a href="/api/fugacity/EoS/">the pair</a>');
    expect(await inline([{ type: "code", text: "Eos", ref: unresolved("Eos") }])).toBe("<code>Eos</code>");
    expect(await inline([{ type: "symbol", ref: unresolved("Eos"), children: text("the pair") }])).toBe("the pair");
  });

  it("shows HTML and unknown commands as text, and never runs a script", async () => {
    const html = await inline([
      { type: "text", text: "<b>" },
      { type: "html", html: "<script>alert(1)</script>" },
      { type: "unknown-command", text: "@frob{<i>}" },
      { type: "link", url: "javascript:alert(1)", title: null, children: text("click") },
      { type: "image", url: "javascript:alert(1)", alt: "picture", title: null },
    ]);
    expect(html).not.toMatch(/<(b|i|script|a|img)\b/);
    expect(visible(html)).toBe("<b><script>alert(1)</script>@frob{<i>}clickpicture");
  });
});

describe("formulas", () => {
  const wrong = docs({ brief: String.raw`Bad $\frac{1$.`, body: [equation(String.raw`\nope`)] }, place("a.hpp", 12));

  it("renders formulas for sighted readers and for screen readers", async () => {
    const html = await render(Blocks, { blocks: [equation("x^2"), p("and $y$")], level: 2 });
    expect(count(html, /class="katex-display"/g)).toBe(1);
    expect(count(html, /<math /g)).toBe(2);
  });

  it("shows the source of a wrong formula and reports it with its place", async () => {
    const problems: Problem[] = [];
    const html = await render(Documentation, { site: siteWith({ onProblem: (one) => problems.push(one) }), docs: wrong, level: 2 });
    expect(visible(html)).toContain(String.raw`Bad \frac{1.`);
    expect(visible(html)).toContain(String.raw`\nope`);
    expect(problems.map(({ rule, severity, file, line }) => [rule, severity, file, line])).toEqual([
      ["math-invalid", "warning", "a.hpp", 12],
      ["math-invalid", "warning", "a.hpp", 12],
    ]);
  });

  it("stops the build in strict mode", async () => {
    await expect(render(Documentation, { site: siteWith({ strict: true }), docs: wrong, level: 2 })).rejects.toThrow(
      /a\.hpp:12: KaTeX can't read the formula "\\frac\{1"/,
    );
  });

  it("knows the macros of the options, and keeps those that a formula defines to that formula", () => {
    const macros = { "\\R": "\\mathbb{R}" };
    const custom = siteWith({ strict: true, macros });
    expect(custom.math("\\R", false)).toContain("mathbb");
    custom.math("\\gdef\\mine{x}\\mine", false);
    expect(() => custom.math("\\mine", false)).toThrow("Undefined control sequence");
    expect(macros).toEqual({ "\\R": "\\mathbb{R}" });
  });
});

describe("blocks", () => {
  const block = (blocks: Block[]) => render(Blocks, { blocks, level: 2 });

  it("keeps the structure of lists, tables and headings", async () => {
    const html = await block([
      { type: "heading", level: 1, children: text("Title") },
      { type: "heading", level: 6, children: text("Deep") },
      { type: "list", ordered: true, start: 3, items: [[p("three")], [p("four")]] },
      { type: "table", align: ["right"], header: [text("H")], rows: [[text("1")], [text("2")]] },
    ]);
    expect(html).toMatch(/<h3[^>]*>Title<\/h3>/);
    expect(html).toMatch(/<h6[^>]*>Deep<\/h6>/);
    expect(html).toMatch(/<ol start="3">\s*<li>\s*<p>three<\/p>/);
    expect(count(html, /<tr/g)).toBe(3);
    expect(html).toMatch(/<td data-align="right">1<\/td>/);
  });

  it("colours code only with variables, and shows an unknown language as text", async () => {
    const html = await block([
      { type: "code", lang: "cpp", text: "\n\n  int a = 1; // <one>\n\n" },
      { type: "code", lang: "klingon", text: "a < b" },
    ]);
    expect(html).toMatch(/color:var\(--varde-shiki-token-/);
    expect(html).not.toMatch(/#[\da-f]{3,6}\b/i);
    expect([...html.matchAll(/<pre[^]*?<\/pre>/g)].map(([pre]) => visible(pre))).toEqual(["  int a = 1; // <one>", "a < b"]);
  });

  it("names each kind of note", async () => {
    const kinds = ["note", "warning", "attention", "remark", "deprecated", "since", "todo", "see"] as const;
    const html = await block(kinds.map((kind) => note(kind, `about ${kind}`)));
    const labels = [...html.matchAll(/varde-note__label">\s*([^<]*?)\s*</g)].map((match) => match[1]);
    expect(labels).toEqual(["Note", "Warning", "Attention", "Remark", "Deprecated", "Since", "To do", "See also"]);
  });

  it("says which example is missing", async () => {
    const html = await block([{ type: "snippet", file: "a.cpp", tag: "one", lang: "cpp", text: null }]);
    expect(visible(html).trim()).toBe("The example one of a.cpp was not found.");
  });
});

describe("a function's section", () => {
  const pressure = pageAt("fugacity/pressure");

  it("is one labelled section with everything in it", async () => {
    const [first] = pressure.sections;
    const html = await render(SymbolSection, { section: first, level: 2 });
    expect(html.trim()).toMatch(/^<section [^]*<\/section>$/);
    expect(html).toContain('aria-labelledby="calc_pressure"');
    expect(html).toMatch(/<h2 id="calc_pressure"/);
    // The table: parameters, return value and conditions, with units.
    const rows = [...html.matchAll(/<tr[^]*?<\/tr>/g)].map(([row]) => visible(row.replace(/<\/t[hd]>/g, "|")).replace(/\s*\|\s*/g, "|").trim());
    expect(rows).toEqual([
      "Parameter|Description|Unit|",
      "eos|The equation of state.||",
      "c|Molar concentration.|mol/m³|",
      "x|Mole fractions.|–dimensionless|",
      "T|Temperature.|K|",
      "Returns|Pressure.|Pa|",
      "Requires|T > 0.x.size() == eos.size()||",
    ]);
  });

  it("puts the documented overload first and lists the others after it", async () => {
    const html = visible(await render(SymbolSection, { section: pageAt("specimen/blend").sections[0], level: 2 }));
    const order = ["Mixes two numbers.", "The same for float.", "Another overload, not documented:", "double blend(double a, double b)"];
    const positions = order.map((part) => html.indexOf(part));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(positions).not.toContain(-1);
  });

  it("gives each overload its own anchor", async () => {
    const html = await render(SymbolSection, { section: pressure.sections[0], level: 2 });
    expect([...html.matchAll(/id="([^"]*)"/g)].map((match) => match[1])).toEqual([
      "calc_pressure", "calc_pressure-7c1f", "calc_pressure-02be",
    ]);
  });
});

describe("pages", () => {
  const pages = Object.values(demoModel.pages);

  it.each(pages.map((page) => [page.path, page] as const))("%s: the contents list matches the headings", async (_, page) => {
    const html = await render(ApiPage, { page });
    const found = [...html.matchAll(/<h([23]) id="([^"]*)"[^>]*>([^]*?)<\/h\1>/g)].map((match) => ({
      depth: Number(match[1]), slug: match[2], text: visible(match[3] ?? "").trim(),
    }));
    expect(found).toEqual(headings(demoModel, page));
  });

  it.each(pages.map((page) => [page.path, page] as const))("%s: every id is there once", async (_, page) => {
    const html = await render(ApiPage, { page });
    const ids = [...html.matchAll(/\sid="([^"]*)"/g)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const [id, placement] of Object.entries(demoModel.placements)) {
      if (placement.page === page.key && placement.anchor !== null) expect(ids, id).toContain(placement.anchor);
    }
  });

  it("shows a symbol for each entry of each section", async () => {
    for (const page of pages) {
      const html = visible(await render(ApiPage, { page }));
      for (const id of page.sections.flatMap(({ symbols }) => symbols)) {
        expect(html, id).toContain(site.symbol(id).signature.map((token) => token.text).join(""));
      }
    }
  });

  it("collapses protected and private members, and only those", async () => {
    const html = await render(ApiPage, { page: pageAt("fugacity/PengRobinson") });
    const [details = ""] = /<details[^]*<\/details>/.exec(html) ?? [];
    expect(details).toContain("Private members");
    expect(details).toContain('id="to_pure"');
    expect(details).not.toContain('id="PengRobinson"');
    expect(details).not.toMatch(/<details[^>]* open/);
  });

  it("marks what is not documented", async () => {
    const html = await render(ApiPage, { page: pageAt("fugacity/PengRobinson") });
    const [section = ""] = /<section[^>]*aria-labelledby="to_pure"[^]*?<\/section>/.exec(html) ?? [];
    expect(section).toContain("Not documented.");
  });

  it("lists what a concept is used by, what derives from a class, and guides", async () => {
    const concept = visible(await render(ApiPage, { page: pageAt("fugacity/IdealEoS") }));
    expect(concept.slice(concept.indexOf("Used by"))).toContain("calc_pressure_dx");
    expect(visible(await render(ApiPage, { page: pageAt("fugacity/BaseCubic") }))).toMatch(/Derived classes[^]*PengRobinson/);
    const html = await render(ApiPage, { page: pageAt("core"), backlinks: [{ title: "Start", url: "/start/" }] });
    expect(html).toMatch(/Mentioned in<\/h2><ul[^>]*><li><a href="\/start\/">Start<\/a>/);
  });

  it("links to the source when it knows where that is", async () => {
    const linked = siteWith({ sourceUrl: ({ file, line }) => `https://example.org/${file}#L${line}` });
    const page = pageAt("fugacity/pressure");
    expect(count(await render(ApiPage, { page, site: linked }), /href="https:\/\/example\.org\//g)).toBe(8);
    expect(await render(ApiPage, { page })).not.toContain("line 401");
  });

  it("complains about a page that shows a symbol that isn't there", async () => {
    const page = { ...pageAt("fugacity/pressure"), sections: [{ anchor: "a", title: "a", symbols: ["gone"] }] };
    await expect(render(ApiPage, { page })).rejects.toThrow("The model has no symbol gone");
    expect(() => outline(demoModel, page)).toThrow("The model has no symbol gone");
  });
});
