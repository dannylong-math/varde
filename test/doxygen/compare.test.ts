import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Documentation, Model, Symbol } from "../../src/core/model.ts";
import { toComparable } from "./comparable.ts";
import { assertAgreement, compare, loadAccepted, unexplained, type Difference } from "./compare.ts";
import { at, code, docs, group, kelvin, model, paragraph, param, section, symbol, text } from "./hand-written.ts";

/** One of everything that the comparison looks at. */
function everything(): Model {
  const description = [paragraph("Described.")];
  return model(
    [
      symbol({ id: "ns", kind: "namespace", name: "n" }),
      symbol({ id: "concept", kind: "concept", name: "C", qualifiedName: "n::C", parent: "ns",
        requirements: [{ tokens: code("typename T"), docs: docs({ brief: [text("Required.")] }) }] }),
      symbol({ id: "class", kind: "class", name: "A", qualifiedName: "n::A", parent: "ns",
        bases: [{ access: "public", isVirtual: false, type: code("B < T >"), target: null }] }),
      symbol({ id: "method", kind: "method", name: "m", qualifiedName: "n::A::m", parent: "class",
        signature: code("void m ( ) const") }),
      symbol({
        id: "f", kind: "function", name: "f", qualifiedName: "n::f", parent: "ns", groups: ["g"], section: "s",
        params: [param("x", "int"), { ...param("y", "double"), default: code("1") }],
        templateParams: [{
          kind: "type", name: "T", introducer: [{ kind: "symbol", text: "C", target: "concept" }], isPack: false,
          default: null, range: at(1),
        }],
        constraints: [code("sizeof ( T ) > 1")],
        docs: docs({
          brief: [text("Brief "), { type: "math", tex: "a" }],
          body: [
            paragraph("Body."),
            { type: "math", tex: "b" },
            { type: "code", lang: "cpp", text: "c;" },
            { type: "note", kind: "pre", title: null, children: [paragraph("First.")] },
            { type: "note", kind: "pre", title: null, children: [paragraph("Second.")] },
            { type: "note", kind: "par", title: [text("Title")], children: [paragraph("Titled.")] },
          ],
          params: [
            { names: ["x"], direction: "in", description, unit: kelvin, line: 1 },
            { names: ["y"], direction: null, description, unit: null, line: 1 },
          ],
          tparams: [{ names: ["T"], direction: null, description, unit: null, line: 1 }],
          returns: { description, unit: null },
          retvals: [{ value: "0", description }],
          throws: [{ type: "E", ref: { query: "E", target: null, status: "unresolved" }, description }],
        }),
      }),
      symbol({ id: "f2", kind: "function", name: "f", qualifiedName: "n::f", parent: "ns", params: [param("x", "int")] }),
    ],
    [group({ id: "outer", title: "Outer" }), group({ id: "g", title: "Group", parents: ["outer"], docs: docs({ brief: [text("G.")] }) })],
    [section({ id: "s", title: "Section", docs: docs({ brief: [text("S.")] }) })],
  );
}

function get(target: Model, id: string): Symbol {
  const found = target.symbols[id];
  if (!found) throw new Error(`No symbol ${id}`);
  return found;
}
function docsOf(target: Model): Documentation {
  const found = get(target, "f").docs;
  if (!found) throw new Error("f has no documentation");
  return found;
}
/** Asserts that an array of the model has the entry that a fault changes. */
function first<T>(items: T[], index = 0): T {
  const item = items[index];
  if (item === undefined) throw new Error("Nothing to change");
  return item;
}

const F = "n::f(int, double)";

