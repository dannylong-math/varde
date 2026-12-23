import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { beforeAll, describe, expect, it } from "vitest";
import { cpp, docs, equation, note, p, place, resolved, text, unresolved } from "../../../test/model/build.ts";
import { model as makeModel, namedBlock, page as makePage, symbol } from "../../../test/model/build.ts";
import { demoModel } from "../../../test/model/index.ts";
import type { Block, Page, Problem, Symbol } from "../../core/model.ts";
import { constrainedBy, derivedFrom, headings, outline } from "../outline.ts";
import { createSite } from "../site.ts";
import type { SiteOptions } from "../site.ts";
import ApiIndex from "./ApiIndex.astro";
import ApiPage from "./ApiPage.astro";
import Blocks from "./Blocks.astro";
import Documentation from "./Documentation.astro";
import Inlines from "./Inlines.astro";
import SymbolList from "./SymbolList.astro";
import Signature from "./Signature.astro";
import SymbolSection from "./SymbolSection.astro";

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

const siteWith = (options: Partial<SiteOptions> = {}) =>
  createSite({ model: demoModel, base: "/", route: "/api", ...options });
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
    expect(html).toContain('href="/fugacity/api/fugacity/PengRobinson/SpeciesInput/"');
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
    const known = resolved("EoS", "fugacity::EoS", { page: "fugacity/EoS", anchor: null });
    expect(await inline([{ type: "code", text: "EoS", ref: known }])).toBe('<a href="/api/fugacity/EoS/"><code>EoS</code></a>');
    expect(await inline([{ type: "symbol", ref: known, children: text("the pair") }])).toBe('<a href="/api/fugacity/EoS/">the pair</a>');
    expect(await inline([{ type: "code", text: "Eos", ref: unresolved("Eos") }])).toBe("<code>Eos</code>");
    // The name of several overloads leads to the section of all of them, not to the first one.
    const overloads = { type: "code", text: "blend()", ref: resolved("blend()", "specimen::blend~1", { page: "specimen/blend", anchor: "blend" }) } as const;
    expect(await inline([overloads])).toContain('href="/api/specimen/blend/#blend"');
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

  it("has lower and raised text", async () => {
    expect(await inline([...text("H"), { type: "subscript", children: text("2") }, ...text("O, x"), { type: "superscript", children: text("3") }])).toBe("H<sub>2</sub>O, x<sup>3</sup>");
  });

  it("links citations to the page with the references", async () => {
    const html = await render(Inlines, { site: siteWith({ base: "/docs" }), inlines: [{ type: "citation", key: "a:b", number: 3 }] });
    expect(html).toBe('<a href="/docs/api/references/#cite-a%3Ab" class="varde-citation">[3]</a>');
    expect(await render(Inlines, { inlines: [{ type: "citation", key: "a", number: 3 }], linked: true })).toBe("[3]");
    expect(await inline([{ type: "citation", key: "a", number: null }])).toBe('<span class="varde-invalid">[a]</span>');
  });

  it("shows pictures of the project with their size, so that the text below them stays in its place", async () => {
    const picture = { type: "image", url: "img/a b.png", alt: "A", title: null, isFile: true } as const;
    const show = (more: object, base = "/docs") => render(Inlines, { site: siteWith({ base }), inlines: [{ ...picture, ...more }] });
    expect(await show({ asset: "a b.png", size: [400, 100] })).toBe('<img src="/docs/api/_images/a%20b.png" alt="A" width="400" height="100" loading="lazy">');
    expect(await show({ asset: "a.png", size: [400, 100], width: "200px" }, "/")).toBe('<img src="/api/_images/a.png" alt="A" width="200" height="50" loading="lazy">');
    expect(await show({ asset: "a.png", size: [400, 100], width: "50%" }, "/")).toBe('<img src="/api/_images/a.png" alt="A" width="400" height="100" style="width: 50%" loading="lazy">');
    expect(await show({ asset: "a.svg", width: "50px" }, "/")).toBe('<img src="/api/_images/a.svg" alt="A" width="50" loading="lazy">');
    expect(visible(await show({}))).toBe("The picture img/a b.png was not found. A");
    expect(visible(await show({ alt: "" }))).toBe("The picture img/a b.png was not found.");
  });
});

