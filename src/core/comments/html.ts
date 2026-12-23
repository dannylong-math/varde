/**
 * HTML in comments: SPEC.md section 7.6. The tags that Doxygen knows become the same tree as Markdown, so nothing of
 * the HTML itself reaches a page: no scripts, styles or attributes other than those that are read here. What only
 * looks like a tag, such as the `<dim>` of a template, stays text.
 *
 * `commands.ts` finds the tags, `pairTags` finds out which belong together, and a `TreeBuilder` puts what stands
 * between them where it belongs, after Markdown has read the text around them.
 */
import type { Block, Inline } from "../model.ts";
import type { Item, Mistake, Token } from "./commands.ts";
import { adaptFormula } from "./formulas.ts";

/** What a tag means. Several names can mean the same. */
type Meaning =
  | "strong" | "emphasis" | "strikethrough" | "subscript" | "superscript" | "link"
  /** Only its content counts: in a sentence, or on its own. */
  | "plain" | "division"
  | "list" | "item" | "definitions" | "term" | "description" | "table" | "part" | "row" | "cell" | "caption" | "quote" | "heading"
  | "paragraph" | "break" | "rule" | "image";

export interface Tag {
  /** In lower case. */
  name: string;
  meaning: Meaning;
  isEnd: boolean;
  attributes: ReadonlyMap<string, string>;
  /** The same number for a start and its end. Null for tags that need no end, and for the end of those. */
  pair: number | null;
}

const MEANINGS = new Map<string, Meaning>([
  ["b", "strong"], ["strong", "strong"], ["i", "emphasis"], ["em", "emphasis"], ["cite", "emphasis"], ["dfn", "emphasis"], ["var", "emphasis"],
  ["del", "strikethrough"], ["s", "strikethrough"], ["strike", "strikethrough"], ["sub", "subscript"], ["sup", "superscript"], ["a", "link"],
  ["span", "plain"], ["u", "plain"], ["ins", "plain"], ["small", "plain"], ["big", "plain"], ["font", "plain"], ["div", "division"], ["center", "division"],
  ["ul", "list"], ["ol", "list"], ["li", "item"], ["dl", "definitions"], ["dt", "term"], ["dd", "description"],
  ["table", "table"], ["thead", "part"], ["tbody", "part"], ["tfoot", "part"], ["tr", "row"], ["td", "cell"], ["th", "cell"], ["caption", "caption"],
  ["blockquote", "quote"], ["h1", "heading"], ["h2", "heading"], ["h3", "heading"], ["h4", "heading"], ["h5", "heading"], ["h6", "heading"],
  ["p", "paragraph"], ["br", "break"], ["hr", "rule"], ["img", "image"],
]);
/** Their text is code, or stands as it is written. */
export const CODE_TAGS: ReadonlySet<string> = new Set(["code", "tt", "kbd", "samp"]);
/** Nothing of these is shown. */
export const HIDDEN_TAGS: ReadonlySet<string> = new Set(["script", "style"]);

const STYLES: ReadonlySet<Meaning> = new Set(["strong", "emphasis", "strikethrough", "subscript", "superscript", "link", "plain"]);
/** The end of these may be left out. */
const OPEN_ENDED: ReadonlySet<Meaning> = new Set(["item", "term", "description", "part", "row", "cell", "paragraph", "break", "rule", "image"]);
/** Blank lines don't end the text of a command inside these. */
const CONTAINERS: ReadonlySet<Meaning> = new Set(["division", "list", "definitions", "table", "quote"]);

/** What the parts of lists and tables have to be in. */
const AROUND: Partial<Record<Meaning, { meaning: Meaning; name: string }>> = {
  item: { meaning: "list", name: "ul" }, term: { meaning: "definitions", name: "dl" }, description: { meaning: "definitions", name: "dl" },
  part: { meaning: "table", name: "table" }, row: { meaning: "table", name: "table" }, cell: { meaning: "table", name: "table" },
};

export const isStyle = ({ meaning }: Tag): boolean => STYLES.has(meaning) || meaning === "break" || meaning === "image";

