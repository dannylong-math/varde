/** What the components need to know besides the data that they show. Made once per build, by the route. */
import { bundledLanguages, codeToHtml, createCssVariablesTheme } from "shiki";
import type { Model, Problem, Suppressed, Symbol, SymbolRef } from "../core/model.ts";
import { Names } from "../core/guides/names.ts";
import type { SourceRange } from "../core/raw.ts";
import { formulaHtml } from "./formula.ts";
import { createUrls } from "./urls.ts";
import type { Ending, Urls } from "./urls.ts";

export interface SiteOptions {
  model: Model;
  /** Astro's `base`. */
  base: string;
  /** The `route` option. */
  route: string;
  /** What the addresses of the site's pages end with. Default: `/`. */
  ending?: Ending;
  /** The `namespaces` option, for names in guides. */
  namespaces?: string[];
  /** What the model has left out, when it isn't in it: names in guides must not lead past it to something else. */
  hidden?: readonly Suppressed[];
  /** Something has been left out, but nobody knows what, so that only full names in guides can be links. */
  fullNames?: boolean;
  /** The `math.macros` option. */
  macros?: Record<string, string>;
  /** Address of a place in the source code, for the links to it. Default: no such links. */
  sourceUrl?: (range: SourceRange) => string | null;
  /** Called for each problem found while rendering. */
  onProblem?: (problem: Problem) => void;
}

export interface Site {
  model: Model;
  urls: Urls;
  /** Looks up C++ names in guides. */
  readonly names: Names;
  /**
   * Set where a comment is shown on another page than its own: the address of that. Relative addresses start there,
   * and places that a comment defines are only there.
   */
  home: string | null;
  /** The same site, for something that belongs to the page with this address, but is shown on another one. */
  from(home: string): Site;
  /** The same site, for something at this place: problems are reported there. */
  at(range: SourceRange): Site;
  /** Address of a symbol, or null if it has no page. */
  symbolUrl(id: string): string | null;
  /** Address that a name in a comment leads to, or null if it leads nowhere. */
  refUrl(ref: SymbolRef): string | null;
  sourceUrl(range: SourceRange): string | null;
  symbol(id: string): Symbol;
  /** `Urls.written`, but what it refuses is reported. */
  written(url: string, page?: string | null): string | null;
  /** HTML of a formula, or null if KaTeX can't read it. That has been reported then. */
  math(tex: string, display: boolean): string | null;
  /** HTML of a piece of code, with CSS variables as colours. */
  highlight(code: string, lang: string): Promise<string>;
}

const codeTheme = createCssVariablesTheme({ name: "varde", variablePrefix: "--varde-shiki-", fontStyle: false });

export function createSite(options: SiteOptions): Site {
  const { model } = options;
  const urls = createUrls(options.base, options.route, options.ending);

  // Most pages of a site don't need it.
  let names: Names | null = null;

  const problemAt = (range: SourceRange | null, rule: Problem["rule"], message: string): Problem => ({
    rule,
    severity: "warning",
    message,
    suggestion: null,
    file: range?.file ?? null,
    line: range?.line ?? 0,
    column: range?.column ?? 0,
  });

  const siteAt = (range: SourceRange | null, home: string | null): Site => ({
    model,
    urls,
    get names() {
      return (names ??= new Names(options.hidden ? { ...model, suppressed: [...options.hidden] } : model, options.namespaces ?? [], options.fullNames));
    },
    home,
    from: (address) => siteAt(range, address),
    at: (place) => siteAt(place, home),
    symbolUrl(id) {
      const placement = model.placements[id];
      const page = placement && model.pages[placement.page];
      return page ? urls.page(page.path, placement.anchor) : null;
    },
    refUrl({ status, place }) {
      const page = status === "resolved" && place ? model.pages[place.page] : undefined;
      // The page that lists everything has the text of `@mainpage`.
      if (status === "resolved" && place?.page === "" && model.mainPage) return urls.page("", place.anchor);
      return page && place ? urls.page(page.path, place.anchor) : null;
    },
    sourceUrl: (place) => options.sourceUrl?.(place) ?? null,
    symbol(id) {
      const symbol = model.symbols[id];
      if (!symbol) throw new Error(`The model has no symbol ${id}, but a page shows it`);
      return symbol;
    },
    written(url, page = home) {
      const address = urls.written(url, page);
      if (address === null) options.onProblem?.(problemAt(range, "unresolved-link", `The address "${url}" is not shown as a link: only http, https and mailto are allowed`));
      return address;
    },
    math(tex, display) {
      const { html, error } = formulaHtml(tex, display, options.macros);
      if (error !== null) options.onProblem?.(problemAt(range, "math-invalid", error));
      return html;
    },
    highlight(code, lang) {
      const known = Object.hasOwn(bundledLanguages, lang) ? lang : "text";
      // The box around it gets a tab stop when there is something to scroll. See client.ts.
      return codeToHtml(code, { lang: known, theme: codeTheme, tabindex: false });
    },
  });
  return siteAt(null, null);
}
