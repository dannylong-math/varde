import type { APIContext } from "astro";
import { beforeEach, expect, it, vi } from "vitest";
import { demoModel } from "../../../test/model/index.ts";
import type { Problem } from "../../core/model.ts";
import { createSite } from "../site.ts";
import { onRequest } from "./middleware.ts";

const reported = new Map<string, readonly Problem[]>();
// The real one needs Astro's content collections.
vi.mock("../data.ts", () => ({
  loadSite: () => Promise.resolve(createSite({ model: demoModel, base: "/", route: "/api", namespaces: ["fugacity"] })),
  reportGuide: (page: string, problems: readonly Problem[]) => reported.set(page, problems),
}));
beforeEach(() => reported.clear());

const answer = async (response: Response, isPrerendered = true): Promise<Response> =>
  await onRequest({ url: new URL("http://a.b/guide/"), isPrerendered } as APIContext, () => Promise.resolve(response)) as Response;
const html = (body: BodyInit, headers: Record<string, string> = {}): Response => new Response(body, { status: 201, statusText: "Made", headers: { "content-type": "text/html; charset=utf-8", ...headers } });
const bytesOf = async (response: Response): Promise<number[]> => [...new Uint8Array(await response.arrayBuffer())];

const LINK = '<a href="cpp:PengRobinson">é 😀</a>';
const FILLED = '<a href="/api/fugacity/PengRobinson/">é 😀</a>';

it.each([true, false])("fills in a page, and keeps what else is known about it (made in advance: %s)", async (isPrerendered) => {
  const response = await answer(html(`<p>${LINK} <a href="cpp:nope">x</a>`, { "content-length": "9", "x-other": "1", "set-cookie": "a=b" }), isPrerendered);
  expect(response).toMatchObject({ status: 201, statusText: "Made" });
  expect([...response.headers.keys()].sort()).toEqual(["content-type", "set-cookie", "x-other"]);
  expect(await response.text()).toBe(`<p>${FILLED} x`);
  expect(reported.get("/guide/")?.map(({ message }) => message)).toEqual(["On the page /guide/, nope matches nothing"]);
});

it.each([
  ["other types", LINK, { "content-type": "text/plain" }],
  ["a type that only begins like that", LINK, { "content-type": "text/html-sandboxed" }],
  ["compressed pages", new Uint8Array([0x1f, 0x8b, 0xff, 0]), { "content-encoding": "gzip" }],
  ["pages in another encoding", new Uint8Array([0xe9, ...new TextEncoder().encode(LINK)]), { "content-type": "text/html; charset=iso-8859-1" }],
] as const)("does not touch %s", async (_, body, headers) => {
  const response = html(body, headers);
  expect(await answer(response)).toBe(response);
});

it.each([true, false])("sends a page without links on as it is, to the last byte (made in advance: %s)", async (isPrerendered) => {
  const bytes = [0xef, 0xbb, 0xbf, 0x3c, 0x70, 0x3e, 0xe9, 0xff, 0x3c, 0x62];
  expect(await bytesOf(await answer(html(new Uint8Array(bytes)), isPrerendered))).toEqual(bytes);
  expect(reported.get("/guide/")).toEqual([]);
  expect((await answer(new Response(null, { status: 204 }), isPrerendered)).status).toBe(204);
});

it("does not wait for the end of a page that a server still makes", async () => {
  let send: ReadableStreamDefaultController<Uint8Array> | undefined;
  const body = new ReadableStream<Uint8Array>({ start: (controller) => { send = controller; } });
  const reader = ((await answer(html(body), false)).body as ReadableStream<Uint8Array>).getReader();
  const next = async (): Promise<string> => new TextDecoder().decode((await reader.read()).value);
  const write = (text: string): void => send?.enqueue(new TextEncoder().encode(text));
  write("<html><p>First</p><");
  expect(await next()).toBe("<html><p>First</p>");
  write("p>Second");
  write("</p><i>");
  expect(await next()).toBe("<p>Second</p>");
  send?.close();
  expect(await next()).toBe("<i>");
});

it.each([1, 2, 3, 5, 8, 13, 1000])("fills in a page that comes in pieces of %s bytes", async (size) => {
  const page = `<!doctype html><p>é</p><a href="/x/"><b>${LINK}</b></a> 😀 ${LINK}<p title="a < b">é</p>`;
  const bytes = new TextEncoder().encode(page);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < bytes.length; at += size) controller.enqueue(bytes.slice(at, at + size));
      controller.close();
    },
  });
  expect(await (await answer(html(body), false)).text()).toBe(`<!doctype html><p>é</p><a href="/x/"><b>é 😀</b></a> 😀 ${FILLED}<p title="a < b">é</p>`);
});
