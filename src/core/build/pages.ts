/**
 * Gives every visible symbol its place on one page: SPEC.md sections 7.2, 7.4 and 7.5.
 *
 * 1. Namespaces, classes and concepts have pages of their own.
 * 2. Functions are on the page of their family, or else on one for all functions with that name.
 * 3. Members are on the page of their class, and enumerators in the section of their enum.
 * 4. Other variables, type aliases, enums and macros are on the page of their family, or else of the first group that
 *    they are in, or else of their namespace. Macros are in the global scope.
 */
import type { Inline, Page, PageKind, PageSection, Placement } from "../model.ts";
import type { GroupDraft, Part, SectionDraft } from "./attach.ts";
import { type Entity, isCallable, isClass, squeeze, textOf } from "./entities.ts";
import type { Families } from "./families.ts";
import { shownScope } from "./inline.ts";
import { NameAllocator, shortHash, slugOfName, slugOfTitle } from "./names.ts";
import { push, visitDocs } from "./tree.ts";

export interface PageInput {
  /** The visible symbols, in the order of the program. */
  visible: readonly Entity[];
  entities: ReadonlyMap<string, Entity>;
  groupsOf: (entity: Entity) => string[];
  groups: ReadonlyMap<string, GroupDraft>;
  /** Pages from comments, without the main page. */
  texts: ReadonlyMap<string, GroupDraft>;
  sections: readonly SectionDraft[];
  families: Families;
  /** All comments about something, also those in the body of a concept. */
  partsOf: (entity: Entity) => Part[];
  /** Paths that no page may have. */
  reserved: readonly string[];
}

export interface PagePlan {
  pages: Page[];
  placements: Map<string, Placement>;
  /** Keys of the pages of groups. */
  groupPages: Map<string, string>;
  sectionPages: Map<string, string>;
  textPages: Map<string, string>;
  /** Places that can't have the id that their comment gives them. */
  repeated: Map<Anchor, Part>;
}

/** A page before it has a path. */
interface Draft {
  kind: PageKind;
  title: string;
  /** Last part of the path. */
  name: string;
  /** The class or namespace that it is in; null for the global scope. */
  container: Entity | null;
  symbol: Entity | null;
  group: string | null;
  section: string | null;
  text: string | null;
  /** What has a section on it. */
  members: Entity[];
}

/** In this order, pages get their paths. */
const PRECEDENCE: readonly PageKind[] = ["namespace", "class", "concept", "function", "family", "topic", "text"];

