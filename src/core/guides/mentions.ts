/**
 * Finds what the source of a hand-written page says about C++: SPEC.md section 8. The Markdown plugin and the search for
 * backlinks both use this, so that they agree. Code blocks are not looked into.
 */

/** The part of Sätteri's tree that counts here. It is `mdast`, with the additions for MDX and formulas. */
export interface GuideNode {
  type: string;
  children?: readonly GuideNode[] | undefined;
  position?: { start: Point; end: Point } | undefined;
  /** Of text, code and formulas. */
  value?: unknown;
  /** Of links and definitions. */
  url?: string;
  /** Of references and definitions. */
  identifier?: string;
  /** Of an element in MDX. */
  name?: string | null;
  attributes?: unknown;
}

interface Point {
  line: number;
  column: number;
  offset?: number;
}

export type Mention<N extends GuideNode = GuideNode> = { node: N; line: number; column: number } & (
  /** `[text](cpp:name)`, also through a definition, or `href` in MDX. */
  | { kind: "link"; name: string }
  | { kind: "code"; name: string }
  /** Any other link. */
  | { kind: "url"; url: string }
  /** `<CppSymbol>`. Null for what is only known when the page is rendered, or is missing. */
  | { kind: "symbol"; name: string | null; overload: number | null }
  | { kind: "snippet" }
  | { kind: "math"; tex: string; display: boolean }
  /** `$` as a currency, as in "from $5 to $10", which Sätteri takes for a formula. */
  | { kind: "money"; source: string }
);

/** @param source The text that the tree was made from, for the offsets in it. */
export function mentionsIn<N extends GuideNode>(root: N, source: string): Mention<N>[] {
  const nodes: { node: N; inLink: boolean }[] = [{ node: root, inLink: false }];
  // The list grows while it is read.
  for (const { node, inLink } of nodes) {
    const isLink = inLink || node.type === "link" || node.type === "linkReference" || attributeOf(node, "href") !== undefined;
    for (const child of (node.children ?? []) as readonly N[]) nodes.push({ node: child, inLink: isLink });
  }
  const definitions = new Map<string | undefined, string>();
  // As in CommonMark, the first definition of a name counts.
  for (const { node } of nodes) if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url as string);
  return nodes.flatMap(({ node, inLink }): Mention<N>[] => {
    const { line, column } = node.position?.start ?? { line: 0, column: 0 };
    const at = { node, line, column };
    switch (node.type) {
      case "link":
        return [{ ...at, ...linkTo(node.url as string) }];
      case "linkReference": {
        const url = definitions.get(node.identifier);
        return url === undefined ? [] : [{ ...at, ...linkTo(url) }];
      }
      case "inlineCode":
        return inLink ? [] : [{ ...at, kind: "code", name: node.value as string }];
      case "math":
        return [{ ...at, kind: "math", tex: node.value as string, display: true }];
      case "inlineMath": {
        const { start, end } = node.position as { start: { offset: number }; end: { offset: number } };
        const written = source.slice(start.offset, end.offset);
        return [isMoney(written, source.charAt(end.offset)) ? { ...at, kind: "money", source: written } : { ...at, kind: "math", tex: node.value as string, display: written.startsWith("$$") }];
      }
      case "mdxJsxFlowElement":
      case "mdxJsxTextElement": {
        if (node.name === "CppSymbol") return [{ ...at, kind: "symbol", name: attributeOf(node, "name") ?? null, overload: Number(attributeOf(node, "overload") ?? 0) || null }];
        if (node.name === "CppSnippet") return [{ ...at, kind: "snippet" }];
        const url = attributeOf(node, "href");
        return typeof url === "string" ? [{ ...at, ...linkTo(url) }] : [];
      }
      default:
        return [];
    }
  });
}

/** The scheme of links to a C++ name. */
const SCHEME = /^cpp:/i;

export function linkTo(url: string): { kind: "link"; name: string } | { kind: "url"; url: string } {
  if (!SCHEME.test(url)) return { kind: "url", url };
  const name = url.replace(SCHEME, "");
  try {
    return { kind: "link", name: decodeURIComponent(name).trim() };
  } catch {
    // The name of `operator%` is not an encoded address.
    return { kind: "link", name: name.trim() };
  }
}

/**
 * As Pandoc does it: a formula doesn't end before a digit, nor after a space. But one that has spaces on both sides is
 * meant to be a formula.
 */
const isMoney = (written: string, next: string): boolean => !written.startsWith("$$") && (/\d/.test(next) || /^\$\S[^]*\s\$$/.test(written));

/** A string or number that is written as such. Null for other expressions, and undefined for no such attribute. */
function attributeOf({ attributes }: GuideNode, name: string): string | null | undefined {
  // Those of directives are in an object.
  const list = (Array.isArray(attributes) ? attributes : []) as { name?: string; value?: string | null | { value: string } }[];
  const found = list.find((attribute) => attribute.name === name);
  if (!found) return undefined;
  if (typeof found.value === "string") return found.value;
  const [, , text, number] = /^\s*(?:(["'`])((?:(?!\1)[^\\$])*)\1|(\d+))\s*$/.exec(found.value?.value ?? "") ?? [];
  return text ?? number ?? null;
}
