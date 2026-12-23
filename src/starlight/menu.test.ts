import type { StarlightRouteData } from "@astrojs/starlight/route-data";
import { describe, expect, it } from "vitest";
import { linksOf } from "../astro/check/menu.ts";
import { createMenu, shorten } from "./menu.ts";
import type { Menu } from "./menu.ts";
import type { ApiEntry } from "./place-sidebar.ts";

type Entry = StarlightRouteData["sidebar"][number];
const link = (label: string, href = `/api/${label}/`, isCurrent = false): Entry => ({ type: "link", label, href, isCurrent, badge: undefined, attrs: {} });
const group = (label: string, entries: Entry[], collapsed = true): Entry => ({ type: "group", label, entries, collapsed, badge: undefined });
const many = (name: string, count: number): Entry[] => Array.from({ length: count }, (_, at) => link(`${name}${at}`));

/** As the API's part of the sidebar has it. */
const known = (entry: Entry): ApiEntry => (entry.type === "group"
  ? { label: entry.label, entries: entry.entries.map(known), collapsed: entry.collapsed }
  : { label: entry.label, href: entry.href, place: null, isOverview: entry.label === "Overview" && !entry.href.includes("text") });

const inner = group("Classes", many("Class", 60));
const topic = group("Topic", [link("Overview", "/api/topic/"), inner, group("Few", many("few", 2))]);
const spaces = group("Namespaces", [group("a", [link("Overview", "/api/a/"), ...many("A", 45)]), link("b")]);
const api = group("API", [link("Overview", "/api/"), topic, spaces], false);
const menu = createMenu(known(api)) as Menu;
/** `Label (number) > href`, with two spaces for each level. */
const show = (entries: readonly Entry[], indent = ""): string[] => entries.flatMap((entry) =>
  entry.type === "group" ? [`${indent}${entry.label}`, ...show(entry.entries, `${indent}  `)] : [`${indent}${entry.label} > ${entry.href} ${JSON.stringify(entry.attrs)}`]);

describe("a long sidebar", () => {
  it("is written once, with every link and the numbers of its groups", () => {
    expect(linksOf(menu.json)).toHaveLength(111);
    expect(linksOf(menu.json)[1]).toEqual({ url: "/api/topic/", text: "Overview", isOwn: false });
    // API is 0 and stays open; Few has too little in it.
    expect([...menu.groups.values()].flat().map(({ number }) => number)).toEqual([1, 2, 4, 5]);
    expect(menu.name).toMatch(/^[\da-f]{16}$/);
  });

  it("has another name when anything in it changes", () => {
    expect(createMenu(known(group("API", [link("Overview", "/api/"), topic, spaces, link("c")], false)))?.name).not.toBe(menu.name);
  });

  it("is only made when there are many links", () => {
    expect(createMenu(known(group("API", many("x", 100))))).toBeNull();
    expect(createMenu(known(group("API", many("x", 101))))).not.toBeNull();
    expect(createMenu(known(link("API")))).toBeNull();
  });
});

describe("a page", () => {
  it("has the closed groups with one link each, and the numbers that all groups have in the whole sidebar", () => {
    const { sidebar, indexes } = shorten([group("Guides", [link("start")]), api], menu, "/api/");
    expect(show(sidebar)).toEqual([
      "Guides", "  start > /api/start/ {}",
      "API", "  Overview > /api/ {}",
      "  Topic", '    Overview > /api/topic/ {"data-varde-group":1}',
      "  Namespaces", '    Overview > /api/ {"data-varde-group":4,"data-varde-extra":""}',
    ]);
    expect(indexes).toEqual([0, 1, 2, 5]);
  });

  it("has everything next to the page that is open, and leads from closed groups to the page above them", () => {
    const open = group("Topic", [link("Overview", "/api/topic/", true), inner, group("Few", many("few", 2))]);
    const { sidebar, indexes } = shorten([group("API", [link("Overview", "/api/"), open, spaces], false)], menu, "/api/");
    expect(show(sidebar).slice(2, 10)).toEqual([
      "  Topic", "    Overview > /api/topic/ {}",
      "    Classes", '      Overview > /api/topic/ {"data-varde-group":2,"data-varde-extra":""}',
      "    Few", "      few0 > /api/few0/ {}", "      few1 > /api/few1/ {}",
      "  Namespaces",
    ]);
    expect(indexes).toEqual([0, 1, 2, 3, 4]);
  });

  it("does not take a text with the title Overview for a page that lists the others", () => {
    const texts = group("Pages", [link("Overview", "/api/text/"), ...many("text", 120)]);
    const own = group("API", [link("Overview", "/api/"), texts], false);
    expect(show(shorten([own], createMenu(known(own)) as Menu, "/api/").sidebar)[3]).toBe('    Overview > /api/ {"data-varde-group":1,"data-varde-extra":""}');
  });

  it("keeps what is not as in the file: groups that something else has changed, and those of the site", () => {
    const changed = group("Topic", [link("Overview", "/api/topic/"), inner, group("Few", many("few", 3))]);
    const { sidebar } = shorten([group("Own", many("own", 80)), group("API", [changed], false)], menu, "/api/");
    expect(show(sidebar)).toHaveLength(1 + 80 + 1 + 1 + 1 + 2 + 4);
    const [overview, ...links] = many("A", 45);
    const variants: Entry[] = [
      { ...link("b"), badge: { variant: "note", text: "new" } }, { ...link("b"), attrs: { target: "_blank" } } as Entry, link("b", "/other/"), link("c", "/api/b/"),
      group("b", []), link("b", "/api/b/", true),
    ];
    for (const last of [...variants, null]) {
      const own = group("Namespaces", [group("a", [link("Overview", "/api/a/"), overview as Entry, ...links]), last ?? link("b")]);
      expect(show(shorten([own], menu, "/api/").sidebar).length, JSON.stringify(last)).toBe(last === null ? 2 : 4);
    }
    expect(show(shorten([{ ...spaces, collapsed: false } as Entry], menu, "/api/").sidebar)).toHaveLength(4);
  });
});
