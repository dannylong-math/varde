/** The API's part of the sidebar. It is the same on every page, because Starlight remembers by it what is open. */
import type { Model, Page, Symbol } from "../core/model.ts";
import { REFERENCES } from "../core/build/files.ts";
import { INDEX_TITLE, REFERENCES_TITLE, childrenOf, commonScope, firstTopics, hasReferences, isGlobal, smallKinds, smallSymbols } from "../astro/outline.ts";

/** `isOverview`: the first link of a group, to the page that lists what is in it. */
export type SidebarItem = { label: string; path: string; anchor?: string; isOverview?: true } | { label: string; items: SidebarItem[]; collapsed: boolean };

/** Lists longer than this get a group of their own, which is closed until someone wants it. */
const LONG = 12;
/** Every page has to make this list, and people to look through it. In larger APIs, the pages of topics and namespaces list the functions. */
const LIMIT = 300;

const count = (items: SidebarItem[]): number => items.reduce((sum, item) => sum + ("items" in item ? count(item.items) : 1), 0);

interface Group {
  kind: Page["kind"] | "types" | "values";
  title: string;
}
const GROUPS: Group[] = [
  { title: "Concepts", kind: "concept" },
  { title: "Classes", kind: "class" },
  // Enums and others without a page of their own have titles for each kind.
  { title: "", kind: "types" },
  { title: "Families", kind: "family" },
  { title: "Functions", kind: "function" },
  { title: "", kind: "values" },
];

/**
 * Pages from comments and topics come first, as the author has arranged them, and then what is in none of them, by namespace. Several
 * namespaces are in a group of their own. Inside each:
 * concepts, types, families, functions and constants. The page of the topic or namespace itself is the first link.
 */
export function apiSidebar(model: Model, limit: number = LIMIT): SidebarItem {
  const all = build(model, GROUPS);
  if (count(all) <= limit) return whole(all);
  const withoutFunctions = build(model, GROUPS.filter(({ kind }) => kind !== "function" && kind !== "values"));
  return whole(count(withoutFunctions) <= limit ? withoutFunctions : build(model, []));
}

/** Lets a name with template arguments go to a new line between them. Labels are text, so that `<wbr>` is no option. */
const breakable = (name: string): string => {
  const at = name.indexOf("<");
  return at < 0 ? name : name.slice(0, at) + name.slice(at).replace(/<(?!>)|::|,/g, "$&\u200b");
};

export const OVERVIEW = "Overview";

const whole = (items: SidebarItem[]): SidebarItem => ({ label: INDEX_TITLE, items: [{ label: OVERVIEW, path: "", isOverview: true }, ...items], collapsed: false });

function build(model: Model, groups: Group[]): SidebarItem[] {
  const pages = Object.values(model.pages);
  const topics = pages.filter(({ kind }) => kind === "topic" || kind === "text");
  const namespaces = pages.filter(({ kind }) => kind === "namespace").sort((a, b) => Number(isGlobal(a)) - Number(isGlobal(b)));
  const inner = new Set(topics.flatMap(({ children }) => children));

  /** Classes that are nested in one of these, and specialisations, come right after it. */
  const withNested = (list: Page[]): Page[] => {
    const seen = new Set<Page>();
    const add = (page: Page): void => {
      if (seen.has(page)) return;
      seen.add(page);
      if (page.kind === "class") childrenOf(model, page).forEach(add);
    };
    list.forEach(add);
    return [...seen];
  };

  /** @param of The page of the topic or namespace. */
  const lists = (list: Page[], of: Page): SidebarItem[] => {
    const shown = withNested(list);
    const symbols = smallSymbols(model, of);
    const small = smallKinds(symbols);
    const scope = commonScope(model, [...shown, ...symbols]);
    const symbolLink = ({ id, qualifiedName, specializationArgs }: Symbol): SidebarItem[] => {
      const anchor = model.placements[id]?.anchor;
      const name = qualifiedName + (specializationArgs ?? "");
      return anchor ? [{ label: breakable(name.startsWith(scope) ? name.slice(scope.length) : name), path: of.path, anchor }] : [];
    };
    const link = ({ title, path }: Page): SidebarItem => ({ label: breakable(title.startsWith(scope) ? title.slice(scope.length) : title), path });
    const filled = groups
      .flatMap(({ title, kind }) => (kind === "types" || kind === "values"
        ? small[kind].map(([name, list]) => ({ title: name, items: list.flatMap(symbolLink) }))
        : [{ title, items: shown.filter((page) => page.kind === kind).map(link) }]))
      .filter(({ items }) => items.length > 0);
    // A heading only helps to skip a long list, so a long list that is alone needs none.
    return filled.flatMap(({ title, items }) => (items.length > LONG && filled.length > 1 ? [{ label: title, items, collapsed: true }] : items));
  };

  const group = (page: Page, contents: SidebarItem[]): SidebarItem =>
    contents.length === 0
      ? { label: page.title, path: page.path }
      : { label: page.title, items: [{ label: OVERVIEW, path: page.path, isOverview: true }, ...contents], collapsed: true };

  const topic = (page: Page, above: Page[]): SidebarItem => {
    const children = childrenOf(model, page);
    const nested = children.filter((child) => (child.kind === "topic" || child.kind === "text") && !above.includes(child));
    return group(page, [...nested.map((child) => topic(child, [...above, page])), ...lists(children.filter(({ kind }) => kind !== "topic"), page)]);
  };

  const covered = new Set(withNested(pages.filter(({ key }) => inner.has(key))));
  const first = firstTopics(model);
  const texts = first.filter(({ kind }) => kind === "text").map((page) => topic(page, []));
  const nestedClasses = new Set(pages.filter(({ kind }) => kind === "class").flatMap(({ children }) => children));
  const above = [
    ...(texts.length > LONG ? [{ label: "Pages", items: texts, collapsed: true }] : texts),
    ...first.filter(({ kind }) => kind === "topic").map((page) => topic(page, [])),
  ];
  const isSingle = namespaces.filter((page) => !isGlobal(page)).length < 2;
  // By name, so that those inside another one follow it.
  if (!isSingle) namespaces.sort((a, b) => Number(isGlobal(a)) - Number(isGlobal(b)) || (a.title < b.title ? -1 : 1));
  const scopes = namespaces.map((page) => ({
    ...group(page, lists(childrenOf(model, page).filter((child) => child.kind !== "namespace" && !covered.has(child) && !nestedClasses.has(child.key)), page)),
    label: page.title.replaceAll("::", "::\u200b"),
  }));
  return [
    ...above,
    // Open when there is nothing else to see.
    ...(isSingle ? scopes : [{ label: "Namespaces", items: scopes, collapsed: above.length > 0 }]),
    ...(hasReferences(model) ? [{ label: REFERENCES_TITLE, path: REFERENCES }] : []),
  ];
}
