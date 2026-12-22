/** Finds the differences between two sides in the form of `comparable.ts`, and checks them against a list. */
import { pathToFileURL } from "node:url";
import { z } from "zod";
import {
  identity, overload,
  type Comparable, type ComparableDocs, type ComparableItem, type ComparableSymbol, type ComparableText,
} from "./comparable.ts";

/** One difference. Null means that a side has nothing there at all. */
export interface Difference {
  /** `fugacity::f(int)`, `group core`, `@name Pressure` or `file a.hpp`. */
  subject: string;
  /** `exists`, or what differs: `access`, `params[0].name`, `docs.params[T]`, `docs.brief.formulas[0]`. */
  aspect: string;
  varde: string | null;
  doxygen: string | null;
}

// ---------------------------------------------------------------- comparing

type Facts = Map<string, string>;

function addText(facts: Facts, path: string, { text, formulas, code }: ComparableText): void {
  facts.set(path, text);
  formulas.forEach((formula, i) => facts.set(`${path}.formulas[${i}]`, formula));
  code.forEach((block, i) => facts.set(`${path}.code[${i}]`, `${block.lang}\n${block.text}`));
}

function addDocs(facts: Facts, path: string, docs: ComparableDocs | null): void {
  if (!docs) return;
  facts.set(path, "documented");
  addText(facts, `${path}.brief`, docs.brief);
  addText(facts, `${path}.body`, docs.body);
  if (docs.returns) addText(facts, `${path}.returns`, docs.returns);
  const addOrder = (role: string, names: string[]): void => {
    if (names.length > 1) facts.set(`${path}.${role}.order`, JSON.stringify(names));
  };
  const addItems = (role: string, items: ComparableItem[]): void => {
    addOrder(role, items.map(({ name }) => name));
    const seen = new Map<string, number>();
    for (const { name, direction, description } of items) {
      const count = (seen.get(name) ?? 0) + 1;
      seen.set(name, count);
      const item = `${path}.${role}[${name}${count > 1 ? `#${count}` : ""}]`;
      addText(facts, item, description);
      if (direction !== null) facts.set(`${item}.direction`, direction);
    }
  };
  addItems("params", docs.params);
  addItems("tparams", docs.tparams);
  addItems("retvals", docs.retvals);
  addItems("throws", docs.throws);
  addOrder("notes", docs.notes.map(({ kind }) => kind));
  const counts = new Map<string, number>();
  for (const { kind, title, description } of docs.notes) {
    const count = counts.get(kind) ?? 0;
    counts.set(kind, count + 1);
    addText(facts, `${path}.${kind}[${count}]`, description);
    if (title !== "") facts.set(`${path}.${kind}[${count}].title`, title);
  }
}

function symbolFacts(symbol: ComparableSymbol): Facts {
  const facts: Facts = new Map([
    ["kind", symbol.kind],
    ["access", symbol.access],
    ["groups", symbol.groups.join(", ")],
  ]);
  if (symbol.section !== null) facts.set("section", symbol.section);
  symbol.params?.forEach(({ name, type, default: value }, i) => {
    facts.set(`params[${i}].name`, name);
    facts.set(`params[${i}].type`, type);
    if (value !== null) facts.set(`params[${i}].default`, value);
  });
  symbol.templateParams.forEach(({ name, introducer, concept, default: value }, i) => {
    facts.set(`templateParams[${i}].name`, name);
    facts.set(`templateParams[${i}].introducer`, introducer);
    if (concept !== null) facts.set(`templateParams[${i}].concept`, concept);
    if (value !== null) facts.set(`templateParams[${i}].default`, value);
  });
  symbol.constraints.forEach((clause, i) => facts.set(`constraints[${i}]`, clause));
  symbol.bases.forEach(({ access, isVirtual, name, args }, i) => {
    facts.set(`bases[${i}]`, `${access}${isVirtual ? " virtual" : ""} ${name}`);
    facts.set(`bases[${i}].args`, args);
  });
  addDocs(facts, "docs", symbol.docs);
  symbol.requirements.forEach(({ code, docs }, i) => {
    addDocs(facts, `requirements[${i}]`, docs);
    facts.set(`requirements[${i}].code`, code);
  });
  return facts;
}

