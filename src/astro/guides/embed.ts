/** What `<CppSymbol>` and `<CppSnippet>` show, or what is wrong with them. The components only write the HTML. */
import { languageOf } from "../../core/comments/commands.ts";
import { findSnippet, missingExample } from "../../core/build/snippets.ts";
import type { Documentation, Problem, Symbol } from "../../core/model.ts";
import { arrange } from "../outline.ts";
import type { Site } from "../site.ts";
import type { OutsideExample } from "../../load/examples.ts";
import type { Example } from "./files.ts";
import type { Position } from "./marks.ts";

export const PARTS = ["signature", "summary", "description", "params", "returns", "conditions", "throws", "source"] as const;
export type Part = (typeof PARTS)[number];

export interface SymbolProps {
  /** The full name. A function can have its parameter types: `fugacity::area(double)`. */
  name: string;
  /** Default: everything. */
  show?: Part | readonly Part[];
  /** Which of several overloads, counted from 1 in the order of the API page. Default: all. */
  overload?: number;
}

export interface SnippetProps {
  /** From the project root, or from a folder in the option `examples`. */
  file: string;
  /** Of a region between two lines `//! [tag]`. Default: the whole file. */
  tag?: string;
  /** For the colours. Default: what the name of the file says. */
  lang?: string;
}

export interface EmbeddedSymbol {
  symbol: Symbol;
  docs: Documentation | null;
  hasSignature: boolean;
  hasSource: boolean;
}

export type Embedded<T> = { shown: T; problem: Problem | null } | { shown: null; problem: Problem };

const problemAt = (position: Position, problem: Pick<Problem, "rule" | "severity" | "message" | "suggestion">): Problem => ({ ...problem, ...position });

/** The parts of a comment that are asked for, or null if it has none of them. */
function selectDocs(docs: Documentation, parts: ReadonlySet<string>): Documentation | null {
  const { conditions } = arrange(docs);
  const has = (part: Part): boolean => parts.has(part);
  const selected: Documentation = {
    ...docs,
    brief: has("summary") ? docs.brief : [],
    unit: has("summary") ? docs.unit : null,
    body: docs.body.filter((block) => has(conditions.some((condition) => condition === block) ? "conditions" : "description")),
    tparams: has("params") ? docs.tparams : [],
    params: has("params") ? docs.params : [],
    returns: has("returns") ? docs.returns : null,
    retvals: has("returns") ? docs.retvals : [],
    throws: has("throws") ? docs.throws : [],
  };
  const { brief, unit, body, tparams, params, returns, retvals, throws } = selected;
  const isEmpty = [brief, body, tparams, params, retvals, throws].every((list) => list.length === 0) && unit === null && returns === null;
  return isEmpty ? null : selected;
}

export function embedSymbol({ name, show, overload }: SymbolProps, { model, names }: Pick<Site, "model" | "names">, position: Position): Embedded<{ url: { page: string; anchor: string | null }; items: EmbeddedSymbol[] }> {
  const fail = (rule: Problem["rule"], message: string, suggestion: string) => ({ shown: null, problem: problemAt(position, { rule, severity: "error", message, suggestion }) });
  // Not only for TypeScript: nothing checks the attributes in MDX before.
  if (typeof (name as unknown) !== "string" || name.trim() === "") return fail("malformed-command", "<CppSymbol> needs a name", 'Write <CppSymbol name="namespace::name" />');
  const wanted: readonly unknown[] = show === undefined ? PARTS : Array.isArray(show) ? show : [show];
  const unknown = wanted.find((part) => !PARTS.includes(part as Part));
  if (unknown !== undefined || wanted.length === 0) {
    return fail("malformed-command", unknown === undefined ? `<CppSymbol> with ${name} shows nothing` : `<CppSymbol> can't show ${JSON.stringify(unknown)}`, `Choose from ${PARTS.join(", ")}`);
  }
  const found = names.symbols(name, overload ?? null);
  if (found.kind === "missing") return fail("unresolved-link", found.message, found.suggestion);
  const parts = new Set(wanted as Part[]);
  const items = found.ids.map((id): EmbeddedSymbol => {
    const symbol = model.symbols[id] as Symbol;
    return { symbol, docs: symbol.docs && selectDocs(symbol.docs, parts), hasSignature: parts.has("signature"), hasSource: parts.has("source") };
  });
  const isEmpty = items.every(({ docs, hasSignature, hasSource }) => docs === null && !hasSignature && !hasSource);
  // A comment can lose a part long after the guide was written.
  const problem = isEmpty
    ? problemAt(position, { rule: "malformed-command", severity: "warning", message: `The comment of ${name} has nothing to show for ${[...parts].join(", ")}`, suggestion: "Show something else, or add it to the comment" })
    : null;
  const [{ symbol }] = items as [EmbeddedSymbol];
  const { page, section, anchor } = model.placements[symbol.id] as Site["model"]["placements"][string];
  return { shown: { url: { page, anchor: items.length === 1 ? anchor : section }, items }, problem };
}

export interface EmbeddedSnippet {
  text: string;
  lang: string;
  line: number;
  /** Of that line in the repository. */
  url: string | null;
}

export function embedSnippet({ file, tag, lang }: SnippetProps, example: Example | OutsideExample | null, position: Position): Embedded<EmbeddedSnippet> {
  const fail = (rule: Problem["rule"], message: string, suggestion: string | null) => ({ shown: null, problem: problemAt(position, { rule, severity: "error", message, suggestion }) });
  if (typeof (file as unknown) !== "string" || file.trim() === "") return fail("malformed-command", "<CppSnippet> needs a file", 'Write <CppSnippet file="examples/start.cpp" tag="state" />');
  if (tag !== undefined && typeof (tag as unknown) !== "string") return fail("malformed-command", `The tag ${JSON.stringify(tag)} of <CppSnippet> is no text`, 'Write it as tag="state"');
  if (lang !== undefined && typeof (lang as unknown) !== "string") return fail("malformed-command", `The lang ${JSON.stringify(lang)} of <CppSnippet> is no text`, 'Write it as lang="cpp"');
  if (example === null || "outside" in example) {
    const { message, suggestion } = missingExample(file, example?.outside ?? null);
    return fail("missing-snippet", message, suggestion);
  }
  const found = findSnippet(example.text, tag ?? null);
  if (found === null) return fail("missing-snippet", `${file} has no region [${String(tag)}]`, "Mark the region with two lines //! [tag]");
  const { text, line, marks } = found;
  const problem = marks > 2
    ? problemAt(position, { rule: "missing-snippet", severity: "warning", message: `${file} has the mark [${String(tag)}] ${marks} times, and only the lines between the first two are shown`, suggestion: "Give each region a name of its own" })
    : null;
  return { shown: { text, lang: lang ?? languageOf(file), line, url: example.url?.replace("{line}", String(line)) ?? null }, problem };
}
