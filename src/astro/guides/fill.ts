/** Finishes the HTML of a guide: links to C++ names, and problems. See `marks.ts` for why this is not done earlier. */
import type { Problem } from "../../core/model.ts";
import { linkTo } from "../../core/guides/mentions.ts";
import type { NamedPlace } from "../../core/guides/names.ts";
import { attribute } from "../check/html.ts";
import type { Site } from "../site.ts";
import { LINK, PROBLEM, readLink, readProblem } from "./marks.ts";
import type { LinkMark } from "./marks.ts";

const TAG = /<!--[^]*?-->|<(script|style|textarea)\b[^]*?<\/\1\s*>|<(\/?)(a|code)(?=[\s/>])((?:[^"'>]|"[^"]*"|'[^']*')*)>/gi;
const MARKED = new RegExp(`${LINK}|${PROBLEM}|\\shref=["']?cpp:`, "i");

/** Whether there is anything to do. */
export const isMarked = (html: string): boolean => MARKED.test(html);

const without = (attributes: string, ...names: string[]): string =>
  attributes.replace(new RegExp(`\\s(?:${names.join("|")})(?:="[^"]*"|='[^']*'|=[^\\s"'>]+)?(?=[\\s/]|$)`, "gi"), "");

/** What a link in the HTML names, or null for any other link. */
function nameIn(attributes: string): LinkMark | null {
  const mark = attribute(attributes, LINK);
  if (mark !== null) return readLink(mark);
  // From raw HTML, or from another Markdown processor.
  const target = linkTo(attribute(attributes, "href") ?? "");
  return target.kind === "link" ? { name: target.name, isGuess: false, file: null, line: 0, column: 0 } : null;
}

/**
 * @param page Address of the page, for problems whose place in the guide isn't known.
 * @param report Called for each problem on the page.
 */
export function fillGuide(html: string, site: Pick<Site, "names" | "urls" | "model">, page: string, report: (problem: Problem) => void): string {
  const urlOf = ({ name, isGuess, ...position }: LinkMark): string | null => {
    const found: NamedPlace | null = isGuess ? site.names.guess(name) : site.names.link(name);
    if (!found) return null;
    if (found.kind === "found") return site.urls.page((site.model.pages[found.place.page] as { path: string }).path, found.place.anchor);
    const message = position.file === null ? `On the page ${page}, ${found.message}` : found.message;
    report({ rule: "unresolved-link", severity: "warning", message, suggestion: found.suggestion, ...position });
    return null;
  };
  /** Whether each link around the current place is written. */
  const open: boolean[] = [];
  return html.replace(TAG, (tag: string, _raw?: string, slash?: string, element?: string, attributes: string = "") => {
    if (element === undefined) return tag;
    if (element.toLowerCase() === "code") {
      const problem = slash ? null : attribute(attributes, PROBLEM);
      if (problem === null) return tag;
      report(readProblem(problem));
      return `<code${without(attributes, PROBLEM)}>`;
    }
    if (slash) return (open.pop() ?? true) ? tag : "";
    const name = nameIn(attributes);
    const url = name && urlOf(name);
    // HTML has no links inside links, such as in the title of a card.
    const isWritten = name === null || (url !== null && !open.includes(true));
    open.push(isWritten);
    if (name === null || url === null) return isWritten ? tag : "";
    return isWritten ? `<a${without(attributes, LINK, "href")} href="${url.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}">` : "";
  });
}
