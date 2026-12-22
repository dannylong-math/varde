/** `@snippet`: takes a marked region out of an example file, as Doxygen does. Reading the file is up to the caller. */
import type { Block, Documentation, Model, Problem } from "../model.ts";
import type { SourceRange } from "../raw.ts";
import { trimCode } from "../comments/commands.ts";
import { type Position, positionIn } from "../comments/scan.ts";
import { sortProblems } from "./checks.ts";
import { changeDocs } from "./tree.ts";

const MARK = /^[^\n]*(?:\/\/[!/]|\/\*[!*]|#|<!--)[ \t]*\[([^\]\n]+)\][^\n]*(?:\n|$(?![^]))/gm;

/** The lines between the two marks `//! [tag]`, without marks. Without a tag, the whole file. Null if there is no such region. */
export function extractSnippet(text: string, tag: string | null): string | null {
  const source = text.replaceAll("\r\n", "\n");
  const name = tag?.replace(/^\[(.*)\]$/, "$1").trim();
  const marks = [...source.matchAll(MARK)].filter(([, found = ""]) => found.trim() === name);
  const [first, second] = marks;
  if (name !== undefined && (!first || !second)) return null;
  const region = first && second ? source.slice(first.index + first[0].length, second.index) : source;
  return trimCode(region.replace(MARK, ""));
}

/** Where the command stands in the header. The start of the comment if it is not there, for example when it was copied. */
function placeOf({ file, tag }: Extract<Block, { type: "snippet" }>, { start, end, line, column }: SourceRange, header: string | null): Omit<Position, "offset"> {
  const words = [file, ...(tag === null ? [] : [tag])].map((word) => word.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"));
  const match = new RegExp(`[@\\\\]snippet[ \\t]+${words.join("[ \\t]*")}(?!\\S)`).exec(header?.slice(start, end) ?? "");
  return header !== null && match ? positionIn(header, start + match.index) : { line, column };
}

/**
 * Fills in the text of all `@snippet`s, and reports those that can't be found.
 *
 * @param read Gives the text of an example file or header, or null if there is none.
 */
export function fillSnippets(model: Model, read: (file: string) => string | null): Model {
  const problems = new Map<string, Problem>();
  const fill = <T extends Documentation | null>(docs: T): T => {
    if (!docs) return docs;
    const block = (node: Block): Block => {
      if (node.type !== "snippet") return node;
      const content = read(node.file);
      const text = content === null ? null : extractSnippet(content, node.tag);
      if (text !== null) return { ...node, text };
      const { file } = docs.range;
      const { line, column } = placeOf(node, docs.range, read(file));
      const message = content === null ? `There is no example file ${node.file}` : `${node.file} has no region [${String(node.tag)}]`;
      const suggestion = content === null ? "Correct the name, or add its folder to `examples`" : "Mark the region with two lines //! [tag]";
      problems.set(`${file}:${line}:${column} ${message}`, { rule: "missing-snippet", severity: "warning", message, suggestion, file, line, column });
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
  return { ...filled, problems: sortProblems([...model.problems, ...problems.values()], Object.keys(model.files)) };
}
