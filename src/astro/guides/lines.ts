import { readFileSync } from "node:fs";

/** What comes before the body of a guide: its front matter. Astro hands out only the body, and without spaces around it. */
export function headOf(path: string, body: string): string {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return "";
  }
  return text.slice(0, Math.max(0, text.lastIndexOf(body)));
}

export const linesBefore = (path: string, body: string): number => headOf(path, body).split("\n").length - 1;