export function planPages(input: PageInput): PagePlan {
  const { visible, entities, groupsOf, groups, texts, sections, families, partsOf, reserved } = input;
  const shown = new Set(visible);
  /** The class or namespace with a name around a symbol. */
  const containerOf = (entity: Entity): Entity | null => {
    let { scope } = entity;
    while (scope && (scope.main.isAnonymous || scope.main.kind === "enum")) ({ scope } = scope);
    return scope;
  };

  // ------------------------------------------------------------ which pages there are

  const drafts = new Map<string, Draft>();
  const draftOf = new Map<Entity, Draft>();
  const draft = (key: string, make: () => Omit<Draft, "members">): Draft => {
    let found = drafts.get(key);
    if (!found) drafts.set(key, (found = { ...make(), members: [] }));
    return found;
  };
  const none = { symbol: null, group: null, section: null, text: null };
  const ownPage = (entity: Entity, kind: PageKind): Draft =>
    draft(entity.id, () => ({
      ...none, kind, symbol: entity, container: containerOf(entity), name: slugOfName(entity.main.name, entity.main.specializationArgs ?? ""),
      title: entity.main.qualifiedName + (entity.main.specializationArgs ?? ""),
    }));
  const groupPage = (id: string): Draft => {
    const { title } = groups.get(id) as GroupDraft;
    const isFamily = families.groups.has(id);
    const name = isFamily ? slugOfTitle(id) : `topics/${slugOfTitle(id)}`;
    return draft(`@group ${id}`, () => ({ ...none, kind: isFamily ? "family" : "topic", group: id, container: null, name, title: title || id }));
  };
  const textPage = (id: string): Draft =>
    draft(`@page ${id}`, () => ({ ...none, kind: "text", text: id, container: null, name: `pages/${slugOfTitle(id)}`, title: (texts.get(id) as GroupDraft).title || id }));
  const globalPage = (): Draft => draft("@global", () => ({ ...none, kind: "namespace", container: null, name: "global", title: "Global scope" }));

  const homeOf = (entity: Entity): Draft => {
    const { kind, isAnonymous, qualifiedName, name } = entity.main;
    if (kind === "namespace") return ownPage(entity, "namespace");
    if (kind === "concept") return ownPage(entity, "concept");
    if (isClass(kind) && !isAnonymous) return ownPage(entity, "class");
    const container = containerOf(entity);
    if (container && isClass(container.main.kind)) return ownPage(container, "class");
    if (kind === "deduction-guide") {
      const template = visible.find(({ main }) => isClass(main.kind) && main.qualifiedName === qualifiedName && main.specializationArgs === null);
      if (template) return ownPage(template, "class");
    }
    const family = families.of.get(entity.id);
    if (family?.type === "group") return groupPage(family.id);
    if (family) {
      const { title } = sections.find(({ id }) => id === family.id) as SectionDraft;
      return draft(`@name ${family.id}`, () => ({ ...none, kind: "family", section: family.id, container: null, name: slugOfTitle(title), title }));
    }
    if (kind === "function") {
      return draft(`@function ${qualifiedName}`, () => ({ ...none, kind: "function", container, name: slugOfName(name), title: qualifiedName }));
    }
    const [topic] = groupsOf(entity);
    if (topic !== undefined) return groupPage(topic);
    // What is in a namespace that isn't documented itself, such as a macro.
    return container && shown.has(container) ? ownPage(container, "namespace") : globalPage();
  };
  for (const entity of visible) {
    if (entity.main.kind === "enumerator" && entity.scope) continue;
    const home = homeOf(entity);
    draftOf.set(entity, home);
    if (home.symbol !== entity) home.members.push(entity);
  }
  for (const id of groups.keys()) groupPage(id);
  for (const id of texts.keys()) textPage(id);
  // Macros are in no namespace, and say nothing about where a family belongs.
  for (const page of drafts.values()) if (page.kind === "family") page.container = commonScope(page.members.filter(({ main }) => main.kind !== "macro").map(containerOf), containerOf);
  const isLoose = ({ kind, container }: Draft): boolean => container === null && kind !== "namespace" && kind !== "topic" && kind !== "text";
  if ([...drafts.values()].some(isLoose)) globalPage();

  // ------------------------------------------------------------ paths

  const paths = new Map<Draft, string>();
  const allocator = new NameAllocator();
  for (const path of reserved) allocator.reserve(path);
  const pathOfScope = (scope: Entity | null): string => {
    if (!scope) return "";
    const page = drafts.get(scope.id);
    const path = page && paths.get(page);
    if (path !== undefined) return path;
    return joinPath(pathOfScope(containerOf(scope)), slugOfName(scope.main.name));
  };
  for (const kind of PRECEDENCE) {
    for (const page of drafts.values()) {
      if (page.kind !== kind) continue;
      const folder = pathOfScope(page.container);
      // Servers show `f/index.html` for `f/`, which is another page.
      allocator.reserve(joinPath(folder, "index"));
      paths.set(page, allocator.allocate(joinPath(folder, page.name), kind, identityOf(page)));
    }
  }

  // ------------------------------------------------------------ sections and contents

  const comments = new Map<Draft, Part[]>([...drafts.values()].map((page) => [page, [
    ...[...(page.symbol ? [page.symbol] : []), ...page.members].flatMap((entity) =>
      [entity, ...entity.children.filter(({ main }) => main.kind === "enumerator")]).flatMap(partsOf),
    ...((page.text === null ? groups.get(page.group ?? "") : texts.get(page.text))?.parts ?? []),
  ]]));
  for (const { id, part, scope } of sections) {
    const around = shownScope(entities.get(scope?.id ?? "") ?? null);
    const page = drafts.get(`@name ${id}`) ?? (around && draftOf.get(around));
    if (page) comments.get(page)?.push(part);
  }
  const placements = new Map<string, Placement>();
  const pages = [...drafts.values()].map((page): Page => {
    const key = paths.get(page) as string;
    if (page.symbol) placements.set(page.symbol.id, { page: key, anchor: null, section: null });
    return {
      key, kind: page.kind, path: key, title: page.title, symbol: page.symbol?.id ?? null, group: page.group,
      namedSection: page.section, docs: null, sections: makeSections(page.members, shown, key, placements, anchorsIn(comments.get(page) as Part[])), children: [],
    };
  });
  const pageOf = new Map([...drafts.values()].map((page, i) => [page, pages[i] as Page]));

  const listed = new Set<string>();
  const list = (parent: Draft | undefined, child: Draft): void => {
    const [page, { key }] = [parent && pageOf.get(parent), pageOf.get(child) as Page];
    // No path has a space in it.
    if (!page || page.key === key || listed.has(`${page.key} ${key}`)) return;
    listed.add(`${page.key} ${key}`);
    page.children.push(key);
  };
  const ordered = PRECEDENCE.flatMap((kind) => [...drafts.values()].filter((page) => page.kind === kind));
  for (const page of ordered) {
    const primary = entities.get(page.symbol?.main.specializationOf ?? "");
    const template = primary && shown.has(primary) ? draftOf.get(primary) : undefined;
    if (template) list(template, page);
    else if (page.container) list(drafts.get(page.container.id), page);
    else if (isLoose(page)) list(drafts.get("@global"), page);
  }
  for (const [id, { parents }] of groups) {
    for (const parent of parents) list(drafts.get(`@group ${parent.id}`), groupPage(id));
  }
  for (const [id, { parts, parents }] of texts) {
    for (const parent of parents) list(drafts.get(`@group ${parent.id}`), textPage(id));
    for (const { id: child } of parts.flatMap(({ entry }) => entry.subpages ?? [])) if (texts.has(child)) list(textPage(id), textPage(child));
  }
  for (const page of ordered) {
    const contents = [...(page.symbol ? [page.symbol] : []), ...page.members];
    for (const id of new Set(contents.flatMap(groupsOf))) list(drafts.get(`@group ${id}`), page);
  }
  const pathsOf = (get: (page: Draft) => string | null): Map<string, string> =>
    new Map([...drafts.values()].flatMap((page) => (get(page) === null ? [] : [[get(page) as string, paths.get(page) as string]])));
  const repeated = new Map([...comments.values()].flatMap((parts) => [...repeatedAnchors(parts)]));
  return { pages, placements, repeated, groupPages: pathsOf(({ group }) => group), sectionPages: pathsOf(({ section }) => section), textPages: pathsOf(({ text }) => text) };
}