/** A fault, and all differences that it must cause, as `subject: aspect`. */
const FAULTS: [string, (target: Model) => void, string[]][] = [
  ["a missing overload", (m) => { delete m.symbols["f2"]; }, ["n::f(int): exists"]],
  ["a missing class", (m) => { delete m.symbols["class"]; get(m, "method").parent = "ns"; get(m, "method").qualifiedName = "n::m"; },
    ["n::m() const: exists", "n::A: exists", "n::A::m() const: exists"]],
  ["another name", (m) => { get(m, "concept").name = "D"; get(m, "concept").qualifiedName = "n::D"; },
    ["n::D: exists", `${F}: templateParams[0].concept`, "n::C: exists"]],
  ["another kind", (m) => { get(m, "class").kind = "struct"; }, ["n::A: kind"]],
  ["another access", (m) => { get(m, "method").access = "private"; }, ["n::A::m() const: access"]],
  ["a lost const", (m) => { get(m, "method").signature = code("void m ( )"); }, ["n::A::m(): exists", "n::A::m() const: exists"]],
  ["another parameter type", (m) => { first(get(m, "f").params).type = code("long"); }, ["n::f(long, double): exists", `${F}: exists`]],
  ["another parameter name", (m) => { first(get(m, "f").params).name = "z"; }, [`${F}: params[0].name`]],
  ["another template parameter name", (m) => { first(get(m, "f").templateParams).name = "U"; }, [`${F}: templateParams[0].name`]],
  ["a missing template parameter", (m) => { get(m, "f").templateParams = []; }, [
    `${F}: templateParams[0].name`, `${F}: templateParams[0].introducer`, `${F}: templateParams[0].concept`]],
  ["another concept", (m) => { first(get(m, "f").templateParams).introducer = code("class"); },
    [`${F}: templateParams[0].introducer`, `${F}: templateParams[0].concept`]],
  ["a lost pack", (m) => { first(get(m, "f").templateParams).isPack = true; }, [`${F}: templateParams[0].introducer`]],
  ["another template default", (m) => { first(get(m, "f").templateParams).default = code("int"); }, [`${F}: templateParams[0].default`]],
  ["another default value", (m) => { first(get(m, "f").params, 1).default = code("2"); }, [`${F}: params[1].default`]],
  ["a lost default value", (m) => { first(get(m, "f").params, 1).default = null; }, [`${F}: params[1].default`]],
  ["another requires clause", (m) => { get(m, "f").constraints = [code("true")]; }, [`${F}: constraints[0]`]],
  ["a missing base", (m) => { get(m, "class").bases = []; }, ["n::A: bases[0]"]],
  ["another base access", (m) => { first(get(m, "class").bases).access = "private"; }, ["n::A: bases[0]"]],
  ["other base arguments", (m) => { first(get(m, "class").bases).type = code("B < 7 >"); }, ["n::A: bases[0].args"]],
  ["a missing comment", (m) => { get(m, "f").docs = null; }, [`${F}: docs`]],
  ["a missing requirement comment", (m) => { get(m, "concept").requirements = []; }, ["n::C: requirements[0]"]],
  ["a comment at another requirement", (m) => { first(get(m, "concept").requirements).tokens = code("typename U"); },
    ["n::C: requirements[0].code"]],
  ["another word in the brief", (m) => { docsOf(m).brief[0] = text("Brie "); }, [`${F}: docs.brief`]],
  ["a missing space", (m) => { docsOf(m).body[0] = paragraph("Bo dy."); }, [`${F}: docs.body`]],
  ["a changed formula", (m) => { docsOf(m).brief[1] = { type: "math", tex: "A" }; }, [`${F}: docs.brief.formulas[0]`]],
  ["an inline formula for a display one", (m) => { docsOf(m).body[1] = paragraph({ type: "math", tex: "b" }); }, [`${F}: docs.body.formulas[0]`]],
  ["changed code", (m) => { docsOf(m).body[2] = { type: "code", lang: "cpp", text: "d;" }; }, [`${F}: docs.body.code[0]`]],
  ["another code language", (m) => { docsOf(m).body[2] = { type: "code", lang: "py", text: "c;" }; }, [`${F}: docs.body.code[0]`]],
  ["a missing code block", (m) => { docsOf(m).body.splice(2, 1); }, [`${F}: docs.body`, `${F}: docs.body.code[0]`]],
  ["a missing precondition", (m) => { docsOf(m).body.splice(4, 1); }, [`${F}: docs.pre[1]`]],
  ["another kind of note", (m) => { docsOf(m).body[4] = { type: "note", kind: "post", title: null, children: [paragraph("Second.")] }; },
    [`${F}: docs.post[0]`, `${F}: docs.pre[1]`]],
  ["another note title", (m) => { docsOf(m).body[5] = { type: "note", kind: "par", title: null, children: [paragraph("Titled.")] }; },
    [`${F}: docs.par[0].title`]],
  ["a missing @param", (m) => { docsOf(m).params.pop(); }, [`${F}: docs.params[y]`]],
  ["swapped @param", (m) => { first(docsOf(m).params).names = ["y"]; first(docsOf(m).params, 1).names = ["x"]; },
    [`${F}: docs.params.order`, `${F}: docs.params[y]`, `${F}: docs.params[y].direction`, `${F}: docs.params[x]`, `${F}: docs.params[x].direction`]],
  ["another order of @param", (m) => { docsOf(m).params.reverse(); }, [`${F}: docs.params.order`]],
  ["another order of notes", (m) => { docsOf(m).body.reverse(); }, [
    `${F}: docs.notes.order`, `${F}: docs.pre[0]`, `${F}: docs.pre[1]`, `${F}: docs.body`]],
  ["another direction", (m) => { first(docsOf(m).params).direction = "out"; }, [`${F}: docs.params[x].direction`]],
  ["another unit", (m) => { first(docsOf(m).params).unit = { source: "m", factors: [] }; }, [`${F}: docs.params[x]`]],
  ["a missing @tparam", (m) => { docsOf(m).tparams = []; }, [`${F}: docs.tparams[T]`]],
  ["a missing @return", (m) => { docsOf(m).returns = null; }, [`${F}: docs.returns`]],
  ["an empty @return", (m) => { docsOf(m).returns = { description: [], unit: null }; }, [`${F}: docs.returns`]],
  ["another @retval", (m) => { first(docsOf(m).retvals).value = "1"; }, [`${F}: docs.retvals[1]`, `${F}: docs.retvals[0]`]],
  ["another @throws", (m) => { first(docsOf(m).throws).description = []; }, [`${F}: docs.throws[E]`]],
  ["a missing group member", (m) => { get(m, "f").groups = []; }, [`${F}: groups`]],
  ["a missing block member", (m) => { get(m, "f").section = null; }, [`${F}: section`]],
  ["a missing group", (m) => { delete m.groups["g"]; }, ["group g: exists"]],
  ["another group title", (m) => { m.groups["g"] = group({ ...m.groups["g"], id: "g", title: "Other" }); }, ["group g: title"]],
  ["another group nesting", (m) => { m.groups["g"] = group({ ...m.groups["g"], id: "g", title: "Group", parents: [] }); }, ["group g: parents"]],
  ["a missing group comment", (m) => { m.groups["g"] = group({ id: "g", title: "Group", parents: ["outer"] }); }, ["group g: docs"]],
  ["another block title", (m) => { m.namedSections["s"] = section({ ...m.namedSections["s"], id: "s", title: "Other" }); },
    [`${F}: section`, "@name Other: exists", "@name Section: exists"]],
  ["another block scope", (m) => { m.namedSections["s"] = section({ ...m.namedSections["s"], id: "s", title: "Section", parent: "class" }); },
    ["@name Section in n::A: exists", "@name Section: exists"]],
  ["a missing block comment", (m) => { m.namedSections["s"] = section({ id: "s", title: "Section" }); }, ["@name Section: docs"]],
];

