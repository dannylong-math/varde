/**
 * Stages 3 to 6 of the pipeline in SPEC.md section 6.1: from what the headers say to the model that the site shows.
 *
 * | Module | Does |
 * | --- | --- |
 * | `source` | Finds the comments and the code of a file |
 * | `attach` | Finds out what each comment is about |
 * | `entities` | Merges declarations and decides what is hidden |
 * | `families`, `names`, `pages` | Give everything a page, an address and an anchor |
 * | `lookup`, `documents` | Turn names into links, copy and join documentation |
 * | `checks`, `invariants` | Report mistakes in the headers, and in varde itself |
 *
 * `snippets` is for the loader, which can read files.
 */
import type { Documentation, Group, Model, NamedSection, Problem, SourceFile, Symbol } from "../model.ts";
import { MODEL_VERSION } from "../model.ts";
import type { ResolvedOptions } from "../options.ts";
import type { RawDecl, RawProgram, Requirement, Token } from "../raw.ts";
import { type DocsEntry, parseComment } from "../comments/parse.ts";
import { type AnnotatedFile, type Attachments, attachComments, type GroupDraft, type Membership, type Part, redirectTypedefs } from "./attach.ts";
import { checkMath, checkParams, checkReading, checkUndocumented } from "./checks.ts";
import { Documents, type Label } from "./documents.ts";
import { type Entity, listSuppressed, mergeDeclarations, suppress } from "./entities.ts";
import { findFamilies } from "./families.ts";
import { checkInvariants } from "./invariants.ts";
import { Lookup } from "./lookup.ts";
import { type PagePlan, planPages } from "./pages.ts";
import { SourceText } from "./source.ts";
import { visitDocs } from "./tree.ts";

/** The options that matter for the model. */
export type ModelOptions = Pick<ResolvedOptions, "namespaces" | "include" | "families" | "units" | "math" | "lint">;

/** Builds the model. The same program and options always give the same model. */
export function buildModel(program: RawProgram, options: ModelOptions): Model {
  const files = program.files.map((file): AnnotatedFile => {
    const source = new SourceText(file);
    return { source, decls: [], parsed: source.comments.map((comment) => parseComment(comment, options)) };
  });
  const sources = new Map(files.map(({ source }) => [source.path, source]));
  const byPath = new Map(files.map((file) => [file.source.path, file]));
  for (const decl of program.decls) byPath.get(decl.range.file)?.decls.push(decl);

  const attached = attachComments(files);
  redirectTypedefs(program.decls, attached.decls);
  const entities = mergeDeclarations(program, attached);
  const rules = suppress(entities, options);
  const isVisible = ({ id }: Entity): boolean => !rules.has(id);
  const visible = [...entities.values()].filter(isVisible);

  const groupsOf = ({ groups }: Entity): string[] => [...new Set(groups.map(({ id }) => id))].filter((id) => attached.groups.has(id));
  const families = findFamilies(visible, groupsOf, attached, options.families);
  const anchors = anchorsOf(files);
  const plan = planPages({ visible, entities, groupsOf, groups: attached.groups, sections: attached.sections, families, anchors });

  const isListed = ({ main }: Entity): boolean => main.kind === "namespace" && options.namespaces.includes(main.qualifiedName);
  const documents = new Documents({
    entities, isVisible, sources, labels: labelsOf(plan, visible, attached),
    lookup: new Lookup(entities, plan.placements), namespaces: visible.filter(isListed),
  });

  const clean = cleaner(plan);
  const requirementDocs = (entity: Entity, requirement: Requirement): Documentation | null =>
    documents.ofRequirement(entity, attached.requirements.get(requirement) ?? []);
  // Also for hidden symbols: others may copy from them, and mistakes in units count.
  for (const entity of entities.values()) documents.ofSymbol(entity);
  const symbols = Object.fromEntries([...entities.values()].flatMap((entity) => {
    const requirements = entity.main.requirements.map((requirement) => ({ tokens: clean(requirement.tokens), docs: requirementDocs(entity, requirement) }));
    if (!isVisible(entity)) return [];
    const include = sources.get(includeFrom(entity).range.file)?.include ?? null;
    return [[entity.id, toSymbol(entity, { docs: documents.ofSymbol(entity), requirements, groups: groupsOf(entity), include, clean, plan })]];
  }));

  const groups: Record<string, Group> = Object.fromEntries([...attached.groups.values()].map(({ id, title, parts, parents, location }) => [id, {
    id, title: title || id, docs: documents.ofOther(parts), isFamily: families.groups.has(id), location,
    parents: [...new Set(parents.map((parent) => parent.id))].filter((parent) => attached.groups.has(parent)),
  }]));
  const namedSections: Record<string, NamedSection> = Object.fromEntries(attached.sections.map(({ id, title, part, scope, location }) => [id, {
    id, title, docs: documents.ofOther([part]), isFamily: families.names.has(id), location,
    parent: scope !== null && scope.kind !== "namespace" ? scope.id : null,
  }]));
  const sourceFiles: Record<string, SourceFile> = Object.fromEntries(files.map(({ source: { path, include } }) =>
    [path, { path, include, docs: documents.ofOther(attached.files.get(path) ?? []) }]));
  const pages = Object.fromEntries(plan.pages.map((page) => {
    const docs = symbols[page.symbol ?? ""]?.docs ?? groups[page.group ?? ""]?.docs ?? namedSections[page.namedSection ?? ""]?.docs ?? null;
    return [page.key, { ...page, docs }];
  }));

  const visibleEntries = new Set([
    ...visible.flatMap(({ parts, main }) => [...parts, ...main.requirements.flatMap((one) => attached.requirements.get(one) ?? [])]),
    ...[...attached.groups.values()].flatMap(({ parts }) => parts), ...attached.sections.map(({ part }) => part), ...[...attached.files.values()].flat(),
  ].map(({ entry }) => entry));
  const problems = [
    ...checkReading(program, sources.values()),
    ...files.flatMap(({ parsed }) => parsed.flatMap((comment) => comment.problems)),
    ...attached.problems,
    ...checkNamespaces(attached.namespaces, entities, options),
    ...checkGroups(entities, attached.groups),
    ...families.problems,
    ...documents.problems,
    ...checkMath(visibleEntries, sources, options.math.macros),
    ...visible.flatMap((entity) => checkParams(entity, documents.ofSymbol(entity), sources)),
    ...checkUndocumented(entities, rules, options),
  ];
  const model: Model = {
    version: MODEL_VERSION, files: sourceFiles, symbols, groups, namedSections, pages,
    placements: Object.fromEntries(plan.placements), suppressed: listSuppressed(entities, rules), problems: sorted(problems, sources),
  };
  const evidence = { program, sources, parsed: files.flatMap(({ parsed }) => parsed), used: documents.used };
  return { ...model, problems: [...checkInvariants(model, evidence), ...model.problems] };
}

