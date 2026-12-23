/**
 * The form in which our model is compared with Doxygen (SPEC.md section 11.3), and everything that both sides
 * share: the types, the text normalisation, and `toComparable` for our own model. Doxygen's side is `convert.ts`.
 *
 * Whatever is normalised here can't be detected by the comparison, so each function says what it ignores.
 */
import type { Block, Documentation, Inline, Model, NamedSection, Symbol, Unit } from "../../src/core/model.ts";
import type { Access, SourceRange, SymbolKind, Token } from "../../src/core/raw.ts";

// ---------------------------------------------------------------- the form

/** Running text. Formulas and code blocks leave a mark in `text` and are listed by themselves. */
export interface ComparableText {
  text: string;
  /** `$...$` for inline and `\[...\]` for display formulas; environments as `\begin{...}...\end{...}`. */
  formulas: string[];
  code: { lang: string; text: string }[];
}

/** A `@param`, `@tparam`, `@retval` or `@throws`. */
export interface ComparableItem {
  /** Several names are joined with commas, such as `x,y`. */
  name: string;
  direction: string | null;
  description: ComparableText;
}

export interface ComparableNote {
  /** A `NoteKind`, or whatever else Doxygen reports, such as `author`. */
  kind: string;
  /** Only for `par`. */
  title: string;
  description: ComparableText;
}

export interface ComparableDocs {
  brief: ComparableText;
  /** Everything that isn't in one of the other roles. */
  body: ComparableText;
  params: ComparableItem[];
  tparams: ComparableItem[];
  returns: ComparableText | null;
  retvals: ComparableItem[];
  throws: ComparableItem[];
  /** In source order, conditions included. */
  notes: ComparableNote[];
}

export interface ComparableParam {
  name: string;
  type: string;
  /** The default value. */
  default: string | null;
}

export interface ComparableTemplateParam {
  name: string;
  /** Everything before the name, with `...` at the end for a pack. */
  introducer: string;
  /** Full name of the concept that the introducer links to, if it links to a documented one. */
  concept: string | null;
  default: string | null;
}

/** A documented requirement in a concept's `requires { ... }`. */
export interface ComparableRequirement {
  /** Without the `;`. */
  code: string;
  docs: ComparableDocs;
}

export interface ComparableBase {
  access: Access;
  isVirtual: boolean;
  /** Full name if it is linked, otherwise as written. No template arguments. */
  name: string;
  args: string;
}

export interface ComparableSymbol {
  kind: SymbolKind;
  /** Full name, with the arguments of specialisations: `fugacity::BaseEoS<std::dynamic_extent>::size`. */
  name: string;
  access: Access;
  /** Null for everything that can't be overloaded. */
  params: ComparableParam[] | null;
  /** `const`, `volatile`, `&` and `&&` of a member function. */
  qualifiers: string;
  templateParams: ComparableTemplateParam[];
  /** The requires clauses. */
  constraints: string[];
  bases: ComparableBase[];
  docs: ComparableDocs | null;
  /** Those with documentation. */
  requirements: ComparableRequirement[];
  /** Ids of the groups, sorted. */
  groups: string[];
  /** Title of the `@name` block. */
  section: string | null;
  /** Only used to pair declarations that look the same otherwise, by their order. */
  location: { file: string; line: number };
}

export interface ComparableGroup {
  id: string;
  title: string;
  /** Sorted ids. */
  parents: string[];
  docs: ComparableDocs | null;
}

export interface ComparableSection {
  title: string;
  /** Full name of the class around it, or null. */
  scope: string | null;
  docs: ComparableDocs | null;
}

/** A file with documentation, from `@file`. */
export interface ComparableFile {
  path: string;
  docs: ComparableDocs;
}

export interface Comparable {
  symbols: ComparableSymbol[];
  groups: ComparableGroup[];
  sections: ComparableSection[];
  files: ComparableFile[];
}

// ---------------------------------------------------------------- shared normalisation

export const TAB_SIZE = 4;

export const ANONYMOUS = "(anonymous)";

/** Ignores where white space is and how much, but not whether there is any. */
export function normaliseSpace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** For C++ code. Ignores all white space that doesn't separate two words, so `T *` equals `T*`. */
export function normaliseCpp(code: string): string {
  return normaliseSpace(code).replace(/(?<!\w) | (?!\w)/g, "");
}

