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

  it("accepts :: for the global namespace, but not in front of a name", () => {
    expect(parseOptions({ ...minimal, namespaces: ["::"] }).namespaces).toEqual(["::"]);
    expect(mistake({ namespaces: ["::a"] })).toContain("namespaces");
  });

  it.each([
    [{ header: [] }, "header"],
    [{ compile: { define: [] } }, "define"],
    [{ include: { privat: true } }, "privat"],
    [{ theme: { colors: { light: { accents: "red" } } } }, "accents"],
  ])("rejects an unknown option: %j", (changes, name) => {
    expect(mistake(changes)).toContain(`"${name}"`);
  });

  it.each([
    [{ headers: [] }, "headers"],
    [{ namespaces: [] }, "namespaces"],
    [{ namespaces: ["a::"] }, "namespaces"],
    [{ theme: { colors: { light: { accent: "red; } body { color: red" } } } }, "theme.colors.light.accent"],
    [{ compile: { std: "23" } }, "compile.std"],
    [{ compile: { defines: ["-DX"] } }, "compile.defines"],
    [{ route: "api" }, "route"],
    [{ route: "/api/" }, "route"],
    [{ repo: "github.com/a/b" }, "repo"],
    [{ strict: true }, "strict"],
    [{ theme: { width: "46" } }, "theme.width"],
  ])("rejects a wrong value and says where: %j", (changes, where) => {
    expect(mistake(changes)).toContain(`at ${where}`);
  });

  it("reports all mistakes at once", () => {
    const message = mistake({ strict: "yes", route: "api" });
    expect(message).toContain("at strict");
    expect(message).toContain("at route");
  });
});

it("defineConfig returns its argument", () => {
  expect(defineConfig(minimal)).toBe(minimal);
});
