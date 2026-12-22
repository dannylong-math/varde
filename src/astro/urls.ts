/**
 * All links of the API pages. Nothing else may put a path together: a site that is served from a subfolder, as on
 * GitHub Pages, needs `base` in front of every one (SPEC.md section 4.5).
 */
export interface Urls {
  /** Address of an API page, with an anchor if given. `path` is `Page.path`. */
  page(path: string, anchor?: string | null): string;
  /**
   * An address that someone wrote in a comment. Addresses that start with `/` mean the root of the site. Null for
   * what a browser would run instead of open, such as `javascript:`.
   */
  written(url: string): string | null;
}

const encode = (path: string) => path.split("/").filter(Boolean).map(encodeURIComponent).join("/");

/** `base` is Astro's option (`/` or `/fugacity`), and `route` ours (`/api`). */
export function createUrls(base: string, route: string): Urls {
  const root = encode(base);
  const start = root ? `/${root}` : "";
  return {
    page(path, anchor = null) {
      const folders = [encode(route), encode(path)].filter(Boolean).map((part) => `${part}/`).join("");
      return `${start}/${folders}${anchor === null ? "" : `#${encodeURIComponent(anchor)}`}`;
    },
    written(url) {
      // Browsers ignore white space and control characters in a scheme, and so must this.
      // eslint-disable-next-line no-control-regex
      const scheme = /^([a-z][a-z\d+.-]*):/i.exec(url.replace(/[\u0000- ]/g, ""))?.[1]?.toLowerCase();
      if (scheme) return ["http", "https", "mailto"].includes(scheme) ? url : null;
      return url.startsWith("/") && !url.startsWith("//") ? start + url : url;
    },
  };
}
