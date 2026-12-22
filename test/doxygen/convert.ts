/**
 * Doxygen's XML in the form for comparing. This is the reference: it reports what Doxygen says, also where Doxygen
 * is wrong (SPEC.md section 4.2). Such cases belong in the list of accepted differences, not here.
 *
 * What it leaves out, because our model has no place for it: files and their documentation, pages, `friend class`
 * declarations, and the nameless member that Doxygen adds for an anonymous union.
 */
import type { Access, SymbolKind } from "../../src/core/raw.ts";
import {
  ANONYMOUS, docsOrNull, identity, isCallable, isClass, normaliseCpp, normaliseParams, normaliseSpace, normaliseTitle,
  normaliseType, toText, toTextWithUnit,
  type Comparable, type ComparableBase, type ComparableDocs, type ComparableGroup, type ComparableItem,
  type ComparableSection, type ComparableSymbol, type ComparableTemplateParam, type Piece,
} from "./comparable.ts";
import { element, elements, parseXml, textOf, type XmlElement, type XmlNode } from "./xml.ts";

// ---------------------------------------------------------------- documentation

/** Elements that only format the text inside them. */
const INLINE = new Set([
  "bold", "emphasis", "computeroutput", "ref", "ulink", "underline", "strike", "s", "del", "ins", "subscript",
  "superscript", "small", "center", "cite", "highlight",
]);

/** Elements that stand apart from the text around them. */
const BLOCK = new Set([
  "para", "parblock", "internal", "blockquote", "itemizedlist", "orderedlist", "listitem", "table", "row", "entry",
  "caption", "sect1", "sect2", "sect3", "sect4", "sect5", "sect6", "title", "heading", "variablelist", "varlistentry",
  "term", "details", "summary", "hruler", "simplesectsep",
]);

/** Elements that end a first paragraph, so that what follows is no longer part of the brief description. */
const ENDS_BRIEF = new Set([
  ...BLOCK, "programlisting", "verbatim", "preformatted", "simplesect", "parameterlist", "xrefsect",
]);

/** Doxygen writes some characters as elements. `--` and `---` go back to what was in the comment. */
const CHARACTERS: Record<string, string> = {
  sp: " ", nonbreakablespace: " ", ndash: "--", mdash: "---", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  copy: "©", trademark: "™", registered: "®", deg: "°", plusmn: "±", times: "×", middot: "·", frac12: "½",
  sup2: "²", sup3: "³", micro: "µ", le: "≤", ge: "≥", ne: "≠", asymp: "≈", infin: "∞", part: "∂", nabla: "∇",
  sum: "∑", radic: "√", rarr: "→", larr: "←", harr: "↔", rArr: "⇒", alpha: "α", beta: "β", gamma: "γ", delta: "δ",
  epsilon: "ε", lambda: "λ", mu: "μ", pi: "π", rho: "ρ", sigma: "σ", omega: "ω", Delta: "Δ", Omega: "Ω", Psi: "Ψ",
};

function emptyDocs(): ComparableDocs {
  const nothing = toText([]);
  return { brief: nothing, body: nothing, params: [], tparams: [], returns: null, retvals: [], throws: [], notes: [] };
}

const isFormula = (node: XmlNode): node is XmlElement => typeof node !== "string" && node.tag === "formula";

function formula(node: XmlElement): Piece {
  const written = textOf(node).trim();
  const [, inline] = /^\$(.*)\$$/s.exec(written) ?? [];
  const [, display] = /^\\\[(.*)\\\]$/s.exec(written) ?? [];
  if (inline !== undefined) return { type: "formula", tex: inline, display: false };
  if (display !== undefined || written.startsWith("\\begin{")) {
    return { type: "formula", tex: display ?? written, display: true };
  }
  throw new Error(`Unknown kind of formula in Doxygen's XML: ${written}`);
}

