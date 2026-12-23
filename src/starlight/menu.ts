/**
 * A long sidebar is not repeated in every page: groups of the API that are closed there have only a link, and what is
 * in them comes from one file for all pages. With JavaScript, the sidebar is the same as before; without it, the link
 * leads to a page that lists the same.
 */
import { createHash } from "node:crypto";
import type { StarlightRouteData } from "@astrojs/starlight/route-data";
import type { MenuEntry } from "../astro/check/menu.ts";
import { OVERVIEW } from "./sidebar.ts";

type Entry = StarlightRouteData["sidebar"][number];
type Group = Extract<Entry, { type: "group" }>;

export interface Menu {
  /** The file, and its name without `.json`. It changes with the content, so that browsers never use an old one. */
  json: string;
  name: string;
  /** The groups that can be left out, with their numbers, by `keyOf`. */
  groups: ReadonlyMap<string, readonly { group: Group; number: number }[]>;
}

/** Shorter sidebars are in each page as they are, which needs no request. */
const LONG = 100;
/** Groups with fewer links stay. */
const FEW = 5;

const isGroup = (entry: Entry): entry is Group => entry.type === "group";
const linksIn = (entry: Entry): number => (isGroup(entry) ? entry.entries.reduce((sum, one) => sum + linksIn(one), 0) : 1);
const groupsIn = (entry: Entry): number => (isGroup(entry) ? entry.entries.reduce((sum, one) => sum + groupsIn(one), 1) : 0);
/** To find a group again, for `isSame`. */
const keyOf = ({ label, entries: [first] }: Group): string => `${label}\n${first?.type === "link" ? first.href : (first?.label ?? "")}`;

/** Whether two entries look the same. Other plugins may have changed one, and it may have the current page. */
function isSame(one: Entry, other: Entry): boolean {
  if (one.label !== other.label || one.badge !== other.badge) return false;
  if (!isGroup(one)) return !isGroup(other) && one.href === other.href && one.isCurrent === other.isCurrent && Object.keys(one.attrs).length === 0;
  return isGroup(other) && one.collapsed === other.collapsed && one.entries.length === other.entries.length && one.entries.every((entry, at) => isSame(entry, other.entries[at] as Entry));
}

const fileEntry = (entry: Entry): MenuEntry => [entry.label, isGroup(entry) ? entry.entries.map(fileEntry) : entry.href];

/** Null for a sidebar that is not long. @param api The part of the API, as on a page that is not in it. */
export function createMenu(api: Entry): Menu | null {
  if (linksIn(api) <= LONG) return null;
  const groups = new Map<string, { group: Group; number: number }[]>();
  let count = 0;
  const visit = (entry: Entry): void => {
    if (!isGroup(entry)) return;
    const number = count++;
    if (entry.collapsed && linksIn(entry) >= FEW) groups.set(keyOf(entry), [...(groups.get(keyOf(entry)) ?? []), { group: entry, number }]);
    entry.entries.forEach(visit);
  };
  visit(api);
  const json = JSON.stringify([fileEntry(api)]);
  return { json, name: createHash("sha256").update(json).digest("hex").slice(0, 12), groups };
}

export interface ShortSidebar {
  sidebar: Entry[];
  /** For each group that is left in it: its number in the whole sidebar. Starlight remembers by that what is open. */
  indexes: number[];
}

/**
 * Leaves out what is in closed groups. A group with the current page is another one than in `menu`, so it stays.
 *
 * @param index Address of the first API page.
 */
export function shorten(sidebar: readonly Entry[], { groups }: Pick<Menu, "groups">, index: string): ShortSidebar {
  const indexes: number[] = [];
  let count = 0;
  const visit = (entry: Entry, above: string): Entry => {
    if (!isGroup(entry)) return entry;
    indexes.push(count);
    const number = groups.get(keyOf(entry))?.find(({ group }) => isSame(entry, group))?.number;
    const [first] = entry.entries;
    const own = first?.type === "link" && first.label === OVERVIEW ? first : null;
    if (number === undefined) {
      count++;
      return { ...entry, entries: entry.entries.map((one) => visit(one, own?.href ?? above)) };
    }
    count += groupsIn(entry);
    const link: Entry = own ?? { type: "link", label: OVERVIEW, href: above, isCurrent: false, badge: undefined, attrs: {} };
    // One that is not in the whole sidebar goes when the others come.
    return { ...entry, entries: [{ ...link, attrs: { "data-varde-group": number, ...(own === null && { "data-varde-extra": "" }) } }] };
  };
  return { sidebar: sidebar.map((entry) => visit(entry, index)), indexes };
}