const SPACE = "(?:[ \\t]|\\n(?![ \\t]*\\n))";
const VALUE = `"(?:[^"\\n]|\\n(?![ \\t]*\\n))*"|'(?:[^'\\n]|\\n(?![ \\t]*\\n))*'|[^\\s"'=<>\`]+`;
/** A tag, as Markdown defines it, but not `<https://example.org>`. The groups are `end`, `tag` and `attributes`. */
export const TAG = `<(?<end>/?)(?<tag>[a-zA-Z][a-zA-Z\\d_-]*)(?<attributes>(?:${SPACE}+[a-zA-Z_:][\\w.:-]*(?:${SPACE}*=${SPACE}*(?:${VALUE}))?)*)${SPACE}*/?>`;
const ATTRIBUTE = new RegExp(`([a-zA-Z_:][\\w.:-]*)(?:\\s*=\\s*(${VALUE}))?`, "g");

const ENTITIES = new Map(Object.entries({
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", ndash: "–", mdash: "—", hellip: "…", middot: "·", times: "×", minus: "−", le: "≤", ge: "≥", ne: "≠", copy: "©",
}));

/** For text that Markdown does not read. */
export const decodeEntities = (text: string): string =>
  text.replace(/&(?:#[xX]([\da-fA-F]{1,6})|#(\d{1,7})|([a-z]+));/g, (all, hex: string | undefined, decimal: string | undefined, name: string) => {
    if (hex === undefined && decimal === undefined) return ENTITIES.get(name) ?? all;
    const code = hex === undefined ? Number(decimal) : parseInt(hex, 16);
    // As in CommonMark, what is no character is the sign for that.
    return code === 0 || code > 0x10ffff || (code >= 0xd800 && code < 0xe000) ? "\ufffd" : String.fromCodePoint(code);
  });

