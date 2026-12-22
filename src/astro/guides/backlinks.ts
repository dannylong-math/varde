/** The hand-written pages, and which API pages they mention: SPEC.md section 8. */
import type { Site } from "../site.ts";
import type { Urls } from "../urls.ts";
import type { GuideMention } from "./files.ts";

/** Where a site has its guides. */
export interface GuideSettings {
  /** Name of the content collection. */
  collection: string;
  /** What comes before the id of an entry in its address, such as `guides`. Default: nothing. */
  path?: string;
  /** Languages that ids can begin with, such as `fr` in `fr/start`. */
  locales?: string[];
  /** Of guides in several languages, the one to list. Default: the one without a language in its id. */
  defaultLocale?: string;
}

/** Plain data, made again whenever a guide changes. */
export interface Guide {
  id: string;
  title: string;
  /** From the root of the site, without `base`. */
  address: string;
  /** From the project root. */
  file: string | null;
  mentions: readonly GuideMention[];
}

export interface Backlink {
  title: string;
  /** As in `Guide.address`. */
  url: string;
}

export function guideAddress(id: string, { path = "" }: GuideSettings, urls: Urls): string {
  // As Starlight does it: `guides/index` is the page of the folder.
  return urls.guide(`${path}/${id.replace(/(^|\/)index$/, "")}`.normalize());
}

/** One page for each guide, whatever number of languages it is in: the API pages have only one. */
function withoutTranslations(guides: readonly Guide[], { locales = [], defaultLocale }: GuideSettings): Guide[] {
  const chosen = new Map<string, { guide: Guide; rank: number }>();
  for (const guide of guides) {
    const [first = "", ...rest] = guide.id.split("/");
    const locale = locales.includes(first) ? first : undefined;
    // The first page of a language has only that in its id.
    const key = (locale === undefined ? guide.id : rest.join("/")).replace(/(^|\/)index$/, "");
    const rank = locale === defaultLocale ? 0 : locale === undefined ? 1 : 2;
    const other = chosen.get(key);
    if (!other || rank < other.rank) chosen.set(key, { guide, rank });
  }
  return [...chosen.values()].map(({ guide }) => guide);
}

/** An address without what differs between servers: `/a/`, `/a.html` and `/a/index.html` are the same page. */
function plainPath(pathname: string): string {
  const path = pathname.replace(/(?:\/index)?\.html$/, "").replace(/\/$/, "");
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** For each API page, by its key, the guides that link to it or show something of it. In the order of their titles. */
export function backlinksOf(guides: readonly Guide[], settings: GuideSettings, { model, urls, names }: Pick<Site, "model" | "urls" | "names">): Map<string, Backlink[]> {
  const pages = new Map(Object.values(model.pages).map(({ key, path }) => [plainPath(urls.page(path)), key]));
  const pageOf = (mention: GuideMention, address: string): string | undefined => {
    switch (mention.kind) {
      case "link":
      case "code": {
        const found = mention.kind === "link" ? names.link(mention.name) : names.guess(mention.name);
        return found?.kind === "found" ? found.place.page : undefined;
      }
      case "symbol": {
        const found = mention.name === null ? null : names.link(mention.name);
        return found?.kind === "found" ? found.place.page : undefined;
      }
      case "url": {
        const origin = "http://site.invalid";
        const base = origin + (urls.written(address) ?? "");
        const url = URL.canParse(mention.url, base) ? new URL(mention.url, base) : null;
        return url?.origin === origin ? pages.get(plainPath(url.pathname)) : undefined;
      }
      default:
        return undefined;
    }
  };
  const lists = new Map<string, Backlink[]>();
  for (const { title, address, mentions } of withoutTranslations(guides, settings).sort((a, b) => a.title.localeCompare(b.title, "en"))) {
    for (const key of new Set(mentions.map((mention) => pageOf(mention, address)))) {
      if (key === undefined) continue;
      const list = lists.get(key) ?? [];
      lists.set(key, [...list, { title, url: address }]);
    }
  }
  return lists;
}
