/** What the components need to know besides the data that they show. Made once per build, by the route. */
import katex from "katex";
import { bundledLanguages, codeToHtml, createCssVariablesTheme } from "shiki";
import type { Model, Problem, Symbol } from "../core/model.ts";
import type { SourceRange } from "../core/raw.ts";
import { createUrls } from "./urls.ts";
import type { Urls } from "./urls.ts";

export interface SiteOptions {
  model: Model;
  /** Astro's `base`: `import.meta.env.BASE_URL`. */
  base: string;
  /** The `route` option. */
  route: string;
  /** Stop the build at a problem, instead of only reporting it. */
  strict: boolean;
  /** The `math.macros` option. */
  macros?: Record<string, string>;
  /** Address of a place in the source code, for the links to it. Default: no such links. */
  sourceUrl?: (range: SourceRange) => string | null;
  /** Called for each problem found while rendering. In strict mode, an error is thrown instead. */
  onProblem?: (problem: Problem) => void;
}

export interface Site {
  model: Model;
  urls: Urls;
  /** The same site, for something at this place: problems are reported there. */
  at(range: SourceRange): Site;
  /** Address of a symbol, or null if it has no page. */
  symbolUrl(id: string): string | null;
  sourceUrl(range: SourceRange): string | null;
  symbol(id: string): Symbol;
  /** HTML of a formula, or null if KaTeX can't read it. That has been reported then. */
  math(tex: string, display: boolean): string | null;
  /** HTML of a piece of code, with CSS variables as colours. */
  highlight(code: string, lang: string): Promise<string>;
}

const codeTheme = createCssVariablesTheme({ name: "varde", variablePrefix: "--varde-shiki-", fontStyle: false });

/** KaTeX puts the position and a piece of the formula in its messages. */
const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^KaTeX parse error: /, "");

export function createSite(options: SiteOptions): Site {
  const { model } = options;
  const urls = createUrls(options.base, options.route);

  const siteAt = (range: SourceRange | null): Site => ({
    model,
    urls,
    at: (place) => siteAt(place),
    symbolUrl(id) {
      const placement = model.placements[id];
      const page = placement && model.pages[placement.page];
      return page ? urls.page(page.path, placement.anchor) : null;
    },
    sourceUrl: (place) => options.sourceUrl?.(place) ?? null,
    symbol(id) {
      const symbol = model.symbols[id];
      if (!symbol) throw new Error(`The model has no symbol ${id}, but a page shows it`);
      return symbol;
    },
    math(tex, display) {
      try {
        // KaTeX adds the definitions in a formula to `macros`, so each formula gets its own copy.
        const macros = { ...options.macros };
        return katex.renderToString(tex, { displayMode: display, throwOnError: true, strict: "ignore", macros });
      } catch (error) {
        const problem: Problem = {
          rule: "math-invalid",
          severity: options.strict ? "error" : "warning",
          message: `KaTeX can't read the formula "${tex.trim()}": ${message(error)}`,
          suggestion: null,
          file: range?.file ?? null,
          line: range?.line ?? 0,
          column: range?.column ?? 0,
        };
        if (options.strict) {
          const place = range ? `${range.file}:${range.line}: ` : "";
          throw new Error(`${place}${problem.message}`, { cause: error });
        }
        options.onProblem?.(problem);
        return null;
      }
    },
    highlight(code, lang) {
      const known = lang in bundledLanguages ? lang : "text";
      return codeToHtml(code, { lang: known, theme: codeTheme });
    },
  });
  return siteAt(null);
}
