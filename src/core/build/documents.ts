/**
 * Makes the documentation of everything from the comments: links, `@copydoc` and joining.
 *
 * **Joining.** When something has several comments, for example at its declaration and at its definition, they are
 * joined in order of precedence (see `entities.ts`), as in Doxygen:
 * - the first brief description stays one, and later ones become paragraphs;
 * - bodies, results and exceptions follow each other;
 * - the first description of a parameter counts, and another one is reported.
 * What says the same twice is taken once.
 *
 * **Copying.** `@copydoc` stands for the whole documentation of the other symbol, `@copybrief` for its brief
 * description and `@copydetails` for the rest. What the comment itself says about a parameter or the result wins from
 * what it copies. Links in what is copied keep their targets. Copying from a hidden symbol is allowed.
 */
import type { Block, DocParam, Documentation, Inline, Problem, RuleName, SymbolRef } from "../model.ts";
import type { DocsEntry } from "../comments/parse.ts";
import type { Position } from "../comments/scan.ts";
import { isAllowedAddress } from "../addresses.ts";
import type { SourceRange } from "../raw.ts";
import type { Part } from "./attach.ts";
import { type Entity, isCallable, isClass, isMeasured, type Names, squeeze, textOf } from "./entities.ts";
import type { Lookup, Place } from "./lookup.ts";
import { byName, describeMiss, suggestName } from "./misses.ts";
import { isLineOf, type SourceText } from "./source.ts";
import { changeDocs } from "./tree.ts";

/** What the documentation is about, for looking up names. */
interface Subject {
  /** Null for groups, files and `@name` blocks. */
  entity: Entity | null;
  place: Place;
}

/** Something with an id of its own. `title` replaces the id in the text. */
export interface Label {
  place: NonNullable<SymbolRef["place"]>;
  title: string | null;
  /** Pages, sections and anchors win from groups with the same id, as in Doxygen. */
  isGroup?: true;
}

export interface DocumentContext {
  entities: ReadonlyMap<string, Entity>;
  /** To warn only about what people can see. */
  isVisible: (entity: Entity) => boolean;
  lookup: Lookup;
  sources: ReadonlyMap<string, SourceText>;
  /** The documented namespaces, for names in comments that are in none. */
  namespaces: readonly Entity[];
  /** What `@ref` can lead to besides symbols: pages from comments, groups, and sections and anchors in other comments. */
  labels: ReadonlyMap<string, Label[]>;
  /** Addresses on other sites, by patterns for ids. For what is not in the project. */
  externalRefs: Readonly<Record<string, string>>;
  /** Places that are left out, because another one on the same page has their id. */
  repeated: ReadonlyMap<Inline, unknown>;
  /** The names of all sections and anchors, hidden ones included. Only needed for `externalRefs`. */
  anchors: ReadonlySet<string>;
}

