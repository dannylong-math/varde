/** KaTeX has no `eqnarray`, and knows some environments only for formulas on a line of their own. */
export function adaptFormula(tex: string, isBlock: boolean): string {
  const adapted = tex.replace(/\\(begin|end)\{eqnarray\*?\}/g, (_, side: string) => (side === "begin" ? "\\begin{darray}{rcl}" : "\\end{darray}"));
  return isBlock ? adapted : adapted.replace(/\\(begin|end)\{(align|gather)\*?\}/g, "\\$1{$2ed}").replace(/\\(?:begin|end)\{equation\*?\}/g, "").trim();
}
