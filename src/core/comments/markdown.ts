/**
 * Turns Markdown into the blocks of the model, with Sätteri, which also renders the user's guides in Astro.
 *
 * Sätteri is native code behind a synchronous function that depends only on its arguments. See
 * `eslint/boundaries.js` for what that means for the core.
 */
import { markdownToMdast, mdxToMdast } from "satteri";
import type { Block, Inline, SymbolRef } from "../model.ts";
import { type GuideNode, type Mention, mentionsIn, readSource } from "../guides/mentions.ts";
import { type Item, isSymbolName, pending, type Span } from "./commands.ts";

export type Features = NonNullable<NonNullable<Parameters<typeof markdownToMdast>[1]>["features"]>;
type Root = Exclude<ReturnType<typeof markdownToMdast>, Promise<unknown>>;
type Node = Root["children"][number];
type Definition = Extract<Node, { type: "definition" }>;

/** All that Sätteri makes of blocks and of their text, with the features below. */
type BlockNode = Extract<
  Node,
  { type: "paragraph" | "heading" | "thematicBreak" | "blockquote" | "code" | "html" | "list" | "table" | "definition" }
>;
type TextNode = Extract<
  Node,
  {
    type:
      | "text" | "emphasis" | "strong" | "delete" | "inlineCode" | "break" | "html"
      | "link" | "linkReference" | "image" | "imageReference";
  }
>;

/** A paragraph's content before the blocks in it are taken out. */
interface Piece {
  item: Item;
  source: string;
}

/** Only what Doxygen's Markdown has too. A `^` or `$` means nothing, and a comment has no front matter. */
const FEATURES = { gfm: { footnotes: false }, frontmatter: false } as const;

const parse = (text: string): Root => markdownToMdast(text, { features: FEATURES });

const spanOf = (node: Node): Span => {
  const { start, end } = node.position as { start: { offset?: number }; end: { offset?: number } };
  return { start: start.offset as number, end: end.offset as number };
};

/** All nodes below this one, at any depth. */
function descendants(root: Root): Node[] {
  const found: Node[] = [...root.children];
  // The list grows while it is read.
  for (const node of found) if ("children" in node) for (const child of node.children) found.push(child);
  return found;
}

/** Where Markdown sees code blocks, in order. */
export function findCode(text: string): Span[] {
  return descendants(parse(text)).filter(({ type }) => type === "code").map(spanOf).sort((a, b) => a.start - b.start);
}

/** How Markdown compares the names of definitions. */
const nameOf = (label: string): string => label.trim().replace(/\s+/g, " ").toLowerCase();

/** How deep things can be nested. What is deeper is shown as written, so that no text exhausts the stack. */
const MAX_DEPTH = 100;

/** What reading a node needs to know about the whole text and its place in it. */
interface Context {
  markdown: string;
  depth: number;
  definitions: Map<string, Definition>;
}

function contextOf(root: Root, markdown: string): Context {
  const definitions = new Map<string, Definition>();
  for (const node of descendants(root)) {
    // As in CommonMark, the first definition of a name counts.
    if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node);
  }
  return { markdown, depth: 0, definitions };
}

/**
 * Reads the Markdown of one comment. Formulas and other items are first replaced by placeholders, words that
 * mean nothing to Markdown, so that it can't change them.
 */
export class MarkdownReader {
  readonly #mark: string;
  readonly #placeholder: RegExp;
  readonly #held: Piece[] = [];
  /** The definitions of the comment, as written, by name. */
  readonly #definitions = new Map<string, string>();
  /** Names of the definitions that something refers to. */
  readonly #used = new Set<string>();
  /** Names of the definitions met since the last `restart`. */
  readonly #met = new Set<string>();

  /** `text` is all of the comment's text. */
  constructor(text: string) {
    // A character for private use that the comment does not contain.
    let code = 0xe000;
    while (text.includes(String.fromCharCode(code))) code++;
    this.#mark = String.fromCharCode(code);
    this.#placeholder = new RegExp(`${this.#mark}(\\d+)${this.#mark}`);
  }

  /** Returns the placeholder for an item. `source` is how it was written. */
  hold(item: Item, source: string): string {
    this.#held.push({ item, source });
    return `${this.#mark}${this.#held.length - 1}${this.#mark}`;
  }

  /**
   * The parts of a comment are read one by one, but a definition such as `[a]: https://example.org` counts for all of
   * them. So a comment with definitions is read again: once with all definitions, to see which of them are used, and
   * once more to leave those out of the text.
   */
  get hasDefinitions(): boolean {
    return this.#definitions.size > 0;
  }

  /** Before reading the same comment again. */
  restart(): void {
    this.#met.clear();
  }