describe("links", () => {
  const known = resolved("EoS", "fugacity::EoS", { page: "fugacity/EoS", anchor: null });
  const link = (url: string, children = text("here")) => ({ type: "link", url, title: null, children }) as const;

  it("never puts a link inside another one", async () => {
    const code = { type: "code", text: "EoS", ref: known } as const;
    const deep = { type: "strong", children: [{ type: "symbol", ref: known, children: [code, link("/b/")] }] } as const;
    const html = await render(Inlines, { inlines: [link("/guide/", [code, deep] as never)] });
    expect(count(html, /<a /g)).toBe(1);
    expect(html).toMatch(/^<a href="\/guide\/">/);
    expect(visible(html)).toBe("EoSEoShere");
    expect(count(await render(Inlines, { inlines: [{ type: "symbol", ref: known, children: [code] }] }), /<a /g)).toBe(1);
  });

  it("keeps the links of a summary right when an index on another page shows it", async () => {
    const id = "fugacity::EoS";
    const brief = [link("#notes"), link("../start/"), link("/guide/"), link("https://example.org/"), { type: "anchor", id: "mine" } as const];
    const changed = { ...demoModel, symbols: { ...demoModel.symbols, [id]: { ...site.symbol(id), docs: docs({ brief }, place("a.hpp", 1)) } } };
    const html = await render(SymbolList, { site: siteWith({ model: changed, base: "/lib" }), items: [changed.symbols[id]], label: "x" });
    expect([...html.matchAll(/<a href="([^"]*)"/g)].map((match) => match[1])).toEqual([
      "/lib/api/fugacity/EoS/", "/lib/api/fugacity/EoS/#notes", "/lib/api/fugacity/start/", "/lib/guide/", "https://example.org/",
    ]);
    expect(html).not.toContain('id="mine"');
  });

  it("reports an address that it refuses", async () => {
    const problems: Problem[] = [];
    await render(Inlines, { site: siteWith({ onProblem: (one) => problems.push(one) }).at(place("a.hpp", 7)), inlines: [link("javascript:alert(1)")] });
    expect(problems).toMatchObject([{ rule: "unresolved-link", severity: "warning", file: "a.hpp", line: 7 }]);
  });
});

it("separates the direction of a parameter from its name, for the search and for screen readers", async () => {
  const html = await render(Documentation, { docs: docs({ brief: "A.", params: [["quad", "The input.", undefined, "in"]] }, place("a.hpp", 1)), level: 2 });
  expect(visible(html)).toMatch(/quad in\s/);
});

