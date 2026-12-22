/** The API's part of the sidebar. It is the same on every page, because Starlight remembers by it what is open. */
import type { Model, Page } from "../core/model.ts";
import { INDEX_TITLE, childrenOf, commonScope, firstTopics, isGlobal } from "../astro/outline.ts";

export type SidebarItem = { label: string; path: string } | { label: string; items: SidebarItem[]; collapsed: boolean };

/** Lists longer than this get a group of their own, which is closed until someone wants it. */
const LONG = 12;
/** The sidebar is in the HTML of every page. In larger APIs, the pages of topics and namespaces list the functions. */
const LIMIT = 300;

const count = (items: SidebarItem[]): number => items.reduce((sum, item) => sum + ("items" in item ? count(item.items) : 1), 0);

const GROUPS: { title: string; kinds: Page["kind"][] }[] = [
  { title: "Concepts", kinds: ["concept"] },
  { title: "Classes", kinds: ["class"] },
  { title: "Families", kinds: ["family"] },
  { title: "Functions", kinds: ["function"] },
];

/**
 * Topics come first, as the author has arranged them, and then what is in none of them, by namespace. Inside each:
 * concepts, classes, families and functions. The page of the topic or namespace itself is the first link.
 */
export function apiSidebar(model: Model, limit: number = LIMIT): SidebarItem {
  const all = build(model, GROUPS);
  if (count(all) <= limit) return whole(all);
  const withoutFunctions = build(model, GROUPS.filter(({ kinds }) => !kinds.includes("function")));
  return whole(count(withoutFunctions) <= limit ? withoutFunctions : build(model, []));
}

/** Lets a name with template arguments go to a new line between them. Labels are text, so that `<wbr>` is no option. */
const breakable = (name: string): string => {
  const at = name.indexOf("<");
  return at < 0 ? name : name.slice(0, at) + name.slice(at).replace(/<(?!>)|::|,/g, "$&\u200b");
};

const whole = (items: SidebarItem[]): SidebarItem => ({ label: INDEX_TITLE, items: [{ label: "Overview", path: "" }, ...items], collapsed: false });

function build(model: Model, groups: typeof GROUPS): SidebarItem[] {
  const pages = Object.values(model.pages);
  const topics = pages.filter(({ kind }) => kind === "topic");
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

  const lists = (list: Page[]): SidebarItem[] => {
    const shown = withNested(list);
    const scope = commonScope(model, shown);
    const link = ({ title, path }: Page): SidebarItem => ({ label: breakable(title.startsWith(scope) ? title.slice(scope.length) : title), path });
    const filled = groups
      .map(({ title, kinds }) => ({ title, items: shown.filter(({ kind }) => kinds.includes(kind)).map(link) }))
      .filter(({ items }) => items.length > 0);
    // A heading only helps to skip a long list, so a long list that is alone needs none.
    return filled.flatMap(({ title, items }) => (items.length > LONG && filled.length > 1 ? [{ label: title, items, collapsed: true }] : items));
  };

  const group = (page: Page, contents: SidebarItem[]): SidebarItem =>
    contents.length === 0
      ? { label: page.title, path: page.path }
      : { label: page.title, items: [{ label: "Overview", path: page.path }, ...contents], collapsed: true };

  const topic = (page: Page, above: Page[]): SidebarItem => {
    const children = childrenOf(model, page);
    const nested = children.filter((child) => child.kind === "topic" && !above.includes(child));
    return group(page, [...nested.map((child) => topic(child, [...above, page])), ...lists(children.filter(({ kind }) => kind !== "topic"))]);
  };

  const covered = new Set(withNested(pages.filter(({ key }) => inner.has(key))));
  const nestedClasses = new Set(pages.filter(({ kind }) => kind === "class").flatMap(({ children }) => children));
  return [
    ...firstTopics(model).map((page) => topic(page, [])),
    ...namespaces.map((page) =>
      group(page, lists(childrenOf(model, page).filter((child) => child.kind !== "namespace" && !covered.has(child) && !nestedClasses.has(child.key))))),
  ];
}
