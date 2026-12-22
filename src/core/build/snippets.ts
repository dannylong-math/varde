/** `@snippet`: takes a marked region out of an example file, as Doxygen does. Reading the file is up to the caller. */
import type { Block, Documentation, Model, Problem } from "../model.ts";
import { trimCode } from "../comments/commands.ts";
import { changeDocs } from "./tree.ts";

const MARK = /^[^\n]*(?:\/\/[!/]|\/\*[!*]|#|<!--)[ \t]*\[([^\]\n]+)\][^\n]*(?:\n|$(?![^]))/gm;

export interface Snippet {
  text: string;
  /** Where it starts in the file, for a link to it. */
  line: number;
  /** How often the mark with this tag is in the file. Only the first two count. */
  marks: number;
}

/** The lines between the two marks `//! [tag]`, without marks. Without a tag, the whole file. Null if there is no such region. */
export function findSnippet(text: string, tag: string | null): Snippet | null {
  const source = text.replaceAll("\r\n", "\n");
  const name = tag?.replace(/^\[(.*)\]$/, "$1").trim();
  const marks = [...source.matchAll(MARK)].filter(([, found = ""]) => found.trim() === name);
  const [first, second] = marks;
  if (name !== undefined && (!first || !second)) return null;
  const start = first && second ? first.index + first[0].length : 0;
  const region = source.slice(start, second?.index);
  // The first line with something in it, apart from marks.
  const [before] = /^(?:[ \t]*\n)*/.exec(region.replace(MARK, "\n")) as RegExpExecArray;
  const line = (source.slice(0, start) + before).split("\n").length;
  return { text: trimCode(region.replace(MARK, "")), line, marks: marks.length };
}

/** Fills in the text of all `@snippet`s, and reports those that can't be found. `read` returns null for a missing file. */
export function fillSnippets(model: Model, read: (file: string) => string | null): Model {
  const problems = new Map<string, Problem>();
  const fill = <T extends Documentation | null>(docs: T): T => {
    if (!docs) return docs;
    const block = (node: Block): Block => {
      if (node.type !== "snippet") return node;
      const content = read(node.file);
      const text = content === null ? null : (findSnippet(content, node.tag)?.text ?? null);
      if (text !== null) return { ...node, text };
      const { file, line, column } = docs.range;
      const message = content === null ? `There is no example file ${node.file}` : `${node.file} has no region [${String(node.tag)}]`;
      const suggestion = content === null ? "Correct the name, or add its folder to `examples`" : "Mark the region with two lines //! [tag]";
      problems.set(`${file}:${line} ${message}`, { rule: "missing-snippet", severity: "warning", message, suggestion, file, line, column });
      return node;
    };
    return changeDocs(docs, { block }) as T;
  };
  const each = <T extends { docs: Documentation | null }>(items: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(items).map(([key, item]) => [key, { ...item, docs: fill(item.docs) }]));
  const symbols = Object.fromEntries(Object.entries(each(model.symbols)).map(([id, symbol]) =>
    [id, { ...symbol, requirements: symbol.requirements.map((item) => ({ ...item, docs: fill(item.docs) })) }]));
  const filled = {
    ...model, symbols, files: each(model.files), groups: each(model.groups), namedSections: each(model.namedSections), pages: each(model.pages),
  };
  return { ...filled, problems: [...model.problems, ...problems.values()] };
}
