/** Mistakes in the options, in words for people who don't know Zod. */
import type { z } from "zod";

type Issue = z.core.$ZodIssue;
type Path = readonly PropertyKey[];

/** `theme.colors.light.accent` and `headers[0]`, as in the config file. */
const nameOf = (path: Path): string =>
  path.map((part, at) => (typeof part === "number" ? `[${part}]` : at === 0 ? String(part) : `.${String(part)}`)).join("");

/** The options in here with those inside them. Defaults are wrapped around the objects that have them. */
function optionsIn(schema: unknown, path: string[] = []): string[][] {
  const { shape, def } = schema as { shape?: Record<string, unknown>; def: { innerType?: unknown } };
  if (def.innerType !== undefined) return optionsIn(def.innerType, path);
  return Object.entries(shape ?? {}).flatMap(([name, inner]) => [[...path, name], ...optionsIn(inner, [...path, name])]);
}

/** How many letters have to be added, left out or replaced to get from one word to the other. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, at) => at);
  for (const [i, letter] of a.split("").entries()) {
    const next = [i + 1];
    for (const [j, other] of b.split("").entries()) {
      next.push(Math.min((row[j] as number) + (letter === other ? 0 : 1), (row[j + 1] as number) + 1, (next[j] as number) + 1));
    }
    row = next;
  }
  return row[b.length] as number;
}

/** The option that someone may have meant: one with nearly the same name, or one with this very name in another place. */
function meant(path: Path, known: string[][]): string | null {
  const name = String(path.at(-1));
  const beside = known.filter((one) => nameOf(one.slice(0, -1)) === nameOf(path.slice(0, -1)));
  let found = known.find((one) => one.at(-1) === name);
  // The nearest first. Capitals count too little to be a mistake of their own.
  for (let far = 0; !found && far <= Math.max(1, Math.floor(name.length / 3)); far++) {
    found = beside.find((one) => distance(name.toLowerCase(), (one.at(-1) as string).toLowerCase()) === far);
  }
  return found ? nameOf(found) : null;
}

const list = (words: string[]): string => [words.slice(0, -1).join(", "), words.at(-1)].filter(Boolean).join(" or ");
/** All that `optionsSchema` has. */
const TYPES: Record<string, string> = { array: "a list", object: "an object", record: "an object", boolean: "true or false", string: "text in quotes" };

/** What a value can be. Empty if the message of the issue says it. */
function expected(issue: Issue): string[] {
  switch (issue.code) {
    case "invalid_type": return [TYPES[issue.expected] as string];
    case "invalid_value": return issue.values.map((value) => JSON.stringify(value));
    case "invalid_union": return issue.errors.flat().flatMap(expected);
    default: return [];
  }
}

/**
 * One line for each mistake.
 *
 * @param input What was checked, to tell a missing option from a wrong one.
 */
export function explainOptions({ issues }: z.core.$ZodError, schema: z.ZodType, input: unknown): string[] {
  const known = optionsIn(schema);
  const valueAt = (path: Path): unknown => path.reduce<unknown>((value, key) => (value as Record<PropertyKey, unknown>)[key], input);
  const guessed = new Set<string>();
  const unknown = issues.flatMap((issue) => (issue.code !== "unrecognized_keys" ? [] : issue.keys.map((key) => {
    const path = [...issue.path, key];
    const guess = meant(path, known);
    if (guess !== null) guessed.add(guess);
    return `\`${nameOf(path)}\` is not an option${guess === null ? "" : `. Did you mean \`${guess}\`?`}`;
  })));
  const wrong = issues.flatMap((issue): string[] => {
    if (issue.code === "unrecognized_keys") return [];
    const name = issue.path.length === 0 ? "The argument" : `\`${nameOf(issue.path)}\``;
    const value = valueAt(issue.path);
    // Someone who has misspelled it hasn't forgotten it.
    if (value === undefined && issue.path.length > 0) return guessed.has(nameOf(issue.path)) ? [] : [`${name} is missing`];
    if (issue.code === "too_small") return [`${name} is empty`];
    const wanted = expected(issue);
    const shown = value === undefined ? "undefined" : JSON.stringify(value);
    return [`${name} is ${shown}${wanted.length === 0 ? `. ${issue.message}` : `, but has to be ${list(wanted)}`}`];
  });
  return [...unknown, ...wrong];
}
