/** Walks through documentation, and lists by key. */
import type { Block, Documentation, Inline, Model } from "../model.ts";

/** Adds to the list of a key. */
export function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export interface Change {
  /** Replaces a node. Its children have been replaced already. `inLink` is true inside a link. */
  inline?: (node: Inline, inLink: boolean) => Inline[];
  /** Replaces a block without children, such as code. */
  block?: (node: Block) => Block;
}

export function changeInlines(nodes: readonly Inline[], change: Change, inLink = false): Inline[] {
  return nodes.flatMap((node) => {
    const inner = inLink || node.type === "link" || node.type === "symbol";
    const changed = "children" in node ? { ...node, children: changeInlines(node.children, change, inner) } : node;
    return change.inline ? change.inline(changed, inLink) : [changed];
  });
}

export function changeBlocks(blocks: readonly Block[], change: Change): Block[] {
  const inlines = (nodes: readonly Inline[]): Inline[] => changeInlines(nodes, change);
  return blocks.map((block): Block => {
    switch (block.type) {
      case "paragraph":
      case "heading":
      case "figure":
        return { ...block, children: inlines(block.children) };
      case "list":
        return { ...block, items: block.items.map((item) => changeBlocks(item, change)) };
      case "table":
        return { ...block, header: block.header.map(inlines), rows: block.rows.map((row) => row.map(inlines)), ...(block.caption ? { caption: inlines(block.caption) } : {}) };
      case "quote":
        return { ...block, children: changeBlocks(block.children, change) };
      case "note":
        return { ...block, title: block.title && inlines(block.title), children: changeBlocks(block.children, change) };
      default:
        return change.block ? change.block(block) : block;
    }
  });
}

/** A copy with changes in all texts. */
export function changeDocs(docs: Documentation, change: Change): Documentation {
  const blocks = (list: readonly Block[]): Block[] => changeBlocks(list, change);
  const described = <T extends { description: Block[] }>(item: T): T => ({ ...item, description: blocks(item.description) });
  return {
    ...docs,
    brief: changeInlines(docs.brief, change),
    body: blocks(docs.body),
    params: docs.params.map(described),
    tparams: docs.tparams.map(described),
    returns: docs.returns && described(docs.returns),
    retvals: docs.retvals.map(described),
    throws: docs.throws.map(described),
  };
}

/** A copy of the model with changes in all documentation. */
export function changeEach(model: Model, change: (docs: Documentation) => Documentation): Model {
  const one = (docs: Documentation | null): Documentation | null => docs && change(docs);
  const each = <T extends { docs: Documentation | null }>(items: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(items).map(([key, item]) => [key, { ...item, docs: one(item.docs) }]));
  const symbols = Object.fromEntries(Object.entries(each(model.symbols)).map(([id, symbol]) =>
    [id, {
      ...symbol, requirements: symbol.requirements.map((item) => ({ ...item, docs: one(item.docs) })),
      ...(symbol.usings ? { usings: symbol.usings.map((item) => ({ ...item, docs: one(item.docs) })) } : {}),
    }]));
  return {
    ...model, symbols, files: each(model.files), groups: each(model.groups), namedSections: each(model.namedSections), pages: each(model.pages),
    ...(model.mainPage ? { mainPage: { ...model.mainPage, docs: one(model.mainPage.docs) } } : {}),
  };
}

/** Calls a function for every node, children before parents. */
export function visitDocs(docs: Documentation, visit: { inline?: (node: Inline) => void; block?: (node: Block) => void }): void {
  changeDocs(docs, {
    inline: (node) => {
      visit.inline?.(node);
      return [node];
    },
    block: (node) => {
      visit.block?.(node);
      return node;
    },
  });
}
