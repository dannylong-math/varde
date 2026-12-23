/** The sidebar of the API, made once for each model. */
import type { Site } from "../astro/site.ts";
import { createMenu } from "./menu.ts";
import type { Menu } from "./menu.ts";
import { toEntry, withAddresses } from "./place-sidebar.ts";
import type { ApiEntry } from "./place-sidebar.ts";
import { apiSidebar } from "./sidebar.ts";

const made = new WeakMap<Site, { api: ApiEntry; menu: Menu | null }>();

export function menuOf(site: Site): { api: ApiEntry; menu: Menu | null } {
  const known = made.get(site);
  if (known) return known;
  const api = withAddresses(apiSidebar(site.model), (path, anchor) => site.urls.page(path, anchor));
  // The development server shows every change at once, so there it stays in the page.
  const menu = import.meta.env.DEV ? null : createMenu(toEntry(api));
  made.set(site, { api, menu });
  return { api, menu };
}
