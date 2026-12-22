// The check of finished pages, run on pages that the components really make.
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { beforeAll, describe, expect, it } from "vitest";
import { demoModel } from "../../../test/model/index.ts";
import type { Model } from "../../core/model.ts";
import ApiIndex from "../components/ApiIndex.astro";
import ApiPage from "../components/ApiPage.astro";
import { createSite } from "../site.ts";
import { createUrls } from "../urls.ts";
import type { Ending } from "../urls.ts";
import { checkOutput } from "./check.ts";
import type { Fragment } from "./check.ts";

let pages: Map<string, string>;
const urls = createUrls("/", "/api");
const frame = (title: string, content: string) =>
  `<!doctype html><html><head><title>${title}</title></head><body><nav><a href="/api/">Overview</a></nav><main><h1 id="_top">${title}</h1>${content}</main></body></html>`;

async function renderAll(model: Model, base = "/", ending: Ending = "/"): Promise<Map<string, string>> {
  const container = await AstroContainer.create();
  const site = createSite({ model, base, route: "/api", ending });
  const file = (path: string) => `api${path && `/${path}`}${ending === ".html" ? ".html" : "/index.html"}`;
  const result = new Map([[file(""), frame("API reference", await container.renderToString(ApiIndex, { props: { site } }))]]);
  for (const page of Object.values(model.pages)) {
    result.set(file(page.path), frame(page.title.replaceAll("<", "&lt;"), await container.renderToString(ApiPage, { props: { site, page } })));
  }
  return result;
}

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

it("finds nothing wrong with the pages of the hand-written model", () => {
  expect(check(pages)).toEqual([]);
});

it("works below a base, and with addresses that end in .html", async () => {
  const site = await renderAll(demoModel, "/docs", ".html");
  const run = (base: string, start: string) =>
    checkOutput({ model: demoModel, base, urls: createUrls(start, "/api", ".html"), html: site, files: [...site.keys(), ...OTHERS], fragments: null });
  // The sidebar's link in `frame` has no base; all others do.
  expect(new Set(run("/docs", "/docs").map(({ rule }) => rule))).toEqual(new Set(["invariant"]));
  expect(run("/docs", "/docs").every(({ message }) => message.includes("links to /api/"))).toBe(true);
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
    const sidebar = check(changed(PR, (html) => html.replace("<nav>", '<nav><a href="/api/fugacity/">Hidden</a>')), { model });
    expect(sidebar).toEqual([expect.stringContaining("shows fugacity::Hidden")]);
  });

  it("are found in the search index, which has all pages", () => {
    expect(check(pages, { model, fragments: withFirst({ content: "The critical_ value" }) })).toEqual([expect.stringMatching(/The search index of .* shows .*critical_/)]);
    expect(check(pages, { model, fragments: withFirst({ anchors: [{ id: "Hidden", text: "" }] }) })).toHaveLength(1);
    expect(check(pages, { model, fragments: withFirst({ meta: { title: "Hidden" } }) })).toHaveLength(1);
    expect(check(pages, { model, fragments: fragments.slice(1) })).toEqual([expect.stringContaining("The search index does not have")]);
  });
});