/** The attributes that count. */
function attributesOf(source: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const [, name, value = ""] of source.matchAll(ATTRIBUTE)) {
    const key = (name as string).toLowerCase();
    if (!result.has(key)) result.set(key, decodeEntities(value.replace(/^(["'])([^]*)\1$/, "$2")).replace(/\s*\n\s*/g, " ").trim());
  }
  return result;
}

/** Null for names that mean nothing here. */
export function readTag(name: string, isEnd: boolean, attributes: string): Tag | null {
  const known = name.toLowerCase();
  const meaning = MEANINGS.get(known);
  if (meaning === undefined) return null;
  return { name: known, meaning, isEnd: isEnd && meaning !== "break", attributes: attributes === "" ? NO_ATTRIBUTES : attributesOf(attributes), pair: null };
}

const NO_ATTRIBUTES: ReadonlyMap<string, string> = new Map();

type TagToken = Extract<Token, { type: "item" }> & { item: { display: "tag" } };
const isTagToken = (token: Token): token is TagToken => token.type === "item" && token.item.display === "tag";

/**
 * Finds the end of each tag. One without its counterpart becomes text and is reported, because nobody knows how far it
 * was meant to go. So does a part of a list or table that is in none, except for `<li>`, which needs no list. Right after
 * a word, as in `Point<b>` or `Step<dt>`, it is probably no tag at all.
 *
 * Returns where the elements are that a blank line doesn't end, without those inside others.
 */
export function pairTags(text: string, tokens: Token[], mistakes: Mistake[]): { start: number; end: number }[] {
  const open = new Map<string, TagToken[]>();
  const elements: { start: number; end: number }[] = [];
  const lonely: TagToken[] = [];
  let count = 0;
  for (const token of tokens) {
    if (!isTagToken(token)) continue;
    const { value: tag } = token.item;
    const { name, meaning, isEnd } = tag;
    if (OPEN_ENDED.has(meaning)) continue;
    const starts = open.get(name) ?? [];
    open.set(name, starts);
    if (!isEnd) {
      starts.push(token);
      continue;
    }
    const start = starts.pop();
    if (!start) {
      lonely.push(token);
      continue;
    }
    start.item.value.pair = tag.pair = count++;
    if (!CONTAINERS.has(meaning)) continue;
    while ((elements.at(-1)?.start ?? -1) > start.start) elements.pop();
    if ((elements.at(-1)?.end ?? 0) <= start.start) elements.push({ start: start.start, end: token.end });
  }
  const isAttached = ({ start }: TagToken): boolean => /[\p{L}\p{N}_]$/u.test(text.slice(Math.max(0, start - 2), start));
  /** Makes text of a tag. Without a message, it is not reported. */
  const reject = (token: TagToken, message: (written: string) => string | null): void => {
    const written = text.slice(token.start, token.end);
    const said = isAttached(token) ? null : message(written);
    Object.assign(token, { item: { display: "inline", value: { type: "text", text: written } } });
    if (said !== null) mistakes.push({ rule: "malformed-command", message: said, suggestion: "Add it, or put the text in backticks if it is no HTML", at: token.start });
  };
  /** Of lists and tables: those that have no end. The parts of these need no report of their own. */
  const broken = new Set<Meaning>();
  for (const token of [...lonely, ...[...open.values()].flat()]) {
    const { name, isEnd, meaning } = token.item.value;
    if (!isEnd) broken.add(meaning);
    reject(token, (written) => (isEnd ? `${written} has no <${name}> before it` : `${written} needs a </${name}>`));
  }
  const inside = new Map<Meaning, number>();
  /** Names of tags that have been rejected here. Their ends need no report either. */
  const rejected = new Set<string>();
  for (const token of tokens) {
    if (!isTagToken(token)) continue;
    const { name, meaning, isEnd } = token.item.value;
    const around = AROUND[meaning];
    if (!around) {
      if (CONTAINERS.has(meaning)) inside.set(meaning, (inside.get(meaning) ?? 0) + (isEnd ? -1 : 1));
      continue;
    }
    if ((inside.get(around.meaning) ?? 0) > 0 || (meaning === "item" && (isEnd || !isAttached(token)))) continue;
    const isKnown = broken.has(around.meaning) || (isEnd && rejected.has(name));
    rejected.add(name);
    reject(token, (written) => (isKnown ? null : `${written} needs a <${around.name}> around it`));
  }
  return elements;
}

/** The HTML element that things are being put into. */
interface Frame {
  tag: Tag;
  children: (Block | Frame)[];
}

/** A style such as `<b>` that is open. */
interface Style {
  tag: Tag;
  children: Inline[];
}

/** Only other tags have a meaning right inside these, so a place that they name is in the first of those. */
const HOLDERS: ReadonlySet<Meaning> = new Set(["list", "definitions", "table", "part", "row"]);

const isFrame = (child: Block | Frame): child is Frame => !("type" in child);
const isMeaning = (child: Block | Frame, ...meanings: Meaning[]): child is Frame => isFrame(child) && meanings.includes(child.tag.meaning);

/** What is open around an element whose end may be left out: a new one of the first ends it, but not one beyond the others. */
const ENDS: Partial<Record<Meaning, { ended: Meaning[]; within: Meaning[] }>> = {
  item: { ended: ["item"], within: ["list"] },
  term: { ended: ["term", "description"], within: ["definitions"] },
  description: { ended: ["term", "description"], within: ["definitions"] },
  cell: { ended: ["cell"], within: ["row", "table"] },
  row: { ended: ["row"], within: ["table"] },
  part: { ended: ["row"], within: ["table"] },
};

/** Puts the things in a part of a comment, one after the other, into a tree. */
export class TreeBuilder {
  readonly #root: Frame = { tag: { name: "", meaning: "division", isEnd: false, attributes: NO_ATTRIBUTES, pair: null }, children: [] };
  readonly #frames: Frame[] = [this.#root];
  #inlines: Inline[] = [];
  #styles: Style[] = [];
  /** Names of places that `HOLDERS` have. */
  #waiting: string[] = [];
  /** Pairs whose end is here too, and not only inside something else such as the emphasis of Markdown. */
  readonly #ends: ReadonlySet<number | null>;
  readonly #depth: number;

  /** @param depth How many elements may be inside each other. Tags of more are left out, but nothing in them. */
  constructor(items: Iterable<Item>, depth: number) {
    const ends = new Set<number | null>();
    for (const item of items) if (item.display === "tag" && item.value.isEnd) ends.add(item.value.pair);
    ends.delete(null);
    this.#ends = ends;
    this.#depth = depth;
  }

  add(item: Item): void {
    if (item.display === "inline") this.#say(item.value);
    else if (item.display === "block") this.block(item.value);
    else this.#tag(item.value);
  }

  block(block: Block): void {
    this.endParagraph();
    this.#frame.children.push(block);
  }

  /** The end of a paragraph of Markdown. Styles go on only if they end later. */
  endParagraph(): void {
    const styles = [...this.#styles];
    this.#endStyles(0);
    const children = tidy(this.#inlines);
    this.#inlines = [];
    if (children.length > 0) this.#frame.children.push({ type: "paragraph", children });
    for (const { tag } of styles) if (this.#ends.has(tag.pair)) this.#styles.push({ tag, children: [] });
  }

  blocks(): Block[] {
    this.#placeWaiting();
    this.endParagraph();
    return this.#root.children.flatMap(toBlocks);
  }

  /** For places that can't contain blocks. */
  inlines(): Inline[] {
    this.#placeWaiting();
    this.#endStyles(0);
    return tidy([...this.#root.children.flatMap(toBlocks), { type: "paragraph" as const, children: this.#inlines }].flatMap(flat));
  }

  get #frame(): Frame {
    return this.#frames.at(-1) as Frame;
  }

  #say(inline: Inline): void {
    (this.#styles.at(-1)?.children ?? this.#inlines).push(inline);
  }

  /** Ends all styles from this one on. */
  #endStyles(from: number): void {
    while (this.#styles.length > from) {
      const { tag, children } = this.#styles.pop() as Style;
      for (const inline of styled(tag, tidy(children, false))) this.#say(inline);
    }
  }

  #tag(tag: Tag): void {
    const { meaning, isEnd, attributes, pair } = tag;
    const id = isEnd ? undefined : (attributes.get("id") ?? attributes.get("name"));
    if (STYLES.has(meaning)) {
      if (id !== undefined) this.#anchor(id);
      if (!isEnd) {
        if (this.#styles.length < this.#depth) this.#styles.push({ tag, children: [] });
        return;
      }
      const at = this.#styles.findIndex((style) => style.tag.pair === pair);
      if (at < 0) return;
      // As in `<b><i></b></i>`, others go on.
      const others = this.#styles.slice(at + 1).map((style) => style.tag);
      this.#endStyles(at);
      for (const other of others) this.#styles.push({ tag: other, children: [] });
      return;
    }
    switch (meaning) {
      case "break":
        this.#say({ type: "break" });
        return;
      case "image":
        this.#image(attributes);
        return;
      case "paragraph":
        this.endParagraph();
        break;
      case "rule":
        if (!isEnd) this.block({ type: "rule" });
        return;
      default:
        this.endParagraph();
        if (isEnd) this.#close(tag);
        else this.#open(tag);
    }
    if (id !== undefined && HOLDERS.has(meaning)) {
      this.#waiting.push(id);
      return;
    }
    if (!isEnd && !HOLDERS.has(meaning)) this.#placeWaiting();
    if (id !== undefined) this.#anchor(id);
  }

  #open(tag: Tag): void {
    const { meaning } = tag;
    const rule = ENDS[meaning];
    if (rule) {
      const { ended, within } = rule;
      const around = this.#frames.findLastIndex((frame) => within.includes(frame.tag.meaning));
      const at = this.#frames.findIndex((frame, index) => index > around && ended.includes(frame.tag.meaning));
      if (at > 0) this.#frames.length = at;
      if (around < 0) {
        // Of a list whose start is in another part of the comment. A row without a table is only text.
        if (meaning !== "item" && meaning !== "term" && meaning !== "description") return;
        this.#push(readTag(meaning === "item" ? "ul" : "dl", false, "") as Tag);
      }
    }
    if (meaning !== "part") this.#push(tag);
  }

  #push(tag: Tag): void {
    if (this.#frames.length > this.#depth) return;
    const frame: Frame = { tag, children: [] };
    this.#frame.children.push(frame);
    this.#frames.push(frame);
  }

  #close({ name, meaning, pair }: Tag): void {
    const around = this.#frames.findLastIndex((frame) => ENDS[meaning]?.within.includes(frame.tag.meaning) ?? false);
    const at = this.#frames.findLastIndex((frame, index) => index > around && (pair === null || frame.tag.pair === null ? frame.tag.name === name : frame.tag.pair === pair));
    if (at > 0) this.#frames.length = at;
  }

  #placeWaiting(): void {
    for (const id of this.#waiting) this.#anchor(id);
    this.#waiting = [];
  }

  #anchor(id: string): void {
    if (/^\S+$/.test(id)) this.#say({ type: "anchor", id });
  }

  #image(attributes: ReadonlyMap<string, string>): void {
    const url = attributes.get("src") ?? "";
    const alt = attributes.get("alt") ?? "";
    if (url === "") {
      this.#say({ type: "text", text: alt });
      return;
    }
    const width = lengthOf(attributes.get("width"));
    this.#say({ type: "image", url, alt, title: attributes.get("title") || null, ...(width === null ? {} : { width }) });
  }
}

/** A width that CSS understands too: pixels, or a part of the place that there is. Null for others. */
export function lengthOf(written: string | undefined): string | null {
  const [, number, unit] = /^(\d{1,5}(?:\.\d+)?)(px|%)?$/.exec(written ?? "") ?? [];
  return number === undefined || Number(number) === 0 ? null : `${number}${unit ?? "px"}`;
}

function styled({ meaning, attributes }: Tag, children: Inline[]): Inline[] {
  if (children.length === 0) return [];
  switch (meaning) {
    case "strong": case "emphasis": case "strikethrough": case "subscript": case "superscript":
      return [{ type: meaning, children }];
    default: {
      const url = attributes.get("href");
      return url === undefined ? children : [{ type: "link", url, title: attributes.get("title") || null, children }];
    }
  }
}

const paragraph = (children: Inline[]): Block => ({ type: "paragraph", children });

/** The blocks that something stands for. */
function toBlocks(child: Block | Frame): Block[] {
  if (!isFrame(child)) return [child];
  const { tag: { name, meaning, attributes }, children } = child;
  switch (meaning) {
    case "list": {
      const items: Block[][] = [];
      for (const inner of children) {
        // What stands in no item belongs to the one before it.
        if (isMeaning(inner, "item") || items.length === 0) items.push(toBlocks(inner));
        else items.at(-1)?.push(...toBlocks(inner));
      }
      const start = Number(/^\d{1,9}$/.exec(attributes.get("start") ?? "")?.[0] ?? 1);
      return items.length === 0 ? [] : [{ type: "list", ordered: name === "ol", start, items }];
    }
    case "definitions": {
      const items: Block[][] = [];
      for (const inner of children) {
        const blocks = toBlocks(inner);
        if (isMeaning(inner, "term")) {
          const term = tidy(blocks.flatMap(flat));
          items.push(term.length === 0 ? [] : [paragraph([{ type: "strong", children: term }])]);
        } else if (items.length === 0) items.push(blocks);
        else items.at(-1)?.push(...blocks);
      }
      return items.length === 0 ? [] : [{ type: "list", ordered: false, start: 1, items }];
    }
    case "table":
      return toTable(children);
    case "quote": {
      const blocks = children.flatMap(toBlocks);
      return blocks.length === 0 ? [] : [{ type: "quote", children: blocks }];
    }
    case "heading": {
      const content = tidy(children.flatMap(toBlocks).flatMap(flat));
      return content.length === 0 ? [] : [{ type: "heading", level: Number(name.slice(1)), children: content }];
    }
    default:
      return children.flatMap(toBlocks);
  }
}

type Table = Extract<Block, { type: "table" }>;

function toTable(children: (Block | Frame)[]): Block[] {
  const captions = children.filter((child) => isMeaning(child, "caption")).flatMap(toBlocks).flatMap(flat);
  const rows: { cells: Inline[][]; frames: (Frame | null)[] }[] = [];
  const add = (inner: Block | Frame, isNew: boolean): void => {
    if (isNew || rows.length === 0) rows.push({ cells: [], frames: [] });
    const { cells, frames } = rows.at(-1) as (typeof rows)[number];
    cells.push(tidy(toBlocks(inner).flatMap(flat)));
    frames.push(isFrame(inner) ? inner : null);
  };
  for (const child of children) {
    if (isMeaning(child, "caption")) continue;
    if (!isMeaning(child, "row")) {
      add(child, !isMeaning(child, "cell"));
      continue;
    }
    child.children.forEach((inner, index) => add(inner, index === 0));
  }
  const [first] = rows;
  if (!first) return captions.length === 0 ? [] : [paragraph(tidy(captions))];
  const hasHeader = first.frames.every((frame) => frame?.tag.name === "th");
  const spans: NonNullable<Table["spans"]> = [];
  const align: Table["align"] = [];
  rows.forEach(({ frames }, row) => {
    let column = 0;
    frames.forEach((frame, cell) => {
      const number = (name: string): number => Math.min(100, Number(/^\d{1,4}$/.exec(frame?.tag.attributes.get(name) ?? "")?.[0] ?? 1)) || 1;
      const [columns, down] = [number("colspan"), number("rowspan")];
      const place = frame?.tag.attributes.get("align")?.toLowerCase();
      while (align.length <= column) align.push(null);
      // One heading over several columns says nothing about them.
      if (columns === 1 && (place === "left" || place === "right" || place === "center")) align[column] ??= place;
      if (columns > 1 || down > 1) spans.push({ row: row + (hasHeader ? 0 : 1), cell, columns, rows: down });
      column += columns;
    });
  });
  const cells = rows.map((row) => row.cells);
  return [{
    type: "table", align, header: hasHeader ? first.cells : [], rows: hasHeader ? cells.slice(1) : cells,
    ...(captions.length > 0 ? { caption: tidy(captions) } : {}), ...(spans.length > 0 ? { spans } : {}),
  }];
}

/** A block as text, for places that can hold nothing else, such as the cells of a table. */
export function flat(block: Block, index = 0): Inline[] {
  return [...(index > 0 ? [{ type: "break" as const }] : []), ...content(block)];
}

export function content(block: Block): Inline[] {
  const lines = (list: readonly Block[]): Inline[] => list.flatMap(flat);
  switch (block.type) {
    case "paragraph":
      return block.children;
    case "heading":
      return [{ type: "strong", children: block.children }];
    case "math":
      return [{ type: "math", tex: adaptFormula(block.tex, false) }];
    case "code": case "verbatim":
      return [{ type: "code", text: block.text, ref: null }];
    case "snippet":
      return [{ type: "unknown-command", text: `@snippet ${block.file}${block.tag === null ? "" : ` ${block.tag}`}` }];
    case "html":
      return [{ type: "html", html: block.html }];
    case "figure":
      return [...block.children, ...(block.caption === null ? [] : [{ type: "break" as const }, { type: "text" as const, text: block.caption }])];
    case "list":
      return block.items.flatMap((item, index) => [...(index > 0 ? [{ type: "break" as const }] : []), { type: "text" as const, text: "• " }, ...lines(item)]);
    case "table":
      return [...(block.caption ? [block.caption] : []), ...[block.header, ...block.rows].map((row) => row.flatMap((cell) => [...cell, { type: "text" as const, text: " " }]))]
        .filter((row) => row.length > 0).flatMap((row, index) => [...(index > 0 ? [{ type: "break" as const }] : []), ...row]);
    // Notes are never inside of anything that ends up here: commands such as `@note` end what is around them.
    case "quote": case "note":
      return lines(block.children);
    case "rule":
      return [];
  }
}

/** Joins neighbouring texts, turns line breaks into spaces and removes spaces at both ends, unless something is next to them. */
export function tidy(inlines: Inline[], isWhole = true): Inline[] {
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
      if (isWhole && index === 0) text = text.trimStart();
      if (isWhole && index === result.length - 1) text = text.trimEnd();
      return { ...inline, text };
    })
    .filter((inline) => inline.type !== "text" || inline.text !== "");
}