/** The text of some nodes. Everything with a role of its own goes into `docs` instead. */
function pieces(nodes: XmlNode[], docs: ComparableDocs): Piece[] {
  const gap: Piece = { type: "gap" };
  return nodes.flatMap((node): Piece[] => {
    if (typeof node === "string") return [{ type: "text", text: node }];
    const { tag, attributes, children } = node;
    if (INLINE.has(tag)) return pieces(children, docs);
    if (BLOCK.has(tag)) return [gap, ...pieces(children, docs), gap];
    const character = CHARACTERS[tag];
    if (character !== undefined) return [{ type: "text", text: character }];
    switch (tag) {
      case "formula":
        return [formula(node)];
      case "linebreak":
        return [gap];
      case "anchor":
        return [];
      case "image":
        return [{ type: "text", text: attributes["alt"] ?? textOf(node) }];
      case "programlisting": {
        const lines = elements(node, "codeline").map((line) => toCode(line));
        return [{ type: "code", lang: attributes["filename"] ?? "", text: lines.join("\n") }];
      }
      case "verbatim":
      case "preformatted":
        return [{ type: "code", lang: "verbatim", text: textOf(node) }];
      case "simplesect":
      case "xrefsect":
        addNote(node, docs);
        return [gap];
      case "parameterlist":
        addItems(node, docs);
        return [gap];
      default:
        throw new Error(`<${tag}> in Doxygen's documentation is not handled. Add it to test/doxygen/convert.ts`);
    }
  });
}

function toCode(node: XmlNode): string {
  if (typeof node === "string") return node;
  return node.tag === "sp" ? " " : node.children.map(toCode).join("");
}

function addNote(node: XmlElement, docs: ComparableDocs): void {
  if (node.tag === "xrefsect") {
    const note = { kind: textOf(element(node, "xreftitle")).trim().toLowerCase(), title: "", description: toText([]) };
    docs.notes.push(note);
    note.description = toText(pieces(elements(node, "xrefdescription").flatMap(({ children }) => children), docs));
    return;
  }
  const kind = node.attributes["kind"] ?? "";
  const content = node.children.filter((child) => typeof child === "string" || child.tag !== "title");
  if (kind === "return") {
    const description = toTextWithUnit(pieces(content, docs));
    if (docs.returns) {
      docs.returns = {
        text: normaliseSpace(`${docs.returns.text} ${description.text}`),
        formulas: [...docs.returns.formulas, ...description.formulas],
        code: [...docs.returns.code, ...description.code],
      };
    } else docs.returns = description;
    return;
  }
  const title = toText(pieces(element(node, "title")?.children ?? [], docs)).text;
  const note = { kind, title, description: toText([]) };
  docs.notes.push(note);
  note.description = toText(pieces(content, docs));
}

function addItems(node: XmlElement, docs: ComparableDocs): void {
  const lists: Record<string, ComparableItem[]> = {
    param: docs.params, templateparam: docs.tparams, retval: docs.retvals, exception: docs.throws,
  };
  const kind = node.attributes["kind"] ?? "";
  const list = lists[kind];
  if (!list) throw new Error(`Unknown kind of <parameterlist> in Doxygen's XML: ${kind}`);
  for (const item of elements(node, "parameteritem")) {
    const names = elements(item, "parameternamelist").flatMap((entry) => elements(entry, "parametername"));
    const direction = names[0]?.attributes["direction"] ?? null;
    list.push({
      name: names.map((name) => normaliseSpace(textOf(name))).join(","),
      direction: direction === "inout" ? "in,out" : direction,
      description: toTextWithUnit(pieces(element(item, "parameterdescription")?.children ?? [], docs)),
    });
  }
}

/**
 * Splits the first paragraph from the rest. Doxygen only fills `<briefdescription>` for `@brief` and comments of one
 * line. Our rule is that the first paragraph is the brief description, with or without `@brief`.
 */
function splitBrief(nodes: XmlNode[]): [XmlNode[], XmlNode[]] {
  const first = nodes.findIndex((node) => typeof node !== "string" || node.trim() !== "");
  const node = nodes[first];
  if (node === undefined) return [[], []];
  const rest = nodes.slice(first + 1);
  if (typeof node === "string") return [[node], rest];
  if (node.tag === "internal") return splitBrief([...node.children, ...rest]);
  if (node.tag !== "para") return [[], nodes];
  const end = node.children.findIndex((child) =>
    typeof child !== "string" &&
    (ENDS_BRIEF.has(child.tag) || (isFormula(child) && !textOf(child).trim().startsWith("$"))));
  if (end === -1) return [node.children, rest];
  return [node.children.slice(0, end), [{ ...node, children: node.children.slice(end) }, ...rest]];
}

function toDocs(brief: XmlNode[], detailed: XmlNode[]): ComparableDocs | null {
  const docs = emptyDocs();
  const [first, rest] = textOf({ tag: "", attributes: {}, children: brief }).trim() === "" ? splitBrief(detailed) : [brief, detailed];
  docs.brief = toTextWithUnit(pieces(first, docs));
  docs.body = toText(pieces(rest, docs));
  return docsOrNull(docs);
}

