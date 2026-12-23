/**
 * Stages 3 to 6 of the pipeline in SPEC.md section 6.1: from what the headers say to the model that the site shows.
 *
 * | Module | Does |
 * | --- | --- |
 * | `source` | Finds the comments and the code of a file |
 * | `attach` | Finds out what each comment is about |
 * | `entities` | Merges declarations and decides what is hidden |
 * | `inline` | Leaves inline namespaces out of names |
 * | `families`, `names`, `pages` | Give everything a page, an address and an anchor |
 * | `lookup`, `documents` | Turn names into links, copy and join documentation |
 * | `checks`, `invariants` | Report mistakes in the headers, and in varde itself |
 *
 * `snippets` is for the loader, which can read files.
 */
import type { Documentation, Group, Inline, Model, NamedSection, Problem, SourceFile, Symbol } from "../model.ts";
import { REFERENCES } from "./files.ts";
import { MODEL_VERSION } from "../model.ts";
import type { ResolvedOptions } from "../options.ts";
import type { RawDecl, RawProgram, Requirement, Token } from "../raw.ts";
import { parseComment } from "../comments/parse.ts";
import { type AnnotatedFile, type Attachments, attachComments, type GroupDraft, type Membership, type Part, redirectTypedefs, type SectionDraft } from "./attach.ts";
import { checkMath, checkParams, checkReading, checkUndocumented, sortProblems } from "./checks.ts";
import { Documents, type Label } from "./documents.ts";
import { type Entity, isCallable, listSuppressed, mergeDeclarations, suppress } from "./entities.ts";
import { findFamilies } from "./families.ts";
import { isInline, leaveOutInline, type NamespaceNames, namespaceNames, namespacesCalled, shownScope } from "./inline.ts";
import { checkInvariants, type Evidence } from "./invariants.ts";
import { Lookup } from "./lookup.ts";
import { listNames } from "./misses.ts";
import { anchorsIn, type PageInput, type PagePlan, planPages } from "./pages.ts";
import { SourceText } from "./source.ts";
import { push } from "./tree.ts";