const reference = toComparable(everything());
const found = (differences: Difference[]): string[] => differences.map(({ subject, aspect }) => `${subject}: ${aspect}`);

describe("compare", () => {
  it("finds nothing when both sides are the same", () => {
    expect(compare(toComparable(everything()), reference)).toEqual([]);
  });

  it.each(FAULTS)("finds %s, on either side", (_, introduce, expected) => {
    const changed = everything();
    introduce(changed);
    const faulty = toComparable(changed);
    expect(found(compare(faulty, reference)).sort()).toEqual(expected.toSorted());
    expect(found(compare(reference, faulty)).sort()).toEqual(expected.toSorted());
  });

  it("reports what each side has", () => {
    const changed = everything();
    first(get(changed, "f").params).name = "z";
    delete changed.symbols["f2"];
    expect(compare(toComparable(changed), reference)).toEqual([
      { subject: F, aspect: "params[0].name", varde: "z", doxygen: "x" },
      { subject: "n::f(int)", aspect: "exists", varde: null, doxygen: "function" },
    ]);
  });

  it("pairs overloads that differ only in template parameters, in any order", () => {
    const overload = (id: string, introducer: string, line: number, brief: string): Symbol => symbol({
      id, kind: "function", name: "f", location: at(line), docs: docs({ brief: [text(brief)] }),
      templateParams: [{ kind: "type", name: "T", introducer: code(introducer), isPack: false, default: null, range: at(1) }],
    });
    const one = toComparable(model([overload("a", "Ideal", 1, "A."), overload("b", "Residual", 2, "B.")]));
    const other = toComparable(model([overload("b", "Residual", 1, "B."), overload("a", "Ideal", 2, "A.")]));
    expect(compare(one, other)).toEqual([]);
    const swapped = toComparable(model([overload("a", "Ideal", 1, "B."), overload("b", "Residual", 2, "A.")]));
    expect(found(compare(swapped, other))).toEqual(["f(): docs.brief", "f(): docs.brief"]);
    const missing = toComparable(model([overload("b", "Residual", 1, "B.")]));
    expect(found(compare(missing, other))).toEqual(["f(): exists"]);
  });

  it("keeps descriptions of the same name apart", () => {
    const twice = (second: string): Model => model([symbol({ kind: "function", name: "f", docs: docs({
      params: ["One.", second].map((value) =>
        ({ names: ["x"], direction: null, description: [paragraph(value)], unit: null, line: 1 })),
    }) })]);
    expect(found(compare(toComparable(twice("Two.")), toComparable(twice("Three."))))).toEqual(["f(): docs.params[x#2]"]);
  });
});

