import { afterEach, expect, it, vi } from "vitest";
import { loadExample } from "./data.ts";
import { startRun } from "./run.ts";
import type { Run } from "./run.ts";

vi.mock("astro:content", () => ({}));
vi.mock("virtual:varde/config", () => ({ base: "/", ending: "/", guides: null, macros: {}, namespaces: [], route: "/api" }));
afterEach(() => startRun(undefined as never));

it("does not say that an example file is missing where it can't be read", async () => {
  await expect(loadExample("a.cpp")).rejects.toThrow(/can't be on a page that a server makes/);
  const readExample = vi.fn(() => Promise.resolve(null));
  startRun({ readExample } as unknown as Run);
  expect(await loadExample("a.cpp")).toBeNull();
  expect(await loadExample(undefined)).toBeNull();
  expect(readExample).toHaveBeenCalledTimes(1);
});
