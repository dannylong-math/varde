/** Reads BibTeX, as far as a list of references needs it. What it can't make sense of is skipped. */
import type { Inline } from "./model.ts";

/** An entry: its fields by their names in lower case, as they are written. */
export interface Entry {
  key: string;
  type: string;
  fields: ReadonlyMap<string, string>;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The entries by key. As in BibTeX, the first of several with the same key counts. */
export function readBibliography(text: string): Map<string, Entry> {
  const entries = new Map<string, Entry>();
  const strings = new Map(MONTHS.map((name) => [name.slice(0, 3).toLowerCase(), name]));
  let pos = 0;
  const take = (pattern: RegExp): string | null => {
    pattern.lastIndex = pos;
    const match = pattern.exec(text);
    if (match) pos = pattern.lastIndex;
    return match?.[1] ?? null;
  };
  /**
   * A text in braces or quotes, a number or the name of a `@string`. Several can be joined with `#`. Null for one without
   * an end, of which nothing is read, so that it does not hide the entries after it.
   */
  const readValue = (): string | null => {
    let value = "";
    do {
      const mark = take(/\s*(["{]|[^\s,#"{}()=]+)/y);
      if (mark === null) return null;
      if (mark !== '"' && mark !== "{") {
        value += strings.get(mark.toLowerCase()) ?? mark;
        continue;
      }
      const start = pos;
      for (let depth = 0; ; pos++) {
        const char = text[pos];
        if (char === undefined) {
          pos = start;
          return null;
        }
        if (char === "\\") pos++;
        else if (depth === 0 && char === (mark === "{" ? "}" : mark)) break;
        else if (char === "{") depth++;
        else if (char === "}") depth--;
      }
      value += text.slice(start, pos++);
    } while (take(/\s*(#)/y) !== null);
    return value;
  };
  const readFields = (): Map<string, string> => {
    const fields = new Map<string, string>();
    for (let name = take(/[\s,]*([^\s,={}()"#%]+)\s*=/y); name !== null; name = take(/[\s,]*([^\s,={}()"#%]+)\s*=/y)) {
      const value = readValue();
      if (value === null) break;
      fields.set(name.toLowerCase(), value);
    }
    return fields;
  };
  for (let type = take(/@[ \t]*(\w+)\s*[{(]/g); type !== null; type = take(/@[ \t]*(\w+)\s*[{(]/g)) {
    const kind = type.toLowerCase();
    if (kind === "comment" || kind === "preamble") continue;
    if (kind === "string") {
      for (const [name, value] of readFields()) strings.set(name, value);
      continue;
    }
    const key = take(/\s*([^\s,{}()="]+)\s*(?=[,})])/y);
    if (key === null) continue;
    const fields = readFields();
    if (!entries.has(key)) entries.set(key, { key, type: kind, fields });
  }
  return entries;
}

const ACCENTS: Record<string, string> = {
  "`": "\u0300", "'": "\u0301", "^": "\u0302", "~": "\u0303", "=": "\u0304", u: "\u0306", ".": "\u0307", '"': "\u0308", r: "\u030a", H: "\u030b", v: "\u030c", c: "\u0327", k: "\u0328",
};
/** Commands for other fonts, which count from there on. */
const FONTS = "em|it|bf|rm|sc|sf|sl|tt|bfseries|itshape|mdseries|normalfont|rmfamily|scshape|sffamily|slshape|ttfamily|upshape";
const LETTERS = new Map(Object.entries({
  ss: "ß", o: "ø", O: "Ø", l: "ł", L: "Ł", ae: "æ", AE: "Æ", oe: "œ", OE: "Œ", aa: "å", AA: "Å", i: "ı", j: "ȷ", textendash: "–", textemdash: "—",
}));

/** Text of LaTeX as plain text. */
function plain(tex: string): string {
  return tex
    .replace(/\\([`'^~=."]|[uvHckr](?![a-zA-Z]))\s*(?:\{\s*(\\[ij]|\p{L})\s*\}|(\\[ij](?![a-zA-Z])|\p{L}))/gu, (_, accent: string, braced: string | undefined, bare: string) =>
      ((braced ?? bare).replace("\\", "") + (ACCENTS[accent] as string)).normalize("NFC"))
    .replace(new RegExp(`\\\\(?:${FONTS})(?![a-zA-Z])\\s*`, "g"), "")
    .replace(/\\([a-zA-Z]+)(?:\s*\{\}|(\s*\{)|(\s*))/g, (_, name: string, open: string | undefined, space = "") => (open === undefined ? (LETTERS.get(name) ?? `${name}${space as string}`) : "{"))
    .replace(/\\[,;:]/g, " ").replace(/\\[-/]/g, "")
    .replace(/(?<!\\)~/g, " ").replaceAll("---", "—").replaceAll("--", "–").replaceAll("``", "“").replaceAll("''", "”")
    .replace(/\\([^a-zA-Z])|[{}]/g, (_, char: string | undefined) => char ?? "")
    .replace(/\s+/g, " ");
}

/** The same, with its formulas. */
function read(tex: string): Inline[] {
  return tex.trim().split(/(?<!\\)\$((?:[^$\\]|\\.)+)\$/).flatMap((part, index): Inline[] => {
    if (index % 2 === 1) return [{ type: "math", tex: part.trim() }];
    const text = plain(part);
    return text === "" ? [] : [{ type: "text", text }];
  });
}

/** The parts of a list of names. An `and` in braces belongs to a name. */
function splitNames(names: string): string[] {
  const parts = [""];
  let depth = 0;
  for (const word of names.trim().split(/\s+/)) {
    if (depth === 0 && word.toLowerCase() === "and") parts.push("");
    else parts.push(`${parts.pop() as string} ${word}`);
    depth += word.split("{").length - word.split("}").length;
  }
  return parts.map((part) => part.trim()).filter((part) => part !== "");
}

/** `Kanschat, Guido` as `Guido Kanschat`. A comma in braces belongs to a name. */
function nameOf(written: string): string {
  const [last = "", ...first] = written.split(/,(?![^{]*\})/).map((part) => plain(part).trim());
  return first.length === 0 ? last : `${first.at(-1) as string} ${last}${first.length > 1 ? `, ${first[0] as string}` : ""}`;
}

/** Authors, title, where it was published and when, and a link. */
export function describeEntry({ fields }: Entry): Inline[] {
  const result: Inline[] = [];
  const say = (text: string): void => void result.push({ type: "text", text });
  const of = (...names: string[]): string => names.map((name) => fields.get(name)?.trim() ?? "").find((value) => value !== "") ?? "";

  const people = splitNames(of("author", "editor")).map((name) => (name === "others" ? "et al." : nameOf(name)));
  const last = people.pop();
  if (last !== undefined) say(`${people.join(", ")}${people.length === 0 ? "" : last === "et al." ? " " : " and "}${last}${last.endsWith(".") ? "" : "."} `);
  const title = read(of("title"));
  if (title.length > 0) {
    const end = title.at(-1);
    result.push({ type: "emphasis", children: title });
    say(end?.type === "text" && /[.?!]$/.test(end.text) ? " " : ". ");
  }
  const place = read(of("journal", "journaltitle", "booktitle", "publisher", "school", "institution", "howpublished"));
  const [volume, number, pages] = [of("volume"), of("number"), of("pages")].map((value) => plain(value).trim()) as [string, string, string];
  const details = [
    volume === "" ? "" : ` ${volume}${number === "" ? "" : `(${number})`}`,
    pages === "" ? "" : `, ${/^\d+$/.test(pages) ? "p. " : ""}${pages.replace(/(?<=\d)\s*[-–]+\s*(?=\d)/g, "–")}`,
  ].join("");
  const year = plain(of("year", "date")).trim();
  const rest = `${details}${year === "" ? "" : `, ${year}`}`;
  result.push(...place);
  if (place.length > 0) say(`${rest}.`);
  else if (rest !== "") say(`${rest.replace(/^[, ]+/, "")}.`);
  const doi = of("doi").replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:)\s*/i, "");
  const url = (doi === "" ? of("url") : `https://doi.org/${doi}`).replace(/^\\url\{(.*)\}$/, "$1").replace(/\\([_%#&~$])/g, "$1");
  const end = result.at(-1);
  if (end?.type === "text") end.text = end.text.trimEnd() + (url === "" ? "" : " ");
  if (url !== "") {
    const text = doi === "" ? url : `doi:${doi.replace(/\\([_%#&~$])/g, "$1")}`;
    result.push(/^https?:\/\//i.test(url) ? { type: "link", url, title: null, children: [{ type: "text", text }] } : { type: "text", text });
  }
  return result;
}

/** For the order of the list: the surname of the first author, and the year. */
export function sortKeyOf({ key, fields }: Entry): string {
  const [first = ""] = splitNames(fields.get("author") ?? fields.get("editor") ?? "");
  const name = plain(first).trim();
  const [surname] = /^[^,]+(?=,)|[^ ]*$/.exec(name) as RegExpExecArray;
  return [surname.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(), plain(fields.get("year") ?? "").trim(), key].join("\0");
}