/** Tells pages with the same name apart. Specialisations with other constraints have the same title. */
const identityOf = ({ title, symbol }: Draft): string => [title, ...(symbol?.main.constraints ?? []).map((tokens) => squeeze(textOf(tokens)))].join(";");

export type Anchor = Extract<Inline, { type: "anchor" }>;

/** Those whose id another one on the same page has already, with the comment that they are in. */
export function repeatedAnchors(parts: readonly Part[]): Map<Anchor, Part> {
  const ids = new Set<string>();
  const repeated = new Map<Anchor, Part>();
  for (const part of new Set(parts)) {
    for (const anchor of anchorsIn([part])) {
      if (ids.has(anchor.id)) repeated.set(anchor, part);
      ids.add(anchor.id);
    }
  }
  return repeated;
}

/** Those from `@anchor`, `@section` and the like in some comments. */
export function anchorsIn(parts: readonly Part[]): Anchor[] {
  const found: Anchor[] = [];
  const inline = (node: Inline): void => {
    if (node.type === "anchor") found.push(node);
  };
  for (const { entry: { docs } } of parts) if (docs) visitDocs(docs, { inline });
  return found;
}

const joinPath = (...parts: string[]): string => parts.filter((part) => part !== "").join("/");

/** The innermost scope around all of these. */
function commonScope(scopes: readonly (Entity | null)[], containerOf: (entity: Entity) => Entity | null): Entity | null {
  const chain = (scope: Entity | null): Entity[] => (scope ? [...chain(containerOf(scope)), scope] : []);
  const [first = [], ...others] = scopes.map(chain);
  return first.findLast((scope) => others.every((other) => other.includes(scope))) ?? null;
}

