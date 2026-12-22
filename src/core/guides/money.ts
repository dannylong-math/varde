/**
 * Tells `$` as a currency from `$` around a formula: SPEC.md section 8. Sätteri takes every pair for a formula, so that
 * in "$5 when $x$ holds", the price would take the first `$` of the formula, and everything after it would go wrong.
 */
import type { GuideNode } from "./mentions.ts";

export interface Prices {
  /** The same text, with a backslash before each `$` that begins no formula. */
  source: string;
  root: GuideNode;
  /** Where these backslashes are in it, in order. */
  added: readonly number[];
}

/** What can be inside a line of text. Everything else around a formula is a block, where Sätteri starts anew. */
const PHRASING = new Set(["emphasis", "strong", "delete", "link", "linkReference", "superscript", "subscript", "textDirective", "mdxJsxTextElement"]);

/**
 * As Pandoc does it: a formula doesn't end before a digit, nor after a space. But one that has spaces on both sides is
 * meant to be a formula. And no formula ends inside of code that begins in it.
 */
const isMoney = (written: string, next: string): boolean =>
  !written.startsWith("$$") && (/\d/.test(next) || /^\$\S[^]*\s\$$/.test(written) || written.split("`").length % 2 === 0);

/** A backslash with what it escapes, code, or a `$`. */
const TOKEN = /\\[^]|(`+)(?!`)[^]*?(?<!`)\1(?!`)|\$+/g;

/**
 * The prices from the one at `start` up to `end`. All at once: with only the first of them known, the next one would
 * take the first `$` of a formula in turn, and in MDX the `{` in that would then be a mistake.
 */
function pricesFrom(start: number, end: number, source: string): number[] {
  const prices: number[] = [];
  TOKEN.lastIndex = start;
  for (let token = TOKEN.exec(source); token && token.index < end; token = TOKEN.exec(source)) {
    const [mark] = token;
    if (!mark.startsWith("$")) continue;
    const closing = source.slice(0, end).indexOf(mark, TOKEN.lastIndex);
    const after = closing + mark.length;
    if (token.index === start || (closing >= 0 && isMoney(source.slice(token.index, after), source.charAt(after)))) prices.push(token.index);
    else if (closing >= 0) TOKEN.lastIndex = after;
  }
  return prices;
}

/** Where the prices in each block start. */
function pricesIn(root: GuideNode, source: string): number[] {
  const prices = new Map<GuideNode, number[]>();
  const visit = (node: GuideNode, block: GuideNode): void => {
    if (node.type === "inlineMath" && !prices.has(block)) {
      const { start, end } = node.position as { start: { offset: number }; end: { offset: number } };
      if (isMoney(source.slice(start.offset, end.offset), source.charAt(end.offset))) prices.set(block, pricesFrom(start.offset, (block.position as { end: { offset: number } }).end.offset, source));
    }
    for (const child of node.children ?? []) visit(child, PHRASING.has(node.type) ? block : node);
  };
  visit(root, root);
  return [...prices.values()].flat().sort((a, b) => a - b);
}

/** @param parse Reads the text with formulas, and with positions. */
export function escapePrices(source: string, parse: (source: string) => GuideNode): Prices {
  let text = source;
  let root = parse(text);
  let added: number[] = [];
  // Hardly ever more than once: for example, when code begins only after a price is out of its way.
  for (;;) {
    const starts = pricesIn(root, text);
    if (starts.length === 0) return { source: text, root, added };
    const before = (place: number): number => starts.filter((start) => start <= place).length;
    added = [...added.map((place) => place + before(place)), ...starts.map((start, i) => start + i)].sort((a, b) => a - b);
    text = starts.reduceRight((all, start) => `${all.slice(0, start)}\\${all.slice(start)}`, text);
    root = parse(text);
  }
}