describe("formulas", () => {
  const wrong = docs({ brief: String.raw`Bad $\frac{1$.`, body: [equation(String.raw`\nope`)] }, place("a.hpp", 12));

  it("renders formulas for sighted readers and for screen readers", async () => {
    const html = await render(Blocks, { blocks: [equation("x^2"), p("and $y$")], level: 2 });
    expect(count(html, /class="katex-display"/g)).toBe(1);
    expect(count(html, /<math /g)).toBe(2);
  });

  it("keeps punctuation after a formula with it, and the text as it was", async () => {
    const html = await render(Inlines, { inlines: text("If $x$, $y$ (or $z$), then $\\frac{1$; no $v$ more") });
    expect(visible(html.replace(/<math .*?<\/math>/gs, ""))).toBe(String.raw`If x, y (or z), then \frac{1; no v more`);
    expect([...html.matchAll(/<span class="varde-formula">.*?<\/span>([^<>]+)<\/span>/gs)].map((match) => match[1])).toEqual([",", "),"]);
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

  it.each([String.raw`\href{https://a.org}{p_c}`, String.raw`\includegraphics{https://a.org/b.png}`, String.raw`\htmlId{a}{b}`])(
    "reports %s, which KaTeX would drop without an error", (tex) => {
      const problems: Problem[] = [];
      expect(siteWith({ onProblem: (one) => problems.push(one) }).math(tex, false)).toBeNull();
      expect(problems.map(({ message }) => message)).toEqual([expect.stringContaining("is not allowed in formulas")]);
    },
  );

  it("knows the macros of the options, and keeps those that a formula defines to that formula", () => {
    const macros = { "\\R": "\\mathbb{R}" };
    const custom = siteWith({ macros });
    expect(custom.math("\\R", false)).toContain("mathbb");
    custom.math("\\gdef\\mine{x}\\mine", false);
    expect(custom.math("\\mine", false)).toBeNull();
    expect(macros).toEqual({ "\\R": "\\mathbb{R}" });
  });
});

describe("blocks", () => {
  const block = (blocks: Block[]) => render(Blocks, { blocks, level: 2 });

  it("keeps the structure of lists, tables and headings", async () => {
    const html = await block([
      { type: "heading", level: 1, children: text("Title") },
      { type: "heading", level: 6, children: text("Deep") },
      note("note", { type: "heading", level: 6, children: text("Also deep") }),
      { type: "heading", level: 2, children: text("Up again") },
      { type: "list", ordered: true, start: 3, items: [[p("three")], [p("four")]] },
      { type: "table", align: ["right"], header: [text("H")], rows: [[text("1")], [text("2")]] },
    ]);
    expect(html).toMatch(/<h3[^>]*>Title<\/h3>/);
    // No level is left out, whatever the author wrote.
    expect(html).toMatch(/<h4[^>]*>Deep<\/h4>[^]*<h4[^>]*>Also deep<\/h4>[^]*<h4[^>]*>Up again<\/h4>/);
    expect(html).toMatch(/<ol start="3">\s*<li>\s*<p>three<\/p>/);
    expect(count(html, /<tr/g)).toBe(3);
    expect(html).toMatch(/<td data-align="right">1<\/td>/);
  });

  it("shows tables with a caption and wide cells, and without a header", async () => {
    const html = await block([{
      type: "table", align: [null, null], header: [], rows: [[text("1")], [text("2"), text("3")]], caption: text("About `x`"), spans: [{ row: 1, cell: 0, columns: 2, rows: 1 }, { row: 2, cell: 1, columns: 1, rows: 3 }],
    }]);
    expect(html).not.toContain("<thead");
    expect(html).toMatch(/<caption>\s*About <code>x<\/code>\s*<\/caption>/);
    expect(html).toMatch(/<td colspan="2">1<\/td>[^]*<td>2<\/td>[^]*<td rowspan="3">3<\/td>/);
  });

  it("aligns cells after wide ones by their column, and keeps a header that goes on in the next row together with it", async () => {
    const html = await block([{
      type: "table", align: [null, "left", "right"], header: [text("A"), text("B")], rows: [[text("a"), text("b"), text("c")]],
      spans: [{ row: 0, cell: 0, columns: 2, rows: 1 }, { row: 0, cell: 1, columns: 1, rows: 2 }],
    }]);
    expect(html).not.toContain("<thead");
    expect(html).toMatch(/<tbody>\s*<tr><th scope="col" colspan="2">A<\/th> *<th scope="col" rowspan="2" data-align="right">B<\/th>/);
  });

  it("describes pictures by their caption, or else by the name of the file", async () => {
    const figure = (caption: string | null, alt = ""): Block => ({ type: "figure", caption, children: [{ type: "image", url: "https://x.org/fine-mesh_2.png", alt, title: null }] });
    expect(await block([figure("The mesh")])).toMatch(/<figure>\s*<img src="https:\/\/x.org\/fine-mesh_2.png" alt="The mesh" loading="lazy">\s*<figcaption>The mesh<\/figcaption>\s*<\/figure>/);
    expect(await block([figure(null)])).toContain('alt="fine mesh 2"');
    expect(await block([figure("The mesh", "A grid")])).toContain('alt="A grid"');
  });

  it("colours code only with variables, and shows an unknown language as text", async () => {
    const html = await block([
      { type: "code", lang: "cpp", text: "\n\n  int a = 1; // <one>\n\n" },
      { type: "code", lang: "klingon", text: "a < b" },
      { type: "code", lang: "constructor", text: "c" },
    ]);
    // The box around it gets a tab stop in the browser, if it needs one.
    expect(html).not.toContain("tabindex");
    expect(html).toMatch(/color:var\(--varde-shiki-token-/);
    expect(html).not.toMatch(/#[\da-f]{3,6}\b/i);
    expect([...html.matchAll(/<pre[^]*?<\/pre>/g)].map(([pre]) => visible(pre))).toEqual(["  int a = 1; // <one>", "a < b", "c"]);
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

describe("what each symbol says", () => {
  // Written out, because a test that takes the text from the model would not notice when it is beside another name.
  const at: [string, number] = ["a.hpp", 1];
  const Kind = symbol({ id: "lib::Kind", kind: "enum", name: "Kind", parent: "lib", signature: "enum {Kind|lib::Kind}", at, docs: { brief: "What there is." } });
  const [apple, pear] = [["apple", "Red and round."], ["pear", "Green and long."]].map(([name = "", brief = ""]) =>
    symbol({ id: `lib::Kind::${name}`, kind: "enumerator", name, parent: "lib::Kind", signature: `{${name}|lib::Kind::${name}}`, at, docs: { brief }, ...(name === "pear" ? { value: "4" } : {}) })) as [Symbol, Symbol];
  const pick = symbol({
    id: "lib::pick", kind: "function", name: "pick", parent: "lib", signature: "{Kind|lib::Kind} {pick|lib::pick}({Kind|lib::Kind} <<k>> = {pear|lib::Kind::pear})", at,
    docs: { brief: "Picks one.", body: [note("pre", "it is ripe"), note("post", "the tree is lighter"), note("invariant", "the tree stands")] },
  });
  const page = makePage({ kind: "namespace", path: "lib", title: "lib", sections: [{ anchor: "Kind", title: "Kind", symbols: [Kind.id, apple.id, pear.id] }, { anchor: "pick", title: "pick", symbols: [pick.id] }] });
  const made = makeModel({ symbols: [Kind, apple, pear, pick], pages: [page] }, Object.fromEntries([apple, pear].map(({ id, name }) => [id, { page: "lib", anchor: `Kind-${name}`, section: "Kind" }])));
  const show = () => render(ApiPage, { site: siteWith({ model: made }), page });
  const rowsOf = (html: string) => [...html.matchAll(/<tr[^]*?<\/tr>/g)].map(([row]) => visible(row.replace(/<\/(?:t[hd]|p)>/g, "$& ")).replace(/\s+/g, " ").trim());

  it("is beside its own name", async () => {
    const rows = rowsOf(await show());
    expect(rows).toContain("apple Red and round. apple");
    expect(rows).toContain("pear Green and long. pear = 4");
  });

  it("has the right word for each kind of condition", async () => {
    const rows = rowsOf(await show());
    expect(rows).toEqual(expect.arrayContaining(["Requires it is ripe", "Ensures the tree is lighter", "Invariant the tree stands"]));
  });

  it("links from a declaration to the place of a name, not only to its page", async () => {
    const signature = /<pre class="varde-signature">(?:(?!<\/pre>)[^])*pick[^]*?<\/pre>/.exec((await show()).split('id="pick"')[1] ?? "")?.[0] ?? "";
    expect([...signature.matchAll(/<a href="([^"]*)">([^<]*)</g)].map(([, url, name]) => `${name ?? ""} ${url ?? ""}`)).toEqual(["Kind /api/lib/#Kind", "Kind /api/lib/#Kind", "pear /api/lib/#Kind-pear"]);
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

describe("what is where on a class page", () => {
  const FILE = "a.hpp";
  const box = symbol({ id: "Box", kind: "class", name: "Box", signature: "class {Box|Box}", at: [FILE, 1], docs: { brief: "A box." } });
  const part = (name: string, extra: Partial<Symbol> & { signature?: never; docs?: never } = {}, comment?: Parameters<typeof symbol>[0]["docs"]) =>
    symbol({ kind: "method", name, parent: "Box", at: [FILE, 2], ...extra, id: extra.id ?? `Box::${name}`, signature: `void {${name}|${extra.id ?? `Box::${name}`}}()`, ...(comment ? { docs: comment } : {}) });
  const show = async (symbols: Symbol[], extra: { pages?: Page[]; blocks?: ReturnType<typeof namedBlock>[]; anchors?: Parameters<typeof makeModel>[1]; sections?: Page["sections"] } = {}) => {
    const onPages = (extra.pages ?? []).map((one) => one.symbol);
    const sections = extra.sections ?? symbols.filter(({ id }) => !onPages.includes(id)).map(({ id, name }) => ({ anchor: name, title: name, symbols: [id] }));
    const home = makePage({ kind: "class", path: "Box", title: "Box", symbol: "Box", sections });
    const made = makeModel({ symbols: [box, ...symbols], pages: [home, ...(extra.pages ?? [])], namedSections: extra.blocks ?? [] }, extra.anchors);
    const html = await render(ApiPage, { site: siteWith({ model: made }), page: home });
    const ids = [...html.matchAll(/\sid="([^"]*)"/g)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(ids.length);
    const groups = outline(made, home).map((group) => [group.title, group.access]);
    return { html, text: visible(html), ids, groups, model: made };
  };
  const CLOSED = /<details class="[^"]*varde-collapsed[^]*?<\/details>/g;
  const split = (html: string) => ({ open: html.replace(CLOSED, ""), closed: (html.match(CLOSED) ?? []).join() });

  it("gives its own headings ids that no member can have", () => {
    const child = symbol({ id: "Child", kind: "class", name: "Child", signature: "class {Child|Child}", at: [FILE, 9], bases: [{ access: "public", isVirtual: false, type: [], target: "Box" }] });
    const members = ["derived", "related"].map((name) => part(name));
    const home = makePage({ kind: "class", path: "Box", title: "Box", symbol: "Box", sections: members.map(({ id, name }) => ({ anchor: name, title: name, symbols: [id] })) });
    const made = makeModel({ symbols: [box, child, ...members], pages: [home, makePage({ kind: "class", path: "Child", title: "Child", symbol: "Child" })] });
    const slugs = headings(made, home).map(({ slug }) => slug);
    expect(slugs).toEqual(["part--member-functions", "derived", "related", "part--derived"]);
  });

  it("tells blocks with the same title, or with none in letters, apart", async () => {
    const blocks = [namedBlock("a", "Operators"), namedBlock("b", "Operators"), namedBlock("c", "+"), namedBlock("d", "-")];
    const { ids } = await show(blocks.map(({ id }) => part(`f_${id}`, { section: id })), { blocks });
    expect(ids).toEqual(expect.arrayContaining(["part--named-operators", "part--named-operators--2", "part--named-", "part--named---2"]));
  });

  it("keeps the description of a block with only protected members, and shows it once", async () => {
    const blocks = [namedBlock("a", "Hooks", "Change these."), namedBlock("b", "Mixed", "Both kinds.")];
    const { html, groups, text: shown } = await show([
      part("on_step", { section: "a", access: "protected" }), part("open", { section: "b" }), part("inner", { section: "b", access: "private" }),
    ], { blocks });
    expect(split(html).closed).toContain("Change these.");
    expect(groups).toEqual([["Mixed", "public"], ["Protected members: Hooks", "protected"], ["Private members: Mixed", "private"]]);
    expect(shown.split("Both kinds.")).toHaveLength(2);
  });

  it("keeps the description of a block whose overloads are shown with those of another", async () => {
    const blocks = [namedBlock("a", "First", "One."), namedBlock("b", "Second", "Two.")];
    const { text: shown } = await show([part("f", { id: "f1", section: "a" }), part("f", { id: "f2", section: "b" })], {
      blocks, sections: [{ anchor: "f", title: "f", symbols: ["f1", "f2"] }], anchors: { f2: { page: "Box", anchor: "f-2", section: "f" } },
    });
    expect(shown).toMatch(/First[^]*One\.[^]*Second[^]*Two\./);
  });

  it("lists nested classes by their access, and their pages say whose they are", async () => {
    const nested = [part("Open", { kind: "class" }, { brief: "Everyone's." }), part("Closed", { kind: "class", access: "private" }, { brief: "Ours." })];
    const pages = nested.map(({ id, name }) => makePage({ kind: "class", path: `Box/${name}`, title: id, symbol: id }));
    const { html, model: made } = await show(nested, { pages });
    expect(split(html).open).toMatch(/<a href="\/api\/Box\/Open\/"><code>Open<\/code>/);
    expect(split(html).open).not.toContain("Closed");
    expect(split(html).closed).toContain('href="/api/Box/Closed/"');
    const own = await render(ApiPage, { site: siteWith({ model: made }), page: pages[1] });
    expect(visible(own)).toContain("Private class in Box");
    expect(own).toMatch(/<a href="\/api\/Box\/"[^>]*>.*Box/s);
  });

  it("has a box for an enum, with its values in one table, however the model lists them", async () => {
    const symbols = [part("Color", { kind: "enum" }, { brief: "A colour." }), part("red", { kind: "enumerator", parent: "Box::Color" }, { brief: "Like blood." }), part("blue", { kind: "enumerator", parent: "Box::Color" })];
    const anchors = Object.fromEntries(["red", "blue"].map((name) => [`Box::${name}`, { page: "Box", anchor: `Color-${name}`, section: "Color" }]));
    for (const sections of [
      [{ anchor: "Color", title: "Color", symbols: symbols.map(({ id }) => id) }],
      symbols.map(({ id, name }) => ({ anchor: name, title: name, symbols: [id] })),
    ]) {
      const { html, text: shown } = await show(symbols, { sections, anchors });
      expect(count(html, /<section/g)).toBe(1);
      expect(count(html, /<tr role="row" id="Color-(red|blue)"/g)).toBe(2);
      expect(shown).not.toMatch(/overload/);
      expect(shown.split("Like blood.")).toHaveLength(2);
    }
  });

  it("loses nothing that is inside something without a name", async () => {
    const symbols = [
      part("", { id: "u", kind: "union", isAnonymous: true }), part("number", { kind: "field", parent: "u" }, { brief: "A number." }),
      part("", { id: "s", kind: "struct", isAnonymous: true, parent: "u" }), part("low", { kind: "field", parent: "s" }, { brief: "The low half." }),
      part("Kind", { kind: "enum", parent: "s" }), part("small", { kind: "enumerator", parent: "Box::Kind" }, { brief: "Under ten." }),
    ];
    const { text: shown } = await show(symbols, { sections: symbols.map(({ id, name }) => ({ anchor: name || `${id}-anonymous`, title: name || "(union)", symbols: [id] })) });
    for (const part of ["A number.", "The low half.", "Under ten."]) expect(shown.split(part)).toHaveLength(2);
  });

  it("has the anchor of a name that several variables share, and of each of them", async () => {
    const anchors = { v1: { page: "Box", anchor: "size-1", section: "size" }, v2: { page: "Box", anchor: "size-2", section: "size" } };
    const { ids, text: shown } = await show([part("size", { id: "v1", kind: "variable" }), part("size", { id: "v2", kind: "variable", specializationArgs: "<int>" })], {
      sections: [{ anchor: "size", title: "size", symbols: ["v1", "v2"] }], anchors,
    });
    expect(ids).toEqual(expect.arrayContaining(["size", "size-1", "size-2"]));
    expect(shown).toContain("size<int>");
  });

  it("doesn't skip a level for a heading in the comment of a member", async () => {
    const { html } = await show([part("size", { kind: "field" }, { brief: "x", body: [{ type: "heading", level: 1, children: text("Why") }] })]);
    expect(html).toMatch(/<h3[^>]*>Why<\/h3>/);
  });

  it("shows a unit that is all there is in a comment", async () => {
    const limit = docs({ brief: [], unit: "Pa" }, place(FILE, 1));
    expect(visible(await render(Documentation, { docs: limit, level: 2 })).trim()).toBe("Unit: Pa");
  });

  it("shows the blocks of a namespace that are no family", async () => {
    const limit = part("limit", { kind: "variable", parent: null, section: "a" }, { brief: "The limit." });
    const home = makePage({ kind: "namespace", path: "n", title: "n", sections: [{ anchor: "limit", title: "limit", symbols: [limit.id] }] });
    const made = makeModel({ symbols: [limit], pages: [home], namedSections: [namedBlock("a", "Limits", "All in SI units.")] });
    expect(visible(await render(ApiPage, { site: siteWith({ model: made }), page: home }))).toMatch(/Limits[^]*All in SI units\.[^]*The limit\./);
  });

  it("shows the blocks inside an enum, but not again the one around it", async () => {
    const block = namedBlock("b", "Warm ones", "Seen from afar.");
    const around = namedBlock("o", "Paint", "All of it.");
    const list = [
      symbol({ id: "E", kind: "enum", name: "E", section: "o", signature: "enum {E|E}", at: [FILE, 1] }),
      ...[["blue", "o"], ["red", "b"], ["pink", "b"]].map(([name = "", section = ""]) => symbol({ id: name, kind: "enumerator", name, parent: "E", section, signature: `{${name}|${name}}`, at: [FILE, 2] })),
    ];
    const home = makePage({ kind: "namespace", path: "n", title: "n", sections: [{ anchor: "E", title: "E", symbols: list.map(({ id }) => id) }] });
    const made = makeModel({ symbols: list, pages: [home], namedSections: [around, block] });
    const shown = visible(await render(ApiPage, { site: siteWith({ model: made }), page: home }));
    expect(shown).toMatch(/Paint[^]*All of it\.[^]*blue[^]*Warm ones[^]*Seen from afar\.[^]*red[^]*pink/);
    expect(shown.split("All of it.")).toHaveLength(2);
  });

  it("finds every way to use a concept, and leaves out what has no page", () => {
    const uses = (id: string, signature: string) => symbol({ id, kind: "function", name: id, signature, at: [FILE, 1], bases: [{ access: "public", isVirtual: false, type: [], target: "C" }] });
    const list = [uses("a", "void a(const {C|C} auto& x)"), uses("b", "template<{C|C} T> void b()"), uses("c", "void c()"), uses("hidden", "template<{C|C} T> void hidden()")];
    const made = makeModel({ symbols: list, pages: [makePage({ kind: "namespace", path: "n", title: "n", sections: ["a", "b", "c"].map((id) => ({ anchor: id, title: id, symbols: [id] })) })] });
    expect(constrainedBy(made, "C").map(({ id }) => id)).toEqual(["a", "b"]);
    expect(derivedFrom(made, "C").map(({ id }) => id)).not.toContain("hidden");
  });
});

describe("operators and friends", () => {
  const wall = symbol({ id: "lib::Wall", kind: "class", name: "Wall", parent: "lib", signature: "class {Wall|lib::Wall}", at: ["a.hpp", 1] });
  const layer = symbol({ id: "lib::Layer", kind: "class", name: "Layer", parent: "lib", signature: "class {Layer|lib::Layer}", at: ["a.hpp", 1] });
  const lib = symbol({ id: "lib", kind: "namespace", name: "lib", signature: "namespace {lib|lib}", at: ["a.hpp", 1] });
  const fn = (id: string, types: string[], extra: Partial<Symbol> = {}, brief?: string): Symbol => ({
    ...symbol({ id, kind: "function", name: id.replace(/^lib::|~.*$/g, ""), parent: "lib", signature: `void {x|${id}}()`, at: ["a.hpp", 9], ...(brief === undefined ? {} : { docs: { brief } }) }),
    params: types.map((type) => ({ name: null, type: cpp(type), default: null, isPack: false }) as unknown as Symbol["params"][number]), ...extra,
  });
  const W = "const {Wall|lib::Wall}<T>&";
  const L = "{Layer|lib::Layer}";
  const listed = async (functions: Symbol[], of = "lib/Wall") => {
    const names = [...new Set(functions.map(({ name }) => name))];
    const pages = [
      makePage({ kind: "namespace", path: "lib", title: "lib", symbol: "lib", children: names.map((name) => `lib/${name}`) }),
      ...[wall, layer].map(({ id, name }) => makePage({ kind: "class", path: `lib/${name}`, title: id, symbol: id })),
      ...names.map((name) => makePage({ kind: "function", path: `lib/${name}`, title: name, sections: [{ anchor: "x", title: name, symbols: functions.filter((one) => one.name === name).map(({ id }) => id) }] })),
    ];
    const made = makeModel({ symbols: [lib, wall, layer, ...functions], pages });
    const page = made.pages[of] as Page;
    const html = await render(ApiPage, { site: siteWith({ model: made }), page });
    const [, list = ""] = /Operators and friends<\/h2>([^]*?<\/table>)/.exec(html) ?? [];
    expect(headings(made, page).some(({ text: title }) => title === "Operators and friends")).toBe(list !== "");
    return [...list.matchAll(/<tr[^]*?href="([^"]*)"[^]*?<\/tr>/g)].map((row) => `${visible(row[0]).trim().replace(/\s+/g, " ")} > ${row[1] ?? ""}`);
  };

  it("are listed on the page of the class", async () => {
    expect(await listed([fn("lib::operator+", [W, W], {}, "Joins two walls."), fn("lib::swap", [W, W], { friendOf: ["lib::Wall"] }), fn("lib::area", [W])]))
      .toEqual(["operator+ Joins two walls. > /api/lib/operator%2B/#x", "swap > /api/lib/swap/#x"]);
  });

  it("have one row for all overloads, with a summary if there is one", async () => {
    expect(await listed([fn("lib::operator+~1", [W, W]), fn("lib::operator+~2", [W, L], {}, "Adds a layer.")])).toEqual(["operator+ Adds a layer. > /api/lib/operator%2B/#x"]);
  });

  it("are not those of other classes", async () => {
    // A friend of Wall that takes a layer is none of Layer.
    expect(await listed([fn("lib::cut", [L, "int"], { friendOf: ["lib::Wall"] })])).toEqual(["cut > /api/lib/cut/#x"]);
    expect(await listed([fn("lib::cut", [L, "int"], { friendOf: ["lib::Wall"] })], "lib/Layer")).toEqual([]);
    expect(await listed([fn("lib::operator<<", ["std::vector<{Wall|lib::Wall}>&"]), fn("lib::operators", [W])])).toEqual([]);
    expect(await listed([fn("lib::operator<<", ["std::ostream&", L])], "lib/Layer")).toEqual(["operator<< > /api/lib/operator%3C%3C/#x"]);
  });
});

describe("the #include line", () => {
  const fn = (id: string, include: string | null) => ({ ...symbol({ id, kind: "function", name: id.replace(/~.*/, ""), signature: `void {x|${id}}()`, at: ["a.hpp", 1] }), include });
  const lines = async (kind: Page["kind"], sections: [string, Symbol[]][]) => {
    const page = makePage({ kind, path: "p", title: "p", sections: sections.map(([anchor, list]) => ({ anchor, title: anchor, symbols: list.map(({ id }) => id) })) });
    const html = await render(ApiPage, { site: siteWith({ model: makeModel({ symbols: sections.flatMap(([, list]) => list), pages: [page] }) }), page });
    // Each with the box that it is in, if any.
    return [...html.matchAll(/<section[^>]*aria-labelledby="([^"]*)"|<\/section>|class="varde-include"><code>([^]*?)<\/code>/g)]
      .reduce<{ list: string[]; box: string }>(({ list, box }, [all, id, line]) => (line === undefined ? { list, box: all.startsWith("</") ? "" : (id ?? "") } : { box, list: [...list, `${box}: ${visible(line)}`] }), { list: [], box: "" }).list;
  };

  it("is once on the page of a function or family, if all come from one header", async () => {
    expect(await lines("function", [["f", [fn("f~1", "a.hpp"), fn("f~2", "a.hpp")]]])).toEqual([": #include <a.hpp>"]);
    expect(await lines("family", [["f", [fn("f", "a.hpp")]], ["g", [fn("g", "a.hpp")]]])).toEqual([": #include <a.hpp>"]);
  });

  it("is in each box, or at each overload, if they come from several", async () => {
    expect(await lines("family", [["f", [fn("f", "a.hpp")]], ["g", [fn("g", "b.hpp")]]])).toEqual(["f: #include <a.hpp>", "g: #include <b.hpp>"]);
    expect(await lines("function", [["f", [fn("f~1", "a.hpp"), fn("f~2", "b.hpp"), fn("f~3", null)]]])).toEqual(["f: #include <a.hpp>", "f: #include <b.hpp>"]);
    expect(await lines("function", [["f", [fn("f", null)]]])).toEqual([]);
  });

  it("is in each box of a namespace, which has things from many headers, and not in those of a class", async () => {
    expect(await lines("namespace", [["f", [fn("f", "a.hpp")]]])).toEqual(["f: #include <a.hpp>"]);
    expect(await lines("class", [["f", [fn("f", "a.hpp")]]])).toEqual([]);
  });
});

describe("the page of a family", () => {
  it("names the namespace that all of it is in", async () => {
    const [lib, inner] = ["lib", "lib::io"].map((id, i) => symbol({ id, kind: "namespace", name: id, parent: i === 0 ? null : "lib", signature: `namespace {x|${id}}`, at: ["a.hpp", 1] })) as [Symbol, Symbol];
    const fn = (id: string, parent: string | null) => symbol({ id, kind: "function", name: id, parent, signature: `void {x|${id}}()`, at: ["a.hpp", 1] });
    const context = async (functions: Symbol[]) => {
      const page = makePage({ kind: "family", path: "p", title: "p", sections: functions.map(({ id }) => ({ anchor: id, title: id, symbols: [id] })) });
      const spaces = [lib, inner].map(({ id }) => makePage({ kind: "namespace", path: id.replace("::", "/"), title: id, symbol: id }));
      const html = await render(ApiPage, { site: siteWith({ model: makeModel({ symbols: [lib, inner, ...functions], pages: [page, ...spaces] }) }), page });
      return visible(/<p class="varde-context"[^]*?<\/p>/.exec(html)?.[0] ?? "").trim();
    };
    expect(await context([fn("a", "lib::io"), fn("b", "lib::io")])).toBe("Function family in lib::io");
    expect(await context([fn("a", "lib::io"), fn("b", "lib")])).toBe("Function family in lib");
    expect(await context([fn("a", "lib::io"), fn("b", null)])).toBe("Function family");
  });
});

describe("the first page", () => {
  const one = (id: string, kind: Symbol["kind"], signature = `${kind} {x|${id}}`, brief = `About ${id}.`) => symbol({ id, kind, name: id.split("::").at(-1) ?? "", parent: id.includes("::") ? "lib" : null, signature, at: ["a.hpp", 1], docs: { brief } });
  const listed = async (symbols: Symbol[]) => {
    const inLib = symbols.filter(({ parent }) => parent === "lib");
    const others = symbols.filter(({ parent }) => parent === null);
    const sections = (list: Symbol[]) => list.map(({ id, name }) => ({ anchor: name, title: name, symbols: [id] }));
    const pages = [
      makePage({ kind: "namespace", path: "lib", title: "lib", symbol: "lib", children: ["lib/Tree"], sections: sections(inLib) }),
      makePage({ kind: "namespace", path: "global", title: "Global scope", sections: sections(others) }),
      makePage({ kind: "class", path: "lib/Tree", title: "lib::Tree", symbol: "lib::Tree" }),
    ];
    const made = makeModel({ symbols: [one("lib", "namespace"), one("lib::Tree", "class"), ...symbols], pages });
    const html = await render(ApiIndex, { site: siteWith({ model: made }) });
    return html.split("<h2").slice(1).map((part) => [...part.matchAll(/>([^<>]*)<\/h2>|<tr[^]*?href="([^"]*)"[^]*?<\/tr>/g)].map(([row, title, url]) => title ?? `${visible(row).trim().replace(/\s+/g, " ")} > ${url ?? ""}`));
  };

  it("also lists what has no page of its own", async () => {
    expect(await listed([one("lib::Kind", "enum"), one("lib::pi", "variable", "inline constexpr double {pi|lib::pi}"), one("lib::Row", "type-alias"), one("LIMIT", "macro")])).toEqual([
      ["Namespaces", "lib About lib. > /api/lib/", "Global scope > /api/global/"],
      ["Classes", "Tree About lib::Tree. > /api/lib/Tree/"],
      ["Enums", "Kind About lib::Kind. > /api/lib/#Kind"],
      ["Type aliases", "Row About lib::Row. > /api/lib/#Row"],
      ["Constants", "pi About lib::pi. > /api/lib/#pi"],
      ["Macros", "LIMIT About LIMIT. > /api/global/#LIMIT"],
    ]);
    // Only when all of them are.
    expect((await listed([one("lib::pi", "variable", "const double {pi|lib::pi}"), one("lib::count", "variable", "int {count|lib::count}")])).map(([title]) => title)).toContain("Variables");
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

  it("closes protected and private members at first, and only those", async () => {
    const html = await render(ApiPage, { page: pageAt("fugacity/PengRobinson") });
    const closed = html.match(/<details(?![^>]* open)[^]*?<\/details>/g) ?? [];
    expect(closed).toHaveLength(1);
    expect(closed[0]).toContain("Private members");
    expect(closed[0]).toContain('id="to_pure"');
    expect(closed[0]).not.toContain('id="PengRobinson"');
  });

  /** The titles of what can be closed, and of the parts that can't. */
  const parts = (html: string) => {
    const titles = (pattern: RegExp) => [...html.matchAll(pattern)].map((match) => visible(match[1] ?? ""));
    const closable = titles(/<details[^>]*><summary[^>]*>\s*<h2 [^>]*>([^]*?)<\/h2>\s*<\/summary>/g);
    const all = titles(/<h2 [^>]*class="varde-group-heading"[^>]*>([^]*?)<\/h2>/g);
    return { closable, fixed: all.filter((title) => !closable.includes(title)), hasButton: html.includes("varde-collapse-all") };
  };

  it.each(pages.map((page) => [page.path, page] as const))("%s: each part can be closed, if there are several", async (_, page) => {
    const { closable, fixed, hasButton } = parts(await render(ApiPage, { page }));
    const isClosed = outline(demoModel, page).some(({ access }) => access !== "public");
    if (closable.length + fixed.length > 1) expect(fixed).toEqual([]);
    else if (!isClosed) expect(closable).toEqual([]);
    expect(hasButton).toBe(closable.length > 1);
  });

  it("has parts to close on topics, classes and concepts, but not for the boxes of functions", async () => {
    const titles = async (path: string) => parts(await render(ApiPage, { page: pageAt(path) })).closable;
    expect(await titles("core")).toEqual(expect.arrayContaining(["Concepts", "Classes", "Function families"]));
    expect(await titles("fugacity/PengRobinson")).toEqual(expect.arrayContaining(["Constructors", "Private members"]));
    const functions = await render(ApiPage, { page: pageAt("fugacity/pressure") });
    expect(functions).not.toMatch(/<details|varde-collapse-all/);
  });

  it("counts the guides that mention a page as a part, and keeps them out of the search", async () => {
    const page = pageAt("fugacity/pressure");
    const one = await render(ApiPage, { page, backlinks: [{ title: "Start", url: "/start/" }] });
    expect(parts(one)).toEqual({ closable: [], fixed: ["Mentioned in"], hasButton: false });
    expect(one).toMatch(/<h2 id="part--backlinks"[^>]* data-pagefind-ignore/);
    const several = await render(ApiPage, { page: pageAt("core"), backlinks: [{ title: "Start", url: "/start/" }] });
    expect(parts(several).closable).toContain("Mentioned in");
    expect(several).toMatch(/<details[^>]* data-pagefind-ignore[^>]*><summary[^>]*><h2 id="part--backlinks"/);
  });

  it("hides the button until a script can make it work", async () => {
    expect(await render(ApiPage, { page: pageAt("core") })).toMatch(/<button type="button" class="varde-collapse-all"[^>]* hidden/);
  });

  it("has parts to close on the page that lists everything, if there are several", async () => {
    const { closable, fixed, hasButton } = parts(await render(ApiIndex, {}));
    expect(closable.length).toBeGreaterThan(2);
    expect({ fixed, hasButton }).toEqual({ fixed: [], hasButton: true });
    const page = makePage({ kind: "class", path: "Box", title: "Box", symbol: "Box" });
    const box = symbol({ id: "Box", kind: "class", name: "Box", signature: "class {Box|Box}", at: ["a.hpp", 1] });
    const small = makeModel({ symbols: [box], pages: [page] });
    expect(parts(await render(ApiIndex, { site: siteWith({ model: small }) }))).toEqual({ closable: [], fixed: ["Classes"], hasButton: false });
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
    const html = await render(ApiPage, { page: pageAt("core"), site: siteWith({ base: "/lib" }), backlinks: [{ title: "Start", url: "/start/" }, { title: "Bad", url: "javascript:x" }] });
    expect(html).toMatch(/Mentioned in<\/h2>\s*<\/summary>\s*<ul[^>]*><li><a href="\/lib\/start\/">Start<\/a>/);
    expect(html).not.toContain("javascript:");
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
