import { expect, it, vi } from "vitest";
import { cppDocs } from "./index.ts";

it("rejects wrong options at once, before Starlight starts", () => {
  expect(() => cppDocs({ headers: ["a.hpp"], namespaces: ["a"], strikt: "ci" } as never)).toThrow("Did you mean `strict`?");
  expect(cppDocs({ headers: ["a.hpp"], namespaces: ["a"] }).name).toBe("varde");
});

it("lets the search tell operators from each other, unless the site has settings of its own", () => {
  const setup = cppDocs({ headers: ["a.hpp"], namespaces: ["a"] }).hooks["config:setup"] as unknown as (context: object) => void;
  const searchOf = (pagefind: unknown, prerender?: boolean): unknown => {
    const updateConfig = vi.fn<(config: { pagefind?: unknown }) => void>();
    setup({ config: { pagefind, prerender }, addIntegration: vi.fn(), addRouteMiddleware: vi.fn(), updateConfig });
    return updateConfig.mock.calls.find(([config]) => "pagefind" in config)?.[0].pagefind;
  };
  expect(searchOf(undefined)).toEqual({ index: { includeCharacters: "+-*/%=!<>|^~" } });
  expect(searchOf({ indexWeight: 2, index: { excludeSelectors: ["nav"] } })).toEqual({ indexWeight: 2, index: { excludeSelectors: ["nav"], includeCharacters: "+-*/%=!<>|^~" } });
  expect(searchOf({ index: { includeCharacters: "@" } })).toMatchObject({ index: { includeCharacters: "@" } });
  expect(searchOf(false)).toBeUndefined();
  expect(searchOf(undefined, false)).toBeUndefined();
});