/** The header to include for something: for a class, the one with its definition. */
const includeFrom = ({ main, location }: Entity): Pick<RawDecl, "range"> => (main.isDefinition ? main : { range: location });

interface SymbolParts extends Pick<Symbol, "docs" | "requirements" | "groups" | "include"> {
  clean: (tokens: Token[]) => Token[];
  plan: PagePlan;
}

function toSymbol({ id, main, location, section }: Entity, { docs, requirements, groups, include, clean, plan }: SymbolParts): Symbol {
  const maybe = (tokens: Token[] | null): Token[] | null => tokens && clean(tokens);
  const visibleOrNull = (target: string | null): string | null => (target !== null && plan.placements.has(target) ? target : null);
  const { kind, name, specializationArgs, qualifiedName, parent, access, attributes, qualifiers, isFriend, isAnonymous } = main;
  return {
    id, library: "main", kind, name, specializationArgs, qualifiedName, parent, access,
    signature: clean(main.signature),
    templateParams: main.templateParams.map((param) => ({ ...param, introducer: clean(param.introducer), default: maybe(param.default) })),
    constraints: main.constraints.map(clean),
    params: main.params.map((param) => ({ ...param, type: clean(param.type), default: maybe(param.default) })),
    returnType: maybe(main.returnType),
    type: maybe(main.type),
    attributes, qualifiers,
    bases: main.bases.map((base) => ({ ...base, type: clean(base.type), target: visibleOrNull(base.target) })),
    requirements,
    specializationOf: visibleOrNull(main.specializationOf),
    docs, location, include, groups, section, isFriend, isAnonymous,
  };
}

