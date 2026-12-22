/** Runs for each page of the site, in the development server too, so that guides always fit the headers. */
import type { MiddlewareHandler } from "astro";
import type { Problem } from "../../core/model.ts";
import { loadSite, reportGuide } from "../data.ts";
import { currentRun } from "../run.ts";
import { fillGuide, isMarked } from "./fill.ts";

export const onRequest: MiddlewareHandler = async (context, next) => {
  // Before the page is made: what changes meanwhile may be missing in it.
  const reloads = currentRun()?.live?.reloads;
  const response = await next();
  if (!response.body || !response.headers.get("content-type")?.startsWith("text/html")) return response;
  const html = await response.text();
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  // For `notice.ts`.
  if (reloads !== undefined) headers.append("server-timing", `varde;dur=${reloads}`);
  const { status, statusText } = response;
  const page = context.url.pathname;
  const problems: Problem[] = [];
  // Most pages of a site need no model.
  const filled = isMarked(html) ? fillGuide(html, await loadSite(), page, (problem) => problems.push(problem)) : html;
  reportGuide(page, problems);
  return new Response(filled, { status, statusText, headers });
};