function docsOf(node: XmlElement): ComparableDocs | null {
  const children = (tag: string): XmlNode[] => element(node, tag)?.children ?? [];
  return toDocs(children("briefdescription"), [...children("detaileddescription"), ...children("inbodydescription")]);
}

// ---------------------------------------------------------------- symbols

/** Doxygen's names for anonymous things: `@123`, `__unnamed0__`, `[union].x`, `anonymous_namespace{a.hpp}`. */
function toName(name: string): string {
  return normaliseCpp(name.replace(/anonymous_namespace\{[^}]*\}|\[\w+\]\.\w+|@\d+|__unnamed\d+__/g, ANONYMOUS));
}

const withoutArgs = (name: string): string => (name.endsWith(">") ? name.slice(0, name.indexOf("<")) : name);

function toAccess(node: XmlElement): Access {
  const access = node.attributes["prot"] ?? "public";
  if (access !== "public" && access !== "protected" && access !== "private") {
    throw new Error(`Unknown access in Doxygen's XML: ${access}`);
  }
  return access;
}

function locationOf(node: XmlElement): ComparableSymbol["location"] {
  const { file = "", line = "0" } = element(node, "location")?.attributes ?? {};
  return { file, line: Number(line) };
}

interface Entry {
  symbol: ComparableSymbol;
  isFriend: boolean;
}

/** Names of the compounds by id, for resolving links. */
interface Names {
  classes: Map<string, string>;
  concepts: Map<string, string>;
}

function toTemplateParams(node: XmlElement, names: Names): ComparableTemplateParam[] {
  return elements(element(node, "templateparamlist"), "param").map((param) => {
    const type = element(param, "type");
    const code = normaliseSpace(textOf(type));
    const declared = textOf(element(param, "declname"));
    // Without a concept or pack, `typename T` is all in the type.
    const [, introducer = code, name = ""] =
      declared === "" ? (/^(.*\b(?:typename|class)(?: ?\.\.\.)?) ?\b(\w+)$/.exec(code) ?? []) : [undefined, code, declared];
    const linked = elements(type, "ref").map((ref) => names.concepts.get(ref.attributes["refid"] ?? ""));
    return { name, introducer: normaliseCpp(introducer), concept: linked.find((concept) => concept !== undefined) ?? null };
  });
}

const toConstraints = (node: XmlElement): string[] =>
  elements(node, "requiresclause").map((clause) => normaliseCpp(textOf(clause)));

function toBases(compound: XmlElement, names: Names): ComparableBase[] {
  return elements(compound, "basecompoundref").map((node) => {
    const code = normaliseCpp(textOf(node));
    const name = withoutArgs(code);
    const linked = names.classes.get(node.attributes["refid"] ?? "");
    return {
      access: toAccess(node),
      isVirtual: node.attributes["virt"] === "virtual",
      name: linked === undefined ? name : withoutArgs(linked),
      args: code.slice(name.length),
    };
  });
}

function compoundSymbol(compound: XmlElement, kind: SymbolKind, names: Names): ComparableSymbol {
  const parts = elements(element(compound, "conceptparts"), "docpart");
  return {
    kind,
    name: toName(textOf(element(compound, "compoundname"))),
    access: toAccess(compound),
    params: null,
    qualifiers: "",
    templateParams: toTemplateParams(compound, names),
    constraints: toConstraints(compound),
    bases: toBases(compound, names),
    docs: docsOf(compound),
    requirements: parts.flatMap((part) => toDocs([], part.children) ?? []),
    groups: [],
    section: null,
    location: locationOf(compound),
  };
}

function functionKind(member: XmlElement, name: string, scope: string, inClass: boolean): SymbolKind {
  const hasNoType = textOf(element(member, "type")).trim() === "";
  if (!inClass) return hasNoType && /\)\s*->/.test(textOf(element(member, "argsstring"))) ? "deduction-guide" : "function";
  if (name.startsWith("~")) return "destructor";
  const own = withoutArgs(scope).replace(/^.*::/, "");
  if (withoutArgs(name) === own) return "constructor";
  return hasNoType && /^operator\b/.test(name) ? "conversion" : "method";
}

