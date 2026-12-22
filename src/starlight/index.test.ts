import { expect, it } from "vitest";
import { cppDocs } from "./index.ts";

it("rejects wrong options at once, before Starlight starts", () => {
  expect(() => cppDocs({ headers: ["a.hpp"], namespaces: ["a"], strikt: "ci" } as never)).toThrow("Did you mean `strict`?");
  expect(cppDocs({ headers: ["a.hpp"], namespaces: ["a"] }).name).toBe("varde");
});
