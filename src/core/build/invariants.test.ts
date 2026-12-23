/** Each invariant is broken on purpose, in a model that is right otherwise. */
import { describe, expect, it } from "vitest";
import { code, docs, text } from "../../../test/doxygen/hand-written.ts";
import type { Documentation, Model, Symbol, SymbolRef, Using } from "../model.ts";
import type { RawDecl, RawProgram } from "../raw.ts";
import { parseOptions } from "../options.ts";
import { type DocsEntry, parseComment } from "../comments/parse.ts";
import { buildModel } from "./build.ts";
import { checkInvariants, type Evidence } from "./invariants.ts";
import { SourceText } from "./source.ts";

const SOURCE = "/// A.\nint a;\n/// F.\nvoid f(int x);\nint b, *c;\nnamespace detail { }\n";

function decl(kind: RawDecl["kind"], name: string, written: string): RawDecl {
  const start = SOURCE.indexOf(written);
  const line = SOURCE.slice(0, start).split("\n").length;
  const range = { file: "a.hpp", start, end: start + written.length, line, column: 1, endLine: line };
  const nameStart = SOURCE.indexOf(name, start);
  return {
    id: `id ${name}`, kind, name, specializationArgs: null, qualifiedName: name, parent: null, access: "public", range, nameRange: { ...range, start: nameStart, end: nameStart + name.length },
    isDefinition: true, signature: code(written.replace(/[;{}]/g, "")), templateParams: [], constraints: [], params: [], returnType: null, type: null,
    attributes: [], qualifiers: [], bases: [], requirements: [], specializationOf: null, isFriend: false, isAnonymous: false,
  };
}

const program: RawProgram = {
  files: [{ path: "a.hpp", text: SOURCE, include: "a.hpp", skipped: [], noise: [] }],
  decls: [
    decl("variable", "a", "int a;"), decl("function", "f", "void f(int x);"), decl("variable", "b", "int b,"),
    { ...decl("variable", "c", "int b, *c;"), signature: code("int *c") }, decl("namespace", "detail", "namespace detail { }"),
  ],
  diagnostics: [], unhandled: [], usings: [], includes: [],
};
const options = parseOptions({ headers: ["a.hpp"], namespaces: ["::"], include: { internalNamespaces: ["detail"] } });

function evidence(changes: Partial<Evidence> = {}): Evidence {
  const source = new SourceText(program.files[0] as RawProgram["files"][number]);
  const parsed = source.comments.map((comment) => parseComment(comment, options));
  const used = new Set(parsed.flatMap(({ entries }) => entries.flatMap((entry) => (entry.type === "docs" ? [entry] : []))));
  return { program, sources: new Map([["a.hpp", source]]), parsed, used, shown: [], ...changes };
}

/** What is wrong after a change to a good model. */
function violations(change: (model: Model) => void, changes: Partial<Evidence> = {}): string[] {
  const model = structuredClone(buildModel(program, options));
  change(model);
  return checkInvariants(model, evidence(changes)).map(({ message }) => message);
}
const using = (parts: Partial<Using>): Using =>
  ({ name: "x", access: "public", isConstructor: false, signature: [], targets: [], docs: null, section: null, location: decl("variable", "a", "int a;").range, ...parts });
const symbolOf = (model: Model, name: string): Symbol => model.symbols[`id ${name}`] as Symbol;
const code2 = (value: string) => ({ type: "code" as const, text: value, ref: null });
const ref = (parts: Partial<SymbolRef>): SymbolRef => ({ query: "q", target: null, status: "unresolved", ...parts });

it("finds nothing wrong in a good model", () => {
  expect(violations(() => undefined)).toEqual([]);
  expect(buildModel(program, options).problems.map(({ rule }) => rule)).not.toContain("invariant");
});

