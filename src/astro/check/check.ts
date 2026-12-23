/**
 * Compares the finished HTML with the model: SPEC.md section 11.4. This runs after every build. What it finds is a
 * mistake in varde, except for links that someone wrote in a comment or a guide.
 */
import type { Documentation, Model, Problem } from "../../core/model.ts";
import type { Backlink, Guide } from "../guides/backlinks.ts";
import { citationId, documentedFiles, hasReferences, INDEX_TITLE, partId, REFERENCES_TITLE } from "../outline.ts";
import { IMAGES } from "../urls.ts";
import type { Urls } from "../urls.ts";
import { REFERENCES } from "../../core/build/files.ts";
import { docsByPage, referenceDocs, said, symbolsByPage } from "./expected.ts";
import { attributesOf, scanHtml } from "./html.ts";
import type { Scan } from "./html.ts";
import { linksOf } from "./menu.ts";

/** A page of Pagefind's index. */
export interface Fragment {
  /** Without `base`. */
  url: string;
  content: string;
  anchors: { id: string; text: string }[];
  meta: Record<string, string>;
}

export interface Output {
  model: Model;
  /** Astro's `base`. */
  base: string;
  urls: Urls;
  /** Path in the output folder, such as `api/index.html`, and content of each HTML file. */
  html: Iterable<[path: string, html: string]>;
  /** Paths of all files in the output folder. */
  files: Iterable<string>;
  /** Null if there are none. */
  fragments: Fragment[] | null;
  /** Whether there have to be some. */
  hasSearch?: boolean;
  /** The style sheets, by their paths in the output folder. */
  styles?: ReadonlyMap<string, string>;
  /** The files with the rest of the sidebar, by their paths in the output folder. */
  menus?: ReadonlyMap<string, string>;
  /** The hand-written pages. */
  guides?: readonly Guide[];
  /** By the keys of pages, what they list below "Mentioned in". */
  backlinks?: ReadonlyMap<string, readonly Backlink[]>;
  /** Addresses that need no file. */
  flexible?: readonly RegExp[];
}

const ORIGIN = "http://site.invalid";
const compact = (text: string): string => text.replace(/[\s\u200b]+/g, "");
const wordsOf = (text: string): string[] => text.split(/[\s,\u200b]+/).filter((word) => word !== "");
const identifiersOf = (text: string): string[] => text.match(/[\p{L}_][\p{L}\p{N}_]*/gu) ?? [];

function countOf<T>(items: Iterable<T>): Map<T, number> {
  const counts = new Map<T, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return counts;
}

/** Items of which there are fewer than expected. */
function missing<T>(expected: Iterable<T>, found: Map<T, number>): T[] {
  return [...countOf(expected)].filter(([item, count]) => (found.get(item) ?? 0) < count).map(([item]) => item);
}

function mistake(message: string, place?: { file: string; line: number }): Problem {
  return { rule: "invariant", severity: "error", message, suggestion: null, file: place?.file ?? null, line: place?.line ?? 0, column: 0 };
}

/** The addresses at which a server shows a file. */
function addressesOf(path: string, start: string): string[] {
  const address = `${start}/${path.split("/").map(encodeURIComponent).join("/")}`;
  if (!path.endsWith(".html")) return [address];
  const plain = address.replace(/(^|\/)index\.html$/, "$1");
  return plain === address ? [address, address.replace(/\.html$/, "")] : [address, plain, plain.replace(/\/$/, "")];
}

