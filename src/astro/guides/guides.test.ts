// The parts of the hand-written pages that need no Astro.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { markdownToHtml, mdxToJs } from "satteri";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { demoModel } from "../../../test/model/index.ts";
import { formatProblem } from "../../core/format.ts";
import type { Problem } from "../../core/model.ts";
import { parseOptions } from "../../core/options.ts";
import type { VardeOptions } from "../../core/options.ts";
import { Problems, startRun } from "../run.ts";
import type { Run } from "../run.ts";
import { createSite } from "../site.ts";
import { backlinksOf, guideAddress } from "./backlinks.ts";
import type { Guide } from "./backlinks.ts";
import { embedSnippet, embedSymbol } from "./embed.ts";
import { readExample, readGuide } from "./files.ts";
import { fillGuide, isMarked } from "./fill.ts";
import { linesBefore } from "./lines.ts";
import { readPlace, writeLink, writePlace, writeProblem } from "./marks.ts";
import { cppLinks } from "./plugin.ts";

const site = createSite({ model: demoModel, base: "/docs", route: "/api", namespaces: ["fugacity"] });
const PR = "/docs/api/fugacity/PengRobinson/";
let root = "";
const start = (changes: Partial<VardeOptions> = {}): void => {
  const run: Partial<Run> = { options: parseOptions({ headers: ["a.hpp"], namespaces: ["fugacity"], ...changes }), root, problems: new Problems() };
  startRun(run as Run);
};
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "varde-guides-"));
});
afterAll(() => rmSync(root, { recursive: true }));

/** The HTML of a guide without its front matter, and the problems in it. */
function show(body: string, { before = "", name = "a.md" } = {}): { html: string; problems: string[] } {
  const path = join(root, name);
  writeFileSync(path, before + body);
  const { html } = markdownToHtml(body, { mdastPlugins: [cppLinks()], features: { math: true }, fileURL: pathToFileURL(path) }) as { html: string };
  const problems: Problem[] = [];
  const filled = isMarked(html) ? fillGuide(html, site, "/docs/a/", (problem) => problems.push(problem)) : html;
  return { html: filled.trim(), problems: problems.map((one) => formatProblem(one).split("\n")[0] ?? "") };
}

