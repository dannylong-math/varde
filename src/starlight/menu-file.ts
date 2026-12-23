/** The file with what the pages leave out of a long sidebar. A site with a short one has none. */
import type { APIRoute, GetStaticPaths } from "astro";
import { loadSite } from "../astro/data.ts";
import { menuOf } from "./menu-data.ts";

export const prerender = true;

export const getStaticPaths = (async () => {
  const { menu } = menuOf(await loadSite());
  return menu ? [{ params: { name: menu.name } }] : [];
}) satisfies GetStaticPaths;

export const GET: APIRoute = async () =>
  new Response(menuOf(await loadSite()).menu?.json ?? null, { headers: { "Content-Type": "application/json" } });
