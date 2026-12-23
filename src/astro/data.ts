/** The site that the pages show: what the loader has read, with the settings of the integration. Vite loads this file. */
import { getCollection, getEntry } from "astro:content";
import { base, ending, guides as settings, macros, namespaces, route } from "virtual:varde/config";
import "./join.ts";
import type { OutsideExample } from "../load/examples.ts";
import { formatProblem } from "../core/format.ts";
import type { Problem, Suppressed } from "../core/model.ts";
import { COLLECTION } from "./collection.ts";
import { backlinksOf, guideAddress } from "./guides/backlinks.ts";
import type { Backlink, Guide } from "./guides/backlinks.ts";
import type { Example, GuideMention } from "./guides/files.ts";
import type { Loaded } from "./loader.ts";
import { currentRun, ELSEWHERE, isCI, logProblems } from "./run.ts";
import { createSite } from "./site.ts";
import type { Site } from "./site.ts";

/** A build lists them at the end. */
function log(problems: readonly Problem[]): void {
  const run = currentRun();
  if (!run) for (const problem of problems) console.warn(formatProblem(problem));
  else if (run.command !== "build") logProblems(problems, run.options.strict, isCI(process.env), console);
}

/** `from` is the text in the store, or the model of the development server. */
let current: { from: string | Loaded; hidden: readonly Suppressed[] | null; site: Site } | null = null;

/** Reads the model again only when it has changed, which it does while the development server runs. */
export async function loadSite(): Promise<Site> {
  const run = currentRun();
  // Not from the store: Astro keeps the middleware that it has loaded, and with it the store as it was at that time.
  const from = (run?.live || run?.isWhole ? run.loaded : null) ?? await readStore();
  // The store doesn't have their names, so that no server gets them. Guides are checked where the headers are read.
  const hidden = run?.loaded?.model.suppressed ?? null;
  if (current?.from === from && current.hidden === hidden) return current.site;
  const { model, sources, hasHidden = false } = typeof from === "string" ? JSON.parse(from) as Loaded : from;
  const site = createSite({
    model,
    base,
    route,
    ending,
    macros,
    namespaces,
    ...(hidden === null ? { fullNames: hasHidden } : { hidden }),
    sourceUrl: ({ file, line }) => sources[file]?.replace("{line}", String(line)) ?? null,
    onProblem(problem) {
      if (currentRun()?.problems.add("pages", problem) ?? true) log([problem]);
    },
  });
  current = { from, hidden, site };
  return site;
}

async function readStore(): Promise<string> {
  const entry = (await getEntry(COLLECTION, "model")) as { data: { json: string } } | undefined;
  // This build has left it out, because the pages should find it without the store.
  if (entry?.data.json === "") throw new Error(ELSEWHERE);
  if (!entry) {
    throw new Error(
      `There are no C++ pages to show. Add this to the collections in src/content.config.ts: ` +
        `${COLLECTION}: defineCollection({ loader: cppLoader() }), with cppLoader from "varde/loader"`,
    );
  }
  return entry.data.json;
}

/** What the middleware has found on a hand-written page. Replaces what it had found there before. */
export function reportGuide(page: string, problems: readonly Problem[]): void {
  const run = currentRun();
  // Most pages have none, and formatting those of all others for each page takes long.
  const known = problems.length === 0 ? null : new Set(run?.problems.all().map(formatProblem));
  run?.problems.set(`guide ${page}`, problems);
  log(problems.filter((problem) => !known?.has(formatProblem(problem))));
}

/** For `<CppSnippet>`. Null if there is no such file, or if `file` is no name at all. */
export async function loadExample(file: unknown): Promise<Example | OutsideExample | null> {
  const run = currentRun();
  if (!run) throw new Error("<CppSnippet> reads example files while the site is built, so it can't be on a page that a server makes. Add `export const prerender = true` to that page");
  return typeof file === "string" ? run.readExample(file) : null;
}

/** What each guide says, by its id. Reading Markdown takes longer than anything else here. */
const read = new Map<string, { from: string; mentions: GuideMention[] }>();
let linked: { site: Site; lists: Map<string, Backlink[]> } | null = null;

interface GuideEntry {
  id: string;
  body?: string;
  filePath?: string;
  data: { title?: string; draft?: boolean } & FrontMatterLinks;
}

/** What Starlight makes links of. The front matter of other sites can have anything there. */
interface FrontMatterLinks {
  hero?: { actions?: ({ link?: unknown } | null)[] } | null;
  prev?: { link?: unknown } | string | boolean | null;
  next?: { link?: unknown } | string | boolean | null;
}

function frontMatterLinks({ hero, prev, next }: FrontMatterLinks): string[] {
  const actions = Array.isArray(hero?.actions) ? hero.actions : [];
  return [...actions, prev, next].map((one) => (typeof one === "object" ? one?.link : null)).filter((link) => typeof link === "string");
}

/** For each API page: that it is made in the process that checks the site. */
export function reportRendered(): void {
  const run = currentRun();
  if (run) run.hasRendered = true;
}

/** The guides that mention each API page. A build does this once, and the development server for each page that it shows. */
export async function loadBacklinks(site: Site): Promise<Map<string, Backlink[]>> {
  const run = currentRun();
  if (!settings || !run) return new Map();
  if (run.command === "build" && linked?.site === site) return linked.lists;
  // The same as Starlight's own condition for making a page.
  const entries = (await getCollection(settings.collection) as GuideEntry[])
    .filter(({ id, data }) => id !== "404" && (import.meta.env.MODE !== "production" || data.draft !== true));
  const guides: Guide[] = [];
  for (const { id, body = "", filePath = null, data } of entries) {
    let known = read.get(id);
    const links = frontMatterLinks(data);
    const from = JSON.stringify([links, body]);
    if (known?.from !== from) {
      const isMarkdown = filePath !== null && /\.(?:md|mdx|markdown|mdown|mkdn|mkd|mdwn)$/.test(filePath);
      known = { from, mentions: isMarkdown ? await run.readGuide(body, filePath, links) : [] };
      read.set(id, known);
    }
    guides.push({ id, title: data.title ?? id, address: guideAddress(id, settings, site.urls), file: filePath, mentions: known.mentions });
  }
  run.guides = guides;
  const lists = backlinksOf(guides, settings, site);
  linked = { site, lists };
  return lists;
}
