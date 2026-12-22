/** Puts the API into Starlight's sidebar. Starlight reads its own configuration before the headers have been read. */
import { defineRouteMiddleware } from "@astrojs/starlight/route-data";
import type { StarlightRouteData } from "@astrojs/starlight/route-data";
import { loadSite } from "../astro/data.ts";
import type { Site } from "../astro/site.ts";
import { placeSidebar } from "./place-sidebar.ts";
import { apiSidebar } from "./sidebar.ts";
import type { SidebarItem } from "./sidebar.ts";

let current: { site: Site; item: SidebarItem } | null = null;

export const onRequest = defineRouteMiddleware(async (context) => {
  const site = await loadSite();
  if (current?.site !== site) current = { site, item: apiSidebar(site.model) };
  const route: StarlightRouteData = context.locals.starlightRoute;
  route.sidebar = placeSidebar(route.sidebar, current.item, (path, anchor) => site.urls.page(path, anchor), context.url.pathname, route.locale);
});