/** A member and, for enums, its enumerators. Empty for what has no place in our model. */
function memberSymbols(member: XmlElement, names: Names, classScopes: Set<string>): Entry[] {
  const kind = member.attributes["kind"] ?? "";
  const written = textOf(element(member, "name"));
  const own = toName(written);
  const argsstring = textOf(element(member, "argsstring"));
  const isFriend = kind === "friend";
  if (isFriend && !argsstring.includes("(")) return [];
  if (kind === "variable" && own === ANONYMOUS) return [];

  // Macros and what is in the global scope have no qualified name.
  const full = toName(textOf(element(member, "qualifiedname") ?? element(member, "name")));
  let scope = full.endsWith(`::${own}`) ? full.slice(0, -own.length - 2) : "";
  const inClass = classScopes.has(scope) && !isFriend;
  if (isFriend) {
    // It really belongs to the namespace around the class.
    while (classScopes.has(scope)) scope = scope.includes("::") ? parentOf(scope) : "";
  }

  const base = {
    name: isFriend && scope !== "" ? `${scope}::${own}` : isFriend ? own : full,
    access: inClass ? toAccess(member) : ("public" as const),
    params: null,
    qualifiers: "",
    templateParams: toTemplateParams(member, names),
    constraints: toConstraints(member),
    bases: [],
    docs: docsOf(member),
    requirements: [],
    groups: [],
    section: null,
    location: locationOf(member),
  };
  const only = (symbolKind: SymbolKind): Entry[] => [{ symbol: { ...base, kind: symbolKind }, isFriend: false }];

  switch (kind) {
    case "typedef":
      return only("type-alias");
    case "variable":
      return only(inClass ? "field" : "variable");
    case "enum": {
      const values = elements(member, "enumvalue").map((value): Entry => {
        const name = `${full}::${textOf(element(value, "name"))}`;
        const symbol = { ...base, kind: "enumerator" as const, name, docs: docsOf(value), groups: [], templateParams: [] };
        return { symbol, isFriend: false };
      });
      return [...only("enum"), ...values];
    }
    case "function":
    case "friend":
    case "define": {
      const symbolKind = kind === "define" ? "macro" : functionKind(member, own, scope, inClass);
      const params = elements(member, "param").map((param) => ({
        // `defname` is the name in the definition, for when the declaration has none.
        name: textOf(element(param, "declname") ?? element(param, "defname")),
        type: normaliseType(textOf(element(param, "type")) + textOf(element(param, "array"))),
      }));
      const { const: isConst, volatile: isVolatile, refqual } = member.attributes;
      const qualifiers = [
        isConst === "yes" && "const",
        isVolatile === "yes" && "volatile",
        refqual === "lvalue" && "&",
        refqual === "rvalue" && "&&",
      ].filter((word) => word !== false);
      const symbol = {
        ...base,
        kind: symbolKind,
        params: isCallable(symbolKind) ? normaliseParams(params) : null,
        qualifiers: inClass ? qualifiers.join(" ") : "",
      };
      return [{ symbol, isFriend }];
    }
    default:
      throw new Error(`Doxygen's member kind ${kind} (${full}) is not handled. Add it to test/doxygen/convert.ts`);
  }
}

/** Everything before the last `::` that is not inside template arguments. */
function parentOf(name: string): string {
  let depth = 0;
  for (let i = name.length - 1; i > 0; i -= 1) {
    if (name[i] === ">") depth += 1;
    else if (name[i] === "<") depth -= 1;
    else if (depth === 0 && name.startsWith("::", i)) return name.slice(0, i);
  }
  return "";
}

/** Drops friend declarations of a function that is also there by itself, unless their documentation differs. */
function mergeFriends(entries: Entry[]): ComparableSymbol[] {
  const kept = new Map<string, string[]>();
  const isNew = (symbol: ComparableSymbol): boolean => {
    const docs = JSON.stringify(symbol.docs);
    const seen = kept.get(identity(symbol)) ?? [];
    if (seen.includes(docs)) return false;
    kept.set(identity(symbol), [...seen, docs]);
    return true;
  };
  for (const { symbol, isFriend } of entries) if (!isFriend) isNew(symbol);
  return entries.filter(({ symbol, isFriend }) => !isFriend || isNew(symbol)).map(({ symbol }) => symbol);
}

// ---------------------------------------------------------------- files

const COMPOUNDS: Record<string, SymbolKind> = {
  class: "class", struct: "struct", union: "union", concept: "concept", namespace: "namespace",
};
/** Their members count, but they are nothing in our model themselves. */
const CONTAINERS = new Set(["file", "group"]);
const IGNORED = new Set(["dir", "page", "example"]);

