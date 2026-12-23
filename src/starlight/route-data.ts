/** Puts the API into Starlight's sidebar. Starlight reads its own configuration before the headers have been read. */
import { defineRouteMiddleware } from "@astrojs/starlight/route-data";
import type { StarlightRouteData } from "@astrojs/starlight/route-data";
import starlight from "virtual:starlight/user-config";
import { loadSite } from "../astro/data.ts";
import { currentRun } from "../astro/run.ts";
import { menuOf } from "./menu-data.ts";
import { placeSidebar } from "./place-sidebar.ts";

export const onRequest = defineRouteMiddleware(async (context) => {
  // Not known earlier: plugins after varde can switch the search off, as that for DocSearch does.
  const run = currentRun();
  if (run) run.hasSearch = Boolean(starlight.pagefind);
  const site = await loadSite();
  const route: StarlightRouteData = context.locals.starlightRoute;
  route.sidebar = placeSidebar(route.sidebar, menuOf(site).api, site.urls.page(""), context.url.pathname, route.locale);
});