/** True if a list is only in another order. If something is missing or added, that is reported by itself. */
function isReordered(ours: string, theirs: string): boolean {
  const sorted = (list: string): string => JSON.stringify((JSON.parse(list) as string[]).toSorted());
  return sorted(ours) === sorted(theirs);
}

/** A whole comment with all that is in it, so that accepting that one side has none does not hide its content. */
function whole(facts: Facts, aspect: string): string | null {
  const value = facts.get(aspect);
  if (value === undefined) return null;
  const inside = [...facts].filter(([path, text]) => path.startsWith(`${aspect}.`) && !path.endsWith(".order") && text !== "");
  return [value, ...inside.map(([path, text]) => `${path.slice(aspect.length + 1)}: ${text}`)].join("\n");
}

function compareFacts(subject: string, varde: Facts, doxygen: Facts): Difference[] {
  const differences: Difference[] = [];
  const missing: string[] = [];
  for (const aspect of new Set([...varde.keys(), ...doxygen.keys()])) {
    const ours = varde.get(aspect) ?? null;
    const theirs = doxygen.get(aspect) ?? null;
    if (ours === theirs) continue;
    // Without the whole comment, or a whole parameter, there is no need to list what was in it.
    if (missing.some((path) => aspect.startsWith(`${path}.`))) continue;
    if (/\.\w+\.order$/.test(aspect) && (ours === null || theirs === null || !isReordered(ours, theirs))) continue;
    if (ours === null || theirs === null) missing.push(aspect);
    const isWhole = ours === null || theirs === null;
    differences.push({
      subject, aspect, varde: isWhole ? whole(varde, aspect) : ours, doxygen: isWhole ? whole(doxygen, aspect) : theirs,
    });
  }
  return differences;
}

interface Item {
  subject: string;
  /** Among items with the same subject, those with the same `detail` belong together. */
  detail: string;
  summary: string;
  facts: Facts;
}

function bySubject(items: Item[]): Map<string, Item[]> {
  const result = new Map<string, Item[]>();
  for (const item of items) result.set(item.subject, [...(result.get(item.subject) ?? []), item]);
  return result;
}

/** Pairs what has the same subject: first with equal details, then in order. What is left exists on one side only. */
function compareItems(varde: Item[], doxygen: Item[]): Difference[] {
  const ours = bySubject(varde);
  const theirs = bySubject(doxygen);
  return [...new Set([...ours.keys(), ...theirs.keys()])].flatMap((subject) => {
    const right = [...(theirs.get(subject) ?? [])];
    const pairs: [Item, Item][] = [];
    const take = (left: Item, index: number): boolean => {
      const [found] = index === -1 ? [] : right.splice(index, 1);
      if (found) pairs.push([left, found]);
      return found === undefined;
    };
    const left = (ours.get(subject) ?? [])
      .filter((item) => take(item, right.findIndex(({ detail }) => detail === item.detail)))
      .filter((item) => take(item, right.length > 0 ? 0 : -1));
    return [
      ...pairs.flatMap(([a, b]) => compareFacts(subject, a.facts, b.facts)),
      ...left.map(({ summary }) => ({ subject, aspect: "exists", varde: summary, doxygen: null })),
      ...right.map(({ summary }) => ({ subject, aspect: "exists", varde: null, doxygen: summary })),
    ];
  });
}

function symbolItems({ symbols }: Comparable): Item[] {
  return symbols
    .toSorted((a, b) => (a.location.file < b.location.file ? -1 : a.location.file > b.location.file ? 1 : a.location.line - b.location.line))
    .map((symbol) => ({
      subject: identity(symbol),
      detail: overload(symbol),
      summary: symbol.kind,
      facts: symbolFacts(symbol),
    }));
}

function groupItems({ groups }: Comparable): Item[] {
  return groups.map(({ id, title, parents, docs }) => {
    const facts: Facts = new Map([["title", title], ["parents", parents.join(", ")]]);
    addDocs(facts, "docs", docs);
    return { subject: `group ${id}`, detail: "", summary: title, facts };
  });
}

