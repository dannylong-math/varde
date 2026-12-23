/**
 * All links of the API pages. Nothing else may put a path together: a site that is served from a subfolder, as on
 * GitHub Pages, needs `base` in front of every one (SPEC.md section 4.5).
 */
import { isAllowedAddress, schemeOf } from "../core/addresses.ts";

export interface Urls {
  /** Address of an API page, with an anchor if given. `path` is `Page.path`. */
  page(path: string, anchor?: string | null): string;
  /**
   * An address that someone wrote in a comment. Addresses that start with `/` mean the root of the site. Null for
   * what a browser would run instead of open, such as `javascript:`. `page` is the address of the page that it was
   * written for, when it is shown on another one: relative addresses start there.
   */
  written(url: string, page?: string | null): string | null;
  /** Address of a picture from the comments. `name` is `Image.asset`. */
  image(name: string): string;
  /** Address of the file with the long menus of the sidebar. `name` is without `.json`. */
  menu(name: string): string;
  /** Address of a hand-written page from the root of the site, as `written` takes it. `path` is such as `guides/start`. */
  guide(path: string): string;
}

/** The folder of the pictures, below the API pages. No page starts with this. */
export const IMAGES = "_images";
/** The same for the menus of the sidebar. */
export const MENUS = "_menu";

const encode = (path: string) => path.split("/").filter(Boolean).map(encodeURIComponent).join("/");

/** What addresses of pages end with, which depends on Astro's `build.format` and `trailingSlash`. */
export type Ending = "/" | ".html" | "";

/** `base` is Astro's option (`/` or `/fugacity`), and `route` ours (`/api`). */
export function createUrls(base: string, route: string, ending: Ending = "/"): Urls {
  const root = encode(base);
  const start = root ? `/${root}` : "";
  const file = (folder: string, name: string): string => [start, encode(route), folder, encodeURIComponent(name)].filter((part, index) => index === 0 || part !== "").join("/");
  return {
    page(path, anchor = null) {
      const folders = [encode(route), encode(path)].filter(Boolean).join("/");
      return `${start}/${folders}${folders ? ending : ""}${anchor === null ? "" : `#${encodeURIComponent(anchor)}`}`;
    },
    image: (name) => file(IMAGES, name),
    menu: (name) => file(MENUS, `${name}.json`),
    written(url, page = null) {
      if (!isAllowedAddress(url)) return null;
      // Also when it is no valid address, such as `http://localhost:PORT/`.
      if (schemeOf(url) !== undefined) return url;
      if (url.startsWith("/")) return url.startsWith("//") ? url : start + url;
      if (page === null || !URL.canParse(url, "http://site.invalid")) return url;
      const { pathname, search, hash } = new URL(url, new URL(page, "http://site.invalid"));
      return pathname + search + hash;
    },
    guide(path) {
      const folders = encode(path);
      return `/${folders}${folders ? ending : ""}`;
    },
  };
}
