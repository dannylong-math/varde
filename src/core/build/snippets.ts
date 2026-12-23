/** `@snippet`: takes a marked region out of an example file, as Doxygen does. Reading the file is up to the caller. */
import type { Block, Documentation, Model, Problem } from "../model.ts";
import type { SourceRange } from "../raw.ts";
import { trimCode } from "../comments/commands.ts";
import { type Position, positionIn } from "../comments/scan.ts";
import { sortProblems } from "./checks.ts";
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

/** What is wrong when a tag is used again, and what to do. */
const tooManyMarks = (file: string, tag: string, marks: number): [message: string, suggestion: string] =>
  [`${file} has the mark [${tag.replace(/^\[(.*)\]$/, "$1")}] ${marks} times, and only the lines between the first two are shown`, "Give each region a name of its own"];

/** Where the command stands in the header. The start of the comment if it is not there, for example when it was copied. */
function placeOf({ file, tag }: Extract<Block, { type: "snippet" }>, { start, end, line, column }: SourceRange, header: string | null): Omit<Position, "offset"> {
  const words = [file, ...(tag === null ? [] : [tag])].map((word) => word.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"));
  const match = new RegExp(`[@\\\\]snippet[ \\t]+${words.join("[ \\t]*")}(?!\\S)`).exec(header?.slice(start, end) ?? "");
  return header !== null && match ? positionIn(header, start + match.index) : { line, column };
}

/** What to say about an example file that can't be shown. `outside` is the folder that `examples` lacks, if the file exists. */
export const missingExample = (file: string, outside: string | null): Pick<Problem, "message" | "suggestion"> =>
  outside === null
    ? { message: `There is no example file ${file}`, suggestion: "Correct the name, or add its folder to `examples`" }
    : { message: `The example file ${file} exists, but its folder is not among \`examples\``, suggestion: `Add "${outside}" to the option \`examples\`, as in examples: ["${outside}"]` };

/**
 * Fills in the text of all `@snippet`s, and reports those that can't be found.
 *
 * @param read Gives the text of an example file, or null if there is none. For one that may not be shown, its folder.
 * @param headers The text of each header and comment file, by path, to find where a command stands.
 */
export function fillSnippets(model: Model, read: (file: string) => string | { outside: string } | null, headers: ReadonlyMap<string, string>): Model {
  const problems = new Map<string, Problem>();
  const fill = <T extends Documentation | null>(docs: T): T => {
    if (!docs) return docs;
    const block = (node: Block): Block => {
      if (node.type !== "snippet") return node;
      const content = read(node.file);
      const found = typeof content === "string" ? findSnippet(content, node.tag) : null;
      const { file } = docs.range;
      const { line, column } = placeOf(node, docs.range, headers.get(file) ?? null);
      const report = ({ message, suggestion }: Pick<Problem, "message" | "suggestion">): unknown =>
        problems.set(`${file}:${line}:${column} ${message}`, { rule: "missing-snippet", severity: "warning", message, suggestion, file, line, column });
      if (found) {
        if (found.marks > 2) {
          const [message, suggestion] = tooManyMarks(node.file, node.tag as string, found.marks);
          report({ message, suggestion });
        }
        return { ...node, text: found.text };
      }
      report(typeof content === "string"
        ? { message: `${node.file} has no region [${String(node.tag)}]`, suggestion: "Mark the region with two lines //! [tag]" }
        : missingExample(node.file, content?.outside ?? null));
      return node;
    };
    return changeDocs(docs, { block }) as T;
  };
  const each = <T extends { docs: Documentation | null }>(items: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(items).map(([key, item]) => [key, { ...item, docs: fill(item.docs) }]));
  const symbols = Object.fromEntries(Object.entries(each(model.symbols)).map(([id, symbol]) =>
    [id, {
      ...symbol, requirements: symbol.requirements.map((item) => ({ ...item, docs: fill(item.docs) })),
      ...(symbol.usings ? { usings: symbol.usings.map((item) => ({ ...item, docs: fill(item.docs) })) } : {}),
    }]));
  const filled = {
    ...model, symbols, files: each(model.files), groups: each(model.groups), namedSections: each(model.namedSections), pages: each(model.pages),
    ...(model.mainPage ? { mainPage: { ...model.mainPage, docs: fill(model.mainPage.docs) } } : {}),
  };
  return { ...filled, problems: sortProblems([...model.problems, ...problems.values()], Object.keys(model.files)) };
}