function sectionItems({ sections }: Comparable): Item[] {
  return sections.map(({ title, scope, docs }) => {
    const facts: Facts = new Map();
    addDocs(facts, "docs", docs);
    return {
      subject: `@name ${title}${scope === null ? "" : ` in ${scope}`}`,
      detail: docs?.brief.text ?? "",
      summary: "section",
      facts,
    };
  });
}

function fileItems({ files }: Comparable): Item[] {
  return files.map(({ path, docs }) => {
    const facts: Facts = new Map();
    addDocs(facts, "docs", docs);
    return { subject: `file ${path}`, detail: "", summary: "documented file", facts };
  });
}

export function compare(varde: Comparable, doxygen: Comparable): Difference[] {
  return [symbolItems, groupItems, sectionItems, fileItems].flatMap((items) => compareItems(items(varde), items(doxygen)));
}

// ---------------------------------------------------------------- accepted differences

const pattern = z.union([z.string(), z.instanceof(RegExp)]);
const acceptedDifference = z.strictObject({
  /** A string must be equal, and a regular expression must match the whole value: write `.*` for any rest. */
  subject: pattern,
  aspect: pattern,
  /** What each side has. Both are required: otherwise a new fault in the same place would go unnoticed. */
  varde: pattern.nullable(),
  doxygen: pattern.nullable(),
  /** How many differences it stands for, so that a wide pattern can't hide a new one. */
  count: z.int().positive().default(1),
  reason: z.string().trim().min(1),
});
const acceptedList = z.array(acceptedDifference);
/** An entry of a list of accepted differences. */
export type AcceptedDifference = z.input<typeof acceptedDifference>;

/** Reads a list: a TypeScript module with `export default [...] satisfies AcceptedDifference[]`. */
export async function loadAccepted(file: string): Promise<AcceptedDifference[]> {
  const module = (await import(pathToFileURL(file).href)) as { default?: unknown };
  const result = acceptedList.safeParse(module.default);
  if (!result.success) throw new Error(`${file} is not a list of accepted differences:\n${z.prettifyError(result.error)}`);
  return result.data;
}

function matches(expected: string | RegExp | null, value: string | null): boolean {
  if (expected === null || value === null) return expected === value;
  if (typeof expected === "string") return expected === value;
  // Values can have several lines. The flags `g` and `y` would keep state between calls.
  return new RegExp(`^(?:${expected.source})$`, expected.flags.replace(/[gmsy]/g, "") + "s").test(value);
}

/** Everything that is wrong: differences that aren't in the list, and entries that don't match as they should. */
export function unexplained(differences: Difference[], accepted: AcceptedDifference[]): string[] {
  const applies = (entry: AcceptedDifference, difference: Difference): boolean =>
    matches(entry.subject, difference.subject) && matches(entry.aspect, difference.aspect) &&
    matches(entry.varde, difference.varde) && matches(entry.doxygen, difference.doxygen);
  const unlisted = differences.filter((difference) => !accepted.some((entry) => applies(entry, difference)));
  const stale = accepted.flatMap((entry) => {
    const { subject, aspect, reason, count = 1 } = entry;
    const found = differences.filter((difference) => applies(entry, difference)).length;
    if (found === count) return [];
    return [`Accepted difference ${String(subject)}: ${String(aspect)} (${reason}) applies ${found} times instead of ${count}`];
  });
  return [...unlisted.map(formatDifference), ...stale];
}

function show(value: string | null): string {
  if (value === null) return "nothing";
  return JSON.stringify(value.length > 300 ? `${value.slice(0, 300)}… (${value.length} characters)` : value);
}

export function formatDifference({ subject, aspect, varde, doxygen }: Difference): string {
  return `${subject}: ${aspect}\n    varde:   ${show(varde)}\n    doxygen: ${show(doxygen)}`;
}

/** Throws a readable list unless the two sides agree, apart from the accepted differences. */
export function assertAgreement(varde: Comparable, doxygen: Comparable, accepted: AcceptedDifference[] = []): void {
  const problems = unexplained(compare(varde, doxygen), accepted);
  if (problems.length > 0) throw new Error(`${problems.length} differences from Doxygen:\n\n${problems.join("\n")}`);
}
