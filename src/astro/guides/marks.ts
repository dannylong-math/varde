/**
 * What the Markdown plugin leaves in the HTML of a guide, for the middleware to finish.
 *
 * Astro keeps the HTML of a guide until the guide itself changes, also between builds. So nothing that depends on the
 * headers can be in it, or links would lead to where a symbol used to be. And a mistake that was only reported while
 * Markdown is read would be forgotten in the next build.
 */
import type { Problem } from "../../core/model.ts";

/** On a link to a C++ name. */
export const LINK = "data-varde-link";
/** On something that can't be shown as it was meant. */
export const PROBLEM = "data-varde-problem";
/** On the components in MDX: where they are, as `line:column:file`. */
export const PLACE = "data-varde-at";

/** Changes when what the plugin makes of the same guide does, so that Astro reads all guides again. */
export const FORMAT = 3;

export interface Position {
  file: string | null;
  line: number;
  column: number;
}

export interface LinkMark extends Position {
  name: string;
  /** Inline code, and not something that its author has written as a link. */
  isGuess: boolean;
}

export const writeLink = ({ name, isGuess, file, line, column }: LinkMark): string => JSON.stringify([name, isGuess, file, line, column]);
export function readLink(text: string): LinkMark {
  const [name, isGuess, file, line, column] = JSON.parse(text) as [string, boolean, string | null, number, number];
  return { name, isGuess, file, line, column };
}

export const writeProblems = (...problems: Problem[]): string => JSON.stringify(problems);
export const readProblems = (text: string): Problem[] => JSON.parse(text) as Problem[];

export const writePlace = ({ file, line, column }: Position): string => `${line}:${column}:${file ?? ""}`;
export function readPlace(text: string | undefined): Position {
  const [, line = "0", column = "0", file = ""] = /^(\d+):(\d+):(.*)$/s.exec(text ?? "") ?? [];
  return { file: file || null, line: Number(line), column: Number(column) };
}
