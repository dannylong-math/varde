/** The file with what the pages leave out of a long sidebar. `src/starlight/menu.ts` makes it. */
import type { Link } from "./html.ts";

/** An entry in the file, with an address or what is in the group. Groups are counted from 0, each before those inside it. */
export type MenuEntry = [label: string, content: string | MenuEntry[]];

/** Its links, as if they were in the page. */
export function linksOf(json: string): Link[] {
  const visit = ([text, content]: MenuEntry): Link[] => (typeof content === "string" ? [{ url: content, text, isOwn: false }] : content.flatMap(visit));
  return (JSON.parse(json) as MenuEntry[]).flatMap(visit);
}
