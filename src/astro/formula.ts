/** Formulas as they are in the HTML of all pages. */
import { type Formula, renderFormula } from "../core/math.ts";

export function formulaHtml(tex: string, display: boolean, macros?: Record<string, string>): Formula {
  const formula = renderFormula(tex, display, macros);
  // A search for `RT` would find each formula three times: as TeX, as MathML and as what is seen.
  return formula.html === null ? formula : { html: formula.html.replace(/^<span class="[^"]*"/, "$& data-pagefind-ignore"), error: null };
}
