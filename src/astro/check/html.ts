/** Reads what the check of the finished pages needs out of their HTML. That was made by Astro, so it is well formed. */

export interface Link {
  url: string;
  text: string;
  /** Whether it is in the part of the page that varde makes, and not in the sidebar, for example. */
  isOwn: boolean;
}

export interface Scan {
  ids: string[];
  /** Names of places without an id: `<a name="x">` is old, but works. */
  names: string[];
  /** Those in `content`. */
  contentIds: string[];
  links: Link[];
  /** Everything that a reader sees, without formulas. */
  text: string;
  /** The title of the page, and names of functions and others in headings. */
  headings: string[];
  /** The text of varde's own part, without formulas, lists of other pages and what comments on other pages say. */
  content: string;
  /** What only some readers see, such as tooltips and names for screen readers, in varde's own part. */
  labels: string[];
  /** Whether the page has a formula that needs the styles of KaTeX, here or in another part. MathML needs none. */
  hasFormula: boolean;
  /** Addresses of the style sheets, if it has such a formula. Null if the styles for it are in the page. */
  styles: string[] | null;
  /** The file with the rest of the sidebar. */
  menu: string | null;
  /** TeX of the formulas in `content`, also of those that KaTeX can't read. */
  formulas: string[];
}

const TAG = /<!--[^]*?-->|<!doctype[^>]*>|<(script|style|template)\b[^]*?<\/\1\s*>|<(\/?)([a-z][a-z\d-]*)((?:[^"'>]|"[^"]*"|'[^']*')*)>/gi;
/** These don't end a word. */
const INLINE = new Set(["a", "abbr", "b", "code", "del", "em", "i", "s", "small", "span", "strong", "sub", "sup", "u", "wbr"]);
export const VOID: ReadonlySet<string> = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };

export const decode = (text: string): string =>
  text.includes("&")
    ? text.replace(/&(?:#x([\da-f]+)|#(\d+)|([a-z]+));/gi, (all, hex?: string, decimal?: string, name?: string) =>
        hex ? String.fromCodePoint(parseInt(hex, 16)) : decimal ? String.fromCodePoint(Number(decimal)) : (ENTITIES[name ?? ""] ?? all))
    : text;

/** By the name of the attribute. Compiling them for each tag takes longer than using them. */
const patterns = new Map<string, RegExp>();

export const attribute = (attributes: string, name: string): string | null => {
  if (attributes === "") return null;
  let pattern = patterns.get(name);
  if (!pattern) {
    pattern = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i");
    patterns.set(name, pattern);
  }
  const match = pattern.exec(attributes);
  return match ? decode(match[1] ?? match[2] ?? match[3] ?? "") : null;
};

/** An attribute with the space before it. Values are taken whole, so that nothing inside them looks like one. */
export const ATTRIBUTE = /\s+([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

/** All attributes, by their names in lower case. */
export const attributesOf = (attributes: string): Map<string, string> =>
  new Map([...attributes.matchAll(ATTRIBUTE)].reverse().map(([, name = "", ...values]) => [name.toLowerCase(), decode(values.join(""))]));

/** Parts of a page that are treated in a special way, with everything inside them. */
type Area = "content" | "math" | "list" | "heading" | "annotation";

function areasOf(tag: string, classes: string[], isInContent: boolean): Area[] {
  if (classes.includes("varde") && tag === "div") return ["content"];
  if (classes.includes("katex")) return ["math"];
  if (tag === "annotation") return ["annotation"];
  if (["varde-index", "varde-context", "varde-backlinks", "varde-summary"].some((name) => classes.includes(name))) return ["list"];
  // Other headings on the page are words, not names.
  if (tag === "h1" || (isInContent && classes.includes("varde-symbol__heading"))) return ["heading"];
  return [];
}

/** Sites and varde itself have rules for `.katex` too, but not for this. */
export const isKatex = (css: string): boolean => css.includes(".katex-mathml");

function stylesOf(html: string): string[] | null {
  if ([...html.matchAll(/<style\b[^>]*>([^]*?)<\/style/gi)].some(([, css = ""]) => isKatex(css))) return null;
  const links = [...html.matchAll(/<link\b((?:[^"'>]|"[^"]*"|'[^']*')*)>/gi)].map(([, attributes = ""]) => attributesOf(attributes));
  // A style sheet can also start as a `preload`, which a script changes when it has arrived.
  const isStyle = (link: ReadonlyMap<string, string>): boolean =>
    (link.get("rel") ?? "").toLowerCase().split(/\s+/).some((rel) => rel === "stylesheet" || (rel === "preload" && link.get("as") === "style"));
  return links.filter(isStyle).map((link) => link.get("href") ?? "");
}

export function scanHtml(html: string): Scan {
  const scan: Scan = { ids: [], names: [], contentIds: [], links: [], text: "", headings: [], content: "", labels: [], hasFormula: false, styles: [], menu: null, formulas: [] };
  const open: { tag: string; areas: Area[] }[] = [];
  const depth: Record<Area, number> = { content: 0, math: 0, list: 0, heading: 0, annotation: 0 };
  let heading = "";
  let link: Link | null = null;
  let formula = "";
  const add = (text: string): void => {
    if (depth.annotation > 0) formula += text;
    if (depth.math > 0) return;
    scan.text += text;
    if (depth.heading > 0) heading += text;
    if (link) link.text += text;
    if (depth.content > 0 && depth.list === 0) scan.content += text;
  };
  let end = 0;
  for (const match of html.matchAll(TAG)) {
    if (match.index > end) add(decode(html.slice(end, match.index)));
    end = match.index + match[0].length;
    const [, , slash, name = "", attributes = ""] = match;
    const tag = name.toLowerCase();
    if (tag === "") continue;
    if (!INLINE.has(tag) && depth.math === 0) add(" ");
    if (slash) {
      // Up to the tag that this one closes: `</p>` and others may be left out.
      const at = open.findLastIndex((one) => one.tag === tag);
      if (at < 0) continue;
      if (tag === "a") link = null;
      for (const { areas } of open.splice(at)) {
        for (const area of areas) depth[area]--;
        if (areas.includes("heading")) {
          scan.headings.push(heading.trim());
          heading = "";
        }
        if (areas.includes("annotation")) {
          if (depth.content > 0 && depth.list === 0) scan.formulas.push(formula);
          formula = "";
        }
        if (areas.includes("math")) add(" ");
      }
      continue;
    }
    if (tag === "varde-menu") scan.menu = attribute(attributes, "data-src");
    const id = depth.math > 0 ? null : attribute(attributes, "id");
    if (id !== null) scan.ids.push(id);
    if (id !== null && depth.content > 0) scan.contentIds.push(id);
    if (depth.content > 0 && depth.math === 0) scan.labels.push(...["title", "aria-label"].flatMap((name) => attribute(attributes, name) ?? []));
    const place = tag === "a" && depth.math === 0 ? attribute(attributes, "name") : null;
    if (place !== null) scan.names.push(place);
    const url = tag === "a" ? attribute(attributes, "href") : tag === "img" ? attribute(attributes, "src") : null;
    if (url !== null) {
      const found = { url, text: "", isOwn: depth.content > 0 };
      scan.links.push(found);
      if (tag === "a") link = found;
    }
    if (tag === "img") add(`${attribute(attributes, "alt") ?? ""} `);
    if (VOID.has(tag) || attributes.endsWith("/")) continue;
    const classes = (attribute(attributes, "class") ?? "").split(/\s+/);
    let areas = areasOf(tag, classes, depth.content > 0);
    // Shown as it is written, because KaTeX can't read it.
    if (classes.includes("varde-invalid") && (attribute(attributes, "title") ?? "").startsWith("KaTeX")) areas = ["math", "annotation"];
    if (classes.includes("katex-html")) scan.hasFormula = true;
    if (areas.includes("math")) add(" ");
    for (const area of areas) depth[area]++;
    open.push({ tag, areas });
  }
  add(decode(html.slice(end)));
  if (scan.hasFormula) scan.styles = stylesOf(html);
  return scan;
}
