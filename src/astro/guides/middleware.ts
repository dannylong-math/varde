/** Runs for each page of the site, in the development server too, so that guides always fit the headers. */
import type { MiddlewareHandler } from "astro";
import type { Problem } from "../../core/model.ts";
import { loadSite, reportGuide } from "../data.ts";
import { currentRun } from "../run.ts";
import { fillGuide, isMarked } from "./fill.ts";

/** Whether this is a page as text. Compressed, or in another encoding, it can't come from Markdown. */
function isPage({ body, headers }: Response): boolean {
  const type = headers.get("content-type") ?? "";
  const charset = /;\s*charset\s*=\s*"?([^\s;"]+)/i.exec(type)?.[1] ?? "utf-8";
  return body !== null && /^\s*text\/html\s*(?:;|$)/i.test(type) && /^utf-?8$/i.test(charset) && !headers.has("content-encoding");
}

/** One character for each byte, which is enough to find marks. */
const bytesAsText = (bytes: Uint8Array): string => new TextDecoder("latin1").decode(bytes);
const textOf = (bytes: Uint8Array): string => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);

async function fill(bytes: Uint8Array, page: string): Promise<string> {
  const problems: Problem[] = [];
  const filled = fillGuide(textOf(bytes), await loadSite(), page, (problem) => problems.push(problem));
  reportGuide(page, problems);
  return filled;
}

/** Not with `Buffer`, which only Node has: this also runs where a server makes pages. */
function join(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const all = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

/** Sends a page on while a server still makes it, up to the first tag with a mark. */
export function fillStream(page: string): TransformStream<Uint8Array, Uint8Array> {
  const all: Uint8Array[] = [];
  /** How much of it has been sent. */
  let sent = 0;
  /** What has not, until there is a mark. */
  let rest = new Uint8Array();
  let hasMark = false;
  return new TransformStream({
    transform(chunk, controller) {
      all.push(chunk);
      if (hasMark) return;
      rest = join([rest, chunk]);
      const text = bytesAsText(rest);
      hasMark = isMarked(text);
      if (hasMark) return;
      // The last tag may go on in the next piece.
      const end = text.lastIndexOf("<");
      const ready = end < 0 ? rest.length : end;
      if (ready > 0) controller.enqueue(rest.subarray(0, ready));
      sent += ready;
      rest = rest.subarray(ready);
    },
    async flush(controller) {
      if (hasMark) {
        // From the start, because a link that is still open there counts. What has been sent has no marks, so it stays.
        const bytes = join(all);
        const before = textOf(bytes.subarray(0, sent));
        controller.enqueue(new TextEncoder().encode((await fill(bytes, page)).slice(before.length)));
      } else {
        if (rest.length > 0) controller.enqueue(rest);
        reportGuide(page, []);
      }
    },
  });
}

export const onRequest: MiddlewareHandler = async (context, next) => {
  // Before the page is made: what changes meanwhile may be missing in it.
  const reloads = currentRun()?.live?.reloads;
  const response = await next();
  if (!response.body || !isPage(response)) return response;
  const { status, statusText } = response;
  const headers = new Headers(response.headers);
  // For `notice.ts`.
  if (reloads !== undefined) headers.append("server-timing", `varde;dur=${reloads}`);
  const page = context.url.pathname;
  if (!context.isPrerendered) {
    headers.delete("content-length");
    return new Response(response.body.pipeThrough(fillStream(page)), { status, statusText, headers });
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  // Most pages of a site need no model, and stay as they are to the last byte.
  if (!isMarked(bytesAsText(bytes))) {
    reportGuide(page, []);
    return new Response(bytes, { status, statusText, headers });
  }
  headers.delete("content-length");
  return new Response(await fill(bytes, page), { status, statusText, headers });
};