/** Overloads share a section, and an enum has one with its enumerators. */
function makeSections(
  members: readonly Entity[], shown: ReadonlySet<Entity>, page: string, placements: Map<string, Placement>, reserved: readonly Anchor[],
): PageSection[] {
  const allocator = new NameAllocator({ ignoreCase: false });
  for (const { id } of reserved) allocator.reserve(id);
  const sets = new Map<string, Entity[]>();
  for (const entity of members) {
    const { kind, qualifiedName, name } = entity.main;
    const key = isCallable(kind) || kind === "variable" ? `${kind === "deduction-guide" ? kind : ""} ${qualifiedName} ${name}` : entity.id;
    push(sets, key, entity);
  }
  return [...sets.values()].map((set) => {
    const [{ main, children }] = set as [Entity];
    const { kind, name, qualifiedName } = main;
    const visible = children.filter((child) => shown.has(child));
    const base = main.isAnonymous ? [kind, visible.find((child) => child.main.name !== "")?.main.name ?? "anonymous"].join("-") : slugOfName(name);
    const anchor = allocator.allocate(kind === "deduction-guide" ? `${base}-${kind}` : base, kind, `${kind} ${qualifiedName}`);
    const symbols = set.toSorted((a, b) => Number(b.isDocumented) - Number(a.isDocumented));
    const own = symbols.length > 1 ? overloadNames(symbols) : [];
    symbols.forEach(({ id }, i) => {
      const suffix = own[i];
      placements.set(id, { page, section: anchor, anchor: suffix === undefined ? anchor : allocator.allocate(`${anchor}-${suffix}`, "overload", String(i)) });
    });
    const enumerators = kind === "enum" ? visible : [];
    for (const { id, main: value } of enumerators) {
      placements.set(id, { page, section: anchor, anchor: allocator.allocate(`${anchor}-${slugOfName(value.name)}`, value.kind, value.qualifiedName) });
    }
    return { anchor, title: main.isAnonymous ? `(${kind})` : name, symbols: [...symbols, ...enumerators].map(({ id }) => id) };
  });
}

/**
 * A short hash of the parameter types and qualifiers of each overload. Only those for which that is not enough also
 * count what their templates say, so that a new constraint seldom breaks a link, and then the whole signature, as in
 * `template <> void A<int>::go()`. Nothing of it comes from Clang, whose own ids differ between versions.
 */
function overloadNames(overloads: readonly Entity[]): string[] {
  const steps: ((main: Entity["main"]) => string[])[] = [
    ({ params, qualifiers, specializationArgs }) => [[...params.map(({ type }) => squeeze(textOf(type))), qualifiers.join(" "), specializationArgs ?? ""].join(",")],
    ({ templateParams, constraints, returnType }) =>
      [...templateParams.map(({ introducer }) => textOf(introducer)), ...constraints.map(textOf), textOf(returnType ?? [])].map(squeeze),
    ({ signature }) => [squeeze(textOf(signature))],
  ];
  let names = overloads.map((): string => "");
  let open = new Set(names);
  for (const step of steps) {
    names = names.map((name, i) => (open.has(name) ? [...(name === "" ? [] : [name]), ...step((overloads[i] as Entity).main)].join(";") : name));
    open = new Set(names.filter((name, i) => names.indexOf(name) !== i));
  }
  return names.map(shortHash);
}