describe("finds", () => {
  it.each<[string, (model: Model) => void, string]>([
    ["a symbol that is nowhere", (model) => model.suppressed.pop(), "detail is on 0 pages and 0 times in the list of hidden symbols"],
    ["a block that is not there", (model) => (symbolOf(model, "a").section = "@Gone"), "a is in the block @Gone, which does not exist"],
    ["a using declaration of something hidden", (model) => (symbolOf(model, "a").usings = [using({ targets: ["id detail"] })]), "a names a hidden member with using"],
    ["a using declaration in a block that is not there", (model) => (symbolOf(model, "a").usings = [using({ section: "@Gone" })]), "a has a using declaration in the block @Gone, which does not exist"],
    ["a block in something hidden", (model) => {
      model.namedSections["@N"] = { id: "@N", title: "N", docs: null, parent: "id detail", isFamily: false, location: decl("variable", "a", "int a;").range };
    }, "The block @N is in something hidden"],
    ["a symbol on two pages", (model) => model.pages["f"]?.sections[0]?.symbols.push("id a"), "a is on 2 pages and 0 times in the list of hidden symbols"],
    ["a symbol that is hidden twice", (model) => model.suppressed.push(...model.suppressed), "detail is on 0 pages and 2 times in the list of hidden symbols"],
    ["a hidden symbol among the visible ones", (model) => {
      model.symbols["id detail"] = symbolOf(model, "a");
    }, "detail is hidden and visible, or neither"],
    ["a wrong placement", (model) => {
      model.placements["id a"] = { page: "f", anchor: "a", section: "a" };
    }, "a is not where its placement says"],
    ["a missing placement", (model) => {
      delete model.placements["id a"];
    }, "a is not where its placement says"],
    ["a symbol out of nothing", (model) => model.suppressed.push({ id: "new", qualifiedName: "new", kind: "variable", rule: "private" }), "new is not in the headers"],
    ["a page with a wrong key", (model) => {
      (model.pages["f"] as Model["pages"][string]).key = "g";
    }, "The page f has the key f"],
    ["addresses that differ only in case", (model) => {
      model.pages["F"] = { ...(model.pages["f"] as Model["pages"][string]), key: "F", path: "F", sections: [] };
    }, "Two pages have the address F, apart from upper and lower case"],
    ["an address with a space", (model) => {
      model.pages["a b"] = { ...(model.pages["f"] as Model["pages"][string]), key: "a b", path: "a b", sections: [] };
    }, '"a b" can\'t be an address'],
    ["a list with a page that doesn't exist, also with the name of a method", (model) => model.pages["f"]?.children.push("toString"), "f lists toString, which does not exist"],
    ["an anchor for two things", (model) => {
      model.placements["id a"] = { page: "global", section: "a", anchor: "b" };
    }, "global has several places #b"],
    ["a signature with a link to something hidden", (model) => symbolOf(model, "a").signature.push({ kind: "symbol", text: "x", target: "id detail" }), "a links x to something hidden"],
    ["a name that nobody looked up", (model) => {
      symbolOf(model, "a").docs = docs({ brief: [{ type: "code", text: "q", ref: ref({ status: "pending" }) }] });
    }, "The link q in a leads nowhere"],
    ["a link to a page that doesn't exist", (model) => {
      symbolOf(model, "a").docs = docs({ brief: [{ type: "symbol", ref: ref({ status: "resolved", place: { page: "x", anchor: null } }), children: [text("q")] }] });
    }, "The link q in a leads nowhere"],
    ["a link without a place", (model) => {
      symbolOf(model, "a").docs = docs({ throws: [{ type: "q", ref: ref({ status: "resolved" }), description: [] }] });
    }, "The link q in a leads nowhere"],
    ["a link to something hidden", (model) => {
      symbolOf(model, "a").docs = docs({ throws: [{ type: "q", ref: ref({ status: "resolved", target: "id detail", place: { page: "f", anchor: null } }), description: [] }] });
    }, "The link q in a leads nowhere"],
    ["a target of a name that is not resolved", (model) => {
      symbolOf(model, "a").docs = docs({ throws: [{ type: "q", ref: ref({ target: "id a" }), description: [] }] });
    }, "The link q in a leads nowhere"],
    ["a hidden template", (model) => {
      symbolOf(model, "a").specializationOf = "id detail";
    }, "a refers to id detail, which is hidden"],
    ["a group that doesn't exist, also with the name of a method", (model) => symbolOf(model, "a").groups.push("constructor"), "a is in the group constructor, which does not exist"],
  ])("%s", (_, change, message) => {
    expect(violations(change)).toContain(message);
  });

  it("a comment that got lost, unless it is reported", () => {
    const lost = { used: new Set<never>() };
    expect(violations(() => undefined, lost)).toEqual(["This comment got lost: A.", "This comment got lost: F."]);
    expect(violations((model) => model.problems.push(
      { rule: "orphan-comment", severity: "warning", message: "", suggestion: null, file: "a.hpp", line: 1, column: 1 },
    ), lost)).toEqual(["This comment got lost: F."]);
  });

  it("a signature that is not in the header", () => {
    const wrong = (name: string, signature: string): RawProgram =>
      ({ ...program, decls: program.decls.map((one) => (one.name === name ? { ...one, signature: code(signature) } : one)) });
    expect(violations(() => undefined, { program: wrong("a", "int z") })).toEqual(["The signature of a is not what the header says: intz"]);
    expect(violations(() => undefined, { program: wrong("c", "int & c") })).toEqual(["The signature of c is not what the header says: int&c"]);
  });

  it("a signature that lacks something", () => {
    const text = "int f(int x) const noexcept;\nint b[2] = {}, *c;\n#define M(x) x\nstruct A final : B {};\nvoid g() try {} catch (...) {}\n";
    const wrong = (kind: RawDecl["kind"], name: string, written: string, signature: string): string[] => {
      const start = text.indexOf(written);
      const nameStart = text.indexOf(name, start);
      const place = { file: "a.hpp", line: 1, column: 1, endLine: 1 };
      const one = { ...decl(kind, name, ""), range: { ...place, start, end: start + written.length }, nameRange: { ...place, start: nameStart, end: nameStart + name.length }, signature: [{ kind: "text" as const, text: signature }] };
      const other = { ...one, id: "other" };
      const file = { path: "a.hpp", text, include: null, skipped: [], noise: [] };
      const decls = written.includes("*c") ? [one, other] : [one];
      const changed = { ...program, files: [file], decls };
      return checkInvariants(buildModel(program, options), { ...evidence(), program: changed, sources: new Map([["a.hpp", new SourceText(file)]]) })
        .map(({ message }) => message).filter((message) => message.startsWith("The signature")).slice(0, 1);
    };
    for (const [kind, name, written, whole, ...parts] of [
      ["function", "f", "int f(int x) const noexcept;", "int f(int x) const noexcept", "int f(int x) const", "int f(int x)", "int f", ""],
      ["variable", "b", "int b[2] = {}, *c;", "int b[2]", "int b", "int", ""],
      ["variable", "c", "int b[2] = {}, *c;", "int *c", "*", "int"],
      ["macro", "M", "#define M(x) x", "#define M(x)", "#define M(x) x", "#define M", ""],
      ["struct", "A", "struct A final : B {};", "struct A final : B", "struct A final", "struct A", "struct"],
      ["function", "g", "void g() try {} catch (...) {}", "void g()", "void g"],
    ] as const) {
      expect(wrong(kind, name, written, whole), whole).toEqual([]);
      for (const part of parts) expect(wrong(kind, name, written, part), `${name}: ${part}`).toHaveLength(1);
    }
    // Something else than a definition stands there.
    for (const part of ["int f", ""]) expect(wrong("macro", "f", "int f(int x) const noexcept;", part)).toHaveLength(1);
  });

  it("words of a comment that are nowhere", () => {
    const [parsed] = evidence().parsed;
    const [first] = parsed?.entries ?? [];
    const written = docs({
      brief: [text("One two."), { type: "symbol", ref: ref({ query: "group" }), children: [text("group")] }], body: [{ type: "paragraph", children: [code2("three")] }],
      params: [{ names: ["x"], direction: null, description: [{ type: "paragraph", children: [text("four")] }], unit: null, line: 1 }],
    });
    const entry = { ...(first as DocsEntry), docs: written };
    const lost = (kept: Documentation | null, change: (model: Model) => void = () => undefined): string[] => violations(change, { shown: [{ entry, isAboutParam: false, docs: [kept] }] });
    expect(lost(written)).toEqual([]);
    expect(lost(docs({ brief: written.brief }))).toEqual(["The documentation lacks words of this comment: three, four"]);
    expect(lost(null)).toEqual(["The documentation lacks words of this comment: One, two, three, four"]);
    // Which has been reported.
    const report = (model: Model): unknown => model.problems.push({ rule: "param-mismatch", severity: "warning", message: "", suggestion: null, file: "a.hpp", line: 1, column: 1 });
    expect(lost({ ...written, params: [] }, report)).toEqual([]);
    expect(violations(report, { shown: [{ entry, isAboutParam: true, docs: [null] }] })).toEqual([]);
  });

  it("something in a signature that is left out and is no macro", () => {
    const at = (text: string): { start: number; end: number } => ({ start: SOURCE.indexOf(text), end: SOURCE.indexOf(text) + text.length });
    const without = (...noise: { start: number; end: number }[]): RawProgram => ({ ...program, files: program.files.map((file) => ({ ...file, noise })) });
    expect(violations(() => undefined, { program: without(at("f(int x)"), at("detail")) })).toEqual([]);
    expect(violations(() => undefined, { program: without(at("int x);")) })).toEqual(["Signatures leave out something that is no macro: int x);"]);
  });
});

it("needs a place for violations that have none", () => {
  const model = buildModel(program, options);
  model.suppressed.push({ id: "new", qualifiedName: "new", kind: "variable", rule: "private" });
  expect(checkInvariants(model, evidence())).toMatchObject([{ rule: "invariant", severity: "error", file: null, line: 0 }]);
});
