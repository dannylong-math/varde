import { describe, expect, it } from "vitest";
import { defineConfig, OptionsError, parseOptions } from "./options.ts";
import type { VardeOptions } from "./options.ts";

const minimal: VardeOptions = { headers: ["include/a.hpp"], namespaces: ["a"] };

/** The message for `minimal` with these changes. */
function mistake(changes: object): string {
  try {
    parseOptions({ ...minimal, ...changes });
  } catch (error) {
    expect(error).toBeInstanceOf(OptionsError);
    return (error as Error).message;
  }
  throw new Error("The options were accepted");
}

describe("parseOptions", () => {
  it("fills in the documented defaults", () => {
    expect(parseOptions(minimal)).toEqual({
      headers: ["include/a.hpp"],
      docs: [],
      exclude: [],
      comments: { aliases: {}, dollars: false, images: [], bibliography: [], externalRefs: {} },
      examples: [],
      namespaces: ["a"],
      compile: { includes: [], defines: [], arguments: [] },
      route: "/api",
      include: { undocumented: true, protected: true, private: true, internalNamespaces: ["detail", "impl"] },
      families: { names: true, groups: "auto" },
      units: { enabled: true, extraSymbols: [] },
      math: { macros: {}, guides: true },
      lint: { undocumented: false },
      theme: { preset: "article", colors: { light: {}, dark: {} }, fonts: {} },
      strict: "ci",
    });
  });

  it("accepts the example in SPEC.md, sections 5 and 9.3", () => {
    const example: VardeOptions = {
      headers: ["../include/**/*.hpp"],
      docs: ["../docs/api-groups.dox"],
      namespaces: ["fugacity"],
      compile: { std: "c++23", includes: ["../include"], defines: ["FUGACITY_DOCUMENTATION"] },
      route: "/api",
      repo: "https://github.com/dannylong-math/fugacity",
      include: { undocumented: false, protected: true, private: false, internalNamespaces: ["detail", "impl"] },
      families: { names: true, groups: "auto" },
      units: { enabled: true, extraSymbols: [] },
      math: { macros: {} },
      theme: {
        preset: "article",
        colors: { light: { accent: "#8c2f1b", background: "#fdfcf8" }, dark: { accent: "#e0957f" } },
        fonts: { prose: "Source Serif 4", headings: "Source Serif 4", interface: "Inter", code: "JetBrains Mono" },
        width: "46rem",
      },
      strict: "ci",
    };
    expect(parseOptions(example)).toMatchObject(example);
  });

  it("explains mistakes in patterns for other sites", () => {
    const parse = (externalRefs: Record<string, string>) => () => parseOptions({ ...minimal, comments: { externalRefs } });
    expect(parse({ "step_(\\d+)": "https://a.example/\\1" })).not.toThrow();
    expect(parse({ "step_(": "https://a.example/" })).toThrow("`comments.externalRefs.step_(` is \"https://a.example/\". Its name step_( is not a regular expression");
    expect(parse({ step: "https://a.example/\\1" })).toThrow("https://a.example/\\1 has \\1, but its name step has 0 groups in brackets");
    expect(parse({ "(s)tep": "https://a.example/\\1/\\2" })).toThrow("has \\2, but its name (s)tep has only one group in brackets");
    expect(parse({ step: "javascript:x" })).toThrow("Expected an address such as https://example.org/\\1.html");
  });

  it("accepts :: for the global namespace, but not in front of a name", () => {
    expect(parseOptions({ ...minimal, namespaces: ["::"] }).namespaces).toEqual(["::"]);
    expect(mistake({ namespaces: ["::a"] })).toContain("`namespaces[0]`");
  });

  it.each([
    [{ header: [] }, "`header` is not an option. Did you mean `headers`?"],
    [{ Strikt: "ci" }, "`Strikt` is not an option. Did you mean `strict`?"],
    [{ compile: { define: [] } }, "`compile.define` is not an option. Did you mean `compile.defines`?"],
    [{ include: { privat: true } }, "`include.privat` is not an option. Did you mean `include.private`?"],
    [{ theme: { colors: { light: { accents: "red" } } } }, "`theme.colors.light.accents` is not an option. Did you mean `theme.colors.light.accent`?"],
    // In the wrong place.
    [{ includes: [] }, "`includes` is not an option. Did you mean `compile.includes`?"],
    [{ preset: "slate" }, "`preset` is not an option. Did you mean `theme.preset`?"],
    [{ colour: "red" }, "`colour` is not an option"],
  ])("rejects an unknown option: %j", (changes, line) => {
    expect(mistake(changes)).toBe(`Invalid varde options:\n- ${line}`);
  });

  it.each([
    [{ headers: undefined }, "`headers` is missing"],
    [{ headers: [] }, "`headers` is empty"],
    [{ headers: "a.hpp" }, '`headers` is "a.hpp", but has to be a list'],
    [{ headers: ["a.hpp", 3] }, "`headers[1]` is 3, but has to be text in quotes"],
    [{ namespaces: [] }, "`namespaces` is empty"],
    [{ namespaces: ["a::"] }, '`namespaces[0]` is "a::". Expected a name such as a::b, or ::'],
    [{ theme: { colors: { light: { accent: "red; } body { color: red" } } } }, '`theme.colors.light.accent` is "red; } body { color: red". Expected a CSS colour such as #8c2f1b'],
    [{ compile: { std: "23" } }, '`compile.std` is "23". Expected a standard such as c++23'],
    [{ compile: { defines: ["-DX"] } }, '`compile.defines[0]` is "-DX". Expected NAME or NAME=value'],
    [{ route: "api" }, '`route` is "api". Expected a path such as /api'],
    [{ route: "/api/" }, '`route` is "/api/". Expected a path such as /api'],
    [{ repo: "github.com/a/b" }, '`repo` is "github.com/a/b". Expected an address such as https://github.com/me/library'],
    [{ strict: true }, '`strict` is true, but has to be "ci", "always" or "never"'],
    [{ include: { private: "no" } }, '`include.private` is "no", but has to be true or false'],
    [{ compile: { std: ["c++23"] } }, '`compile.std` is ["c++23"], but has to be text in quotes'],
    [{ families: { groups: 3 } }, '`families.groups` is 3, but has to be "auto", "off" or a list'],
    [{ theme: { width: "46" } }, '`theme.width` is "46". Expected a CSS length such as 46rem'],
  ])("rejects a wrong value and says where: %j", (changes, line) => {
    expect(mistake(changes)).toBe(`Invalid varde options:\n- ${line}`);
  });

  it("does not call an option missing whose name is misspelled", () => {
    expect(mistake({ headers: undefined, headrs: ["a.hpp"] })).toBe("Invalid varde options:\n- `headrs` is not an option. Did you mean `headers`?");
  });

  it("does not need an object to explain what is wrong", () => {
    expect(() => parseOptions(undefined)).toThrow("The argument is undefined, but has to be an object");
    expect(() => parseOptions(["a.hpp"])).toThrow('The argument is ["a.hpp"], but has to be an object');
  });

  it("reports all mistakes at once", () => {
    const message = mistake({ strict: "yes", route: "api" });
    expect(message).toContain("- `strict` is");
    expect(message).toContain("- `route` is");
  });
});

it("defineConfig returns its argument", () => {
  expect(defineConfig(minimal)).toBe(minimal);
});
