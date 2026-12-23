import { readFileSync } from "node:fs";

/** Lines before the body of a guide, which are its front matter. Astro hands out only the body, and without spaces around it. */
export function linesBefore(path: string, body: string): number {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return 0;
  }
  const start = text.lastIndexOf(body);
  return start < 0 ? 0 : text.slice(0, start).split("\n").length - 1;
}
