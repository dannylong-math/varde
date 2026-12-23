/**
 * The pictures of the comments, as files of the site. There is a route for each kind of file: only when a pattern ends
 * like a file, `trailingSlash` does not apply to it.
 */
import { readFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import type { APIRoute, GetStaticPaths } from "astro";
import "./join.ts";
import { PICTURE_TYPES } from "../load/pictures.ts";
import { currentRun } from "./run.ts";

export const prerender = true;

const paths = (): Record<string, string> => currentRun()?.loaded?.images ?? {};

export const getStaticPaths = (({ routePattern }) =>
  Object.keys(paths()).filter((name) => routePattern.endsWith(extname(name))).map((name) => ({ params: { name: basename(name, extname(name)) } }))) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ params, routePattern }) => {
  const name = `${params["name"] ?? ""}${extname(routePattern)}`;
  const path = Object.hasOwn(paths(), name) ? paths()[name] : undefined;
  if (path === undefined) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(await readFile(path)), { headers: { "Content-Type": PICTURE_TYPES[extname(path).toLowerCase()] as string } });
};