describe("accepted differences", () => {
  const differences: Difference[] = [
    { subject: "f(int)", aspect: "templateParams[0].concept", varde: "C", doxygen: null },
    { subject: "g(int)", aspect: "templateParams[0].concept", varde: "C", doxygen: null },
  ];

  it("accepts exactly as many as the list says", () => {
    const entry = { subject: /.*/, aspect: /^templateParams\[\d+\]\.concept$/, varde: "C", doxygen: null, reason: "Not linked" };
    expect(unexplained(differences, [{ ...entry, count: 2 }])).toEqual([]);
    expect(unexplained(differences, [entry])).toEqual([
      "Accepted difference /.*/: /^templateParams\\[\\d+\\]\\.concept$/ (Not linked) applies 2 times instead of 1",
    ]);
  });

  it("reports what is not in the list, and entries that no longer apply", () => {
    const problems = unexplained(differences, [
      { subject: "f(int)", aspect: "templateParams[0].concept", varde: /C/g, doxygen: null, reason: "Listed" },
      { subject: "g(int)", aspect: "templateParams[0].concept", varde: null, doxygen: null, reason: "Another value" },
      { subject: "f", aspect: /.*/, varde: "C", doxygen: null, reason: "Not the whole subject" },
      { subject: /f/, aspect: /.*/, varde: "C", doxygen: null, reason: "Not the whole subject" },
    ]);
    expect(problems).toEqual([
      'g(int): templateParams[0].concept\n    varde:   "C"\n    doxygen: nothing',
      "Accepted difference g(int): templateParams[0].concept (Another value) applies 0 times instead of 1",
      "Accepted difference f: /.*/ (Not the whole subject) applies 0 times instead of 1",
      "Accepted difference /f/: /.*/ (Not the whole subject) applies 0 times instead of 1",
    ]);
  });

  it("shows a whole comment that one side lacks, so that accepting it does not hide its text", () => {
    const changed = everything();
    first(docsOf(changed).params).description = [paragraph("Wrong.")];
    const none = everything();
    get(none, "f").docs = null;
    const [difference] = compare(reference, toComparable(none));
    if (!difference) throw new Error("No difference");
    expect(difference.varde).toContain("documented\nbrief: Brief ⟨formula⟩\nbrief.formulas[0]: $a$\nbody: Body.");
    const accepted = [{ ...difference, reason: "Doxygen loses it" }];
    expect(unexplained(compare(reference, toComparable(none)), accepted)).toEqual([]);
    expect(unexplained(compare(toComparable(changed), toComparable(none)), accepted)).toHaveLength(2);
  });

  it("throws a readable list", () => {
    const changed = everything();
    docsOf(changed).brief = [text("x".repeat(400))];
    expect(() => { assertAgreement(toComparable(changed), reference); }).toThrow(/^2 differences from Doxygen:\n\nn::f\(int, double\): docs\.brief\n {4}varde: {3}"x{300}… \(400 characters\)"/);
    expect(() => { assertAgreement(reference, reference); }).not.toThrow();
  });

  it("loads a list, and rejects one without reasons", async () => {
    const folder = mkdtempSync(join(tmpdir(), "varde-accepted-"));
    try {
      const write = (name: string, content: string): string => {
        writeFileSync(join(folder, name), content);
        return join(folder, name);
      };
      const good = write("good.mjs", 'export default [{ subject: /f.*/, aspect: "docs", varde: /.*/, doxygen: null, reason: "Doxygen is wrong" }];');
      expect(await loadAccepted(good)).toEqual([{ subject: /f.*/, aspect: "docs", varde: /.*/, doxygen: null, count: 1, reason: "Doxygen is wrong" }]);
      await expect(loadAccepted(write("empty.mjs", 'export default [{ subject: "f", aspect: "docs", varde: null, doxygen: "x", reason: " " }];'))).rejects.toThrow(/reason/);
      await expect(loadAccepted(write("wide.mjs", 'export default [{ subject: "f", aspect: "docs", varde: "x", reason: "x" }];'))).rejects.toThrow(/doxygen/);
      await expect(loadAccepted(write("typo.mjs", 'export default [{ subject: "f", aspects: "docs", reason: "x" }];'))).rejects.toThrow(/aspects/);
      await expect(loadAccepted(write("none.mjs", "export const list = [];"))).rejects.toThrow(/not a list/);
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});
