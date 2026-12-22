/** What the components need to know besides the data that they show. Made once per build, by the route. */
import { bundledLanguages, codeToHtml, createCssVariablesTheme } from "shiki";
import type { Model, Problem, Symbol, SymbolRef } from "../core/model.ts";
import { renderFormula } from "../core/math.ts";
import type { SourceRange } from "../core/raw.ts";
import { createUrls } from "./urls.ts";
import type { Ending, Urls } from "./urls.ts";

export interface SiteOptions {
  model: Model;
  /** Astro's `base`: `import.meta.env.BASE_URL`. */
  base: string;
  /** The `route` option. */
  route: string;
  /** What the addresses of the site's pages end with. Default: `/`. */
  ending?: Ending;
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

  const problemAt = (range: SourceRange | null, rule: Problem["rule"], message: string): Problem => ({
    rule,
    severity: "warning",
    message,
    suggestion: null,
    file: range?.file ?? null,
    line: range?.line ?? 0,
    column: range?.column ?? 0,
  });

  const siteAt = (range: SourceRange | null): Site => ({
    model,
    urls,
    at: (place) => siteAt(place),
    symbolUrl(id) {
      const placement = model.placements[id];
      const page = placement && model.pages[placement.page];
      return page ? urls.page(page.path, placement.anchor) : null;
    },
    refUrl({ status, place }) {
      const page = status === "resolved" && place ? model.pages[place.page] : undefined;
      return page && place ? urls.page(page.path, place.anchor) : null;
    },
    sourceUrl: (place) => options.sourceUrl?.(place) ?? null,
    symbol(id) {
      const symbol = model.symbols[id];
      if (!symbol) throw new Error(`The model has no symbol ${id}, but a page shows it`);
      return symbol;
    },
    written(url, page = null) {
      const address = urls.written(url, page);
      if (address === null) options.onProblem?.(problemAt(range, "unresolved-link", `The address "${url}" is not shown as a link: only http, https and mailto are allowed`));
      return address;
    },
    math(tex, display) {
      const { html, error } = renderFormula(tex, display, options.macros);
      if (error !== null) options.onProblem?.(problemAt(range, "math-invalid", error));
      // A search for `RT` would find each formula three times: as TeX, as MathML and as what is seen.
      return html === null ? null : html.replace(/^<span class="[^"]*"/, "$& data-pagefind-ignore");
    },
    highlight(code, lang) {
      const known = Object.hasOwn(bundledLanguages, lang) ? lang : "text";
      // The box around it gets a tab stop when there is something to scroll. See client.ts.
      return codeToHtml(code, { lang: known, theme: codeTheme, tabindex: false });
    },
  });
  return siteAt(null);
}