/** Ignores white space, and attributes such as `[[maybe_unused]]`, which Doxygen leaves out. */
export function normaliseType(type: string): string {
  return normaliseCpp(type.replace(/\[\[.*?\]\]/gs, " "));
}

/** Ignores pairs of marks around code and emphasis, which Doxygen turns into HTML in group titles. */
export function normaliseTitle(title: string): string {
  return normaliseSpace(title.replace(/`([^`]*)`/g, "$1").replace(/(?<![\w*])(\*{1,2})(?=\S)([^*]+)(?<=\S)\1(?![\w*])/g, "$2"));
}

/**
 * Units are data in our model and text in Doxygen's. Both become `text [unit]` without a full stop on either
 * side of the bracket. So this can't tell whether our parser recognised a unit or left it in the text. A bracket
 * directly after a word is not a unit but an index, as in `x[i]`.
 */
export function normaliseUnit(text: string): string {
  return text.replace(/(?:^|\s*\.?\s+)\[([^[\]]+)\]\s*\.?$/, (_, unit: string) => ` [${unit.trim()}]`).trim();
}

/** Doxygen writes tabs as spaces, up to the next multiple of its `TAB_SIZE`. */
function expandTabs(line: string): string {
  return line.split("\t").reduce((before, after) => before + " ".repeat(TAB_SIZE - (before.length % TAB_SIZE)) + after);
}

/** Ignores empty lines at both ends, spaces at line ends, indentation shared by all lines, and tabs against spaces. */
export function normaliseCode(code: string): string {
  const lines = code.split(/\r?\n/).map((line) => expandTabs(line).trimEnd());
  while (lines[0] === "") lines.shift();
  while (lines.at(-1) === "") lines.pop();
  const indents = lines.filter((line) => line !== "").map((line) => line.length - line.trimStart().length);
  const shared = Math.min(...indents);
  return lines.map((line) => line.slice(shared)).join("\n");
}

const CPP_NAMES = new Set(["", "c++", "cc", "cxx", "h", "hh", "hpp", "hxx"]);

/** `.cpp`, `example.hpp`, `c++` and no language at all are the same: the examples in a C++ header are C++. */
export function normaliseLanguage(lang: string): string {
  const name = lang.trim().replace(/^.*\./, "").toLowerCase();
  return CPP_NAMES.has(name) ? "cpp" : name;
}

/** Ignores white space and the kind of delimiter around environments, but not inline against display. */
export function normaliseFormula(tex: string, display: boolean): string {
  const body = normaliseSpace(tex);
  if (display && /^\\begin\{/.test(body)) return body;
  return display ? `\\[${body}\\]` : `$${body}$`;
}

/**
 * What both tree walkers produce. What is not part of it can't be compared: emphasis, whether something is code, a
 * list or a table, the addresses of links and images, the targets of references, and where notes are in the text.
 */
export type Piece =
  | { type: "text"; text: string }
  /** The border of a paragraph, list item, cell and so on: at least a space. */
  | { type: "gap" }
  | { type: "formula"; tex: string; display: boolean }
  | { type: "code"; lang: string; text: string };

export const FORMULA_MARK = "⟨formula⟩";
export const CODE_MARK = "⟨code⟩";

export function toText(pieces: Piece[]): ComparableText {
  const result: ComparableText = { text: "", formulas: [], code: [] };
  for (const piece of pieces) {
    if (piece.type === "text") result.text += piece.text;
    else if (piece.type === "gap") result.text += " ";
    else if (piece.type === "formula") {
      const formula = normaliseFormula(piece.tex, piece.display);
      result.formulas.push(formula);
      result.text += formula.startsWith("$") ? FORMULA_MARK : ` ${FORMULA_MARK} `;
    } else {
      result.code.push({ lang: normaliseLanguage(piece.lang), text: normaliseCode(piece.text) });
      result.text += ` ${CODE_MARK} `;
    }
  }
  result.text = normaliseSpace(result.text);
  return result;
}

/** For the roles that can end with a unit. */
export function toTextWithUnit(pieces: Piece[]): ComparableText {
  const result = toText(pieces);
  return { ...result, text: normaliseUnit(result.text) };
}

/** Null when there is nothing in any role: an empty comment equals no comment. */
export function docsOrNull(docs: ComparableDocs): ComparableDocs | null {
  const { brief, body, params, tparams, returns, retvals, throws, notes } = docs;
  const lists = [params, tparams, retvals, throws, notes];
  return brief.text === "" && body.text === "" && returns === null && lists.every((list) => list.length === 0) ? null : docs;
}

/** Splits the arguments at the end from the name: `A<int>::B<T>` becomes `A<int>::B` and `<T>`. */
export function splitArgs(code: string): [name: string, args: string] {
  let depth = 0;
  for (let i = code.length - 1; code.endsWith(">") && i > 0; i -= 1) {
    if (code[i] === ">") depth += 1;
    else if (code[i] === "<") depth -= 1;
    if (depth === 0) return [code.slice(0, i), code.slice(i)];
  }
  return [code, ""];
}

/** `f(void)` is the C way to write `f()`. */
export function normaliseParams(params: ComparableParam[]): ComparableParam[] {
  return params.length === 1 && params[0]?.type === "void" && params[0].name === "" ? [] : params;
}

const CLASS_KINDS: ReadonlySet<SymbolKind> = new Set<SymbolKind>(["class", "struct", "union"]);
export const isClass = (kind: SymbolKind): boolean => CLASS_KINDS.has(kind);

const CALLABLE: ReadonlySet<SymbolKind> = new Set<SymbolKind>([
  "function", "method", "constructor", "destructor", "conversion", "deduction-guide", "macro",
]);
export const isCallable = (kind: SymbolKind): boolean => CALLABLE.has(kind);

/** What identifies a declaration: its full name and, except for macros, parameter types and qualifiers. */
export function identity(symbol: ComparableSymbol): string {
  if (symbol.params === null || symbol.kind === "macro") return symbol.name;
  const types = symbol.params.map((param) => param.type).join(", ");
  return `${symbol.name}(${types})${symbol.qualifiers && ` ${symbol.qualifiers}`}`;
}

/** What tells declarations with the same `identity` apart. */
export function overload({ templateParams, constraints }: ComparableSymbol): string {
  return JSON.stringify([templateParams.map(({ name, introducer }) => [name, introducer]), constraints]);
}

// ---------------------------------------------------------------- our model

/** Raw HTML that only formats. Doxygen understands it, and our model keeps it as written. */
const FORMATTING_HTML = /^<\/?(?:a|b|i|em|strong|code|tt|kbd|sub|sup|small|span|s|del|ins|u|p|br|hr)\b[^>]*>$/i;

function inlinePieces(nodes: Inline[]): Piece[] {
  return nodes.flatMap((node): Piece[] => {
    switch (node.type) {
      case "text":
      case "code":
      case "unknown-command":
        return [{ type: "text", text: node.text }];
      case "emphasis":
      case "strong":
      case "strikethrough":
      case "subscript":
      case "superscript":
      case "link":
      case "symbol":
        return inlinePieces(node.children);
      case "math":
        return [{ type: "formula", tex: node.tex, display: false }];
      case "image":
        return [{ type: "text", text: node.alt }];
      case "citation":
        return [{ type: "text", text: `[${node.key}]` }];
      case "anchor":
        return [];
      case "break":
        return [{ type: "gap" }];
      case "html":
        return FORMATTING_HTML.test(node.html)
          ? /^<\/?(?:br|p|hr)\b/i.test(node.html) ? [{ type: "gap" }] : []
          : [{ type: "text", text: node.html }];
    }
  });
}

/** The text of some blocks. Notes are moved to `notes`, wherever they are. */
function blockPieces(blocks: Block[], notes: ComparableNote[]): Piece[] {
  const gap: Piece = { type: "gap" };
  return blocks.flatMap((block): Piece[] => {
    switch (block.type) {
      case "paragraph":
      case "heading":
        return [gap, ...inlinePieces(block.children), gap];
      case "list":
        return block.items.flatMap((item) => [gap, ...blockPieces(item, notes), gap]);
      case "figure":
        return [gap, ...(block.caption === null ? [] : [{ type: "text" as const, text: block.caption }]), gap];
      case "table":
        return [block.caption ?? [], ...block.header, ...block.rows.flat()].flatMap((cell) => [gap, ...inlinePieces(cell), gap]);
      case "math":
        return [{ type: "formula", tex: block.tex, display: true }];
      case "code":
        return [{ type: "code", lang: block.lang, text: block.text }];
      case "snippet":
        return [{ type: "code", lang: block.lang, text: block.text ?? `(not loaded: ${block.file})` }];
      case "verbatim":
        return [{ type: "code", lang: "verbatim", text: block.text }];
      case "quote":
        return [gap, ...blockPieces(block.children, notes), gap];
      case "rule":
        return [gap];
      case "html":
        return [gap, { type: "text", text: block.html }, gap];
      case "note": {
        const note: ComparableNote = {
          kind: block.kind,
          title: toText(inlinePieces(block.title ?? [])).text,
          description: toText([]),
        };
        // Added first, so that a note inside this one comes after it, as in Doxygen.
        notes.push(note);
        note.description = toText(blockPieces(block.children, notes));
        return [gap];
      }
    }
  });
}

function unitPieces(unit: Unit | null): Piece[] {
  return unit ? [{ type: "text", text: ` [${unit.source}]` }] : [];
}

function toDocs(docs: Documentation | null): ComparableDocs | null {
  if (!docs) return null;
  const notes: ComparableNote[] = [];
  const described = (description: Block[], unit: Unit | null): ComparableText =>
    toTextWithUnit([...blockPieces(description, notes), ...unitPieces(unit)]);
  const items = (list: Documentation["params"]): ComparableItem[] =>
    list.map(({ names, direction, description, unit }) => ({
      name: names.join(","),
      direction,
      description: described(description, unit),
    }));
  return docsOrNull({
    brief: toTextWithUnit([...inlinePieces(docs.brief), ...unitPieces(docs.unit)]),
    body: toText(blockPieces(docs.body, notes)),
    params: items(docs.params),
    tparams: items(docs.tparams),
    returns: docs.returns && described(docs.returns.description, docs.returns.unit),
    retvals: docs.retvals.map(({ value, description }) => ({
      name: normaliseSpace(value), direction: null, description: described(description, null),
    })),
    throws: docs.throws.map(({ type, description }) => ({
      name: normaliseSpace(type), direction: null, description: described(description, null),
    })),
    notes,
  });
}

/** Joined with spaces, because the tokens may come without the white space between them. */
const written = (tokens: Token[]): string => tokens.map((token) => token.text).join(" ");

/** In the order in which they are compared: `volatile const` is the same as `const volatile`. */
const QUALIFIERS = ["const", "volatile", "&", "&&"];

/**
 * The symbol's name built from its parents: in full, and as `qualifiedName` must be, which is without the arguments
 * of specialisations, and without anonymous scopes and the inline namespaces that are left out. Null if a parent is
 * missing.
 */
function names(symbol: Symbol, symbols: Model["symbols"]): { full: string; plain: string } | null {
  const full = (symbol.name === "" ? ANONYMOUS : symbol.name) + (symbol.specializationArgs ?? "");
  const inline = symbol.inlineNamespace === undefined ? null : symbols[symbol.inlineNamespace];
  if (symbol.parent === null && inline === null) return { full, plain: symbol.name };
  const parent = symbol.parent === null ? null : symbols[symbol.parent];
  const outer = parent === null ? { full: "", plain: "" } : parent && names(parent, symbols);
  const around = inline === null ? outer : inline && names(inline, symbols);
  if (!outer || !around) return null;
  return { full: `${around.full}::${full}`, plain: [outer.plain, symbol.name].filter((name) => name !== "").join("::") };
}

/** If the name and the parents contradict each other, both are in the result, so that it can't equal Doxygen's. */
function fullName(symbol: Symbol, symbols: Model["symbols"]): string {
  const built = names(symbol, symbols);
  if (!built) return `${symbol.qualifiedName} (a parent is missing)`;
  const isConsistent = normaliseCpp(built.plain) === normaliseCpp(symbol.qualifiedName);
  return isConsistent ? normaliseCpp(built.full) : `${symbol.qualifiedName} (but inside its parents ${built.full})`;
}

function toSection(section: NamedSection, model: Model): ComparableSection {
  const parent = section.parent === null ? undefined : model.symbols[section.parent];
  return {
    title: normaliseTitle(section.title),
    scope: section.parent === null ? null : parent ? fullName(parent, model.symbols) : section.parent,
    docs: toDocs(section.docs),
  };
}

function toSymbol(symbol: Symbol, model: Model): ComparableSymbol {
  const concept = (tokens: Token[]): string | null => {
    for (const token of tokens) {
      const target = token.kind === "symbol" ? model.symbols[token.target] : undefined;
      if (target?.kind === "concept") return fullName(target, model.symbols);
    }
    return null;
  };
  const { kind } = symbol;
  const defaultOf = (tokens: Token[] | null): string | null => tokens && normaliseCpp(written(tokens));
  return {
    kind,
    name: fullName(symbol, model.symbols),
    access: symbol.access,
    params: isCallable(kind)
      ? normaliseParams(symbol.params.map((param) => ({
        name: param.name ?? "", type: normaliseType(written(param.type)), default: defaultOf(param.default),
      })))
      : null,
    qualifiers: kind === "method" || kind === "conversion" ? QUALIFIERS.filter((word) => symbol.qualifiers.includes(word)).join(" ") : "",
    templateParams: symbol.templateParams.map(({ name, introducer, isPack, default: value }) => ({
      name: name ?? "",
      default: defaultOf(value),
      introducer: normaliseCpp(written(introducer)).replace(/\.\.\.$/, "") + (isPack ? "..." : ""),
      concept: concept(introducer),
    })),
    constraints: symbol.constraints.map((tokens) => normaliseCpp(written(tokens))),
    bases: symbol.bases.map(({ access, isVirtual, type, target }) => {
      const [name, args] = splitArgs(normaliseCpp(written(type)));
      const linked = target === null ? undefined : model.symbols[target];
      return { access, isVirtual, name: linked ? splitArgs(fullName(linked, model.symbols))[0] : name, args };
    }),
    docs: toDocs(symbol.docs),
    requirements: symbol.requirements.flatMap(({ tokens, docs }) => {
      const converted = toDocs(docs);
      return converted ? [{ code: normaliseCpp(written(tokens)), docs: converted }] : [];
    }),
    groups: symbol.groups.map((id) => model.groups[id]?.id ?? id).sort(),
    section: symbol.section === null ? null : normaliseTitle(model.namedSections[symbol.section]?.title ?? symbol.section),
    location: locationOf(symbol.location),
  };
}

const locationOf = ({ file, line }: SourceRange): ComparableSymbol["location"] => ({ file, line });

/** Adds the inline namespaces that the model leaves out, for which it has nothing but the name. */
function withInline(model: Model): Model["symbols"] {
  const added = (model.inlineNamespaces ?? []).map(({ id, qualifiedName }): Symbol => {
    const at = qualifiedName.lastIndexOf("::");
    const outer = qualifiedName.slice(0, Math.max(at, 0));
    const around = [...Object.values(model.symbols), ...(model.inlineNamespaces ?? [])].find((one) => !("kind" in one && one.kind !== "namespace") && one.qualifiedName === outer);
    return {
      id, library: "main", kind: "namespace", name: at < 0 ? qualifiedName : qualifiedName.slice(at + 2), specializationArgs: null, qualifiedName,
      parent: around?.id ?? null, access: "public", signature: [], templateParams: [], constraints: [], params: [], returnType: null, type: null,
      attributes: ["inline"], qualifiers: [], bases: [], requirements: [], specializationOf: null, docs: null,
      location: { file: "", start: 0, end: 0, line: 0, column: 0, endLine: 0 }, include: null, groups: [], section: null, isFriend: false, isAnonymous: false,
    };
  });
  return { ...model.symbols, ...Object.fromEntries(added.map((one) => [one.id, one])) };
}

/**
 * Our model in the form for comparing, where inline namespaces are in every name. `suppressed`, `problems`, pages and placements are not part of it: build the
 * model with everything visible, because what is only listed as suppressed counts as missing.
 */
export function toComparable(model: Model): Comparable {
  const both = model.suppressed.find(({ id }) => id in model.symbols);
  if (both) throw new Error(`${both.qualifiedName} is suppressed, but also one of the model's symbols`);
  const symbols = withInline(model);
  return {
    symbols: Object.values(symbols).map((symbol) => toSymbol(symbol, { ...model, symbols })),
    groups: Object.values(model.groups).map(({ id, title, parents, docs }) => ({
      id,
      title: normaliseTitle(title),
      parents: parents.map((parent) => model.groups[parent]?.id ?? parent).sort(),
      docs: toDocs(docs),
    })),
    sections: Object.values(model.namedSections).map((section) => toSection(section, { ...model, symbols })),
    files: Object.values(model.files).flatMap((file) => {
      const docs = toDocs(file.docs);
      return docs ? [{ path: file.path, docs }] : [];
    }),
  };
}
