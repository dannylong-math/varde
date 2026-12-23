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

/**
 * Where the site's own sidebar has a link to the first API page, everything else is put there, under the same label.
 * Otherwise it comes last.
 *
 * @param locale Of the page. Starlight puts it into links of the sidebar, but the API has only one language.
 */
export function placeSidebar(sidebar: Entry[], item: SidebarItem, urlOf: (path: string, anchor?: string) => string, pathname: string, locale?: string): Entry[] {
  const here = plain(pathname);
  const entry = (one: SidebarItem): Entry =>
    "items" in one
      ? { type: "group", label: one.label, entries: one.items.map(entry), collapsed: one.collapsed, badge: undefined }
      : { type: "link", label: one.label, href: urlOf(one.path, one.anchor), isCurrent: one.anchor === undefined && plain(urlOf(one.path)) === here, badge: undefined, attrs: {} };
  const first = plain(urlOf(""));
  const isFirst = (href: string): boolean => plain(href) === first || (locale !== undefined && plain(href.replace(`/${locale}/`, "/")) === first);
  const placedAt: Entry[] = [];
  const place = (list: Entry[]): Entry[] =>
    list.map((one): Entry => {
      if (one.type === "group") return { ...one, entries: place(one.entries) };
      if (placedAt.length > 0 || !isFirst(one.href)) return one;
      placedAt.push(one);
      return { ...entry(item), label: one.label };
    });
  const placed = place(sidebar);
  return placedAt.length > 0 ? placed : [...placed, entry(item)];
}
