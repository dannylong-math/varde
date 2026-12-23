/** What comments name that is in other files: pictures and the entries of a bibliography. Reading them is up to the caller. */
import { describeEntry, type Entry, sortKeyOf } from "../bibtex.ts";
import type { Documentation, Image, Model, Problem, Reference, RuleName } from "../model.ts";
import { sortProblems } from "./checks.ts";
import { placeIn } from "./snippets.ts";
import { changeDocs, changeEach, visitDocs } from "./tree.ts";

/** Path of the page with the references, below the route. */
export const REFERENCES = "references";

/** A picture that was found: what it is called on the site, and its size if that is known. */
export interface Picture {
  asset: string;
  size: [number, number] | null;
}

export interface Files {
  /** Null if there is none with that name. For one that may not be shown, its folder. */
  picture: (file: string) => Picture | { outside: string } | { wrong: string } | null;
  /** Null without the option `comments.bibliography`. */
  bibliography: ReadonlyMap<string, Entry> | null;
}

/** Everything in the model that has documentation, once. */
function documented({ symbols, groups, namedSections, files, pages }: Model): Documentation[] {
  const others: { docs: Documentation | null }[] = [groups, namedSections, files, pages].flatMap((all) => Object.values<{ docs: Documentation | null }>(all));
  const all = [...Object.values(symbols).flatMap(({ docs, requirements }) => [docs, ...requirements.map((one) => one.docs)]), ...others.map(({ docs }) => docs)];
  return all.filter((docs) => docs !== null);
}

/**
 * Finds the pictures of `@image` and gives the citations their numbers, and reports what does not exist.
 *
 * @param headers The text of each header and comment file, by path, to find where a command stands.
 */
export function fillFiles(model: Model, { picture, bibliography }: Files, headers: ReadonlyMap<string, string>): Model {
  const cited = new Set<string>();
  const affected = new Set<Documentation>();
  for (const docs of documented(model)) {
    visitDocs(docs, {
      inline: (node) => {
        if (node.type === "citation") cited.add(node.key);
        if (node.type === "citation" || (node.type === "image" && node.isFile)) affected.add(docs);
      },
    });
  }
  if (affected.size === 0) return model;

  const entries = [...cited].flatMap((key) => bibliography?.get(key) ?? []).map((entry) => ({ entry, order: sortKeyOf(entry) }));
  entries.sort((a, b) => (a.order < b.order ? -1 : 1));
  const references = entries.map(({ entry }, index): Reference => ({ key: entry.key, number: index + 1, text: describeEntry(entry) }));
  const numbers = new Map(references.map(({ key, number }) => [key, number]));

  const problems = new Map<string, Problem>();
  const filled = changeEach(model, (docs) => {
    if (!affected.has(docs)) return docs;
    const { file } = docs.range;
    const report = (rule: RuleName, command: string, name: string, message: string, suggestion: string): void => {
      const { line, column } = placeIn(docs.range, headers.get(file) ?? null, command, [name]);
      problems.set(`${file}:${line}:${column} ${message}`, { rule, severity: "warning", message, suggestion, file, line, column });
    };
    const fillPicture = (node: Image): Image => {
      const found = picture(node.url);
      if (found && "asset" in found) return { ...node, asset: found.asset, ...(found.size ? { size: found.size } : {}) };
      const [message, suggestion] =
        found === null ? [`There is no picture ${node.url}`, "Correct the name, or add its folder to `comments.images`"]
        : "wrong" in found ? [`${node.url} can't be shown: ${found.wrong}`, "Use a PNG, JPEG, GIF, WebP, AVIF or SVG file"]
        : [`The picture ${node.url} exists, but its folder is not among \`comments.images\``, `Add "${found.outside}" to the option \`comments.images\``];
      report("missing-image", "image(?:\\{[^}]*\\})?[ \\t]+\\w+", node.url, message, suggestion);
      return node;
    };
    return changeDocs(docs, {
      inline: (node) => {
        if (node.type === "image" && node.isFile) return [fillPicture(node)];
        if (node.type !== "citation") return [node];
        const number = numbers.get(node.key) ?? null;
        if (number === null) {
          report("unresolved-link", "cite", node.key, `The bibliography has no entry ${node.key}`, bibliography ? "Correct the key, or add the entry" : "Name the BibTeX file in the option `comments.bibliography`");
        }
        return [{ ...node, number }];
      },
    });
  });
  return { ...filled, ...(references.length > 0 ? { references } : {}), problems: sortProblems([...model.problems, ...problems.values()], Object.keys(model.files)) };
}
