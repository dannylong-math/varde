// The check of finished pages, run on pages that the components really make.
import { beforeAll, describe, expect, it } from "vitest";
import { model as makeModel, namedBlock, page, symbol } from "../../../test/model/build.ts";
import { demoModel } from "../../../test/model/index.ts";
import { renderAll } from "../../../test/support/render.ts";
import type { Block, Model } from "../../core/model.ts";
import { createUrls } from "../urls.ts";
import { checkOutput } from "./check.ts";
import type { Fragment } from "./check.ts";
import type { MenuEntry } from "./menu.ts";

let pages: Map<string, string>;
const urls = createUrls("/", "/api");
/** Pages that the invented comments have links to. */
const OTHERS = ["index.html", "guide/index.html"];
const check = (html: Map<string, string>, { model = demoModel, fragments = null }: { model?: Model; fragments?: Fragment[] | null } = {}) =>
  checkOutput({ model, base: "/", urls, html, files: [...html.keys(), ...OTHERS], fragments }).map(({ rule, message, file, line }) => `${rule} ${file ?? ""}:${line} ${message}`);

beforeAll(async () => {
  pages = await renderAll(demoModel);
});

const PR = "api/fugacity/PengRobinson/index.html";
const PRESSURE = "api/fugacity/pressure/index.html";
/** The pages with a change in one of them, which must be one. */
function changed(path: string, change: (html: string) => string): Map<string, string> {
  const before = pages.get(path) ?? "";
  const after = change(before);
  expect(after).not.toBe(before);
  return new Map(pages).set(path, after);
}

describe("the rest of a long sidebar", () => {
  const SRC = "/api/_menu/1f.json";
  const run = (menus: Map<string, string>, model = demoModel) => {
    const html = new Map([...pages].map(([path, text]) => [path, text.replace("<main", `<varde-menu data-src="${SRC}"></varde-menu><main`)]));
    return checkOutput({ model, base: "/", urls, html, files: [...html.keys(), ...OTHERS, ...menus.keys()], fragments: null, menus }).map(({ rule, message }) => `${rule} ${message}`);
  };
  const file = (...entries: MenuEntry[]) => new Map([["api/_menu/1f.json", JSON.stringify([["API", entries]])]]);

  it("is there, and leads somewhere", () => {
    expect(run(file(["Pressure", "/api/fugacity/pressure/"]))).toEqual([]);
    expect(run(new Map())).toEqual(["invariant The rest of the sidebar was not built: /api/_menu/1f.json"]);
    // Once, and not for each page.
    expect(run(file(["Models", [["Cubic", "/api/fugacity/Cubic/"]]]))).toEqual(["unresolved-link The page /api/ links to /api/fugacity/Cubic/, but there is no such page"]);
  });

  it("is not missed for pages of an older build, which are only copied", () => {
    const html = new Map([...pages, ["v1/api/index.html", '<varde-menu data-src="/v1/api/_menu/0a.json"></varde-menu>']] as const);
    expect(check(html)).toEqual([]);
  });

  it("has no names that should be hidden", () => {
    const model: Model = { ...demoModel, suppressed: [...demoModel.suppressed, { id: "s", qualifiedName: "fugacity::SecretCache", kind: "class", rule: "private" }] };
    expect(run(file(["SecretCache", "/api/fugacity/pressure/"]), model)).toEqual(["invariant /api/ shows fugacity::SecretCache, which should be hidden"]);
  });
});

it("finds nothing wrong with the pages of the hand-written model", () => {
  expect(check(pages)).toEqual([]);
});

it("works below a base, and with addresses that end in .html", async () => {
  const site = await renderAll(demoModel, "/docs", ".html");
  const run = (base: string, start: string) =>
    checkOutput({ model: demoModel, base, urls: createUrls(start, "/api", ".html"), html: site, files: [...site.keys(), ...OTHERS], fragments: null });
  // The menu's link in `frame` has no base; all others do. It belongs to the site, and is reported once.
  expect(run("/docs", "/docs").map(({ rule, message }) => `${rule} ${message}`)).toEqual(["unresolved-link The page /docs/api.html links to /api/, but there is no such page"]);
  expect(run("/", "/").length).toBeGreaterThan(50);
});

