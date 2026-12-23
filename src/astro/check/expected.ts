/** What the comments of a page say, so that nothing of it can be missing from the HTML. */
import { formatUnit } from "../../core/comments/units.ts";
import { blockPageOf } from "../outline.ts";
import type { Block, Documentation, Inline, Model, Unit } from "../../core/model.ts";

export interface Said {
  text: string;
  formulas: string[];
  /** Addresses of links and images that the author wrote. */
  urls: string[];
  /** Ids of `@anchor`. */
  anchors: string[];
}

/** Everything in a comment, as text. Formulas are separate, because they look different on the page. */
export function said(docs: Documentation): Said {
  const result: Said = { text: "", formulas: [], urls: [], anchors: [] };
  const say = (text: string): void => void (result.text += text);
  const unit = (value: Unit | null): void => say(value === null ? " " : ` ${value.factors.length === 0 ? "–dimensionless" : formatUnit(value)} `);
  const formula = (tex: string): void => {
    result.formulas.push(tex);
    say(" ");
  };
  const inlines = (nodes: readonly Inline[]): void => {
    for (const node of nodes) {
      switch (node.type) {
        case "text": case "code": case "unknown-command": say(node.text); break;
        case "html": say(node.html); break;
        case "math": formula(node.tex); break;
        case "citation": say(`[${node.number ?? node.key}]`); break;
        case "break": say(" "); break;
        case "anchor": result.anchors.push(node.id); break;
        case "image":
          if (!node.isFile) result.urls.push(node.url);
          else if (node.asset === undefined) say(` ${node.url} `);
          say(` ${node.alt} `);
          break;
        case "link":
          result.urls.push(node.url);
          inlines(node.children);
          break;
        default: inlines(node.children);
      }
    }
  };
  const blocks = (list: readonly Block[]): void => {
    for (const block of list) {
      say(" ");
      switch (block.type) {
        case "paragraph": case "heading": inlines(block.children); break;
        case "list": block.items.forEach(blocks); break;
        case "figure":
          inlines(block.children);
          say(` ${block.caption ?? ""} `);
          break;
        case "table":
          for (const cell of [block.caption ?? [], ...block.header, ...block.rows.flat()]) {
            inlines(cell);
            say(" ");
          }
          break;
        case "math": formula(block.tex); break;
        case "code": case "verbatim": say(block.text); break;
        case "snippet": say(block.text ?? block.file); break;
        case "html": say(block.html); break;
        case "note":
          inlines(block.title ?? []);
          blocks(block.children);
          break;
        case "quote": blocks(block.children); break;
        case "rule": break;
      }
      say(" ");
    }
  };
  inlines(docs.brief);
  unit(docs.unit);
  blocks(docs.body);
  for (const param of [...docs.tparams, ...docs.params]) {
    say(` ${param.names.join(" ")} `);
    blocks(param.description);
    unit(param.unit);
  }
  if (docs.returns) {
    blocks(docs.returns.description);
    unit(docs.returns.unit);
  }
  for (const { value, description } of docs.retvals) {
    say(` ${value} `);
    blocks(description);
  }
  for (const { type, description } of docs.throws) {
    say(` ${type} `);
    blocks(description);
  }
  return result;
}

/** What the page with the references says, as a comment. */
export const referenceDocs = ({ references = [] }: Model): Documentation => ({
  brief: references.flatMap(({ text }): Inline[] => [...text, { type: "text", text: " " }]), unit: null, body: [], params: [], tparams: [], returns: null, retvals: [], throws: [],
  range: { file: "references", start: 0, end: 0, line: 0, column: 0, endLine: 0 },
});

/** The comments that belong on each page, by the key of the page. That of the page that lists everything is empty. */
export function docsByPage(model: Model): Map<string, Documentation[]> {
  const result = new Map(Object.keys(model.pages).map((key) => [key, new Set<Documentation>()]));
  const add = (key: string | undefined, docs: Documentation | null): void => {
    if (docs && key !== undefined) result.get(key)?.add(docs);
  };
  if (model.mainPage?.docs) result.set("", new Set([model.mainPage.docs]));
  const byDocs = new Set<string>();
  for (const page of Object.values(model.pages)) {
    add(page.key, page.docs);
    if (page.namedSection !== null) byDocs.add(page.namedSection);
  }
  for (const symbol of Object.values(model.symbols)) {
    const page = model.placements[symbol.id]?.page;
    // The page has the same comment, but it need not be the same object.
    if (page !== undefined && model.pages[page]?.symbol !== symbol.id) add(page, symbol.docs);
    for (const { docs } of symbol.requirements) add(page, docs);
    for (const using of symbol.usings ?? []) {
      add(page, using.docs);
      if (using.section !== null) add(page, model.namedSections[using.section]?.docs ?? null);
    }
    // A block that is no family is described where its members are.
    const block = symbol.section !== null && !byDocs.has(symbol.section) ? model.namedSections[symbol.section] : undefined;
    if (block) add(blockPageOf(model, symbol)?.key, block.docs);
  }
  return new Map([...result].map(([key, docs]) => [key, [...docs]]));
}

/** Symbols by the key of the page that shows their declaration. */
export function symbolsByPage(model: Model): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const { key, symbol, sections } of Object.values(model.pages)) {
    result.set(key, [...(symbol === null ? [] : [symbol]), ...sections.flatMap((section) => section.symbols)]);
  }
  return result;
}