/** @param xml The files by name, as from `runDoxygen`. */
export function convert(xml: Record<string, string>): Comparable {
  const compounds = Object.values(xml)
    .flatMap((text) => elements(parseXml(text), "compounddef"))
    .filter(({ attributes }) => !IGNORED.has(attributes["kind"] ?? ""));

  const names: Names = { classes: new Map(), concepts: new Map() };
  const titles = new Map<string, string>();
  for (const compound of compounds) {
    const { id = "", kind = "" } = compound.attributes;
    const name = textOf(element(compound, "compoundname"));
    const symbolKind = COMPOUNDS[kind];
    if (symbolKind === undefined && !CONTAINERS.has(kind)) {
      throw new Error(`Doxygen's compound kind ${kind} (${name}) is not handled. Add it to test/doxygen/convert.ts`);
    }
    if (symbolKind === "concept") names.concepts.set(id, toName(name));
    else if (symbolKind && isClass(symbolKind)) names.classes.set(id, toName(name));
    else if (kind === "group") titles.set(id, name);
  }
  const classScopes = new Set(names.classes.values());

  const entries: Entry[] = [];
  // Doxygen reuses ids, for example for the members that it copies into specialisations.
  const byId = new Map<string, Entry[]>();
  const add = (id: string, added: Entry[]): void => {
    entries.push(...added);
    byId.set(id, [...(byId.get(id) ?? []), ...added.slice(0, 1)]);
  };
  const memberEntries = new Map<XmlElement, Entry[]>();
  for (const compound of compounds) {
    const { id = "", kind = "" } = compound.attributes;
    const symbolKind = COMPOUNDS[kind];
    if (symbolKind) add(id, [{ symbol: compoundSymbol(compound, symbolKind, names), isFriend: false }]);
    for (const member of elements(compound, "sectiondef").flatMap((section) => elements(section, "memberdef"))) {
      const added = memberSymbols(member, names, classScopes);
      memberEntries.set(member, added);
      add(member.attributes["id"] ?? "", added);
    }
  }

  /** The symbols that a section or group lists, in full or by id. */
  const listed = (parent: XmlElement): Entry[] => [
    ...elements(parent, "memberdef").flatMap((member) => memberEntries.get(member)?.slice(0, 1) ?? []),
    ...elements(parent, "member", "innerclass", "innerconcept", "innernamespace")
      .flatMap(({ attributes }) => byId.get(attributes["refid"] ?? "") ?? []),
  ];

  const groups: ComparableGroup[] = [];
  const sections = new Map<string, ComparableSection>();
  const parents = new Map<string, string[]>();
  for (const compound of compounds) {
    const { id = "", kind = "" } = compound.attributes;
    const isGroup = kind === "group";
    if (isGroup) {
      for (const { symbol } of [compound, ...elements(compound, "sectiondef")].flatMap(listed)) {
        const group = titles.get(id) ?? id;
        if (!symbol.groups.includes(group)) symbol.groups = [...symbol.groups, group].sort();
      }
      for (const { attributes } of elements(compound, "innergroup")) {
        const child = attributes["refid"] ?? "";
        parents.set(child, [...(parents.get(child) ?? []), titles.get(id) ?? id].sort());
      }
    }
    for (const node of elements(compound, "sectiondef")) {
      const title = normaliseTitle(textOf(element(node, "header")));
      if (title === "") continue;
      const members = listed(node);
      for (const { symbol } of members) symbol.section = title;
      // Members of a class can be listed in a group, so the kind of compound does not tell.
      const outer = members.map(({ symbol }) => parentOf(symbol.name)).find((name) => classScopes.has(name));
      const docs = toDocs([], element(node, "description")?.children ?? []);
      // A block outside classes is listed in its namespace and again in the group of its members.
      const section = { title, scope: outer ?? null, docs };
      sections.set(JSON.stringify(section), section);
    }
  }
  for (const compound of compounds.filter(({ attributes }) => attributes["kind"] === "group")) {
    const id = compound.attributes["id"] ?? "";
    groups.push({
      id: titles.get(id) ?? id,
      title: normaliseTitle(textOf(element(compound, "title")).replace(/<\/?\w+[^>]*>/g, "")),
      parents: parents.get(id) ?? [],
      docs: docsOf(compound),
    });
  }
  return { symbols: mergeFriends(entries), groups, sections: [...sections.values()] };
}
