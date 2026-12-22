import type { StarlightRouteData } from "@astrojs/starlight/route-data";
import type { SidebarItem } from "./sidebar.ts";

type Entry = StarlightRouteData["sidebar"][number];

/** `/api`, `/api/`, `/api.html` and `/api/index.html` are the same page. */
const plain = (path: string): string => decodeURI(path).replace(/(\/index)?\.html$/, "").replace(/\/$/, "");

/**
 * Where the site's own sidebar has a link to the first API page, everything else is put there, under the same label.
 * Otherwise it comes last.
 */
export function placeSidebar(sidebar: Entry[], item: SidebarItem, urlOf: (path: string) => string, pathname: string): Entry[] {
  const here = plain(pathname);
  const entry = (one: SidebarItem): Entry =>
    "items" in one
      ? { type: "group", label: one.label, entries: one.items.map(entry), collapsed: one.collapsed, badge: undefined }
      : { type: "link", label: one.label, href: urlOf(one.path), isCurrent: plain(urlOf(one.path)) === here, badge: undefined, attrs: {} };
  const first = plain(urlOf(""));
  const placedAt: Entry[] = [];
  const place = (list: Entry[]): Entry[] =>
    list.map((one): Entry => {
      if (one.type === "group") return { ...one, entries: place(one.entries) };
      if (placedAt.length > 0 || plain(one.href) !== first) return one;
      placedAt.push(one);
      return { ...entry(item), label: one.label };
    });
  const placed = place(sidebar);
  return placedAt.length > 0 ? placed : [...placed, entry(item)];
}
