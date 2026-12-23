/**
 * Writes a `Model` in the compact form of `test/fixtures/<name>/model.txt`, which is meant to be written and read by
 * people.
 *
 * ```text
 * page class f/Box "f::Box"             a page: kind, path and title
 *   = struct f::Box @4-9 (group core)   the symbol that it is about, with its lines and what is unusual about it
 *     : Brief text. [K]                 its documentation, see below
 *   #get get                            a section: anchor and title
 *     = method f::Box::get(int) const @6 #get-*
 *   > f/Box/Part                        a page that it lists
 * group core "Core" < outer             what it is nested in
 * name Access in f::Box                 an @name block
 * file a.hpp                            only files with documentation
 * hidden private f::Box::secret         the rule and the symbol
 * inline f::v1                          an inline namespace that is left out of names
 * unresolved-link a.hpp:7 message       a problem
 * ```
 *
 * `-*` stands for the hash of an overload. Documentation has `:` for the brief description, `|` for a paragraph and the
 * names of commands for the rest. `{text -> page#anchor}` is a link, and `{text ?}` a reference that leads nowhere.
 */
import type { Block, Documentation, Inline, Model, Symbol, SymbolRef, Unit } from "../../src/core/model.ts";

export function compactModel(model: Model): string {
  const lines: string[] = [];
  const add = (depth: number, text: string): unknown => lines.push("  ".repeat(depth) + text);
  const addDocs = (depth: number, docs: Documentation | null): void => {
    for (const line of docs ? writeDocs(docs) : []) add(depth, line);
  };
  const addSymbol = (id: string, section: string | null): void => {
    const symbol = model.symbols[id] as Symbol;
    const anchor = model.placements[id]?.anchor ?? null;
    add(section === null ? 1 : 2, `= ${writeSymbol(symbol, model)}${anchor === section ? "" : ` #${mask(anchor ?? "")}`}`);
    addDocs(section === null ? 2 : 3, symbol.docs);
    for (const { name, access, isConstructor, targets, docs, section: block } of symbol.usings ?? []) {
      const names = targets.map((target) => model.symbols[target]?.qualifiedName).join(", ") || "?";
      const notes = [...(access === "public" ? [] : [access]), ...(block === null ? [] : [`name ${model.namedSections[block]?.title}`])];
      add(2, `using ${name}${isConstructor ? " (constructors)" : ""} -> ${names}${notes.length > 0 ? ` (${notes.join(", ")})` : ""}`);
      addDocs(3, docs);
    }
    for (const { tokens, docs } of symbol.requirements) {
      if (!docs) continue;
      add(2, `requires ${tokens.map(({ text }) => text).join("")}`);
      addDocs(3, docs);
    }
  };
  for (const { kind, path, title, symbol, group, namedSection, docs, sections, children } of Object.values(model.pages)) {
    add(0, `page ${kind} ${path} "${title}"`);
    if (symbol !== null) addSymbol(symbol, null);
    if (group !== null) add(1, `from group ${group}`);
    if (kind === "text") addDocs(1, docs);
    if (namedSection !== null) add(1, `from name ${model.namedSections[namedSection]?.title ?? namedSection}`);
    for (const { anchor, title: name, symbols } of sections) {
      add(1, `#${anchor} ${name}`);
      for (const id of symbols) addSymbol(id, anchor);
    }
    for (const child of children) add(1, `> ${child}`);
  }
  if (model.mainPage) {
    add(0, `main "${model.mainPage.title}"`);
    addDocs(1, model.mainPage.docs);
  }
  for (const { id, title, parents, docs } of Object.values(model.groups)) {
    add(0, `group ${id} "${title}"${parents.length > 0 ? ` < ${parents.join(", ")}` : ""}`);
    addDocs(1, docs);
  }
  for (const { title, parent, docs } of Object.values(model.namedSections)) {
    add(0, `name ${title}${parent === null ? "" : ` in ${model.symbols[parent]?.qualifiedName ?? parent}`}`);
    addDocs(1, docs);
  }
  for (const { path, docs } of Object.values(model.files)) {
    if (!docs) continue;
    add(0, `file ${path}`);
    addDocs(1, docs);
  }
  for (const { rule, qualifiedName } of model.suppressed) add(0, `hidden ${rule} ${qualifiedName}`);
  for (const { qualifiedName } of model.inlineNamespaces ?? []) add(0, `inline ${qualifiedName}`);
  for (const { rule, file, line, message } of model.problems) add(0, `${rule} ${file ?? "-"}:${line} ${message}`);
  return lines.join("\n");
}

const mask = (anchor: string): string => anchor.replace(/-[0-9a-f]{8}$/, "-*");

const code = (tokens: { text: string }[]): string => tokens.map(({ text }) => text).join("");

const CALLABLE = ["function", "method", "constructor", "destructor", "conversion", "deduction-guide"];

function writeSymbol(symbol: Symbol, model: Model): string {
  const { kind, qualifiedName, specializationArgs, params, qualifiers, access, isAnonymous, isFriend, groups, section } = symbol;
  const { line, endLine } = symbol.location;
  const notes = [
    ...(access === "public" ? [] : [access]),
    ...(isFriend ? ["friend"] : []),
    ...groups.map((id) => `group ${id}`),
    ...(section === null ? [] : [`name ${model.namedSections[section]?.title ?? section}`]),
  ];
  return [
    kind,
    (isAnonymous ? "(anonymous)" : qualifiedName) + (specializationArgs ?? "") +
      (CALLABLE.includes(kind) ? `(${params.map(({ type }) => code(type)).join(", ")})` : ""),
    ...qualifiers,
    line === endLine ? `@${line}` : `@${line}-${endLine}`,
    ...(notes.length > 0 ? [`(${notes.join(", ")})`] : []),
  ].join(" ");
}

const unitOf = (unit: Unit | null): string => (unit ? ` [${unit.source}]` : "");

export function writeDocs(docs: Documentation): string[] {
  const { brief, unit, body, params, tparams, returns, retvals, throws } = docs;
  const inline = (blocks: Block[]): string => writeBlocks(blocks).map((line) => line.replace(/^\| /, "")).join(" / ");
  const item = (role: string, all: Documentation["params"]): string[] =>
    all.map(({ names, direction, description, unit: own }) =>
      `${role} ${names.join(", ")}${direction === null ? "" : ` (${direction})`}: ${inline(description)}${unitOf(own)}`);
  return [
    ...(brief.length > 0 || unit ? [`: ${writeInlines(brief)}${unitOf(unit)}`] : []),
    ...writeBlocks(body),
    ...item("tparam", tparams),
    ...item("param", params),
    ...(returns ? [`returns ${inline(returns.description)}${unitOf(returns.unit)}`] : []),
    ...retvals.map(({ value, description }) => `retval ${value}: ${inline(description)}`),
    ...throws.map(({ type, ref, description }) => `throws ${ref.status === "resolved" ? link(type, ref) : type}: ${inline(description)}`),
  ];
}

function writeBlocks(blocks: Block[]): string[] {
  return blocks.flatMap((block): string[] => {
    switch (block.type) {
      case "paragraph":
        return [`| ${writeInlines(block.children)}`];
      case "heading":
        return [`${"#".repeat(block.level)} ${writeInlines(block.children)}`];
      case "list":
        return block.items.map((item) => `- ${writeBlocks(item).map((line) => line.replace(/^\| /, "")).join(" / ")}`);
      case "figure":
        return [`figure ${writeInlines(block.children)}${block.caption === null ? "" : ` ${block.caption}`}`];
      case "table":
        return [
          ...(block.caption ? [`caption ${writeInlines(block.caption)}`] : []),
          ...[block.header, ...block.rows].map((row) => `table ${row.map(writeInlines).join(" | ")}`),
          ...(block.spans ?? []).map(({ row, cell, columns, rows }) => `span ${row},${cell}: ${columns}x${rows}`),
        ];
      case "math":
        return [`$$${block.tex}$$`];
      case "code":
      case "verbatim":
        return [`${block.type}: ${block.text.replaceAll("\n", " / ")}`];
      case "snippet":
        return [`snippet ${block.file} ${block.tag ?? ""}: ${block.text?.replaceAll("\n", " / ") ?? "?"}`];
      case "quote":
        return writeBlocks(block.children).map((line) => `quote ${line}`);
      case "rule":
        return ["rule"];
      case "html":
        return [`html ${block.html}`];
      case "note":
        return [`${block.kind}${block.title ? ` (${writeInlines(block.title)})` : ""}: ${writeBlocks(block.children).map((line) => line.replace(/^\| /, "")).join(" / ")}`];
    }
  });
}

const link = (text: string, { status, place }: SymbolRef): string =>
  status === "resolved" && place ? `{${text} -> ${place.page || "main"}${place.anchor === null ? "" : `#${mask(place.anchor)}`}}` : `{${text} ?}`;

function writeInlines(nodes: Inline[]): string {
  return nodes.map((node): string => {
    switch (node.type) {
      case "text":
      case "unknown-command":
        return node.text;
      case "code":
        return node.ref ? link(`\`${node.text}\``, node.ref) : `\`${node.text}\``;
      case "symbol":
        return link(writeInlines(node.children), node.ref);
      case "emphasis":
        return `*${writeInlines(node.children)}*`;
      case "strong":
        return `**${writeInlines(node.children)}**`;
      case "strikethrough":
        return `~~${writeInlines(node.children)}~~`;
      case "math":
        return `$${node.tex}$`;
      case "link":
        return `[${writeInlines(node.children)}](${node.url})`;
      case "image":
        return `![${node.alt}](${node.asset ?? node.url}${node.size ? ` ${node.size.join("x")}` : ""}${node.width ? ` at ${node.width}` : ""})`;
      case "subscript":
        return `_{${writeInlines(node.children)}}`;
      case "superscript":
        return `^{${writeInlines(node.children)}}`;
      case "citation":
        return `[${node.number ?? "?"}: ${node.key}]`;
      case "anchor":
        return `(anchor ${node.id})`;
      case "break":
        return " / ";
      case "html":
        return node.html;
    }
  }).join("");
}