/** The options that matter for the model. */
export type ModelOptions = Pick<ResolvedOptions, "namespaces" | "include" | "families" | "units" | "math" | "lint"> & Partial<Pick<ResolvedOptions, "comments">>;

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
  const names = namespaceNames(program.decls);
  const namespaces = options.namespaces.flatMap((name) => {
    const called = namespacesCalled(name, names);
    // `::`, or one that only other headers open, as for `void g::go();`.
    return called.length > 0 ? called : [name];
  });
  redirectNamespaces(attached.namespaces, names);
  const entities = mergeDeclarations(program, attached, sources);
  const internalNamespaces = options.include.internalNamespaces.flatMap((name) => [name, ...namespacesCalled(name, names)]);
  const rules = suppress(entities, { namespaces, include: { ...options.include, internalNamespaces } });
  leaveOutInline(entities, rules, namespaces);
  const isVisible = ({ id, isLeftOut }: Entity): boolean => !rules.has(id) && !isLeftOut;
  const visible = [...entities.values()].filter(isVisible);

  const groupsOf = ({ groups }: Entity): string[] => [...new Set(groups.map(({ id }) => id))].filter((id) => attached.groups.has(id));
  const families = findFamilies(visible, groupsOf, attached, options.families);
  const partsOf = ({ parts, main }: Entity): Part[] => [...parts, ...main.requirements.flatMap((one) => attached.requirements.get(one) ?? [])];
  const sections = attached.sections.filter(isSectionShown(visible));
  const plan = planPages({ visible, entities, groupsOf, partsOf, groups: attached.groups, sections, families, reserved: options.comments?.bibliography.length ? [REFERENCES] : [] });

  const isListed = ({ main, id }: Entity): boolean => main.kind === "namespace" && namespaces.includes(names.get(id)?.full as string);
  const { labels, repeated } = labelsOf(plan, { visible, entities, partsOf }, attached, sections);
  const documents = new Documents({
    entities, isVisible, sources, labels, repeated,
    lookup: new Lookup(entities, plan.placements), namespaces: visible.filter(isListed),
  });

  const clean = cleaner(plan);
  const requirementDocs = (entity: Entity, requirement: Requirement): Documentation | null =>
    documents.ofRequirement(entity, attached.requirements.get(requirement) ?? []);
  const shownSections = new Set<string | null>(sections.map(({ id }) => id));
  documents.skip(attached.sections.filter(({ id }) => !shownSections.has(id)).map(({ part }) => part));
  // Also for hidden symbols: others may copy from them, and mistakes in units count.
  for (const entity of entities.values()) documents.ofSymbol(entity);
  for (const entity of visible) entity.friendOf.push(...documents.classesOf(entity));
  const symbols = Object.fromEntries([...entities.values()].flatMap((entity) => {
    const requirements = entity.main.requirements.map((requirement) => ({ tokens: clean(requirement.tokens), docs: requirementDocs(entity, requirement) }));
    if (!isVisible(entity)) return [];
    const include = sources.get(entity.included.range.file)?.include ?? null;
    const section = shownSections.has(entity.section) ? entity.section : null;
    return [[entity.id, toSymbol(entity, { section, docs: documents.ofSymbol(entity), requirements, groups: groupsOf(entity), include, clean, plan, entities })]];
  }));

  const groups: Record<string, Group> = Object.fromEntries([...attached.groups.values()].map(({ id, title, parts, parents, location }) => [id, {
    id, title: title || id, docs: documents.ofOther(parts), isFamily: families.groups.has(id), location,
    parents: [...new Set(parents.map((parent) => parent.id))].filter((parent) => attached.groups.has(parent)),
  }]));
  const namedSections: Record<string, NamedSection> = Object.fromEntries(sections.map(({ id, title, part, scope, location }) => [id, {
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
    ...visible.flatMap(partsOf), ...[...attached.groups.values()].flatMap(({ parts }) => parts), ...sections.map(({ part }) => part), ...[...attached.files.values()].flat(),
  ].map(({ entry }) => entry));
  const problems = [
    ...checkReading(program, sources.values()),
    ...files.flatMap(({ parsed }) => parsed.flatMap((comment) => comment.problems)),
    ...attached.problems,
    ...checkNamespaces(attached.namespaces, { names, entities, isVisible }, options),
    ...checkBlocks(attached, { program, sources, isVisible, entities }),
    ...checkGroups(entities, attached.groups),
    ...families.problems,
    ...documents.problems,
    ...checkMath(visibleEntries, sources, options.math.macros),
    ...visible.flatMap((entity) => checkParams(entity, documents.ofSymbol(entity), sources)),
    ...checkUndocumented(entities, rules, options),
  ];
  const leftOut = [...entities.values()].filter(({ isLeftOut }) => isLeftOut).map(({ id, decls }) => ({ id, qualifiedName: (decls[0] as RawDecl).qualifiedName }));
  const model: Model = {
    version: MODEL_VERSION, files: sourceFiles, symbols, groups, namedSections, pages,
    placements: Object.fromEntries(plan.placements), suppressed: listSuppressed(entities, rules), problems: sortProblems(problems, [...sources.keys()]),
    ...(leftOut.length > 0 ? { inlineNamespaces: leftOut } : {}),
  };
  const at = (parts: readonly Part[], ...docs: (Documentation | null | undefined)[]): Evidence["shown"] =>
    parts.map(({ entry, param }) => ({ entry, isAboutParam: param !== undefined, docs: docs.map((one) => one ?? null) }));
  const shown = [
    ...visible.flatMap((entity) => {
      const { docs, requirements } = symbols[entity.id] as Symbol;
      return at(partsOf(entity), docs, ...requirements.map((one) => one.docs));
    }),
    ...[...attached.groups.values()].flatMap(({ id, parts }) => at(parts, groups[id]?.docs)), ...sections.flatMap(({ id, part }) => at([part], namedSections[id]?.docs)),
    ...[...attached.files].flatMap(([path, parts]) => at(parts, sourceFiles[path]?.docs)),
  ];
  const evidence = { program, sources, parsed: files.flatMap(({ parsed }) => parsed), used: documents.used, shown };
  return { ...model, problems: [...checkInvariants(model, evidence), ...model.problems] };
}

/** Whether a block is of something visible. A namespace that isn't documented itself can have members that are. */
function isSectionShown(visible: readonly Entity[]): (section: SectionDraft) => boolean {
  const scopes = new Set(visible.map(({ id }) => id));
  const used = new Set(visible.map(({ section }) => section));
  return ({ id, scope }) => scope === null || scopes.has(scope.id) || (scope.kind === "namespace" && used.has(id));
}

interface SymbolParts extends Pick<Symbol, "docs" | "requirements" | "groups" | "include" | "section"> {
  clean: (tokens: Token[]) => Token[];
  plan: PagePlan;
  entities: ReadonlyMap<string, Entity>;
}

function toSymbol({ id, main, location, scope, friendOf }: Entity, { docs, requirements, groups, include, section, clean, plan, entities }: SymbolParts): Symbol {
  const maybe = (tokens: Token[] | null): Token[] | null => tokens && clean(tokens);
  const visibleOrNull = (target: string | null): string | null => (target !== null && plan.placements.has(target) ? target : null);
  const friends = isCallable(main.kind) ? [...new Set(friendOf)].filter((one) => plan.placements.has(one)) : [];
  const { kind, name, specializationArgs, qualifiedName, access, attributes, qualifiers, isFriend, isAnonymous, value } = main;
  return {
    id, library: "main", kind, name, specializationArgs, qualifiedName, ...scopeIds(main, scope, entities), access,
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
    docs, location, include, groups, section, isFriend, ...(friends.length > 0 ? { friendOf: friends } : {}), isAnonymous, ...(value === undefined ? {} : { value }),
  };
}

function scopeIds({ parent }: Entity["main"], scope: Entity | null, entities: ReadonlyMap<string, Entity>): Pick<Symbol, "parent" | "inlineNamespace"> {
  // The second is for something in a namespace that is not in the headers, of which only the id is known.
  if (parent === null || !entities.has(parent) || parent === scope?.id) return { parent };
  return { parent: scope?.id ?? null, inlineNamespace: parent };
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

type Labels = Map<string, Label[]>;

/**
 * Where `@ref` leads when it names a group, or an anchor that is on some page. `repeated` are anchors of which there is
 * another one before them on the same page, as happens with `<h3 id="example">`.
 */
function labelsOf(
  { placements, groupPages, sectionPages }: PagePlan, { visible, entities, partsOf }: Pick<PageInput, "visible" | "entities" | "partsOf">,
  { groups, files }: Pick<Attachments, "groups" | "files">, sections: readonly SectionDraft[],
): { labels: Labels; repeated: Set<Inline> } {
  const labels: Labels = new Map();
  const repeated = new Set<Inline>();
  const known = new Set<string>();
  /** `page` is null for the first page, to which no `@ref` leads. */
  const addAnchors = (parts: readonly Part[], page: string | null): void => {
    for (const anchor of anchorsIn(parts)) {
      const { id } = anchor;
      const key = JSON.stringify([page, id]);
      if (known.has(key)) repeated.add(anchor);
      known.add(key);
      // Also when it is repeated: nobody knows which one a `@ref` means.
      if (page !== null) push(labels, id, { place: { page, anchor: id }, title: null });
    }
  };
  for (const parts of files.values()) addAnchors(parts, null);
  for (const entity of visible) addAnchors(partsOf(entity), placements.get(entity.id)?.page as string);
  for (const [id, page] of groupPages) {
    const { title, parts } = groups.get(id) as GroupDraft;
    push(labels, id, { place: { page, anchor: null }, title: title || null });
    addAnchors(parts, page);
  }
  for (const { id, part, scope } of sections) {
    // A block that is no family is on the page of the class or namespace around it.
    const page = sectionPages.get(id) ?? placements.get(shownScope(entities.get(scope?.id ?? "") ?? null)?.id ?? "")?.page;
    if (page !== undefined) addAnchors([part], page);
  }
  return { labels, repeated };
}

interface BlockContext {
  program: RawProgram;
  sources: ReadonlyMap<string, SourceText>;
  isVisible: (entity: Entity) => boolean;
  entities: ReadonlyMap<string, Entity>;
}

/** An `@name` block that nothing is in has no place on any page. One whose members are hidden is hidden too. */
function checkBlocks({ sections, memberships }: Attachments, { program, sources, isVisible, entities }: BlockContext): Problem[] {
  const used = new Set([...memberships.values()].map(({ section }) => section));
  const isShown = (scope: SectionDraft["scope"]): boolean => {
    const around = shownScope(entities.get(scope?.id ?? "") ?? null);
    return around === null || isVisible(around);
  };
  // Code that isn't shown has its own message, or none on purpose.
  const hasOther = ({ block: { start, end }, scope, location: { file } }: SectionDraft): boolean => {
    const source = sources.get(file) as SourceText;
    const last = Math.min(end, scope?.range.end ?? end);
    const isWithin = (line: number): boolean => source.startOfLine(line) >= start && source.startOfLine(line) < last;
    return source.skipped.some(({ startLine }) => isWithin(startLine)) || program.unhandled.some((one) => one.file === file && isWithin(one.line));
  };
  return sections.filter((section) => !used.has(section.id) && isShown(section.scope) && !hasOther(section)).map(({ title, location: { file, line, column } }) => ({
    rule: "orphan-comment", severity: "warning", message: `The block @name ${title} has no members`,
    suggestion: "Put it right before what belongs to it, in the same scope, or remove it", file, line, column,
  }));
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

/** `@namespace a::b` can mean `a::v1::b`. */
function redirectNamespaces(named: Map<string, Part[]>, names: NamespaceNames): void {
  for (const [name, parts] of [...named]) {
    const [found, other] = namespacesCalled(name, names);
    if (found === undefined || other !== undefined || found === name) continue;
    named.delete(name);
    named.set(found, [...(named.get(found) ?? []), ...parts]);
  }
}

function checkNamespaces(
  named: ReadonlyMap<string, Part[]>,
  { names, entities, isVisible }: { names: NamespaceNames; entities: ReadonlyMap<string, Entity>; isVisible: (entity: Entity) => boolean },
  { namespaces, include }: ModelOptions,
): Problem[] {
  const existing = new Set([...names.values()].map(({ full }) => full));
  const others = [...new Set([...names].flatMap(([id, { short }]) => {
    const { main } = entities.get(id) as Entity;
    const isInternal = main.isAnonymous || isInline(main) || short.split("::").some((name) => include.internalNamespaces.includes(name));
    return isInternal ? [] : [short];
  }))];
  const about = (severity: Problem["severity"], message: string, suggestion: string): Problem => ({ rule: "unresolved-link", severity, message, suggestion, file: null, line: 0, column: 0 });
  // Of a namespace that only headers without documentation open, nothing but its members is known.
  const isElsewhere = (name: string): boolean =>
    [...entities.values()].some(({ decls: [first] }) => first?.parent !== null && !entities.has(first?.parent as string) && first?.qualifiedName.startsWith(`${name}::`));
  const isMissing = (name: string): boolean => name !== "::" && namespacesCalled(name, names).length === 0 && !isElsewhere(name);
  const missing = namespaces.flatMap((name): Problem[] => {
    if (isMissing(name)) {
      // Whatever its author wanted to show is not there, so no page can be trusted to be complete.
      return [about("error", `There is no namespace ${name} in the headers`, others.length > 0
        ? `Correct \`namespaces\`: the headers have ${listNames(others, 8)}` : 'Write "::" in `namespaces` for what is in no namespace')];
    }
    const called = [name, ...namespacesCalled(name, names)];
    const isUseful = name === "::" || [...entities.values()].some((entity) => isVisible(entity) && isIn(entity, called) &&
      (entity.main.kind !== "namespace" || entity.isDocumented));
    return isUseful ? [] : [about("warning", `The namespace ${name} has nothing to document`, "Correct `namespaces`, or `include` if what it has is hidden")];
  });
  const internal = include.internalNamespaces.filter((name) => name.includes("::") && isMissing(name))
    .map((name) => about("warning", `There is no namespace ${name} in the headers`, "Correct `include.internalNamespaces`"));
  const orphans = [...named].filter(([name]) => !existing.has(name)).flatMap(([name, parts]) => parts.map(({ entry }): Problem => ({
    rule: "orphan-comment", severity: "warning", message: `There is no namespace ${name} in the headers`,
    suggestion: "Write its full name after @namespace", file: entry.range.file, line: entry.range.line, column: entry.range.column,
  })));
  return [...missing, ...internal, ...orphans];
}

/** Whether something is one of these namespaces, or in one. */
function isIn({ decls }: Entity, namespaces: readonly string[]): boolean {
  const { qualifiedName, kind } = decls[0] as RawDecl;
  return namespaces.some((name) => qualifiedName.startsWith(`${name}::`) || (kind === "namespace" && qualifiedName === name));
}