/** `%5F` and `_` are the same, and so are `(` and `%28`. */
function normal(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

export function checkOutput({ model, base, urls, html, files, fragments, hasSearch = false, styles, menus = new Map(), guides = [], backlinks = new Map(), flexible = [] }: Output): Problem[] {
  const problems: Problem[] = [];
  const start = base.replace(/\/$/, "");
  const known = new Set([...files].flatMap((path) => addressesOf(path, start).map(normal)));
  const scans = new Map<string, Scan>();
  const byAddress = new Map<string, Scan>();
  const sheets = new Map([...styles ?? []].flatMap(([path, text]) => addressesOf(path, start).map((address): [string, string] => [normal(address), text])));
  const unstyled: string[] = [];
  for (const [path, text] of html) {
    const scan = scanHtml(text);
    scans.set(path, scan);
    const addresses = addressesOf(path, start);
    for (const address of addresses) byAddress.set(normal(address), scan);
    if (styles && scan.hasFormula && !hasFormulaStyles(text, addresses[1] ?? "", sheets)) unstyled.push(addresses[1] ?? path);
  }

  const docs = docsByPage(model);
  const symbols = symbolsByPage(model);
  const index = normal(urls.page(""));
  const menuFiles = new Map([...menus].flatMap(([path, text]) => addressesOf(path, start).map((address): [string, string] => [normal(address), text])));
  const own = new Map<string, { scan: Scan; docs: Documentation[] }>();
  const expected = [
    { address: index, comments: [...docs.get("") ?? [], ...documentedFiles(model).map((file) => file.docs)], key: null },
    ...Object.values(model.pages).map(({ key, path }) => ({ address: normal(urls.page(path)), comments: docs.get(key) ?? [], key })),
    ...(hasReferences(model) ? [{ address: normal(urls.page(REFERENCES)), comments: [referenceDocs(model)], key: null }] : []),
  ];
  for (const { address, comments, key } of expected) {
    const scan = byAddress.get(address);
    if (!scan) {
      problems.push(mistake(`The page ${address} was not built`));
      continue;
    }
    own.set(address, { scan, docs: comments });
    problems.push(...checkText(address, scan, comments));
    if (key !== null) problems.push(...checkSymbols(address, scan, model, key, symbols.get(key) ?? []));
    for (const { title, url } of backlinks.get(key ?? "") ?? []) {
      const isThere = scan.links.some((link) => link.isOwn && link.url === urls.written(url) && link.text.trim() === title.trim());
      if (!isThere) problems.push(mistake(`${address} does not say that it is mentioned in "${title}"`));
    }
    for (const [id, count] of countOf(scan.ids)) if (count > 1) problems.push(mistake(`${address} has ${count} elements with the id ${id}`));
  }
  // All pages leave out the same, so it is enough to look at it once. Others may be from an older build, in `public`.
  for (const menu of new Set([...own.values()].flatMap(({ scan }) => scan.menu ?? []))) {
    const text = menuFiles.get(normal(menu));
    if (text === undefined) problems.push(mistake(`The rest of the sidebar was not built: ${menu}`));
    else byAddress.get(index)?.links.push(...linksOf(text));
  }
  problems.push(...checkLinks({ byAddress, known, scans, own, index, start, urls, guides, flexible, listed: new Set([...backlinks.values()].flat().map(({ url }) => urls.written(url))) }));
  problems.push(...checkBlocks(model, docs, own, urls));
  if (hasSearch && fragments === null) problems.push(mistake("The site has no search index, but it should have one: there are no .pf_fragment files"));
  const [first] = unstyled;
  if (first !== undefined) {
    const others = unstyled.length === 1 ? "" : ` and ${unstyled.length - 1} ${unstyled.length === 2 ? "other" : "others"}`;
    problems.push({
      rule: "math-invalid", severity: "warning", message: `The formulas on the page ${first}${others} have no styles`,
      suggestion: 'Write `import "virtual:varde/theme";` in the layout, or with `math: { guides: false }`, `import "katex/dist/katex.min.css";`', file: null, line: 0, column: 0,
    });
  }
  problems.push(...checkHidden(model, own, fragments, start, urls));
  return problems;
}

/** Whether a page loads the styles of KaTeX. True if that can't be known. */
function hasFormulaStyles(html: string, address: string, sheets: ReadonlyMap<string, string>): boolean {
  // Sites and varde itself have rules for `.katex` too, but not for this.
  const isTheirs = (css: string): boolean => css.includes(".katex-mathml");
  if ([...html.matchAll(/<style\b[^>]*>([^]*?)<\/style/gi)].some(([, css = ""]) => isTheirs(css))) return true;
  const links = [...html.matchAll(/<link\b((?:[^"'>]|"[^"]*"|'[^']*')*)>/gi)].map(([, attributes = ""]) => attributesOf(attributes));
  // A style sheet can also start as a `preload`, which a script changes when it has arrived.
  const isStyle = (link: ReadonlyMap<string, string>): boolean =>
    (link.get("rel") ?? "").toLowerCase().split(/\s+/).some((rel) => rel === "stylesheet" || (rel === "preload" && link.get("as") === "style"));
  return links.filter(isStyle).some((link) => {
    const href = link.get("href") ?? "";
    const url = URL.canParse(href, ORIGIN + address) ? new URL(href, ORIGIN + address) : null;
    const css = url?.origin === ORIGIN ? sheets.get(normal(url.pathname)) : undefined;
    return css === undefined || isTheirs(css);
  });
}

/** What the header says about a block of members is on some page, with its title. */
function checkBlocks(model: Model, docs: ReadonlyMap<string, Documentation[]>, own: Pages["own"], urls: Urls): Problem[] {
  const pages = Object.values(model.pages);
  // Not from the pages: those would not know what they lack.
  const used = new Set(Object.values(model.symbols).flatMap(({ section, usings = [] }) => [section, ...usings.map((using) => using.section)]));
  return Object.values(model.namedSections).filter(({ id }) => used.has(id)).flatMap((block) => {
    // A family has its title at the top.
    if (block.docs === null || pages.some(({ namedSection }) => namedSection === block.id)) return [];
    const { docs: comment, title } = block;
    const page = pages.find(({ key }) => docs.get(key)?.includes(comment));
    if (!page) return [mistake(`No page describes the block ${title}`, comment.range)];
    const address = normal(urls.page(page.path));
    const text = own.get(address)?.scan.content;
    return text === undefined || compact(text).includes(compact(title)) ? [] : [mistake(`${address} does not show the title of the block ${title}`, comment.range)];
  });
}

/** Every word, unit and formula of the comments is there. */
function checkText(address: string, scan: Scan, comments: Documentation[]): Problem[] {
  const words = countOf(wordsOf(scan.content));
  const formulas = countOf(scan.formulas.map(compact));
  const all = comments.map((one) => ({ range: one.range, ...said(one) }));
  const lostWords = new Set(missing(all.flatMap(({ text }) => wordsOf(text)), words));
  const lostFormulas = new Set(missing(all.flatMap((one) => one.formulas.map(compact)), formulas));
  const count = all.reduce((sum, one) => sum + one.formulas.length, 0);
  const problems = all.flatMap(({ range, text, formulas: own }) => {
    const lost = [...wordsOf(text).filter((word) => lostWords.has(word)), ...own.filter((tex) => lostFormulas.has(compact(tex)))];
    return lost.length === 0 ? [] : [mistake(`${address} lacks something that this comment says: ${[...new Set(lost)].slice(0, 8).join(" ")}`, range)];
  });
  if (count !== scan.formulas.length) problems.push(mistake(`${address} has ${scan.formulas.length} formulas, but its comments have ${count}`));
  return problems;
}

/** Every declaration is there as it is in the header, and links to it lead to it. */
function checkSymbols(address: string, scan: Scan, model: Model, key: string, ids: string[]): Problem[] {
  const text = compact(scan.content);
  const anchors = new Set(scan.ids);
  const visible = ids.flatMap((id) => model.symbols[id] ?? []);
  const isNamespace = model.pages[key]?.kind === "namespace";
  const isDeclared = ({ kind }: { kind: string }): boolean => !(isNamespace && kind === "namespace");
  const signatureOf = (symbol: Model["symbols"][string]): string =>
    compact(symbol.signature.map((token) => token.text).join("") + (symbol.value === undefined ? "" : `=${symbol.value}`));
  const countIn = (all: string, part: string): number => (part === "" ? 0 : all.split(part).length - 1);
  // Declarations can be the same, and `void f()` is also the start of `void f() const`: each counts.
  const declared = visible.filter(isDeclared).map(signatureOf);
  return visible.flatMap((symbol) => {
    const signature = signatureOf(symbol);
    const isLost = isDeclared(symbol) && countIn(text, signature) < declared.reduce((sum, one) => sum + countIn(one, signature), 0);
    const { anchor = null, section = null } = model.placements[symbol.id] ?? {};
    const lost = [anchor, section].filter((id) => id !== null && !anchors.has(id));
    return [
      ...(isLost ? [mistake(`${address} does not show the declaration of ${symbol.qualifiedName}`, symbol.location)] : []),
      ...(symbol.usings ?? []).filter((using) => !text.includes(compact(using.signature.map((token) => token.text).join(""))))
        .map((using) => mistake(`${address} does not show the using declaration of ${using.name}`, using.location)),
      ...lost.map((id) => mistake(`${address} has no place #${id ?? ""} for ${symbol.qualifiedName}`, symbol.location)),
    ];
  });
}

interface Pages {
  byAddress: ReadonlyMap<string, Scan>;
  known: ReadonlySet<string>;
  scans: ReadonlyMap<string, Scan>;
  own: ReadonlyMap<string, { scan: Scan; docs: Documentation[] }>;
  index: string;
  start: string;
  urls: Urls;
  guides: readonly Guide[];
  flexible: readonly RegExp[];
  /** Addresses of the guides that API pages list. */
  listed: ReadonlySet<string | null>;
}

/**
 * All links on the API pages lead somewhere, and so do links to them from the other pages, and those that are written
 * in guides. What a layout or component adds is not varde's business, and neither is what is outside `base`: that can
 * be put on the server in another way.
 */
function checkLinks({ byAddress, known, scans, own, index, start, urls, guides, flexible, listed }: Pages): Problem[] {
  const problems: Problem[] = [];
  const linked = new Set<string>();
  const api = index.replace(/(\/|\.html)$/, "");
  // Also without `base`, which is easy to forget in a page that is written by hand.
  const roots = [...new Set([api, api.slice(start.length)])];
  const isApi = (path: string): boolean => path === index || roots.some((root) => path === root || path.startsWith(`${root}/`));
  // Addresses in comments by where they lead, to tell mistakes of authors from our own. Summaries are on several pages.
  const written = new Map<string, { url: string; docs: Documentation }>();
  for (const [address, { docs: comments }] of own) {
    for (const docs of comments) {
      for (const url of said(docs).urls) {
        const target = urls.written(url);
        if (target !== null && URL.canParse(target, ORIGIN + address)) written.set(new URL(target, ORIGIN + address).href, { url, docs });
      }
    }
  }
  const blamed = new Set<string>();
  const places = new Map<Scan, ReadonlySet<string>>();
  const placesOf = (page: Scan): ReadonlySet<string> => {
    const found = places.get(page) ?? new Set([...page.ids, ...page.names]);
    places.set(page, found);
    return found;
  };
  const guidesByAddress = new Map(guides.map((guide) => [normal(urls.written(guide.address) as string), guide]));
  const canonicals = new Map([...own].map(([address, { scan }]) => [scan, address]));
  for (const [file, scan] of scans) {
    const addresses = addressesOf(file, start).map(normal);
    const ownAddress = addresses.find((one) => own.has(one));
    const mine = own.get(ownAddress ?? "");
    const address = ownAddress ?? addresses[1] ?? "";
    const reported = new Set<string>();
    // Compared with the links in the HTML, as another plugin may change them, for example to add `base`.
    const guide = addresses.map((one) => guidesByAddress.get(one)).find((one) => one !== undefined);
    // Where relative addresses start, which depends on the slash at the end.
    const from = ORIGIN + (guide ? (urls.written(guide.address) as string) : address);
    const inGuide = new Map(guide?.mentions.flatMap((mention) => (
      mention.kind === "url" && URL.canParse(mention.url, from) ? [[new URL(mention.url, from).href, mention]] : []
    )));
    for (const { url, isOwn } of scan.links) {
      if (!URL.canParse(url, from)) continue;
      const target = new URL(url, from);
      if (target.origin !== ORIGIN) continue;
      const path = normal(target.pathname);
      if (mine && isOwn && byAddress.get(path) !== scan) linked.add(path);
      const mention = inGuide.get(target.href);
      // Someone who forgets `base` leaves the site, but there is a page if it is added.
      // Only `/` itself can well be meant.
      const lacksBase = mention !== undefined && start !== "" && path !== "/" && !path.startsWith(`${start}/`) && known.has(start + path);
      const isChecked = (mine && isOwn) || isApi(path) || (mention !== undefined && (path.startsWith(`${start}/`) || path === start || lacksBase));
      if (!isChecked || reported.has(target.href)) continue;
      if (!isApi(path) && (!mine || written.has(target.href) || listed.has(url)) && flexible.some((pattern) => pattern.test(path.slice(start.length) || "/"))) continue;
      // `#:~:text=` marks words on a page.
      const id = normal(target.hash.slice(1).replace(/:~:.*$/, ""));
      const page = byAddress.get(path);
      const isFound = known.has(path) && (id === "" || id === "top" || !page || placesOf(page).has(id));
      const author = written.get(target.href);
      const canonical = page && canonicals.get(page);
      if (isFound) {
        // Most servers forgive a slash too many or too few, but not all.
        if (isOwn && !author && canonical !== undefined && path !== canonical) {
          reported.add(target.href);
          problems.push(mistake(`${address} links to ${url}, but the address of that page is ${canonical}`));
        }
        continue;
      }
      reported.add(target.href);
      const why = known.has(path) ? `there is no #${id} on that page` : "there is no such page";
      if (author) {
        if (blamed.has(target.href)) continue;
        blamed.add(target.href);
        const { file: header, line, column } = author.docs.range;
        problems.push({ rule: "unresolved-link", severity: "warning", message: `The link to ${author.url} leads nowhere: ${why}`, suggestion: "Addresses that start with / mean the root of the site, without `base`", file: header, line, column });
      } else if (mine && isOwn && listed.has(url)) {
        if (blamed.has(target.href)) continue;
        blamed.add(target.href);
        const file = guides.find((one) => urls.written(one.address) === url)?.file ?? null;
        problems.push({ rule: "unresolved-link", severity: "warning", message: `The site has no page ${url} for this guide, but API pages list it`, suggestion: "Give it `draft: true` if it is not to be shown, or set `path` in the option `guides`", file, line: 0, column: 0 });
      } else if (mine && isOwn) problems.push(mistake(`${address} links to ${url}, but ${why}`));
      else if (mention) {
        const suggestion = lacksBase ? `Write ${start}${path}: the site is served from ${start}` : null;
        problems.push({ rule: "unresolved-link", severity: "warning", message: `The link to ${mention.url} leads nowhere: ${why}`, suggestion, file: guide?.file ?? null, line: mention.line, column: mention.column });
      } else if (!blamed.has(target.href)) {
        // The same menu can be on every page.
        blamed.add(target.href);
        problems.push({ rule: "unresolved-link", severity: "warning", message: `The page ${address} links to ${url}, but ${why}`, suggestion: path.startsWith(`${start}/`) ? null : `Links need the base of the site, as in ${start}${url}`, file: null, line: 0, column: 0 });
      }
    }
  }
  for (const address of own.keys()) {
    if (address !== index && !linked.has(address)) problems.push(mistake(`No other API page has a link to ${address}`));
  }
  return problems;
}

/** Names that were left out on purpose appear nowhere: not on the pages, in the sidebar or in the search index. */
function checkHidden(model: Model, own: Pages["own"], fragments: Fragment[] | null, start: string, urls: Urls): Problem[] {
  const visible = Object.values(model.symbols);
  const names = new Set([
    ...identifiersOf(`${INDEX_TITLE} ${model.mainPage?.title ?? ""} Overview ${hasReferences(model) ? `${REFERENCES_TITLE} ${REFERENCES}` : ""}`),
    ...visible.flatMap(({ qualifiedName, specializationArgs }) => identifiersOf(`${qualifiedName} ${specializationArgs ?? ""}`)),
    ...Object.values(model.pages).flatMap(({ title, path }) => identifiersOf(`${title} ${path}`)),
    ...Object.values(model.namedSections).flatMap(({ title }) => identifiersOf(title)),
    ...Object.keys(model.files).flatMap(identifiersOf),
    ...model.suppressed.filter(({ kind }) => kind === "namespace").flatMap(({ qualifiedName }) => identifiersOf(qualifiedName).slice(0, -1)),
  ]);
  // Someone may mention a hidden name in a comment, and a declaration may contain one.
  const mentioned = new Set(names);
  const mention = (text: string): void => identifiersOf(text).forEach((name) => mentioned.add(name));
  for (const { signature, requirements, usings = [] } of visible) {
    for (const { text } of [...signature, ...usings.flatMap((using) => using.signature), ...requirements.flatMap(({ tokens }) => tokens)]) mention(text);
  }
  for (const { docs } of [...own.values()]) for (const one of docs) mention(said(one).text);
  const hidden = new Map<string, string>();
  for (const { qualifiedName } of model.suppressed) {
    // Operators, and what has no name, such as `(enum)`, can't be told from others.
    if (/(^|::)(operator(?!\w).*|\([^()]*\))$/.test(qualifiedName)) continue;
    const name = identifiersOf(qualifiedName).at(-1);
    if (name !== undefined && !names.has(name)) hidden.set(name, qualifiedName);
  }
  if (hidden.size === 0 && fragments === null) return [];

  const problems: Problem[] = [];
  const find = (where: string, texts: string[], allowed: ReadonlySet<string>): void => {
    const found = new Set(texts.flatMap(identifiersOf).filter((name) => hidden.has(name) && !allowed.has(name)));
    for (const name of found) problems.push(mistake(`${where} shows ${hidden.get(name) ?? name}, which should be hidden`));
  };
  // In running text, only what can't be an ordinary word.
  const isCode = (text: string): string => identifiersOf(text).filter((name) => !/^\p{L}\p{Ll}*$/u.test(name)).join(" ");
  const index = urls.page("");
  const api = index.replace(/(\/|\.html)$/, "");
  const isPart = (id: string): boolean => id.startsWith(partId(""));
  // Anchors have other words than names: `operator-index`, and hashes. Those of visible symbols are known.
  const written = new Set([...own.values()].flatMap(({ docs }) => docs.flatMap((one) => said(one).anchors)));
  const anchors = new Set([...visible.flatMap(({ id }) => [model.placements[id]?.anchor, model.placements[id]?.section]), ...written, ...(model.references ?? []).map(({ key }) => citationId(key))]);
  const isKnown = (id: string): boolean => isPart(id) || anchors.has(id) || id === "_top";
  for (const [address, { scan }] of own) {
    // The contents list, but not links to parts of a page and to headings in comments, which are words. In the sidebar, labels can be those of the site: words.
    const around = scan.links.filter(({ isOwn }) => !isOwn);
    const contents = around.filter(({ url }) => url.startsWith("#") && !isPart(url.slice(1)) && !written.has(normal(url.slice(1))) && url !== "#_top").map(({ text }) => text);
    const menu = around.filter(({ url }) => url.startsWith(`${api}/`) && url !== index).map(({ text }) => isCode(text));
    const paths = scan.links.filter(({ url }) => url.startsWith(`${api}/`) && !url.startsWith(`${api}/${IMAGES}/`)).flatMap(({ url }) => {
      const [path = "", id = ""] = url.slice(api.length).split("#").map(normal);
      return isKnown(id) ? [path] : [path, id];
    });
    find(address, [...scan.headings, ...contents, ...menu, ...paths, ...scan.contentIds.filter((id) => !isKnown(id))], names);
    find(address, [isCode(scan.content), ...scan.labels.map(isCode)], mentioned);
  }
  const searchable = new Map(fragments?.map((fragment) => [normal(start + fragment.url).replace(/(index)?\.html$/, "").replace(/\/$/, ""), fragment]));
  for (const address of fragments ? own.keys() : []) {
    const fragment = searchable.get(address.replace(/(\/|\.html)$/, ""));
    if (!fragment) {
      problems.push(mistake(`The search index does not have ${address}`));
      continue;
    }
    find(`The search index of ${address}`, [...fragment.anchors.map(({ id }) => id).filter((id) => !isKnown(id)), fragment.meta["title"] ?? ""], names);
    find(`The search index of ${address}`, [isCode(fragment.content)], mentioned);
  }
  return problems;
}