  read(markdown: string): Block[] {
    const names = this.hasDefinitions ? Array.from(markdown.matchAll(/\[([^[\]]+)\]/g), ([, label]) => nameOf(label as string)) : [];
    const definitions = [...new Set(names)].flatMap((name) => this.#definitions.get(name) ?? []);
    const before = definitions.map((definition) => `${definition}\n\n`).join("");
    const all = before + markdown;
    const root = parse(all);
    return this.#blocks(root.children.filter((node) => spanOf(node).start >= before.length), contextOf(root, all));
  }

  /** Reads text that starts in the middle of a line, so that a `-` or `#` at its start is only text. */
  readRest(markdown: string): Block[] {
    return this.read(`${this.#nothing()} ${markdown}`);
  }

  /** Reads a title, which can't contain blocks. */
  readTitle(markdown: string): Inline[] {
    // As a heading. The second placeholder is there because Markdown removes a `#` at the end.
    const line = `# ${this.#nothing()} ${markdown.replaceAll("\n", " ")} ${this.#nothing()}`;
    const [heading] = this.read(line) as [Extract<Block, { type: "heading" }>];
    return heading.children;
  }

  /** A placeholder for no text, which makes what is next to it stand in the middle of a line. */
  #nothing(): string {
    return this.hold({ display: "inline", value: { type: "text", text: "" } }, "");
  }

