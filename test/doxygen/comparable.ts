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
}

export interface ComparableTemplateParam {
  name: string;
  /** Everything before the name, with `...` at the end for a pack. */
  introducer: string;
  /** Full name of the concept that the introducer links to, if it links to a documented one. */
  concept: string | null;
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
  /** Documentation inside a concept's `requires { ... }`. */
  requirements: ComparableDocs[];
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

export interface Comparable {
  symbols: ComparableSymbol[];
  groups: ComparableGroup[];
  sections: ComparableSection[];
}

// ---------------------------------------------------------------- shared normalisation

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

/** Ignores the marks around code and emphasis, which Doxygen turns into HTML in group titles. */
export function normaliseTitle(title: string): string {
  return normaliseSpace(title.replace(/[*`]/g, ""));
}

/**
 * Units are data in our model and text in Doxygen's. Both become `text [unit]` without a full stop on either
 * side of the bracket. So this can't tell whether our parser recognised a unit or left it in the text.
 */
export function normaliseUnit(text: string): string {
  return text.replace(/\s*\.?\s*\[([^[\]]+)\]\s*\.?$/, (_, unit: string) => ` [${unit.trim()}]`).trim();
}

/** Ignores empty lines at both ends, spaces at line ends and indentation shared by all lines. */
export function normaliseCode(code: string): string {
  const lines = code.split(/\r?\n/).map((line) => line.trimEnd());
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
  if (/^\\begin\{/.test(body)) return body;
  return display ? `\\[${body}\\]` : `$${body}$`;
}

/** What both tree walkers produce. Formatting is dropped by not being part of it. */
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
      case "link":
      case "symbol":
        return inlinePieces(node.children);
      case "math":
        return [{ type: "formula", tex: node.tex, display: false }];
      case "image":
        return [{ type: "text", text: node.alt }];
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
      case "table":
        return [block.header, ...block.rows].flat().flatMap((cell) => [gap, ...inlinePieces(cell), gap]);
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

/** The position after the bracket that closes the one at `open`. */
function afterBracket(code: string, open: number): number {
  const pairs: Record<string, string> = { "(": ")", "[": "]", "{": "}", "<": ">" };
  const expected: string[] = [];
  for (let i = open; i < code.length; i += 1) {
    const char = code.charAt(i);
    const closing = pairs[char];
    // `<` only counts directly inside other angle brackets; within parentheses it can be "less than".
    if (closing && (char !== "<" || i === open || expected.at(-1) === ">")) expected.push(closing);
    else if (char === expected.at(-1) && !(char === ">" && code.charAt(i - 1) === "-")) expected.pop();
    if (expected.length === 0) return i + 1;
  }
  return code.length;
}

/** `const`, `volatile`, `&` and `&&` after the parameters. The model has them only inside the signature. */
export function qualifiersOf(signature: string, name: string): string {
  const code = normaliseCpp(signature);
  const target = normaliseCpp(name);
  let i = 0;
  while (i < code.length) {
    const before = code.charAt(i - 1);
    // `virtual ~C()` has no space left before the name.
    if (code.startsWith(target, i) && (target.startsWith("~") || !/\w/.test(before))) {
      let after = i + target.length;
      if (code.charAt(after) === "<") after = afterBracket(code, after);
      if (code.charAt(after) === "(") {
        const rest = code.slice(afterBracket(code, after));
        return /^(?:const\b|volatile\b|&&?|\s)*/.exec(rest)?.[0].replace(/\b(?=&)/, " ").trim() ?? "";
      }
    }
    const template = /^template</.test(code.slice(i)) && !/\w/.test(before);
    if (template) i = afterBracket(code, i + "template".length);
    else if ("([{".includes(code.charAt(i))) i = afterBracket(code, i);
    else i += 1;
  }
  return "";
}

/** The symbol's name built from its parents, once with and once without the arguments of specialisations. */
function names(symbol: Symbol, symbols: Model["symbols"]): { full: string; plain: string } | null {
  const own = symbol.name === "" ? ANONYMOUS : symbol.name;
  const full = own + (symbol.specializationArgs ?? "");
  if (symbol.parent === null) return { full, plain: own };
  const parent = symbols[symbol.parent];
  const outer = parent && names(parent, symbols);
  return outer ? { full: `${outer.full}::${full}`, plain: `${outer.plain}::${own}` } : null;
}

function fullName(symbol: Symbol, symbols: Model["symbols"]): string {
  const built = names(symbol, symbols);
  const plain = normaliseCpp(symbol.qualifiedName);
  // Anonymous parts, and enumerators of unscoped enums, have no agreed spelling in `qualifiedName`. In all other
  // cases a disagreement is an error in the model, which then shows up as a symbol that only we have.
  const comparable = built && symbol.kind !== "enumerator" && !built.plain.includes(ANONYMOUS);
  return normaliseCpp(built && !(comparable && normaliseCpp(built.plain) !== plain) ? built.full : plain);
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
  const parent = symbol.parent === null ? undefined : model.symbols[symbol.parent];
  const isMember = parent !== undefined && isClass(parent.kind);
  const concept = (tokens: Token[]): string | null => {
    for (const token of tokens) {
      const target = token.kind === "symbol" ? model.symbols[token.target] : undefined;
      if (target?.kind === "concept") return fullName(target, model.symbols);
    }
    return null;
  };
  // The model does not say whether a static data member is a variable or a field, so both are fields.
  const kind = symbol.kind === "variable" && isMember ? "field" : symbol.kind;
  return {
    kind,
    name: fullName(symbol, model.symbols),
    access: symbol.access,
    params: isCallable(kind)
      ? normaliseParams(symbol.params.map(({ name, type }) => ({ name: name ?? "", type: normaliseType(written(type)) })))
      : null,
    qualifiers: isMember && isCallable(kind) ? qualifiersOf(written(symbol.signature), symbol.name) : "",
    templateParams: symbol.templateParams.map(({ name, introducer, isPack }) => ({
      name: name ?? "",
      introducer: normaliseCpp(written(introducer)).replace(/\.\.\.$/, "") + (isPack ? "..." : ""),
      concept: concept(introducer),
    })),
    constraints: symbol.constraints.map((tokens) => normaliseCpp(written(tokens))),
    bases: symbol.bases.map(({ access, isVirtual, type, target }) => {
      const code = normaliseCpp(written(type));
      const args = code.endsWith(">") ? code.slice(code.indexOf("<")) : "";
      const linked = target === null ? undefined : model.symbols[target];
      const name = linked?.qualifiedName ?? code.slice(0, code.length - args.length);
      return { access, isVirtual, name: normaliseCpp(name), args };
    }),
    docs: toDocs(symbol.docs),
    requirements: symbol.requirements.flatMap(({ docs }) => toDocs(docs) ?? []),
    groups: symbol.groups.map((id) => model.groups[id]?.id ?? id).sort(),
    section: symbol.section === null ? null : normaliseTitle(model.namedSections[symbol.section]?.title ?? symbol.section),
    location: locationOf(symbol.location),
  };
}

const locationOf = ({ file, line }: SourceRange): ComparableSymbol["location"] => ({ file, line });

/**
 * Our model in the form for comparing. `suppressed`, `problems`, pages and placements are not part of it: build the
 * model with everything visible, because what is only listed as suppressed counts as missing.
 */
export function toComparable(model: Model): Comparable {
  return {
    symbols: Object.values(model.symbols).map((symbol) => toSymbol(symbol, model)),
    groups: Object.values(model.groups).map(({ id, title, parents, docs }) => ({
      id,
      title: normaliseTitle(title),
      parents: parents.map((parent) => model.groups[parent]?.id ?? parent).sort(),
      docs: toDocs(docs),
    })),
    sections: Object.values(model.namedSections).map((section) => toSection(section, model)),
  };
}