/** Turns names of what is hidden or in another library into text. */
function cleaner({ placements }: PagePlan): (tokens: Token[]) => Token[] {
  return (tokens) => {
    const result: Token[] = [];
    for (const token of tokens) {
      const last = result.at(-1);
      if (token.kind === "param" || (token.kind === "symbol" && placements.has(token.target))) result.push(token);
      else if (last?.kind === "text") result[result.length - 1] = { kind: "text", text: last.text + token.text };
      else result.push({ kind: "text", text: token.text });
    }
    return result;
  };
}

// -------------------------------------------------------------- anchors and groups

function anchorsIn(docs: Documentation): string[] {
  const found: string[] = [];
  visitDocs(docs, {
    inline: (node) => {
      if (node.type === "anchor") found.push(node.id);
    },
  });
  return found;
}

const anchorsOf = (files: readonly AnnotatedFile[]): string[] =>
  files.flatMap(({ parsed }) => parsed.flatMap(({ entries }) => entries.flatMap((entry) => (entry.type === "docs" && entry.docs ? anchorsIn(entry.docs) : []))));

type Labels = Map<string, Label[]>;

/** Where `@ref` leads when it names a group, or an anchor that is on some page. */
function labelsOf({ placements, groupPages, sectionPages }: PagePlan, visible: readonly Entity[], { groups, sections }: Attachments): Labels {
  const labels: Labels = new Map();
  const add = (name: string, label: Label): unknown => labels.set(name, [...(labels.get(name) ?? []), label]);
  const addAnchors = (entries: readonly DocsEntry[], page: string): void => {
    for (const { docs } of entries) for (const id of docs ? anchorsIn(docs) : []) add(id, { place: { page, anchor: id }, title: null });
  };
  const entriesOf = (parts: readonly Part[]): DocsEntry[] => parts.map(({ entry }) => entry);
  for (const { id, parts } of visible) addAnchors(entriesOf(parts), placements.get(id)?.page as string);
  for (const [id, page] of groupPages) {
    const { title, parts } = groups.get(id) as GroupDraft;
    add(id, { place: { page, anchor: null }, title: title || null });
    addAnchors(entriesOf(parts), page);
  }
  for (const { id, part, scope } of sections) {
    // A block that is no family is on the page of the class or namespace around it.
    const page = sectionPages.get(id) ?? placements.get(scope?.id ?? "")?.page;
    if (page !== undefined) addAnchors([part.entry], page);
  }
  return labels;
}

function checkGroups(entities: ReadonlyMap<string, Entity>, groups: ReadonlyMap<string, GroupDraft>): Problem[] {
  const used: Membership["groups"] = [...[...entities.values()].flatMap((entity) => entity.groups), ...[...groups.values()].flatMap(({ parents }) => parents)];
  const problems = new Map<string, Problem>();
  for (const { id, file, position: { line, column } } of used) {
    if (groups.has(id)) continue;
    problems.set(`${file}:${line}:${id}`, {
      rule: "unresolved-link", severity: "warning", message: `There is no group ${id}`,
      suggestion: `Define it with @defgroup ${id} and a title`, file, line, column,
    });
  }
  return [...problems.values()];
}

function checkNamespaces(named: ReadonlyMap<string, Part[]>, entities: ReadonlyMap<string, Entity>, { namespaces }: ModelOptions): Problem[] {
  const existing = new Set([...entities.values()].filter(({ main }) => main.kind === "namespace").map(({ main }) => main.qualifiedName));
  const missing = namespaces.filter((name) => name !== "::" && !existing.has(name)).map((name): Problem => ({
    rule: "unresolved-link", severity: "warning", message: `There is no namespace ${name} in the headers`,
    suggestion: "Correct `namespaces` or `headers` in the options", file: null, line: 0, column: 0,
  }));
  const orphans = [...named].filter(([name]) => !existing.has(name)).flatMap(([name, parts]) => parts.map(({ entry }): Problem => ({
    rule: "orphan-comment", severity: "warning", message: `There is no namespace ${name} in the headers`,
    suggestion: "Write its full name after @namespace", file: entry.range.file, line: entry.range.line, column: entry.range.column,
  })));
  return [...missing, ...orphans];
}

/** By place: first what has none, then the files in their order, then files that are not configured. */
function sorted(problems: readonly Problem[], sources: ReadonlyMap<string, SourceText>): Problem[] {
  const order = new Map([...sources.keys()].map((path, i) => [path, i]));
  const rank = ({ file }: Problem): number => (file === null ? -1 : (order.get(file) ?? order.size));
  return problems.toSorted((a, b) => rank(a) - rank(b) || a.line - b.line || a.column - b.column);
}
