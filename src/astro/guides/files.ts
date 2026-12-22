/** The part of the guides that needs the disk or Sätteri. The pages reach it through `Run`, so that Vite never sees it. */
import { readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { readMentions } from "../../core/comments/markdown.ts";
import type { Mention } from "../../core/guides/mentions.ts";
import type { ResolvedOptions } from "../../core/options.ts";
import { examplePaths, firstFile, outsideExample } from "../../load/examples.ts";
import type { OutsideExample } from "../../load/examples.ts";
import { sourceLinks } from "../../load/repository.ts";
import { linesBefore } from "./lines.ts";

type WithoutNode<T> = T extends unknown ? Omit<T, "node"> : never;
/** Plain data. The line is that in the file. */
export type GuideMention = WithoutNode<Mention>;

/** @param path The file that `body` comes from. */
export function readGuide(body: string, path: string, math: boolean): GuideMention[] {
  let mentions: Mention[];
  try {
    mentions = readMentions(body, { isMdx: path.endsWith(".mdx"), math });
  } catch {
    // Astro can't read it either, and says where the mistake is.
    return [];
  }
  const before = linesBefore(path, body);
  return mentions.map(({ node: _node, ...mention }) => ({ ...mention, line: mention.line + before }));
}

export interface Example {
  text: string;
  /** Its address in the repository, with `{line}` in it. Null when it isn't in the one of the headers. */
  url: string | null;
}

/** @param headers Paths of the headers: `repo` is about the repository that they are in. */
export function readExample(file: string, { options, root, headers }: { options: ResolvedOptions; root: string; headers: readonly string[] }): Example | OutsideExample | null {
  const path = firstFile(examplePaths(options, root, file));
  if (path === null) return outsideExample(options, root, file);
  const own = relative(root, resolve(path)).replaceAll(sep, "/");
  const { urls } = sourceLinks([...headers, own], root, options);
  return { text: readFileSync(path, "utf8"), url: urls[own] ?? null };
}