  #blocks(nodes: Node[], context: Context): Block[] {
    if (context.depth === MAX_DEPTH && nodes.length > 0) return [{ type: "paragraph", children: [this.#asWritten(nodes, context)] }];
    const inner = { ...context, depth: context.depth + 1 };
    return nodes.flatMap((node) => this.#block(node, inner));
  }

  #block(any: Node, context: Context): Block[] {
    const node = any as BlockNode;
    switch (node.type) {
      case "paragraph":
        return this.#paragraph(node.children, context);
      case "heading":
        return [{ type: "heading", level: node.depth, children: this.#inlines(node.children, context) }];
      case "thematicBreak":
        return [{ type: "rule" }];
      case "blockquote":
        return [{ type: "quote", children: this.#blocks(node.children, context) }];
      case "code": {
        // Doxygen also takes the language in braces.
        const lang = this.#restore(node.lang ?? "").replace(/^\{\.?([^}]*)\}$/, "$1");
        return [{ type: "code", lang, text: this.#restore(node.value) }];
      }
      case "html":
        return this.#html(node.value);
      case "list": {
        const items = node.children.map(({ checked, children }) => {
          const content = this.#blocks(children, context);
          if (typeof checked !== "boolean") return content;
          const box: Inline = { type: "text", text: checked ? "[x] " : "[ ] " };
          const own = content.slice(0, 1).filter((block) => block.type === "paragraph");
          const inlines = tidy([box, ...own.flatMap((paragraph) => paragraph.children)]);
          return [{ type: "paragraph" as const, children: inlines }, ...content.slice(own.length)];
        });
        return [{ type: "list", ordered: node.ordered === true, start: node.start ?? 1, items }];
      }
      case "table": {
        const [header, ...rows] = node.children.map((row) =>
          row.children.map((cell) => this.#inlines(cell.children, context)));
        return [{ type: "table", align: node.align as [], header: header as Inline[][], rows }];
      }
      case "definition": {
        const name = nameOf(node.identifier);
        const { start, end } = spanOf(node);
        // Without the marks of a quote that it may stand in.
        const source = context.markdown.slice(start, end).replace(/\n[ \t>]*/g, "\n");
        if (!this.#definitions.has(name)) this.#definitions.set(name, source);
        const isFirst = !this.#met.has(name);
        this.#met.add(name);
        // Without a reference to it, it is shown as written, so that it doesn't disappear.
        if (isFirst && this.#used.has(name)) return [];
        return [{ type: "paragraph", children: [this.#asWritten([node], context)] }];
      }
    }
  }

  /** Raw HTML is shown as it was written, but `@anchor` in it still is a place that links can lead to. */
  #html(written: string): Block[] {
    const anchors: Inline[] = [];
    const html = written.split(this.#placeholder).map((part, index) => {
      if (index % 2 === 0) return part;
      const { item } = this.#held[Number(part)] as Piece;
      if (item.value.type !== "anchor") return this.#mark + part + this.#mark;
      anchors.push(item.value);
      return "";
    }).join("");
    return [...(anchors.length > 0 ? [{ type: "paragraph" as const, children: anchors }] : []), { type: "html", html: this.#restore(html) }];
  }

  /** A paragraph, split where a block such as a displayed formula stands in it. */
  #paragraph(nodes: Node[], context: Context): Block[] {
    const blocks: Block[] = [];
    let inlines: Inline[] = [];
    const finish = () => {
      const children = tidy(inlines);
      if (children.length > 0) blocks.push({ type: "paragraph", children });
      inlines = [];
    };
    for (const { item } of nodes.flatMap((node) => this.#pieces(node, context))) {
      if (item.display === "inline") inlines.push(item.value);
      else {
        finish();
        blocks.push(item.value);
      }
    }
    finish();
    return blocks;
  }

  /** Content of something that can't contain blocks. */
  #inlines(nodes: Node[], context: Context): Inline[] {
    if (context.depth === MAX_DEPTH && nodes.length > 0) return [this.#asWritten(nodes, context)];
    const inner = { ...context, depth: context.depth + 1 };
    return tidy(nodes.flatMap((node) => this.#pieces(node, inner)).map(({ item, source }) => {
      if (item.display === "inline") return item.value;
      const { value } = item;
      if (value.type === "math") return value;
      if (value.type === "code" || value.type === "verbatim") return { type: "code", text: value.text, ref: null };
      return { type: "unknown-command", text: source };
    }));
  }

  #pieces(any: Node, context: Context): Piece[] {
    const node = any as TextNode;
    const one = (value: Inline): Piece[] => [{ item: { display: "inline", value }, source: "" }];
    const link = (url: string, title: string | null | undefined, nodes: Node[]) => {
      const children = this.#inlines(nodes, context);
      const target = this.#symbolIn(url);
      if (target && !title) return one({ type: "symbol", ref: target, children });
      return one({ type: "link", url: this.#restore(url), title: this.#title(title), children });
    };
    const image = (url: string, title: string | null | undefined, alt: unknown) =>
      one({ type: "image", url: this.#restore(url), alt: this.#restore(alt as string), title: this.#title(title) });
    const definition = (identifier: string) => {
      this.#used.add(nameOf(identifier));
      return context.definitions.get(identifier) as Definition;
    };
    switch (node.type) {
      case "text":
        // Every other part is the number of an item.
        return node.value.split(this.#placeholder).flatMap((part, index) =>
          index % 2 === 0 ? one({ type: "text", text: part }) : [this.#held[Number(part)] as Piece]);
      case "emphasis":
      case "strong":
        return one({ type: node.type, children: this.#inlines(node.children, context) });
      case "delete":
        return one({ type: "strikethrough", children: this.#inlines(node.children, context) });
      case "inlineCode": {
        const text = this.#restore(node.value).replaceAll("\n", " ");
        return one({ type: "code", text, ref: isSymbolName(text) ? pending(text) : null });
      }
      case "break":
        return one({ type: "break" });
      case "html":
        return one({ type: "html", html: this.#restore(node.value) });
      case "link":
        // `<std::string>` is no address.
        if (/^[\w.+-]+::/.test(node.url) && context.markdown[spanOf(node).start] === "<") return one({ type: "text", text: `<${node.url}>` });
        return link(node.url, node.title, node.children);
      case "linkReference": {
        const { url, title } = definition(node.identifier);
        return link(url, title, node.children);
      }
      case "image":
        return image(node.url, node.title, node.alt);
      case "imageReference": {
        const { url, title } = definition(node.identifier);
        return image(url, title, node.alt);
      }
    }
  }

  /** The symbol when an address is only `@ref a::b`. One with a text of its own is not read, as that would get lost. */
  #symbolIn(url: string): SymbolRef | null {
    const [before, index, after] = url.split(this.#placeholder);
    if (before !== "" || after !== "" || index === undefined) return null;
    const { item } = this.#held[Number(index)] as Piece;
    if (item.value.type !== "symbol") return null;
    const { ref, children } = item.value;
    return children.every((child) => child.type === "text" && child.text === ref.query) ? ref : null;
  }

  #title(title: string | null | undefined): string | null {
    return title ? this.#restore(title) : null;
  }

  #asWritten(nodes: Node[], { markdown }: Context): Inline {
    const [first, last] = [nodes[0], nodes.at(-1)] as [Node, Node];
    return { type: "text", text: this.#restore(markdown.slice(spanOf(first).start, spanOf(last).end)) };
  }

  /** Puts back how the items were written, for places that hold only text. But `@@` always stands for `@`. */
  #restore(text: string): string {
    const write = ({ item, source }: Piece): string => (item.value.type === "text" ? item.value.text : source);
    return text
      .split(this.#placeholder)
      .map((part, index) => (index % 2 === 0 ? part : write(this.#held[Number(part)] as Piece)))
      .join("");
  }
}

/** Joins neighbouring texts, turns line breaks into spaces and removes spaces at both ends. */
function tidy(inlines: Inline[]): Inline[] {
  const result: Inline[] = [];
  for (const inline of inlines) {
    const last = result.at(-1);
    if (inline.type === "text" && last?.type === "text") result[result.length - 1] = { type: "text", text: last.text + inline.text };
    else result.push(inline);
  }
  return result
    .map((inline, index) => {
      if (inline.type !== "text") return inline;
      const lines = inline.text.split(/\n\s*/);
      let text = lines.map((line, at) => (at < lines.length - 1 ? line.trimEnd() : line)).join(" ");
      if (index === 0) text = text.trimStart();
      if (index === result.length - 1) text = text.trimEnd();
      return { ...inline, text };
    })
    .filter((inline) => inline.type !== "text" || inline.text !== "");
}

/** What the source of a guide, without its front matter, says about C++. Throws for MDX that can't be read. */
export function readMentions(source: string, { isMdx, math }: { isMdx: boolean; math: boolean }): Mention[] {
  const parse = guideParser(isMdx, { math, directive: true, frontmatter: false });
  return math ? readSource(source, parse).mentions : mentionsIn(parse(source), source);
}

/** Reads guides with these features of Sätteri. */
export const guideParser = (isMdx: boolean, features: Features) => (source: string): GuideNode =>
  (isMdx ? mdxToMdast(source, { features }) : markdownToMdast(source, { features })) as GuideNode;
