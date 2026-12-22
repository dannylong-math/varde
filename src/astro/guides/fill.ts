/** Finishes the HTML of a guide: links to C++ names, and problems. See `marks.ts` for why this is not done earlier. */
import type { Problem } from "../../core/model.ts";
import { linkTo } from "../../core/guides/mentions.ts";
import type { NamedPlace } from "../../core/guides/names.ts";
import { ATTRIBUTE, attributesOf, VOID } from "../check/html.ts";
import type { Site } from "../site.ts";
import { LINK, PROBLEM, readLink, readProblems } from "./marks.ts";
import type { LinkMark } from "./marks.ts";

const TAG = /<!--[^]*?-->|<(script|style|textarea)\b[^]*?<\/\1\s*>|<(\/?)([a-z][a-z\d-]*)((?:[^"'>]|"[^"]*"|'[^']*')*)>/gi;
const MARKED = new RegExp(`${LINK}|${PROBLEM}|\\shref=["']?cpp:`, "i");

/** Whether there is anything to do. */
export const isMarked = (html: string): boolean => MARKED.test(html);

const without = (attributes: string, ...names: string[]): string =>
  attributes.replace(ATTRIBUTE, (all, name: string) => (names.includes(name.toLowerCase()) ? "" : all));

/** What a link in the HTML names, or null for any other link. */
function nameIn(attributes: ReadonlyMap<string, string>): LinkMark | null {
  const mark = attributes.get(LINK);
  if (mark !== undefined) return readLink(mark);
  // From raw HTML, or from another Markdown processor.
  const target = linkTo(attributes.get("href") ?? "");
  return target.kind === "link" ? { name: target.name, isGuess: false, file: null, line: 0, column: 0 } : null;
}

/**
 * @param page Address of the page, for problems whose place in the guide isn't known.
 * @param report Called for each problem on the page.
 */
export function fillGuide(html: string, site: Pick<Site, "names" | "urls" | "model">, page: string, report: (problem: Problem) => void): string {
  /** Someone who reads the problem has to find the guide. */
  const reportAt = (problem: Problem): void => report(problem.file === null ? { ...problem, message: `On the page ${page}, ${problem.message}` } : problem);
  const urlOf = ({ name, isGuess, ...position }: LinkMark): string | null => {
    const found: NamedPlace | null = isGuess ? site.names.guess(name) : site.names.link(name);
    if (!found) return null;
    if (found.kind === "found") return site.urls.page((site.model.pages[found.place.page] as { path: string }).path, found.place.anchor);
    reportAt({ rule: "unresolved-link", severity: "warning", message: found.message, suggestion: found.suggestion, ...position });
    return null;
  };
  /** The elements around the current place. Those without an end are closed with what is around them. */
  const open: { tag: string; isLink: boolean; isWritten: boolean }[] = [];
  return html.replace(TAG, (tag: string, _raw?: string, slash?: string, element?: string, text: string = "") => {
    if (element === undefined) return tag;
    const name = element.toLowerCase();
    if (slash) {
      const at = open.findLastIndex((one) => one.tag === name);
      if (at < 0) return tag;
      const [closed] = open.splice(at);
      return closed?.isWritten === false ? "" : tag;
    }
    if (VOID.has(name)) return tag;
    if (name !== "a") {
      if (!text.endsWith("/")) open.push({ tag: name, isLink: false, isWritten: true });
      if (name !== "code") return tag;
      const problem = attributesOf(text).get(PROBLEM);
      if (problem === undefined) return tag;
      readProblems(problem).forEach(reportAt);
      return `<${element}${without(text, PROBLEM)}>`;
    }
    const attributes = attributesOf(text);
    const lost = attributes.get(PROBLEM);
    if (lost !== undefined) {
      readProblems(lost).forEach(reportAt);
      open.push({ tag: name, isLink: false, isWritten: false });
      return "";
    }
    const mark = nameIn(attributes);
    const url = mark && urlOf(mark);
    // HTML has no links inside links, such as in the title of a card.
    const isWritten = mark === null || (url !== null && !open.some(({ isLink }) => isLink));
    // `<a id="x"/>` is a place to link to. Browsers end it at the next link, whatever its slash means.
    if (!text.endsWith("/") || mark !== null) open.push({ tag: name, isLink: attributes.has("href") || mark !== null, isWritten });
    if (mark === null || !isWritten) return isWritten ? tag : "";
    return `<a${without(text, LINK, "href")} href="${(url as string).replaceAll("&", "&amp;").replaceAll('"', "&quot;")}">`;
  });
}