const CODE_NAME = /(?<![\p{L}\p{N}_:./~\\@-])(?:(?:::)?(?:[\p{L}_][\p{L}\p{N}_]*::)+~?[\p{L}_][\p{L}\p{N}_]*(?:\(\))?|[\p{L}_][\p{L}\p{N}_]*\(\))(?![\p{L}\p{N}_:(<])/gu;

/** The name in a link such as `[text](@ref name "title")`; undefined for other addresses. */
export const refIn = (url: string): string | undefined => /^[@\\]ref\s+(.+?)(?:\s+".*")?$/.exec(url)?.[1];

export class Documents {
  readonly #context: DocumentContext;
  /** The visible symbols. */
  readonly #byName: ReadonlyMap<string, readonly Entity[]>;
  readonly problems: Problem[] = [];
  /** The parts whose text is in the model or belongs to a hidden symbol. */
  readonly used = new Set<DocsEntry>();
  readonly #finished = new Map<Entity, Documentation | null>();
  readonly #busy = new Set<Entity>();

  constructor(context: DocumentContext) {
    this.#context = context;
    this.#byName = byName([...context.entities.values()].filter(context.isVisible));
  }

  /** The documentation of a symbol. */
  ofSymbol(entity: Entity): Documentation | null {
    const known = this.#finished.get(entity);
    if (known !== undefined) return known;
    this.#busy.add(entity);
    const place = this.#placeOf(entity);
    const docs = this.#join(entity.parts, () => ({ entity, place }));
    this.#busy.delete(entity);
    this.#finished.set(entity, docs);
    return docs;
  }

  /** For comments that nobody will see. */
  skip(parts: readonly Part[]): void {
    for (const { entry } of parts) this.used.add(entry);
  }

  /** The documentation of something in a symbol: a requirement in a concept, or a using declaration in a class. */
  ofPart(symbol: Entity, parts: readonly Part[]): Documentation | null {
    return this.#join(parts, () => ({ entity: symbol, place: this.#placeOf(symbol) }));
  }

  /** The documentation of a group, file or `@name` block. Its names are looked up from where the comment is. */
  ofOther(parts: readonly Part[]): Documentation | null {
    const { lookup, entities, namespaces } = this.#context;
    return this.#join(parts, ({ scope }) => {
      const around = scope && (entities.get(scope.id) as Entity);
      return { entity: null, place: { scopes: lookup.scopesOf(around), fallback: around ? [] : namespaces, params: new Set() } };
    });
  }

  /** Ids of the classes that `@relates` names. */
  classesOf(entity: Entity): string[] {
    return entity.parts.flatMap(({ entry: { relates, range: { file } } }) => relates.flatMap(({ name, ...position }) => {
      const found = this.#context.lookup.find(name, this.#placeOf(entity));
      const target = found.kind === "symbols" ? found.entities.find(({ main }) => isClass(main.kind)) : undefined;
      if (!target) this.#problem("unresolved-link", `There is no class ${name} that this can belong to`, "Write the full name of a class in the documented headers", file, position);
      else if (entity.main.kind !== "function" && target !== entity.scope) {
        this.#problem("malformed-command", `@relates does nothing here, because ${entity.main.qualifiedName} is no function outside of classes`, "Remove it", file, position);
      } else return [target.id];
      return [];
    }));
  }

  #placeOf(entity: Entity): Place {
    const { lookup, namespaces } = this.#context;
    const scopes = lookup.scopesOf(entity);
    const params = new Set([...entity.params, ...entity.tparams, ...scopes.flatMap((scope) => [...(scope?.tparams ?? [])])]);
    return { scopes, params, fallback: scopes.length === 1 ? namespaces : [] };
  }

  #problem(rule: RuleName, message: string, suggestion: string | null, file: string, { line, column }: Position | SourceRange): void {
    this.problems.push({ rule, severity: "warning", message, suggestion, file, line, column });
  }

  // -------------------------------------------------------------- joining

  #join(parts: readonly Part[], subjectOf: (part: Part) => Subject): Documentation | null {
    let result: Documentation | null = null;
    const paramParts = parts.filter(({ param }) => param);
    for (const part of [...parts.filter(({ param }) => !param), ...paramParts]) {
      this.used.add(part.entry);
      const subject = subjectOf(part);
      const own = this.#read(part, subject);
      const docs = own && part.param ? aboutParameter(own, { ...part.param, name: shownName(part, part.param) }, part.entry) : own;
      if (docs) result = result ? this.#merge(result, docs, subject) : docs;
    }
    return result;
  }

  #merge(first: Documentation, second: Documentation, { entity }: Subject): Documentation {
    const brief = same([first.brief, first.unit], [second.brief, second.unit]) ? [] : briefWithUnit(second);
    const isNew = (block: Block): boolean => !first.body.some((known) => same(known, block));
    const added: Block[] = [
      ...(first.brief.length > 0 && brief.length > 0 ? [paragraph(brief)].filter(isNew) : []), ...(second.body.some(isNew) ? second.body : []),
    ];
    const params = (role: "params" | "tparams"): DocParam[] => [...first[role], ...second[role].flatMap((param) => {
      const knownOf = (name: string): DocParam | undefined => first[role].find(({ names }) => names.includes(name));
      const others = param.names.filter((name) => {
        const known = knownOf(name);
        return known && !same([known.description, known.unit], [param.description, param.unit]);
      });
      const [other] = others;
      if (other !== undefined && this.#isShown(entity)) {
        const known = (knownOf(other) as DocParam).line;
        const message = `${others.join(", ")} is also described in line ${isLineOf(first.range, known) ? known : first.range.line} of ${first.range.file}, and only that is shown`;
        const { range } = second;
        const source = this.#context.sources.get(range.file) as SourceText;
        const position = source.findFrom(range, param.line, other);
        this.#problem("param-mismatch", message, "Keep one of the two descriptions", range.file, position);
      }
      return withNames(param, (name) => !knownOf(name));
    })];
    const isSameResult = first.returns && second.returns && same(first.returns, second.returns);
    // There is place for one unit. The other stays as text.
    const otherUnit = first.returns?.unit && second.returns?.unit && !same(first.returns.unit, second.returns.unit)
      ? [paragraph([{ type: "text", text: `[${second.returns.unit.source}]` }])] : [];
    return {
      ...first,
      brief: first.brief.length > 0 ? first.brief : second.brief,
      unit: first.brief.length > 0 ? first.unit : second.unit,
      body: [...first.body, ...added],
      params: params("params"),
      tparams: params("tparams"),
      returns: !first.returns || isSameResult || !second.returns ? (first.returns ?? second.returns) : {
        description: [...first.returns.description, ...second.returns.description, ...otherUnit], unit: first.returns.unit ?? second.returns.unit,
      },
      retvals: [...first.retvals, ...second.retvals.filter((one) => !first.retvals.some((other) => same(one, other)))],
      throws: [...first.throws, ...second.throws.filter((one) => !first.throws.some((other) => same(one, other)))],
    };
  }

  #isShown(entity: Entity | null): boolean {
    return entity === null || this.#context.isVisible(entity);
  }

  /** The text of one comment, with links and with what it copies. */
  #read({ entry, param, names }: Part, subject: Subject): Documentation | null {
    const { measured, unitProblem, copies } = entry;
    // One comment can hold several entries, and problems belong to the right one.
    let docs = entry.docs && { ...entry.docs, range: entry.range };
    if (docs && (param || (subject.entity && isMeasured(subject.entity.main.kind)))) {
      if (measured) docs = { ...docs, ...measured };
      if (unitProblem) this.problems.push(unitProblem);
    }
    if (docs) docs = this.#link(docs, subject);
    if (docs && names) docs = renameParams(docs, names);
    if (copies.length === 0) return docs;
    const own = docs ?? nothing(entry.range);
    let result = own;
    for (const copy of copies) {
      const source = this.#copySource(copy.ref.query, entry.range.file, copy, subject);
      // What was copied before has moved the place of this one.
      const at = copy.at + result.body.length - own.body.length;
      if (source) result = insert(result, source, { kind: copy.kind, at }, own, subject.entity);
    }
    return isEmpty(result) ? null : result;
  }

  // -------------------------------------------------------------- copying

  /** The documentation to copy; null if there is none, which is reported. */
  #copySource(query: string, file: string, position: Position, { entity, place }: Subject): Documentation | null {
    const fail = (message: string, suggestion: string): null => {
      this.#problem("unresolved-link", message, suggestion, file, position);
      return null;
    };
    const found = this.#context.lookup.find(query, place);
    const others = found.kind === "symbols" ? found.entities.filter((other) => other !== entity) : [];
    let candidates = others.filter(({ isDocumented }) => isDocumented);
    if (candidates.length > 1 && entity && isCallable(entity.main.kind)) {
      const types = typesOf(entity);
      const exact = candidates.filter((other) => typesOf(other) === types);
      if (exact.length > 0) candidates = exact;
    }
    const [source] = candidates;
    if (!source) {
      if (others.length > 0) return fail(`${query} has no documentation to copy`, "Document it, or remove the command");
      return fail(`Nothing to copy: ${query} matches nothing`, "Write the full name of a symbol in the documented headers");
    }
    if (candidates.length > 1) return fail(`Nothing copied: ${query} means several symbols`, "Add the types of the parameters, as in f(int)");
    if (this.#busy.has(source)) return fail(`${query} copies its documentation from here`, "Write the text in one of the two comments");
    return this.ofSymbol(source);
  }

  // -------------------------------------------------------------- links

  #link(docs: Documentation, subject: Subject): Documentation {
    const { lookup } = this.#context;
    const { range } = docs;
    /** For what may be a symbol. Null if it isn't exactly one, or only leads to where the reader is already. */
    const guess = (query: string): SymbolRef | null => {
      const resolution = lookup.resolve(query, subject.place);
      if (resolution.kind !== "found" || resolution.target === subject.entity) return null;
      return { query, target: resolution.target.id, status: "resolved", place: resolution.place };
    };
    const inline = (node: Inline, inLink: boolean): Inline[] => {
      switch (node.type) {
        case "code":
          return [{ ...node, ref: node.ref && !inLink ? guess(node.ref.query) : null }];
        case "symbol":
          return [this.#explicit(node.ref, node.children, range, subject)];
        case "image":
          if (!node.isFile) this.#checkAddress(node.url, range, subject);
          return [node];
        case "link": {
          // The parser has done those without a title.
          const query = refIn(node.url);
          if (query !== undefined) return [this.#explicit({ query }, node.children, range, subject)];
          this.#checkAddress(node.url, range, subject);
          return [node];
        }
        case "anchor":
          return this.#context.repeated.has(node) ? [] : [node];
        case "text":
          return inLink || node.isPlain ? [node] : linkText(node.text, guess);
        default:
          return [node];
      }
    };
    const linked = changeDocs(docs, { inline });
    return { ...linked, throws: linked.throws.map((item) => ({ ...item, ref: guess(item.type) ?? { ...item.ref, status: "unresolved" } })) };
  }

  /** The site shows only the text of such links. It says the same, but only once someone makes the pages. */
  #checkAddress(url: string, range: SourceRange, { entity }: Subject): void {
    if (isAllowedAddress(url) || !this.#isShown(entity)) return;
    const position = (this.#context.sources.get(range.file) as SourceText).find(range, url);
    this.#problem("unresolved-link", `The address "${url}" is not shown as a link: only http, https and mailto are allowed`, "Correct the address, or write only the text", range.file, position);
  }

  /**
   * For `@ref` and `@see`, which must lead somewhere. As in Doxygen, `@ref` first means a page, a section or an anchor,
   * then a group and then a symbol, and a name in `@see` first means a symbol.
   */
  #explicit({ query, isPlain }: Pick<SymbolRef, "query" | "isPlain">, children: Inline[], range: SourceRange, subject: Subject): Inline {
    const link = (ref: Omit<SymbolRef, "query">, content = children): Inline => ({ type: "symbol", ref: { query, ...ref }, children: content });
    const { lookup, labels, sources, externalRefs, anchors } = this.#context;
    const resolution = lookup.resolve(query, subject.place);
    const isSymbol = resolution.kind === "found" || resolution.kind === "ambiguous";
    const all = labels.get(query) ?? [];
    const own = all.filter(({ isGroup }) => !isGroup);
    const [label, ...others] = isPlain && isSymbol ? [] : own.length > 0 ? own : all;
    if (label && others.length === 0) {
      const [child] = children;
      const isOnlyId = label.title !== null && children.length === 1 && child?.type === "text" && child.text === query;
      return link({ target: null, status: "resolved", place: label.place }, isOnlyId ? [{ type: "text", text: label.title as string }] : children);
    }
    if (!label && resolution.kind === "found") return link({ target: resolution.target.id, status: "resolved", place: resolution.place });
    const url = !label && resolution.kind === "none" && !anchors.has(query) ? externalAddress(query, externalRefs) : null;
    if (url !== null) return { type: "link", url, title: null, children };
    // The standard library is not linked: SPEC.md section 7.1.
    if (this.#isShown(subject.entity) && !/^(::)?std::/.test(query)) {
      const position = (sources.get(range.file) as SourceText).find(range, query, /[@\\](?:ref|subpage|see|sa)\b/);
      const report = (message: string, suggestion: string): void => this.#problem("unresolved-link", message, suggestion, range.file, position);
      if (label || resolution.kind === "found") report(`${query} means several things`, "Give each section and anchor a name of its own");
      else {
        const suggestion = suggestName(query, resolution, this.#byName, (name) => lookup.resolve(name, subject.place), "put it in backticks if it needs no link");
        report(describeMiss(query, resolution), suggestion);
      }
    }
    return link({ target: null, status: label || isSymbol ? "ambiguous" : "unresolved" });
  }
}

/** Where another site has something with this id. Backreferences such as `\\1` stand for parts of it. */
function externalAddress(query: string, refs: Readonly<Record<string, string>>): string | null {
  for (const [pattern, url] of Object.entries(refs)) {
    const match = new RegExp(`^(?:${pattern})$`, "u").exec(query);
    if (match) return url.replace(/\\(\d)/g, (_, index: string) => encodeURIComponent(match[Number(index)] ?? ""));
  }
  return null;
}

/** Turns names with `::` or `()` in running text into links. Other words could be anything. */
function linkText(text: string, guess: (query: string) => SymbolRef | null): Inline[] {
  const result: Inline[] = [];
  let from = 0;
  for (const { 0: name, index } of text.matchAll(CODE_NAME)) {
    const ref = guess(name);
    if (!ref) continue;
    if (index > from) result.push({ type: "text", text: text.slice(from, index) });
    result.push({ type: "symbol", ref, children: [{ type: "text", text: name }] });
    from = index + name.length;
  }
  if (from < text.length || result.length === 0) result.push({ type: "text", text: text.slice(from) });
  return result;
}

const same = (a: unknown, b: unknown): boolean => {
  // Where the text stands says nothing about what it says.
  const write = (value: unknown): string => JSON.stringify(value, (key, inner: unknown) => (key === "line" ? undefined : inner));
  return write(a) === write(b);
};

const paragraph = (children: Inline[]): Block => ({ type: "paragraph", children });

const nothing = (range: SourceRange): Documentation => ({
  brief: [], body: [], params: [], tparams: [], returns: null, retvals: [], throws: [], unit: null, range,
});

const isEmpty = (docs: Documentation): boolean => same({ ...docs, range: null }, { ...nothing(docs.range), range: null });

const typesOf = ({ main }: Entity): string => [main.kind === "macro", ...main.params.map(({ type }) => squeeze(textOf(type))), main.qualifiers.join(" ")].join();

/** The brief description, with its unit as text where there is no other place for it. */
function briefWithUnit({ brief, unit }: Documentation): Inline[] {
  return unit ? [...brief, { type: "text", text: ` [${unit.source}]` }] : brief;
}

/** The description for some of its names; none if there are none. */
function withNames(param: DocParam, isWanted: (name: string) => boolean): DocParam[] {
  const names = param.names.filter(isWanted);
  return names.length > 0 ? [{ ...param, names }] : [];
}

/** A comment next to a parameter always has the names of its declaration. */
const shownName = ({ names }: Part, { name, isTemplate }: NonNullable<Part["param"]>): string =>
  (names as Names)[isTemplate ? "tparams" : "params"].get(name) as string;

/** Gives the parameters the names that the shown declaration has for them. */
function renameParams(docs: Documentation, names: Names): Documentation {
  const rename = (list: DocParam[], shown: ReadonlyMap<string, string>): DocParam[] =>
    list.map((param) => ({ ...param, names: param.names.map((name) => shown.get(name) ?? name) }));
  return { ...docs, params: rename(docs.params, names.params), tparams: rename(docs.tparams, names.tparams) };
}

/** What a comment next to a parameter says is the description of that parameter. */
function aboutParameter(docs: Documentation, { name, isTemplate }: NonNullable<Part["param"]>, { range }: DocsEntry): Documentation {
  const { brief, body, unit } = docs;
  const description = [...(brief.length > 0 ? [paragraph(brief)] : []), ...body];
  const own: DocParam = { names: [name], direction: null, description, unit, line: range.line };
  const role = isTemplate ? "tparams" : "params";
  return { ...docs, brief: [], body: [], unit: null, [role]: [own, ...docs[role]] };
}

/** Adds a copy to documentation. `own` is what the comment says itself, which comes after everything that is copied. */
function insert(
  docs: Documentation, source: Documentation, { kind, at }: Pick<DocsEntry["copies"][number], "kind" | "at">, own: Documentation, entity: Entity | null,
): Documentation {
  // Each anchor has one place, and that is where it is written.
  const plain = changeDocs(source, { inline: (node) => (node.type === "anchor" ? [] : [node]) });
  const copied = entity ? renameParams(plain, entity.names) : plain;
  const isBrief = kind !== "copydetails" && docs.brief.length === 0;
  const brief = briefWithUnit(copied);
  const added = [
    ...(kind !== "copydetails" && !isBrief && brief.length > 0 ? [paragraph(brief)] : []),
    ...(kind === "copybrief" ? [] : copied.body),
  ];
  const result = {
    ...docs,
    ...(isBrief ? (entity && isMeasured(entity.main.kind) ? { brief: copied.brief, unit: copied.unit } : { brief }) : {}),
    body: docs.body.toSpliced(at, 0, ...added),
  };
  if (kind === "copybrief") return result;
  // Another overload may not have all the parameters that the source describes.
  const params = (role: "params" | "tparams"): DocParam[] => {
    const isNew = (name: string): boolean => entity !== null && entity[role].has(name) && !docs[role].some(({ names }) => names.includes(name));
    return docs[role].toSpliced(docs[role].length - own[role].length, 0, ...copied[role].flatMap((param) => withNames(param, isNew)));
  };
  return {
    ...result,
    params: params("params"),
    tparams: params("tparams"),
    returns: docs.returns ?? copied.returns,
    retvals: docs.retvals.length > 0 ? docs.retvals : copied.retvals,
    throws: docs.throws.length > 0 ? docs.throws : copied.throws,
  };
}