describe("links to names", () => {
  beforeAll(() => start());

  it("are filled in, and names in backticks become links", () => {
    expect(show("[PR](cpp:fugacity::PengRobinson \"A & B\") `fugacity::PengRobinson` `PengRobinson` <cpp:PengRobinson>").html).toBe(
      `<p><a title="A &amp; B" href="${PR}">PR</a> <a href="${PR}"><code>fugacity::PengRobinson</code></a> <code>PengRobinson</code> <a href="${PR}">cpp:PengRobinson</a></p>`,
    );
  });

  it("say where a wrong one is, counting the front matter", () => {
    const { html, problems } = show("Text\n[**a**](cpp:fugacity::Pen)\n`fugacity::Pen`", { before: "---\ntitle: A\n---\n\n" });
    expect(html).toBe("<p>Text\n<strong>a</strong>\n<code>fugacity::Pen</code></p>");
    expect(problems).toEqual(["a.md:6: fugacity::Pen matches nothing (unresolved-link)", "a.md:7: fugacity::Pen matches nothing (unresolved-link)"]);
  });

  it("can be in raw HTML, whose place isn't known", () => {
    const { html, problems } = show('<a class="x" href="cpp:fugacity::PengRobinson">a</a> <a href=\'cpp:nope\'>b</a>');
    expect(html).toBe(`<p><a class="x" href="${PR}">a</a> b</p>`);
    expect(problems).toEqual(["On the page /docs/a/, nope matches nothing (unresolved-link)"]);
  });

  it("are not put inside another link, nor into scripts and comments", () => {
    const mark = writeLink({ name: "fugacity::PengRobinson", isGuess: true, file: null, line: 0, column: 0 }).replaceAll('"', "&quot;");
    const link = `<a data-varde-link="${mark}"><code>x</code></a>`;
    const fill = (html: string): string => fillGuide(html, site, "/", () => undefined);
    expect(fill(`<a href="/x/">${link}</a> ${link}`)).toBe(`<a href="/x/"><code>x</code></a> <a href="${PR}"><code>x</code></a>`);
    for (const kept of [`<script>"${link}"</script>`, `<!-- ${link} -->`, '<a title="a > b" href="/y/">y</a></a>']) expect(fill(kept)).toBe(kept);
  });

  it("have marks in MDX, also on components", () => {
    const { code: js } = mdxToJs('<CppSymbol name="a" />\n\n<a href="cpp:b">c</a> <CppSnippet file="x" /> `n::d`', { mdastPlugins: [cppLinks()], fileURL: pathToFileURL(join(root, "none.mdx")) }) as { code: string };
    expect(js).toContain('"data-varde-at": "1:1:none.mdx"');
    expect(js).toContain('"data-varde-at": "3:23:none.mdx"');
    expect(js).toMatch(/"data-varde-link": "\[\\"b\\",false,\\"none.mdx\\",3,1\]"/);
    expect(js).toMatch(/"data-varde-link": "\[\\"n::d\\",true/);
  });
});

describe("formulas", () => {
  it("are shown with the macros of the options, and money stays money", () => {
    start({ math: { macros: { "\\RR": "\\mathbb{R}" } } });
    const { html, problems } = show("$x \\in \\RR$ costs $5 or $10\n\n$$\ny\n$$\n\na $$z$$ b");
    expect(problems).toEqual([]);
    expect(html.match(/<span class="katex/g)?.length).toBeGreaterThanOrEqual(3);
    expect(html).toContain("costs $5 or $10");
    expect(html).toContain('<div class="varde-equation varde-scroll" data-label="Equation"><span class="katex-display" data-pagefind-ignore>');
    expect(html).toMatch(/<p>a <span class="varde-equation.*<\/span> b<\/p>/);
  });

  it("are reported when KaTeX can't read them", () => {
    start();
    const { html, problems } = show("\n$\\frac{a<b$");
    expect(html).toBe('<p><code class="varde-invalid" title="KaTeX can\'t read this formula">\\frac{a&lt;b</code></p>');
    expect(problems).toEqual([expect.stringMatching(/^a\.md:2: KaTeX can't read this formula: .* \(math-invalid\)$/)]);
  });

  it("are left to others when `math.guides` is off", () => {
    start({ math: { guides: false } });
    expect(show("$x$ $5 or $10").html).toBe('<p><code class="language-math math-inline">x</code> <code class="language-math math-inline">5 or </code>10</p>');
  });
});

describe("the place in a guide", () => {
  it("is found again", () => {
    const place = { file: "a:b.mdx", line: 3, column: 4 };
    expect(readPlace(writePlace(place))).toEqual(place);
    expect(readPlace(writePlace({ ...place, file: null }))).toEqual({ ...place, file: null });
    expect(readPlace(undefined)).toEqual({ file: null, line: 0, column: 0 });
    writeFileSync(join(root, "b.md"), "---\ntitle: a\n---\n\n\na\n");
    expect(linesBefore(join(root, "b.md"), "a")).toBe(5);
    expect(linesBefore(join(root, "b.md"), "other")).toBe(0);
    expect(linesBefore(join(root, "missing.md"), "a")).toBe(0);
  });

  it("goes with everything that is read from a guide", () => {
    writeFileSync(join(root, "c.mdx"), '---\nt: 1\n---\n<CppSymbol name="a" />');
    expect(readGuide('<CppSymbol name="a" />', join(root, "c.mdx"), true)).toEqual([{ kind: "symbol", name: "a", overload: null, line: 4, column: 1 }]);
    // Astro reports that.
    expect(readGuide("<a", join(root, "c.mdx"), true)).toEqual([]);
  });
});

describe("backlinks", () => {
  const settings = { collection: "docs" };
  const guide = (id: string, title: string, mentions: object[]): Guide =>
    ({ id, title, address: guideAddress(id, settings, site.urls), file: `${id}.md`, mentions: mentions.map((one) => ({ line: 1, column: 1, ...one })) as unknown as Guide["mentions"] });
  const lists = (guides: Guide[], more = {}) => Object.fromEntries(backlinksOf(guides, { ...settings, ...more }, site));

  it("come from links, names, embedded symbols and plain addresses, once for each guide", () => {
    const name = "fugacity::PengRobinson";
    expect(lists([
      guide("z", "Zebra", [{ kind: "link", name }, { kind: "code", name }, { kind: "url", url: `${PR}#x` }]),
      guide("a", "Ant", [{ kind: "symbol", name }]),
      guide("b/index", "Bee", [{ kind: "url", url: "../api/fugacity/PengRobinson/index.html" }]),
      guide("n", "Nothing", [
        { kind: "link", name: "nope" }, { kind: "code", name: "x" }, { kind: "symbol", name: null }, { kind: "symbol", name: "nope" }, { kind: "snippet" },
        { kind: "url", url: "https://example.org/docs/api/fugacity/PengRobinson/" }, { kind: "url", url: "http://[" }, { kind: "url", url: "/docs/%/" },
      ]),
    ])).toEqual({ "fugacity/PengRobinson": [{ title: "Ant", url: "/a/" }, { title: "Bee", url: "/b/" }, { title: "Zebra", url: "/z/" }] });
  });

  it("list a translated guide once, in the site's own language", () => {
    const mentions = [{ kind: "link", name: "PengRobinson" }];
    const titles = (guides: Guide[], more: object) => Object.values(lists(guides, more)).flat().map(({ title }) => title);
    const all = [guide("fr/a", "A (fr)", mentions), guide("a", "A", mentions), guide("fr/b", "B (fr)", mentions), guide("de/b", "B (de)", mentions)];
    expect(titles(all, { locales: ["fr", "de"] })).toEqual(["A", "B (fr)"]);
    expect(titles(all, { locales: ["fr", "de"], defaultLocale: "de" })).toEqual(["A", "B (de)"]);
  });

  it("have the addresses that Starlight gives its pages", () => {
    const address = (id: string, path?: string) => guideAddress(id, { ...settings, ...(path !== undefined && { path }) }, site.urls);
    expect([address("index"), address("a/index"), address("a/my-index"), address("x y"), address("s", "guides")]).toEqual(["/", "/a/", "/a/my-index/", "/x%20y/", "/guides/s/"]);
  });
});

describe("embedded symbols", () => {
  const at = { file: "a.mdx", line: 3, column: 1 };
  const embed = (props: Record<string, unknown>) => embedSymbol(props as never, site, at);
  const wrong = (props: Record<string, unknown>) => {
    const { shown, problem } = embed(props);
    expect(shown).toBeNull();
    expect(problem).toMatchObject({ severity: "error", ...at });
    return `${problem?.message ?? ""}. ${problem?.suggestion ?? ""}`;
  };
  const name = "fugacity::calc_pressure";

  it("show only the parts that are asked for", () => {
    const [all] = embed({ name }).shown?.items ?? [];
    expect(all).toMatchObject({ hasSignature: true, hasSource: true, docs: all?.symbol.docs });
    const [params] = embed({ name, show: ["params"] }).shown?.items ?? [];
    expect(params).toMatchObject({ hasSignature: false, hasSource: false, docs: { brief: [], unit: null, body: [], returns: null, params: all?.symbol.docs?.params } });
    expect(embed({ name, show: "signature" }).shown?.items[0]).toMatchObject({ hasSignature: true, docs: null });
  });

  it("are all overloads or the chosen one, with a link to it", () => {
    const { shown } = embed({ name });
    expect(shown?.items.length).toBeGreaterThan(1);
    expect(shown?.url).toEqual({ page: "fugacity/pressure", anchor: "calc_pressure" });
    const second = embed({ name, overload: 2 }).shown;
    expect(second?.items.map(({ symbol }) => symbol)).toEqual([shown?.items[1]?.symbol]);
    expect(second?.url.anchor).toMatch(/^calc_pressure-/);
  });

  it("say what is wrong with them", () => {
    expect(wrong({})).toContain("<CppSymbol> needs a name");
    expect(wrong({ name: "fugacity::nope" })).toContain("fugacity::nope matches nothing");
    expect(wrong({ name, show: ["parms"] })).toBe('<CppSymbol> can\'t show "parms". Choose from signature, summary, description, params, returns, conditions, throws, source');
    expect(wrong({ name, show: [] })).toContain("shows nothing");
    expect(wrong({ name, overload: 99 })).toContain("has no overload 99");
    expect(embed({ name: "fugacity::PengRobinson", show: "throws" }).problem).toMatchObject({ severity: "warning", message: "The comment of fugacity::PengRobinson has nothing to show for throws", ...at });
  });
});

describe("example files", () => {
  const at = { file: "a.mdx", line: 3, column: 1 };
  const text = "int a;\n//! [x]\n\n  //! [y]\n  int b;\n  //! [y]\n//! [x]\n//! [z]\n//! [z]\n//! [z]\n";
  const example = { text, url: "https://a.b/x.cpp#L{line}" };

  it("are shown with the address of the first line", () => {
    expect(embedSnippet({ file: "d/x.cpp", tag: "x" }, example, at)).toEqual({ shown: { text: "int b;", lang: "cpp", line: 5, url: "https://a.b/x.cpp#L5" }, problem: null });
    expect(embedSnippet({ file: "x.txt", lang: "sh" }, { ...example, url: null }, at).shown).toMatchObject({ lang: "sh", line: 1, url: null });
  });

  it("must have the file and the region, whose name should be used once", () => {
    expect(embedSnippet({} as never, null, at).problem).toMatchObject({ severity: "error", message: "<CppSnippet> needs a file", ...at });
    expect(embedSnippet({ file: "n.cpp" }, null, at).problem).toMatchObject({ rule: "missing-snippet", severity: "error", message: "There is no example file n.cpp" });
    expect(embedSnippet({ file: "x.cpp", tag: "w" }, example, at).problem).toMatchObject({ rule: "missing-snippet", severity: "error", message: "x.cpp has no region [w]" });
    expect(embedSnippet({ file: "x.cpp", tag: "z" }, example, at).problem).toMatchObject({ severity: "warning", message: expect.stringContaining("has the mark [z] 3 times") as string });
  });

  it("are looked for in the project and in the folders of `examples`", () => {
    writeFileSync(join(root, "x.cpp"), text);
    const options = parseOptions({ headers: ["a.hpp"], namespaces: ["a"], examples: ["."] });
    expect(readExample("x.cpp", { options, root, headers: [] })).toEqual({ text, url: null });
    expect(readExample("y.cpp", { options, root, headers: [] })).toBeNull();
  });
});

it("says what is missing when the plugin is used without the integration", () => {
  startRun(undefined as never);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  expect(() => markdownToHtml("a", { mdastPlugins: [cppLinks()] })).toThrow(/cppLinks\(\) needs the options of varde/);
  expect(writeProblem({ rule: "invariant", severity: "error", message: "m", suggestion: null, file: null, line: 0, column: 0 })).toContain('"m"');
});
