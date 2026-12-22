/** Each invariant is broken on purpose, in a model that is right otherwise. */
import { describe, expect, it } from "vitest";
import { code, docs, text } from "../../../test/doxygen/hand-written.ts";
import type { Model, Symbol, SymbolRef } from "../model.ts";
import type { RawDecl, RawProgram } from "../raw.ts";
import { parseOptions } from "../options.ts";
import { parseComment } from "../comments/parse.ts";
import { buildModel } from "./build.ts";
import { checkInvariants, type Evidence } from "./invariants.ts";
import { SourceText } from "./source.ts";

const SOURCE = "/// A.\nint a;\n/// F.\nvoid f(int x);\nint b, *c;\nnamespace detail { }\n";

function decl(kind: RawDecl["kind"], name: string, written: string): RawDecl {
  const start = SOURCE.indexOf(written);
  const line = SOURCE.slice(0, start).split("\n").length;
  const range = { file: "a.hpp", start, end: start + written.length, line, column: 1, endLine: line };
  return {
    id: `id ${name}`, kind, name, specializationArgs: null, qualifiedName: name, parent: null, access: "public", range, nameRange: range,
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
  diagnostics: [], unhandled: [], includes: [],
};
const options = parseOptions({ headers: ["a.hpp"], namespaces: ["::"], include: { internalNamespaces: ["detail"] } });

function evidence(changes: Partial<Evidence> = {}): Evidence {
  const source = new SourceText(program.files[0] as RawProgram["files"][number]);
  const parsed = source.comments.map((comment) => parseComment(comment, options));
  const used = new Set(parsed.flatMap(({ entries }) => entries.flatMap((entry) => (entry.type === "docs" ? [entry] : []))));
  return { program, sources: new Map([["a.hpp", source]]), parsed, used, ...changes };
}

/** What is wrong after a change to a good model. */
function violations(change: (model: Model) => void, changes: Partial<Evidence> = {}): string[] {
  const model = structuredClone(buildModel(program, options));
  change(model);
  return checkInvariants(model, evidence(changes)).map(({ message }) => message);
}
const symbolOf = (model: Model, name: string): Symbol => model.symbols[`id ${name}`] as Symbol;
const ref = (parts: Partial<SymbolRef>): SymbolRef => ({ query: "q", target: null, status: "unresolved", ...parts });

it("finds nothing wrong in a good model", () => {
  expect(violations(() => undefined)).toEqual([]);
  expect(buildModel(program, options).problems.map(({ rule }) => rule)).not.toContain("invariant");
});

describe("finds", () => {
  it.each<[string, (model: Model) => void, string]>([
    ["a symbol that is nowhere", (model) => model.suppressed.pop(), "detail is on 0 pages and 0 times in the list of hidden symbols"],
    ["a block that is not there", (model) => (symbolOf(model, "a").section = "@Gone"), "a is in the block @Gone, which does not exist"],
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