it.each<[string, string, (html: string) => string, RegExp]>([
  ["a lost word", PR, (html) => html.replace("Peng-Robinson residual", "residual"), /lacks something that this comment says: Peng-Robinson/],
  ["a lost unit", PRESSURE, (html) => html.replace("mol/m³", ""), /pressure\/ lacks something .*mol\/m³/],
  ["a lost formula", PR, (html) => html.replace(/<div class="varde-equation.*?<\/div>/s, ""), /lacks something that this comment says: .*[\\^_]/s],
  ["a formula too many", PR, (html) => html.replace(/<div class="varde-equation.*?<\/div>/s, "$&$&"), /has \d+ formulas, but its comments have \d+/],
  ["a changed declaration", PR, (html) => html.replace(/(<span class="varde-token-self">)PengRobinson/, "$1PengRobinsons"), /does not show the declaration of fugacity::PengRobinson/],
  ["a lost overload", PRESSURE, (html) => html.replace(/<div class="varde-overload" id="calc_pressure-7c1f">.*?<\/pre>/s, ""), /no place #calc_pressure-7c1f for fugacity::calc_pressure/],
  ["an id that occurs twice", PRESSURE, (html) => html.replace("</main>", '<i id="calc_pressure"></i></main>'), /has 2 elements with the id calc_pressure/],
  ["a link to a missing page", PR, (html) => html.replaceAll('href="/api/fugacity/BaseCubic/"', 'href="/api/fugacity/Cubic/"'), /links to \/api\/fugacity\/Cubic\/, but there is no such page/],
  ["a link to a missing place", PR, (html) => html.replace(/href="\/api\/fugacity\/BaseCubic\/"/, 'href="/api/fugacity/BaseCubic/#nope"'), /but there is no #nope on that page/],
])("finds %s", (_, path, change, message) => {
  const found = check(changed(path, change));
  expect(found.some((line) => message.test(line))).toBe(true);
  expect(found.every((line) => line.startsWith("invariant"))).toBe(true);
});

describe("a small library", () => {
  const at: [string, number] = ["a.hpp", 1];
  const lib = symbol({ id: "lib", kind: "namespace", name: "lib", signature: "namespace {lib|lib}", at });
  const method = (id: string, name: string, signature: string) => symbol({ id, kind: "method", name, parent: "tree", signature, at });
  const tree = symbol({ id: "tree", kind: "class", name: "Tree", qualifiedName: "lib::Tree", parent: "lib", signature: "class {Tree|tree}", at });
  const members = [
    method("a", "cut", "void {cut|a}()"), method("b", "cut", "void {cut|b}() const"),
    method("c", "operator[]", "int {operator[]|c}(int <<i>>)"), method("d", "(enum)", "enum"),
  ].map((one) => ({ ...one, qualifiedName: `lib::Tree::${one.name}` }));
  const anchors: Record<string, [string, string]> = { a: ["cut-1e2", "cut"], b: ["cut-93e", "cut"], c: ["operator-index", "operator-index"], d: ["enum", "enum"] };
  const small = makeModel({
    symbols: [lib, tree, ...members],
    pages: [
      page({ kind: "namespace", path: "lib", title: "lib", symbol: "lib", children: ["lib/Tree"] }),
      page({ kind: "class", path: "lib/Tree", title: "lib::Tree", symbol: "tree", sections: [
        { anchor: "cut", title: "cut", symbols: ["a", "b"] }, { anchor: "operator-index", title: "operator[]", symbols: ["c"] }, { anchor: "enum", title: "(enum)", symbols: ["d"] },
      ] }),
    ],
  });
  for (const [id, [anchor, section]] of Object.entries(anchors)) small.placements[id] = { page: "lib/Tree", anchor, section };
  const PAGE = "api/lib/Tree/index.html";

  it("has every overload, also one whose declaration is the start of another", async () => {
    const html = await renderAll(small);
    expect(check(html, { model: small })).toEqual([]);
    const text = html.get(PAGE) ?? "";
    // The first declaration, but not the place for it.
    const without = text.replace(/(id="cut-1e2".*?<code>).*?(<\/code>)/s, "$1$2");
    expect(without).not.toBe(text);
    expect(check(new Map(html).set(PAGE, without), { model: small })).toEqual([expect.stringContaining("does not show the declaration of lib::Tree::cut")]);
  });

  it("may have places, operators and unnamed enums that look like hidden names", async () => {
    const hide = (...names: string[]) => names.map((qualifiedName, id) => ({ id: String(id), qualifiedName, kind: "method" as const, rule: "private" as const }));
    const model: Model = { ...small, suppressed: hide("lib::detail::A::e", "lib::detail::A::e2", "lib::detail::A::index", "lib::detail::A::(enum)", "lib::detail::A::operator delete") };
    const html = await renderAll(model);
    expect(check(html, { model })).toEqual([]);
    const named = new Map([...html].map(([path, one]) => [path, one.replace('<nav><a href="/api/">Overview', '<nav><a href="/api/">index')]));
    // A site can call the API as it wants.
    expect(check(named, { model })).toEqual([]);
    const label = html.get(PAGE)?.replace(/<section /, '<section title="see big_secret" ') ?? "";
    expect(check(new Map(html).set(PAGE, label), { model: { ...model, suppressed: hide("lib::detail::big_secret") } })).toEqual([expect.stringContaining("shows lib::detail::big_secret")]);
  });

  it("has its links in the one form that the server knows", async () => {
    const html = await renderAll(small);
    const short = html.get("api/index.html")?.replaceAll('href="/api/lib/Tree/"', 'href="/api/lib/Tree"') ?? "";
    expect(check(new Map(html).set("api/index.html", short), { model: small })).toEqual([expect.stringContaining("links to /api/lib/Tree, but the address of that page is /api/lib/Tree/")]);
  });
});

it("knows pictures, citations and the page with the references", async () => {
  const at: [string, number] = ["a.hpp", 1];
  const body: Block[] = [
    { type: "figure", caption: "The caption", children: [{ type: "image", url: "secret_a.png", alt: "", title: null, isFile: true, asset: "secret_a.png", size: [3, 4] }] },
    { type: "figure", caption: null, children: [{ type: "image", url: "lost.png", alt: "", title: null, isFile: true }] },
    { type: "table", align: [null], header: [], rows: [[[{ type: "subscript", children: [{ type: "text", text: "low" }] }]]], caption: [{ type: "text", text: "Above" }] },
  ];
  const area = symbol({ id: "area", kind: "variable", name: "area", signature: "int {area|area}", at, docs: { brief: [{ type: "text", text: "See " }, { type: "citation", key: "k_1", number: 1 }, { type: "citation", key: "none", number: null }], body } });
  const made: Model = {
    ...makeModel({ symbols: [area], pages: [page({ kind: "namespace", path: "global", title: "Global scope", sections: [{ anchor: "area", title: "area", symbols: ["area"] }] })] }),
    references: [{ key: "k_1", number: 1, text: [{ type: "text", text: "Somebody. " }, { type: "math", tex: "x" }] }],
    suppressed: [{ id: "s", qualifiedName: "lib::secret_a", kind: "function", rule: "private" }, { id: "t", qualifiedName: "lib::k_1", kind: "function", rule: "private" }, { id: "u", qualifiedName: "lib::references", kind: "function", rule: "private" }],
  };
  const html = await renderAll(made);
  const run = (files: Map<string, string>, others = ["api/_images/secret_a.png"]) =>
    checkOutput({ model: made, base: "/", urls, html: files, files: [...files.keys(), ...OTHERS, ...others], fragments: null }).map(({ message }) => message);
  expect(run(html)).toEqual([]);
  expect(run(html, [])).toEqual([expect.stringContaining("links to /api/_images/secret_a.png, but there is no such page")]);
  const REFERENCES = "api/references/index.html";
  expect(run(new Map(html).set(REFERENCES, html.get(REFERENCES)?.replace("Somebody", "") ?? ""))).toEqual([expect.stringContaining("/api/references/ lacks something that this comment says: Somebody.")]);
  expect(run(new Map(html).set("api/global/index.html", html.get("api/global/index.html")?.replace("The caption<", "<").replace("Above", "") ?? ""))).toEqual([expect.stringContaining("lacks something that this comment says: Above")]);
  const without = new Map(html);
  without.delete(REFERENCES);
  expect(run(without)).toContain("The page /api/references/ was not built");
});

it("misses the index of the search when the site has one", () => {
  const found = checkOutput({ model: demoModel, base: "/", urls, html: pages, files: [...pages.keys(), ...OTHERS], fragments: null, hasSearch: true });
  expect(found.map(({ message }) => message)).toEqual(["The site has no search index, but it should have one: there are no .pf_fragment files"]);
});

it("finds a block of members that no page describes", async () => {
  const at: [string, number] = ["a.hpp", 1];
  const area = symbol({ id: "area", kind: "variable", name: "area", section: "s", signature: "int {area|area}", at });
  const block = namedBlock("s", "Sizes", "All in metres.");
  const made = makeModel({ symbols: [area], namedSections: [block], pages: [page({ kind: "namespace", path: "global", title: "Global scope", sections: [{ anchor: "area", title: "area", symbols: ["area"] }] })] });
  const html = await renderAll(made);
  expect(check(html, { model: made })).toEqual([]);
  const path = "api/global/index.html";
  expect(check(new Map(html).set(path, (html.get(path) as string).replace("Sizes</h2>", "</h2>")), { model: made })).toEqual([expect.stringContaining("/api/global/ does not show the title of the block Sizes")]);
  // The page is taken from the model, but the block is found without what the page says.
  const lost: Model = { ...made, placements: {}, pages: { global: { ...(made.pages["global"] as Model["pages"][string]), sections: [] } } };
  expect(check(html, { model: lost })).toContainEqual(expect.stringContaining("No page describes the block Sizes"));
});

it("warns once about formulas without styles", () => {
  const formula = '<span class="katex"><span class="katex-html">x</span></span>';
  const run = (head: string, more: object = {}) => checkOutput({
    model: demoModel, base: "/docs", urls: createUrls("/docs", "/api"), html: [["a/index.html", head + formula], ["b/index.html", head + formula], ["c/index.html", "<p>x"]], files: [], fragments: null,
    styles: new Map([["_astro/a b.css", "p{} .katex .katex-mathml{clip:x}"], ["_astro/other.css", ".katex{color:red}"]]), ...more,
  }).filter(({ rule }) => rule === "math-invalid").map(({ message, severity }) => `${severity} ${message}`);
  const link = (url: string) => `<link rel="stylesheet" href="${url}">`;
  expect(run(link("/docs/_astro/other.css"))).toEqual(["warning The formulas on the page /docs/a/ and 1 other have no styles"]);
  expect(run(link("/docs/_astro/a%20b.css"))).toEqual([]);
  expect(run(link("../_astro/a%20b.css"))).toEqual([]);
  expect(run("<style>.katex .katex-mathml{}</style>")).toEqual([]);
  // Nobody knows what is in there.
  expect(run(link("https://cdn.example/katex.css"))).toEqual([]);
  expect(run(link("https://"))).toEqual([]);
  expect(run('<link rel="preload" as="style" href="https://cdn.example/katex.css">')).toEqual([]);
  expect(run('<link rel="preload" as="font" href="https://cdn.example/katex.woff2">')).toHaveLength(1);
  // Browsers show MathML without any styles.
  expect(run("", { html: [["a/index.html", '<span class="katex"><math><mi>x</mi></math></span>']] })).toEqual([]);
});

it("finds a page that is missing, and one that nothing links to", () => {
  const less = new Map(pages);
  less.delete(PR);
  expect(check(less)).toContain("invariant :0 The page /api/fugacity/PengRobinson/ was not built");
  const alone = new Map([...pages].map(([path, html]) => [path, html.replaceAll('href="/api/fugacity/PengRobinson/', 'href="/api/fugacity/BaseCubic/')]));
  expect(check(alone)).toContain("invariant :0 No other API page has a link to /api/fugacity/PengRobinson/");
});

it("says where the author of a comment wrote a link that leads nowhere", () => {
  const html = new Map(pages);
  const found = checkOutput({ model: demoModel, base: "/", urls, html, files: html.keys(), fragments: null });
  expect(found).toContainEqual(expect.objectContaining({ rule: "unresolved-link", severity: "warning", file: expect.stringMatching(/\.hpp$/), message: expect.stringContaining("leads nowhere: there is no such page") }));
  expect(found.every(({ rule }) => rule === "unresolved-link")).toBe(true);
});

it("looks at links from other pages only when they lead to the API", () => {
  const html = new Map(pages).set("guide/index.html", '<a href="/elsewhere/">a</a><a href="/api/fugacity/Gone/">b</a><a href="/api/fugacity/PengRobinson/#Gone">c</a>');
  expect(check(html)).toEqual([
    "unresolved-link :0 The page /guide/ links to /api/fugacity/Gone/, but there is no such page",
    "unresolved-link :0 The page /guide/ links to /api/fugacity/PengRobinson/#Gone, but there is no #Gone on that page",
  ]);
});

describe("names that are hidden", () => {
  const model: Model = { ...demoModel, suppressed: [{ id: "x", qualifiedName: "fugacity::PengRobinson::critical_", kind: "field", rule: "private" }, { id: "y", qualifiedName: "fugacity::Hidden", kind: "class", rule: "undocumented" }] };
  const fragments = Object.values(model.pages).map(({ path }) => path).concat("").map((path): Fragment => ({ url: `/api/${path}${path && "/"}`, content: "", anchors: [], meta: {} }));
  const withFirst = (change: Partial<Fragment>) => fragments.map((one, at) => (at === 0 ? { ...one, ...change } : one));

  it("are found in the text, headings, links and ids", () => {
    expect(check(pages, { model, fragments })).toEqual([]);
    const add = (text: string) => check(changed(PR, (html) => html.replace(/(<div class="varde not-content"[^>]*>)/, `$1${text}`)), { model });
    expect(add("<p>critical_</p>")).toEqual([expect.stringContaining("shows fugacity::PengRobinson::critical_, which should be hidden")]);
    expect(add('<p id="Hidden"></p>')).toEqual([expect.stringContaining("shows fugacity::Hidden")]);
    // An ordinary word, unless it is somewhere that only names are.
    expect(add("<p>Hidden</p>")).toEqual([]);
    expect(add('<h2 class="varde-symbol__heading">Hidden</h2>')).toHaveLength(1);
    const menu = (link: string) => check(changed(PR, (html) => html.replace("<nav>", `<nav>${link}`)), { model });
    expect(menu('<a href="/api/fugacity/">critical_</a>')).toEqual([expect.stringContaining("shows fugacity::PengRobinson::critical_")]);
    expect(menu('<a href="#PengRobinson">Hidden</a>')).toContainEqual(expect.stringContaining("shows fugacity::Hidden"));
    expect(menu('<a href="/api/fugacity/Hidden/">x</a>')).toContainEqual(expect.stringContaining("shows fugacity::Hidden"));
    // The site may use the word for something else.
    expect(menu('<a href="/api/fugacity/">Hidden</a>')).toEqual([]);
  });

  it("are found in the search index, which has all pages", () => {
    expect(check(pages, { model, fragments: withFirst({ content: "The critical_ value" }) })).toEqual([expect.stringMatching(/The search index of .* shows .*critical_/)]);
    expect(check(pages, { model, fragments: withFirst({ anchors: [{ id: "Hidden", text: "" }] }) })).toHaveLength(1);
    expect(check(pages, { model, fragments: withFirst({ meta: { title: "Hidden" } }) })).toHaveLength(1);
    expect(check(pages, { model, fragments: fragments.slice(1) })).toEqual([expect.stringContaining("The search index does not have")]);
  });
});

describe("hand-written pages", () => {
  const link = (url: string, line: number) => ({ kind: "url" as const, url, line, column: 2 });
  const guide = { id: "guide", title: "Guide", address: "/guide/", file: "guide.md", mentions: [link("/elsewhere/", 3), link("../other/#nope", 4), link("/other/#yes", 5), link("https://a.b/", 6), link("http://[", 7)] };
  const other = '<p id="yes">a</p>';
  const run = (html: string, more: Partial<Parameters<typeof checkOutput>[0]> = {}, extra: [string, string][] = [["other/index.html", other]]) => {
    const all = new Map([...pages, ["guide/index.html", html], ...extra]);
    return checkOutput({ model: demoModel, base: "/", urls, html: all, files: [...all.keys(), "index.html"], fragments: null, guides: [guide], ...more })
      .map(({ rule, message, file, line, suggestion }) => `${rule} ${file ?? ""}:${line} ${message}${suggestion === null ? "" : `. ${suggestion}`}`);
  };
  const HTML = guide.mentions.map(({ url }) => `<a href="${url}">a</a>`).join("");

  it("may not have links that lead nowhere", () => {
    expect(run(`${HTML}<a href="/from-the-layout/">b</a>`)).toEqual([
      "unresolved-link guide.md:3 The link to /elsewhere/ leads nowhere: there is no such page",
      "unresolved-link guide.md:4 The link to ../other/#nope leads nowhere: there is no #nope on that page",
    ]);
  });

  it("can have links that another plugin changes, that a server answers, and to words on a page", () => {
    expect(run(HTML.replace("/elsewhere/", "/other/").replace("#nope", ""))).toEqual([]);
    const flexible = { flexible: [/^\/elsewhere\/?$/] };
    expect(run(HTML.replace("#nope", ""), flexible)).toEqual([]);
    const words = { ...guide, mentions: [link("/other/#:~:text=a", 1), link("/other/#yes:~:text=a", 1)] };
    expect(run(words.mentions.map(({ url }) => `<a href="${url}">a</a>`).join(""), { guides: [words] })).toEqual([]);
  });

  it("can have links to places with only a name", () => {
    expect(run(HTML.replace("/elsewhere/", "/other/"), {}, [["other/index.html", `${other}<a name="nope"></a>`]])).toEqual([]);
  });

  it("have relative links that start where the site has the page", () => {
    const guides = [{ ...guide, address: "/guide", mentions: [link("other", 1), link("./other#yes", 2)] }];
    expect(run('<a href="other">a</a><a href="./other#yes">b</a>', { guides, urls: createUrls("/", "/api") })).toEqual([]);
  });

  it("are told when they forget the base, but not about what else is on the server", async () => {
    const html = new Map([...await renderAll(demoModel, "/docs"), ["guide/index.html", '<a href="/other/">a</a><a href="/elsewhere/">b</a><a href="/">c</a>'], ["other/index.html", other]] as const);
    const mentions = [link("/other/", 8), link("/elsewhere/", 9), link("/", 10)];
    const found = checkOutput({ model: demoModel, base: "/docs", urls: createUrls("/docs", "/api"), html, files: [...html.keys(), "index.html"], fragments: null, guides: [{ ...guide, mentions }] });
    expect(found.filter(({ file }) => file === "guide.md").map(({ line, suggestion }) => [line, suggestion])).toEqual([[8, "Write /docs/other/: the site is served from /docs"]]);
  });

  it("are listed on the API pages that they mention", () => {
    const backlinks = new Map([["fugacity/PengRobinson", [{ title: "Guide", url: "/guide/" }]]]);
    expect(run("", { backlinks })).toEqual(['invariant :0 /api/fugacity/PengRobinson/ does not say that it is mentioned in "Guide"']);
    const page = pages.get(PR)?.replace("</div>\n", "</div>") ?? "";
    const listed = page.replace(/<\/div>(?=[^]*$)(?![^]*<\/div>)/, '<ul class="varde-backlinks"><li><a href="/guide/">Guide</a></li></ul></div>');
    expect(run("", { backlinks }, [["other/index.html", other], [PR, listed]])).toEqual([]);
    // A server makes that page, or the site has decided not to show it.
    const all = new Map([...pages, [PR, listed]]);
    const without = (more: object) => checkOutput({ model: demoModel, base: "/", urls, html: all, files: [...all.keys(), "index.html"], fragments: null, guides: [guide], backlinks, ...more })
      .filter(({ message }) => message.includes("/guide/")).map(({ severity, file, message }) => `${severity} ${file ?? ""} ${message}`);
    expect(without({ flexible: [/^\/guide\/?$/] })).toEqual([]);
    expect(without({})).toEqual(["warning guide.md The site has no page /guide/ for this guide, but API pages list it"]);
  });
});
