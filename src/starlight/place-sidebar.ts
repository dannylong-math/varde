import type { StarlightRouteData } from "@astrojs/starlight/route-data";
import type { SidebarItem } from "./sidebar.ts";

type Entry = StarlightRouteData["sidebar"][number];

/** `/api`, `/api/`, `/api.html` and `/api/index.html` are the same page. With `preserve`, Astro says `/api.html/`. */
function plain(path: string): string {
  const short = path.replace(/\/$/, "").replace(/(\/index)?\.html$/, "").replace(/\/$/, "");
  try {
    return decodeURI(short);
  } catch {
    // An address of another site, such as `https://example.org/100%`.
    return short;
  }
}

/** The API's part, with addresses. Made once, because it is long and on every page. */
export type ApiEntry = { label: string; href: string; place: string | null; isOverview: boolean } | { label: string; entries: ApiEntry[]; collapsed: boolean };

export function withAddresses(item: SidebarItem, urlOf: (path: string, anchor?: string) => string): ApiEntry {
  if ("items" in item) return { label: item.label, entries: item.items.map((one) => withAddresses(one, urlOf)), collapsed: item.collapsed };
  const href = urlOf(item.path, item.anchor);
  // A link to a place on a page is never the current page.
  return { label: item.label, href, place: item.anchor === undefined ? plain(href) : null, isOverview: item.isOverview === true };
}

/** New objects each time, because other plugins may change them. @param here The current page; null if it doesn't matter. */
export function toEntry(one: ApiEntry, here: string | null = null): Entry {
  return "entries" in one
    ? { type: "group", label: one.label, entries: one.entries.map((inner) => toEntry(inner, here)), collapsed: one.collapsed, badge: undefined }
    : { type: "link", label: one.label, href: one.href, isCurrent: here !== null && one.place === here, badge: undefined, attrs: {} };
}

/**
 * Where the site's own sidebar has a link to the first API page, everything else is put there, under the same label.
 * Otherwise it comes last.
 *
 * @param index Address of the first API page.
 * @param locale Of the page. Starlight puts it into links of the sidebar, but the API has only one language.
 */
export function placeSidebar(sidebar: Entry[], api: ApiEntry, index: string, pathname: string, locale?: string): Entry[] {
  const own = toEntry(api, plain(pathname));
  const first = plain(index);
  const isFirst = (href: string): boolean => plain(href) === first || (locale !== undefined && plain(href.replace(`/${locale}/`, "/")) === first);
  const placedAt: Entry[] = [];
  const place = (list: Entry[]): Entry[] =>
    list.map((one): Entry => {
      if (one.type === "group") return { ...one, entries: place(one.entries) };
      if (placedAt.length > 0 || !isFirst(one.href)) return one;
      placedAt.push(one);
      return { ...own, label: one.label };
    });
  const placed = place(sidebar);
  return placedAt.length > 0 ? placed : [...placed, own];
}
