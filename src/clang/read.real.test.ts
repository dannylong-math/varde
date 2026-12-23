import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join as joinPath } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { RawDecl, RawProgram, Token } from "../core/raw.ts";
import { parseOptions } from "../core/options.ts";
import { compact } from "../../test/support/compact.ts";
import { fugacity } from "../../test/support/tools.ts";
import { openClang } from "./locate.ts";
import { readProgram } from "./read.ts";
import { processorTime } from "../../test/support/time.ts";

const FIXTURES = fileURLToPath(new URL("../../test/fixtures/", import.meta.url));

/** Reads all headers of a fixture as C++23, with the folder itself as include folder. */
function readFixture(name: string): RawProgram {
  const root = `${FIXTURES}${name}`;
  return readProgram(parseOptions({ headers: ["*.hpp"], namespaces: ["f"], compile: { includes: ["."] } }), root);
}

/** What the source says, without comments, directives and white space. */
const squeeze = (text: string): string =>
  text
    .replace(/("(?:[^"\\]|\\.)*")|\/\/.*|\/\*[^]*?\*\/|^[ \t]*#(?:.*\\\n)*.*$/gm, "$1")
    .replace(/\s+/g, "");

const join = (tokens: readonly Token[]): string => tokens.map(({ text }) => text).join("");

/** What must hold for every declaration of every program. */
function checkInvariants({ files, decls }: RawProgram): void {
  // Without what the preprocessor skipped and what signatures leave out, but with the same offsets.
  const texts = new Map(
    files.map(({ path, text: whole, skipped, noise }) => {
      const text = noise.reduce((left, { start, end }) => left.slice(0, start) + left.slice(start, end).replace(/[^\n]/g, " ") + left.slice(end), whole);
      const isSkipped = (line: number): boolean => skipped.some((s) => s.startLine <= line && line <= s.endLine);
      return [path, text.split("\n").map((line, i) => (isSkipped(i + 1) ? " ".repeat(line.length) : line)).join("\n")];
    }),
  );
  const slice = ({ file, start, end }: RawDecl["range"]): string => (texts.get(file) as string).slice(start, end);
  const byId = new Map(decls.map((decl) => [decl.id, decl]));
  for (const decl of decls) {
    // The same id means the same entity.
    expect(byId.get(decl.id)).toMatchObject({ kind: decl.kind, qualifiedName: decl.qualifiedName });
    if (decl.parent !== null) expect(byId.has(decl.parent)).toBe(true);
    const text = texts.get(decl.range.file) as string;
    const before = text.slice(0, decl.range.start);
    expect(decl.range.line).toBe(before.split("\n").length);
    expect(decl.range.column).toBe(decl.range.start - (before.lastIndexOf("\n") + 1) + 1);
    expect(decl.range.endLine).toBe(text.slice(0, decl.range.end).split("\n").length);
    expect(decl.nameRange.start).toBeGreaterThanOrEqual(decl.range.start);
    expect(decl.nameRange.end).toBeLessThanOrEqual(decl.range.end);
    expect(decl.isAnonymous).toBe(decl.name === "");
    for (const [i, token] of decl.signature.entries()) {
      expect(token.text).not.toBe("");
      expect(token.text).not.toMatch(/\s\s|\n/);
      if (token.kind === "symbol") expect(token.target).not.toBe("");
      if (token.kind === "text") expect(decl.signature[i + 1]?.kind).not.toBe("text");
    }
    // Later declarators in a statement leave out earlier ones, and macros write their parameters in one way.
    // Something whose name is not in the file comes out of a macro.
    const nameText = slice(decl.nameRange);
    if (/^[\p{L}_]/u.test(decl.name) && !decl.name.startsWith("operator") && decl.signature.some((token) => token.kind === "symbol" && token.target === decl.id)) {
      expect(nameText).toBe(decl.name);
    }
    if (decl.kind === "macro") continue;
    const isPlain = squeeze(slice(decl.range)).startsWith(squeeze(join(decl.signature)));
    const statement = decls.filter((other) => other.range.file === decl.range.file && other.range.start === decl.range.start);
    if (statement.length === 1 || decl.kind === "namespace") expect(isPlain, `${decl.qualifiedName}: ${join(decl.signature)}`).toBe(true);
  }
}

describe("fixtures", () => {
  it.each(readdirSync(FIXTURES).filter((name) => existsSync(`${FIXTURES}${name}/expected.txt`)))("reads %s", (name) => {
    const program = readFixture(name);
    const expected = readFileSync(`${FIXTURES}${name}/expected.txt`, "utf8").trimEnd();
    expect(compact(program)).toBe(expected);
    checkInvariants(program);
    // Plain JSON, and the same every time.
    expect(JSON.parse(JSON.stringify(program))).toEqual(program);
    expect(readFixture(name)).toEqual(program);
  });
});

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true });
});

/** Writes files into a new folder and returns its path. */
function project(files: Readonly<Record<string, string | Buffer>>): string {
  const root = realpathSync(mkdtempSync(joinPath(tmpdir(), "varde-")));
  folders.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(joinPath(root, path)), { recursive: true });
    writeFileSync(joinPath(root, path), content);
  }
  return root;
}

/** Reads some C++ as `a.hpp`. */
function readText(text: string, compile: Record<string, unknown> = {}): RawProgram {
  return readProgram(parseOptions({ headers: ["a.hpp"], namespaces: ["f"], compile }), project({ "a.hpp": text }));
}

const named = ({ decls }: RawProgram, name: string): RawDecl[] => decls.filter((decl) => decl.qualifiedName === name);
const targets = (tokens: readonly Token[]): string[] => tokens.flatMap((token) => (token.kind === "symbol" ? [token.target] : []));

describe("ids", () => {
  it("are the same for all declarations of one entity, across headers", () => {
    const program = readFixture("redeclared");
    for (const name of ["f", "f::A", "f::go", "f::count", "f::get"]) {
      const ids = named(program, name).map(({ id }) => id);
      expect(ids).toHaveLength(2);
      expect(new Set(ids).size).toBe(1);
    }
  });

  it("are the same for a member declared in a class and defined outside it", () => {
    const program = readFixture("out-of-class");
    for (const name of ["go", "count", "put", "In", "operator T"]) {
      const ids = named(program, `f::Box::${name}`).map(({ id }) => id);
      expect(ids).toHaveLength(2);
      expect(new Set(ids).size).toBe(1);
    }
  });

  it("differ for overloads and specialisations that differ only in constraints", () => {
    const program = readFixture("constraints");
    expect(new Set(named(program, "f::same_name").map(({ id }) => id)).size).toBe(3);
    expect(new Set(named(program, "f::Box::only").map(({ id }) => id)).size).toBe(2);
    const boxes = named(readFixture("class-specializations"), "f::Box");
    expect(new Set(boxes.map(({ id }) => id)).size).toBe(5);
  });

  it("differ for conversions to instances of one template", () => {
    const program = readFixture("conversions");
    const clock = named(program, "f::Day::operator Clock<int, char>");
    const local = named(program, "f::Day::operator Local");
    expect([clock.length, local.length]).toEqual([1, 2]);
    expect(new Set([...clock, ...local].map(({ id }) => id)).size).toBe(2);
  });

  it("finds the end of a body that stands after a macro", () => {
    const code = [
      "#define F_TEST(n) void n()",
      "#define F_OPEN(n) void n() {",
      "#define F_CLASS(n) struct n { n(); int i;",
      "F_TEST(a) { if (1) { } }",
      "F_TEST(b);",
      "F_OPEN(c) if (1) { } }",
      "F_CLASS(D) };",
      "D::D() : i{1} {}",
      "F_TEST(e);",
      "int last;",
    ].join("\n");
    const { decls, diagnostics } = readText(code);
    expect(diagnostics).toEqual([]);
    const text = (name: string): (string | boolean)[] => decls.filter((decl) => decl.name === name && decl.kind !== "macro").flatMap(({ range, isDefinition }) => [code.slice(range.start, range.end), isDefinition]);
    expect(text("a")).toEqual(["F_TEST(a) { if (1) { } }", true]);
    expect(text("b")).toEqual(["F_TEST(b);", false]);
    expect(text("c")).toEqual(["F_OPEN(c) if (1) { } }", true]);
    expect(text("e")).toEqual(["F_TEST(e);", false]);
    expect(text("last")).toEqual(["int last;", true]);
  });

  it("gives a body to the function that it belongs to, and to no other out of the same macro", () => {
    const code = [
      "#define F_CASE(n) struct n##_case { n##_case(); void run(); }; void n##_case::run()",
      "F_CASE(a) { int x = 0; }",
      "#define F_HELP(n) void n##_help(); void n()",
      "F_HELP(b) { }",
      "#define F_CLASS(n) struct n { n(); void go() {",
      "F_CLASS(C) if (1) { } } int k; };",
      "#define F_BEGIN(n) inline void n() {",
      "#define F_TEST(n) void n()",
      "#define F_END }",
      "F_BEGIN(d) if (1) { } F_END",
      "F_TEST(e) { F_END",
      "int last;",
    ];
    const read = (lines: readonly string[]): (string | boolean)[][] => {
      const text = lines.join("\n");
      const { decls, diagnostics } = readText(text);
      expect(diagnostics).toEqual([]);
      return decls.filter(({ kind }) => kind !== "macro").map(({ qualifiedName, range, isDefinition }) => [qualifiedName, text.slice(range.start, range.end), isDefinition]);
    };
    const first = [
      ["a_case", "F_CASE(a)", true],
      ["a_case::a_case", "F_CASE(a)", false],
      // Declared and defined at one place, where the declaration counts.
      ["a_case::run", "F_CASE(a)", false],
      ["b_help", "F_HELP(b)", false],
      ["b", "F_HELP(b) { }", true],
    ];
    expect(read(code.slice(0, 4))).toEqual(first);
    // The others can only be read with the bodies.
    expect(read(code)).toEqual([
      ...first,
      ["C", "F_CLASS(C) if (1) { } } int k; };", true],
      ["C::C", "F_CLASS(C)", false],
      ["C::go", "F_CLASS(C) if (1) { } }", true],
      ["C::k", "int k;", true],
      ["d", "F_BEGIN(d) if (1) { } F_END", true],
      ["e", "F_TEST(e) { F_END", true],
      ["last", "int last;", true],
    ]);
    // The initialisers of members are not part of the signature.
    const [constructor] = named(readText("#define F_NEW(n) n()\nstruct A { int i; F_NEW(A) : i{1} { } };"), "A::A");
    expect(constructor?.signature.map(({ text }) => text).join("")).toBe("F_NEW(A)");
    expect(read([...code.slice(7, 9), ...code.slice(10)])).toEqual([["e", "F_TEST(e) { F_END", true], ["last", "int last;", true]]);
  });

  it("finds the body after a macro also in a header that is read twice", () => {
    const code = '#ifndef F_AGAIN\n#define F_AGAIN\n#define F_TEST(n) void n()\n#include "a.hpp"\n#endif\nF_TEST(a) { }\n';
    const [a] = named(readText(code), "a");
    expect(a && code.slice(a.range.start, a.range.end)).toBe("F_TEST(a) { }");
  });

  it("knows which functions have a body in the text of a macro", () => {
    const { decls, diagnostics } = readText(
      [
        "#define F_BODY { return; }",
        "void a() F_BODY",
        "#define F_LINES(n) \\\nvoid n() \\\n{ \\\n  return; \\\n}",
        "F_LINES(lines)",
        "#define F_TWO(n) inline int n(int) { return 1; } inline long n(long) { return 1; }",
        "F_TWO(b)",
        "#define F_IN(n) struct n { static int in() { return 1; } };",
        "F_IN(c)",
        "#define F_RULE(n) struct n { n(int); ~n() { }; };",
        "F_RULE(d)",
        '#define F_C(n) extern "C" { void n(); }',
        "F_C(e)",
        "#define F_NEEDS(n) template <class T> void n(T) requires requires { T(); }",
        "F_NEEDS(f);",
        "#define F_SOME requires requires { sizeof(int); }",
        "template <class T> void g(T) F_SOME;",
      ].join("\n"),
    );
    expect(diagnostics).toEqual([]);
    const functions = decls.filter(({ kind }) => ["function", "method", "constructor", "destructor"].includes(kind));
    expect(functions.map(({ name, isDefinition }) => [name, isDefinition])).toEqual([
      ["a", true], ["lines", true], ["b", true], ["b", true], ["in", true], ["d", false], ["~d", true], ["e", false], ["f", false], ["g", false],
    ]);
  });

  it("reports a missing bracket in a body, although Clang skips those", () => {
    const { decls, diagnostics } = readText("inline void f(bool x) { if (x) { }\nnamespace n { void g(); }\n");
    expect(diagnostics.map(({ message }) => message)).toContain("expected '}'");
    expect(decls.map(({ name }) => name)).toEqual(["f"]);
    // Here `f` seems to have an end, but Clang has skipped all that follows.
    expect(readText("inline void f() { ( }\nvoid g() { ) }\nint h;\n").diagnostics.map(({ message }) => message)).toContain("expected '}'");
    // Clang 22 finds the end of this one, and Clang 18 does not.
    expect(readText("inline void f() { f(; }\nint last;\n").diagnostics.map(({ message }) => message)).toContain("expected expression");
  });

  it("doesn't say that something is unused that a body uses", () => {
    const code = "struct A { int get() const { return hidden; } private: int hidden = 0; };\nstatic int one() { return 1; }\ninline int two() { return one(); }\n";
    expect(readText(code, { arguments: ["-Wall", "-Wunused-member-function"] }).diagnostics).toEqual([]);
  });

  it("doesn't ask Clang for the bodies of functions, except where they matter", () => {
    const { decls, diagnostics } = readText(
      [
        "int plain() { return missing_a; }",
        "struct S { S() try : i(missing_b) {} catch (...) {} void f() { missing_c(); } int i; };",
        "constexpr int two() { return 2; }",
        "using Two = int[two()];",
        "inline auto found() { return 1L; }",
        "using Found = decltype(found());",
        "int wrong(Missing);",
      ].join("\n"),
    );
    expect(diagnostics.map(({ message }) => message)).toEqual([expect.stringContaining("Missing")]);
    expect(decls.filter(({ isDefinition }) => !isDefinition).map(({ name }) => name)).toEqual(["wrong"]);
    expect(decls.map(({ name }) => name)).toEqual(["plain", "S", "S", "f", "i", "two", "Two", "found", "Found", "wrong"]);
  });

  it("differ for friends in specialisations that differ only in constraints", () => {
    const { decls, diagnostics } = readText(
      [
        "template <class T> concept Small = sizeof(T) < 4;",
        "template <class T> struct Box { template <class U> friend bool same(const Box&, U) { return true; } };",
        "template <class T> requires Small<T> struct Box<T> { template <class U> friend bool same(const Box&, U) { return false; } };",
      ].join("\n"),
    );
    expect(diagnostics).toEqual([]);
    const friends = decls.filter(({ name }) => name === "same");
    expect(friends).toHaveLength(2);
    expect(new Set(friends.map(({ id }) => id)).size).toBe(2);
  });

  it("differ for anonymous unions in one class, and for what is in them", () => {
    const { decls } = readFixture("anonymous");
    const ids = decls.map(({ id }) => id).filter((id) => id !== decls.find(({ name }) => name === "f")?.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("differ for two definitions of a macro, and uses lead to the one that applies", () => {
    const program = readFixture("macros");
    const [first, second] = named(program, "F_SIZE") as [RawDecl, RawDecl];
    expect(second.id).not.toBe(first.id);
    const sized = named(program, "f::sized")[0] as RawDecl;
    expect(targets(sized.type ?? [])).toEqual([second.id]);
  });
});

describe("names of something that isn't listed", () => {
  it("lead to Clang's own id", () => {
    const { decls } = readText("struct P { int x; };\nauto [first] = P{1};\nextern decltype(first) y;\n");
    const [target] = targets(decls.at(-1)?.type ?? []);
    expect(target).toBeDefined();
    expect(decls.map(({ id }) => id)).not.toContain(target);
  });

  it("don't lead to something else out of the same macro", () => {
    const { decls } = readText(
      "#define F_TWO struct In {}; struct Other {}\ntemplate <class T> struct Box { F_TWO; };\nextern Box<int>::In x;\n",
    );
    const [box, inner] = targets(decls.at(-1)?.type ?? []);
    expect(box).toBe(decls.find(({ name }) => name === "Box")?.id);
    expect(inner).toContain("In");
    expect(decls.map(({ id }) => id)).not.toContain(inner);
  });
});

describe("files", () => {
  it("reads comment files as text only", () => {
    const root = project({ "a.hpp": "int a;", "groups.dox": "/** \\defgroup g Größe */", "b/c.hpp": "int c;" });
    const options = parseOptions({ headers: ["**/*.hpp"], docs: ["*.dox", "a.hpp"], namespaces: ["f"], compile: { includes: ["b"] } });
    const program = readProgram(options, root);
    expect(program.files).toEqual([
      { path: "a.hpp", text: "int a;", include: null, skipped: [], noise: [] },
      { path: "b/c.hpp", text: "int c;", include: "c.hpp", skipped: [], noise: [] },
      { path: "groups.dox", text: "/** \\defgroup g Größe */", include: null, skipped: [], noise: [] },
    ]);
    expect(program.decls.map(({ name }) => name)).toEqual(["a", "c"]);
  });

  it("names a header by the innermost include folder", () => {
    const root = project({ "include/lib/a.hpp": "int a;" });
    const read = (includes: string[], args: string[] = []): unknown =>
      readProgram(parseOptions({ headers: ["include/lib/a.hpp"], namespaces: ["f"], compile: { includes, arguments: args } }), root).files[0]
        ?.include;
    expect(read(["include"])).toBe("lib/a.hpp");
    expect(read(["include", "include/lib"])).toBe("a.hpp");
    expect(read([], ["-isystem", joinPath(root, "include")])).toBe("lib/a.hpp");
  });

  it("reports patterns without files, and text that is not UTF-8", () => {
    const root = project({ "a.hpp": Buffer.from([...Buffer.from("// "), 0xe9, ...Buffer.from("\nint a;\n")]) });
    const options = parseOptions({ headers: ["a.hpp", "none/*.hpp"], docs: ["*.dox"], namespaces: ["f"], compile: {} });
    const { diagnostics, decls } = readProgram(options, root);
    expect(diagnostics).toEqual([
      { severity: "error", message: "No files match none/*.hpp", suggestion: `Correct \`headers\`: patterns are relative to ${root}`, file: null, line: 0, column: 0 },
      { severity: "error", message: "No files match *.dox", suggestion: `Correct \`docs\`: patterns are relative to ${root}`, file: null, line: 0, column: 0 },
      { severity: "warning", message: "The file is not valid UTF-8", suggestion: "Save it as UTF-8", file: "a.hpp", line: 0, column: 0 },
    ]);
    expect(decls.map(({ range }) => range.line)).toEqual([2]);
  });

  it("reports links that lead nowhere", () => {
    const root = project({ "a.hpp": "int a;" });
    symlinkSync("gone.hpp", joinPath(root, "b.hpp"));
    expect(readProgram(parseOptions({ headers: ["*.hpp"], namespaces: ["f"], compile: {} }), root).diagnostics).toEqual([
      { severity: "warning", message: "This link leads to a file that does not exist", suggestion: "Repair or remove the link", file: "b.hpp", line: 0, column: 0 },
    ]);
  });

  it("recognises a header that is included through a link", () => {
    const root = project({ "real/a.hpp": "#pragma once\nstruct A {};\n", "b.hpp": '#include "link/a.hpp"\nA make();\n' });
    symlinkSync("real", joinPath(root, "link"));
    const { decls, diagnostics } = readProgram(parseOptions({ headers: ["b.hpp", "real/a.hpp"], namespaces: ["f"], compile: {} }), root);
    expect(diagnostics).toEqual([]);
    expect(decls.map(({ name, range }) => [name, range.file])).toEqual([["make", "b.hpp"], ["A", "real/a.hpp"]]);
  });

  it("handles Windows line ends", () => {
    const program = readText("#pragma once\r\n#define F_LONG \\\r\n  1\r\nnamespace f {\r\nint go(int a, // é\r\n  int b);\r\n}\r\n");
    expect(compact(program)).toBe(
      ["macro F_LONG @2-3", "  = #define @F_LONG", "namespace f @4-7", "  = namespace @f", "function f::go @5-6 decl",
        "  = int @go(int $a, int $b)", "  p a: int", "  p b: int", "  returns int"].join("\n"),
    );
  });
});

describe("macros", () => {
  const read = (text: string, compile: Record<string, unknown>): RawDecl => readText(text, compile).decls.at(-1) as RawDecl;

  it("knows those from the command line", () => {
    const compile = { defines: ["F_API=__attribute__((noinline))", "F_ONE"], arguments: ["-D", "F_LOCAL=static inline"] };
    expect(read("F_API void go();", compile).attributes).toEqual(["F_API"]);
    expect(read("F_LOCAL void go();", compile).attributes).toEqual(["F_LOCAL"]);
    // These two are not attributes.
    const array = "template <class T, int N> struct Array {};\n";
    expect(read(`${array}extern Array<int, F_ONE> x;`, compile).attributes).toEqual(["extern"]);
    expect(read(`${array}extern Array<int, __CHAR_BIT__> x;`, compile).attributes).toEqual(["extern"]);
  });

  it("knows those with parameters from the command line", () => {
    const x = read("F_ALIGN(8) extern int x;", { defines: ["F_ALIGN(n)=__attribute__((aligned(n)))"] });
    expect(x.attributes).toEqual(["F_ALIGN(8)", "extern"]);
    expect(join(x.type ?? [])).toBe("int");
  });

  it("follows macros in the text of others, also when they refer to each other", () => {
    const text = [
      "#define F_ONE F_WITH(8) inline",
      "#define F_WITH(n) __attribute__((aligned(n)))",
      "#define F_LOOP F_BACK",
      "#define F_BACK F_LOOP",
      "struct F_LOOP {};",
      "F_ONE F_LOOP x;",
    ].join("\n");
    const x = read(text, {});
    expect(x.attributes).toEqual(["F_ONE"]);
    expect(join(x.type ?? [])).toBe("F_LOOP");
  });

  it("gives a second definition its own id where Clang doesn't", () => {
    const { decls } = readText(
      ["#pragma GCC system_header", "#define F_N 1", "#undef F_N", "#define F_N 2", "extern int a[F_N];"].join("\n"),
    );
    const [first, second, a] = decls as [RawDecl, RawDecl, RawDecl];
    expect(second.id).toBe(`${first.id}~2`);
    expect(targets(a.type ?? [])).toEqual([second.id]);
  });
});

describe("other files", () => {
  const read = (files: Record<string, string>, headers: string[]): RawProgram => {
    const program = readProgram(parseOptions({ headers, namespaces: ["f"], compile: {} }), project(files));
    expect(program.diagnostics).toEqual([]);
    return program;
  };

  it("reports a missing file of -include, and where it could be", () => {
    const root = project({ "a.hpp": "namespace f { void one(); }" });
    const { diagnostics, includes } = readProgram(parseOptions({ headers: ["a.hpp"], namespaces: ["f"], compile: { includes: ["b"], arguments: ["-include", "none.h"] } }), root);
    expect(diagnostics).toMatchObject([{ message: "'none.h' file not found" }]);
    expect(includes).toEqual([`${process.cwd()}/none.h`, `${root}/a.hpp`, `${root}/b/none.h`].sort());
  });

  it("finds what a file that isn't configured includes in a namespace", () => {
    const { decls } = read(
      { "a.inc": "struct A {};\n", "other.h": 'namespace outer {\n#include "a.inc"\n}\n', "b.hpp": '#include "other.h"\n' },
      ["b.hpp", "a.inc"],
    );
    expect(decls.map(({ qualifiedName }) => qualifiedName).sort()).toEqual(["A", "outer::A"]);
    expect(new Set(decls.map(({ id }) => id)).size).toBe(2);
  });

  it("reads declarations that began elsewhere", () => {
    const { decls } = read(
      {
        "other.h": "#pragma once\nstruct A;\nstruct Base {};\ntemplate <class T> constexpr bool is_a = false;\n",
        "a.hpp": '#include "other.h"\nstruct A : Base {};\ntemplate <> constexpr bool is_a<A> = true;\n',
      },
      ["a.hpp"],
    );
    const [a, isA] = decls as [RawDecl, RawDecl];
    expect(a.bases[0]).toMatchObject({ target: "c:@S@Base" });
    expect(isA).toMatchObject({ name: "is_a", specializationArgs: "<A>", specializationOf: null });
  });

  it("finds the primary template of a variable in the global scope", () => {
    const { decls } = read({ "a.hpp": "template <class T> constexpr int n = 0;\ntemplate <> constexpr int n<int> = 1;\n" }, ["a.hpp"]);
    expect(decls[1]?.specializationOf).toBe(decls[0]?.id);
  });

  it("reports skipped lines in a header without anything else", () => {
    const { files } = read({ "a.hpp": "#if 0\nint a;\n#endif\n" }, ["a.hpp"]);
    expect(files[0]?.skipped).toEqual([{ startLine: 2, endLine: 2 }]);
  });
});

describe("names that need a second look", () => {
  it("are found when they come from an earlier header", () => {
    const root = project({
      "a.hpp": "#pragma once\nstruct Item {};\ntemplate <class T, class U> constexpr bool same = false;\n",
      "b.hpp": "#pragma once\ntemplate <class T> void go() noexcept(same<Item, T>);\n",
    });
    const { decls, diagnostics } = readProgram(parseOptions({ headers: ["*.hpp"], namespaces: ["f"], compile: {} }), root);
    expect(diagnostics).toEqual([]);
    const id = (name: string): string | undefined => decls.find((decl) => decl.name === name)?.id;
    expect(targets(decls.at(-1)?.signature ?? [])).toEqual([id("go"), id("same"), id("Item")]);
  });

  it("don't break a statement that declares a type and a name for it", () => {
    const { decls } = readText(
      "using Small = short;\ntypedef enum : Small { a } Kind;\ntemplate <class T> constexpr Kind first = Kind::a;\n",
    );
    const first = decls.at(-1) as RawDecl;
    expect(targets(first.type ?? [])).toEqual([decls.find(({ name, kind }) => name === "Kind" && kind === "type-alias")?.id]);
  });
});

it("links a name in an expression to what it names, not to an operator that is called there", () => {
  const { decls, diagnostics } = readText(
    [
      "struct Flag { constexpr operator bool() const { return true; } };",
      "inline constexpr Flag flag{};",
      "inline int sized[flag ? 1 : 2];",
      "constexpr Flag operator+(Flag a, Flag) { return a; }",
      "using Sum = decltype(flag + flag);",
    ].join("\n"),
  );
  expect(diagnostics).toEqual([]);
  const id = decls.find(({ name }) => name === "flag")?.id;
  const typeOf = (name: string): readonly Token[] => decls.find((decl) => decl.name === name)?.type ?? [];
  expect(targets(typeOf("sized"))).toEqual([id]);
  expect(targets(typeOf("Sum"))).toEqual([id, id]);
});

it("uses the libclang from the options", () => {
  const root = project({ "a.hpp": "int a;" });
  const options = parseOptions({ headers: ["a.hpp"], namespaces: ["f"], compile: {} });
  expect(readProgram({ ...options, libclang: openClang().library.path }, root).decls).toHaveLength(1);
  expect(() => readProgram({ ...options, libclang: "none.so" }, root)).toThrow(joinPath(root, "none.so"));
});

it("reads the old way to write a literal operator", () => {
  const { decls } = readText('long double operator"" _km(long double);', { arguments: ["-w"] });
  expect(decls[0]).toMatchObject({ kind: "function", params: [{ name: null }] });
  expect(join(decls[0]?.signature ?? [])).toBe('long double operator"" _km(long double)');
});

describe("problems in the C++", () => {
  it("survives code that stops halfway", () => {
    const clang = openClang();
    for (const name of readdirSync(FIXTURES)) {
      for (const file of readdirSync(`${FIXTURES}${name}`).filter((path) => path.endsWith(".hpp"))) {
        const text = readFileSync(`${FIXTURES}${name}/${file}`, "utf8");
        const root = project({});
        for (let end = 20; end < text.length; end += 41) {
          writeFileSync(joinPath(root, "a.hpp"), text.slice(0, end));
          const options = parseOptions({ headers: ["a.hpp"], namespaces: ["f"], compile: {} });
          expect(() => readProgram(options, root, clang), `${file} up to ${end}`).not.toThrow();
        }
      }
    }
  });

  it("reads an attribute that stops halfway", () => {
    expect(readText("enum E { a, b [").decls.map(({ name }) => name)).toEqual(["E", "a", "b"]);
  });

  it("keeps what it read when reading the headers apart doesn't help", () => {
    const root = project({ "a.hpp": "int a(Gone);\n", "b.hpp": '#include "a.hpp"\nint b();\n' });
    const program = readProgram(parseOptions({ headers: ["*.hpp"], namespaces: ["f"], compile: {} }), root);
    expect(program.diagnostics.map(({ message }) => message)).toEqual(["unknown type name 'Gone'"]);
    expect(program.decls.map(({ name }) => name)).toEqual(["a", "b"]);
  });

  it("keeps what is unhandled when it reads headers apart", () => {
    const root = project({ "a.hpp": "struct A { int x; };\nauto [y] = A{1};\n", "b.hpp": '#include "a.hpp"\n' });
    const { diagnostics, unhandled } = readProgram(parseOptions({ headers: ["*.hpp"], namespaces: ["f"], compile: {} }), root);
    expect(diagnostics).toEqual([]);
    expect(unhandled.map(({ file, line }) => `${file}:${line}`)).toEqual(["a.hpp:2", "a.hpp:2"]);
  });

  it("reports errors in other files with their absolute path", () => {
    const root = project({ "a.hpp": '#include "other.h"\nint a;\n', "other.h": "\n  Unknown x;\n" });
    const { diagnostics, decls } = readProgram(parseOptions({ headers: ["a.hpp"], namespaces: ["f"], compile: {} }), root);
    expect(diagnostics).toEqual([
      { severity: "error", message: "unknown type name 'Unknown'", file: joinPath(root, "other.h"), line: 2, column: 3 },
    ]);
    expect(decls.map(({ name }) => name)).toEqual(["a"]);
  });

  it("reads headers apart only for errors in those without an include guard", () => {
    const clang = openClang({});
    const parse = vi.spyOn(clang.library, "parse");
    // Without an include guard, but also without anything that can't be there twice.
    const root = project({ "a.hpp": "void a();\n", "b.hpp": '#include "a.hpp"\n#include "other.h"\n', "other.h": "Unknown x;\n", "c.hpp": "Unknown y;\n" });
    const { diagnostics } = readProgram(parseOptions({ headers: ["*.hpp"], namespaces: ["f"], compile: {} }), root, clang);
    expect(diagnostics.map(({ message }) => message)).toEqual(["unknown type name 'Unknown'", "unknown type name 'Unknown'"]);
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it("does not take two declarations from one macro for a header that was read twice", () => {
    const clang = openClang({});
    const parse = vi.spyOn(clang.library, "parse");
    const root = project({
      "a.hpp": "#pragma once\n#define TRAIT(n) struct is_##n { using type = int; }; struct has_##n { using type = int; };\nTRAIT(a)\nUnknown x;\n",
      "b.hpp": '#include "a.hpp"\nint b;\n',
    });
    const { decls, diagnostics } = readProgram(parseOptions({ headers: ["*.hpp"], namespaces: ["f"], compile: {} }), root, clang);
    expect(diagnostics.map(({ message }) => message)).toEqual(["unknown type name 'Unknown'"]);
    expect(decls.map(({ qualifiedName }) => qualifiedName)).toEqual(expect.arrayContaining(["is_a::type", "has_a::type", "b"]));
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it("finds the variable templates that a macro declares, but not each use of them", () => {
    const { decls, unhandled } = readText(`#define TRAIT(n) template <class T> constexpr int n##_a = 1; template <class T> constexpr int n##_b = 2; template <class T> constexpr int n##_b<T*> = 3;
TRAIT(x)
static_assert(x_a<int> == 1 && x_b<int> == 2 && x_b<int*> == 3);
`);
    expect(unhandled).toEqual([]);
    const variables = decls.filter(({ kind }) => kind !== "macro");
    // The last one is not another template with the same name.
    expect(variables.map(({ kind, name, specializationOf }) => [kind, name, specializationOf])).toEqual([
      ["variable", "x_a", null], ["variable", "x_b", null], ["variable", "x_b", variables[1]?.id],
    ]);
  });

  it("leaves a header without an include guard to the one that includes it", () => {
    const clang = openClang({});
    const parse = vi.spyOn(clang.library, "parse");
    const files = { "a.hpp": "struct A {};\n", "b.hpp": '#include "a.hpp"\nA b;\n', "c.hpp": "Unknown c;\n", "d.hpp": "int d;\n", "e.hpp": "int e;\n" };
    const { decls, diagnostics } = readProgram(parseOptions({ headers: ["*.hpp"], namespaces: ["f"], compile: {} }), project(files), clang);
    // The error in `c.hpp` has nothing to do with it.
    expect(diagnostics.map(({ file, message }) => [file, message])).toEqual([["c.hpp", "unknown type name 'Unknown'"]]);
    expect(decls.map(({ qualifiedName }) => qualifiedName)).toEqual(["A", "b", "c", "d", "e"]);
    expect(parse).toHaveBeenCalledTimes(2);
  });

  it("reads each header by itself when two others include one without an include guard", () => {
    const clang = openClang({});
    const parse = vi.spyOn(clang.library, "parse");
    const files = { "a.hpp": "struct A { int x; };\nstruct D : A { using A::x; };\nstatic auto [y] = A{1};\n", "b.hpp": '#include "a.hpp"\nA b;\n', "c.hpp": '#include "a.hpp"\nA c;\n' };
    const { decls, usings, unhandled, diagnostics } = readProgram(parseOptions({ headers: ["*.hpp"], namespaces: ["f"], compile: {} }), project(files), clang);
    expect(diagnostics).toEqual([]);
    expect(decls.map(({ qualifiedName }) => qualifiedName)).toEqual(["A", "A::x", "D", "b", "c"]);
    // From all three, but each once.
    expect(usings.map(({ name, range: { file } }) => [file, name])).toEqual([["a.hpp", "x"]]);
    expect(new Set(unhandled.map(({ file }) => file))).toEqual(new Set(["a.hpp"]));
    expect(parse).toHaveBeenCalledTimes(5);
  });

  /** Reads the files, and says how often Clang had to parse. */
  const readFiles = (files: Record<string, string>, compile: Record<string, unknown> = {}) => {
    const clang = openClang({});
    const parse = vi.spyOn(clang.library, "parse");
    const program = readProgram(parseOptions({ headers: ["*.hpp"], namespaces: ["f"], compile }), project(files), clang);
    return {
      names: program.decls.filter(({ kind }) => kind !== "macro").map(({ qualifiedName }) => qualifiedName),
      errors: program.diagnostics.map(({ file, message }) => `${file}: ${message}`),
      parses: parse.mock.calls.length,
    };
  };

  it("notices that a header was read twice when everything in it comes out of a macro", () => {
    const { names, errors, parses } = readFiles({
      "a.hpp": "MAKE(x)\n",
      "b.hpp": '#pragma once\n#include "a.hpp"\nstruct_x b;\n',
    }, { defines: ["MAKE(n)=struct struct_##n {};"] });
    expect({ names, errors, parses }).toEqual({ names: ["struct_x", "b"], errors: [], parses: 2 });
  });

  it.each([
    {
      name: "declares less where it is included",
      files: {
        "a.hpp": "struct A {};\n#ifndef SMALL\nstruct B {};\n#endif\n",
        "b.hpp": '#pragma once\n#define SMALL\n#include "a.hpp"\n',
      },
      names: ["A", "B"],
      errors: [],
    },
    {
      name: "is included in a namespace",
      files: {
        "a.hpp": "struct A {};\nUnknown a;\n",
        "b.hpp": '#pragma once\nnamespace f {\n#include "a.hpp"\n}\n',
      },
      names: ["A", "f::A", "a", "f::a", "f"],
      errors: ["a.hpp: unknown type name 'Unknown'"],
    },
    {
      name: "needs something that only the other one declares",
      files: {
        "a.hpp": "struct A {};\nB b;\n",
        "b.hpp": '#pragma once\nstruct B {};\n#include "a.hpp"\n',
      },
      names: ["A", "b", "B"],
      errors: ["a.hpp: unknown type name 'B'"],
    },
  ])("does not leave a header to the one that includes it when it $name", ({ files, names, errors }) => {
    const found = readFiles(files);
    expect({ names: found.names.sort(), errors: found.errors }).toEqual({ names: names.sort(), errors });
  });

  it("leaves out what `exclude` names, and reports patterns that name nothing", () => {
    const root = project({ "a.hpp": "int a;", "b.hpp": "int b;", "c.dox": "" });
    symlinkSync(joinPath(root, "none.hpp"), joinPath(root, "dead.hpp"));
    const { files, diagnostics } = readProgram(parseOptions({ headers: ["*.hpp"], docs: ["*.dox"], exclude: ["b.*", "c.dox", "dead.hpp", "x/*"], namespaces: ["::"] }), root);
    expect(files.map(({ path }) => path)).toEqual(["a.hpp"]);
    expect(diagnostics.map(({ message }) => message)).toEqual(["No file of `headers` or `docs` matches dead.hpp", "No file of `headers` or `docs` matches x/*"]);
  });

  it("keeps the using declarations of a header that it reads by itself", () => {
    const { usings } = readProgram(parseOptions({ headers: ["*.hpp"], namespaces: ["f"], compile: {} }), project({
      "a.hpp": "struct A { int x; };\n#ifndef SMALL\nstruct B : A { using A::x; };\n#endif\n",
      "b.hpp": '#pragma once\n#define SMALL\n#include "a.hpp"\n',
    }));
    expect(usings).toMatchObject([{ name: "x", targets: ["c:@S@A@FI@x"], range: { file: "a.hpp", line: 3, column: 16 } }]);
  });

  it("does not leave a header to one that changes the using declarations in it", () => {
    const { usings } = readProgram(parseOptions({ headers: ["*.hpp"], namespaces: ["f"], compile: {} }), project({
      "a.hpp": "struct A { int x; int y; };\nstruct B : A {\nusing A::y;\n#ifndef SMALL\nusing A::x;\n#endif\n};\n",
      "b.hpp": '#pragma once\n#define SMALL\n#include "a.hpp"\n',
    }));
    expect(usings.map(({ name }) => name)).toEqual(["y", "x"]);
  });

  it("does not leave a header to one after another that needs it", () => {
    const { errors } = readFiles({
      "a.hpp": "struct A {};\n",
      "b.hpp": "#pragma once\nA b();\nA c();\n",
      "c.hpp": '#pragma once\n#include "a.hpp"\n',
    });
    // Whichever way they are read, something is wrong. This is the least.
    expect(errors).toEqual(["a.hpp: redefinition of 'A'"]);
  });

  it("leaves a header to the one that includes it whatever Clang makes of the second reading", () => {
    const { names, errors, parses } = readFiles({
      "a.hpp": `#define ONE 1
struct A { int x; struct In { int y; }; union { int u; }; };
enum E { e };
template <class T> struct B { T t; };
template <class T> int v = ONE;
namespace f { inline void go(A a = {}) {} }
`,
      "b.hpp": '#pragma once\n#include "a.hpp"\n',
    });
    expect(names).toEqual(["A", "A::x", "A::In", "A::In::y", "A", "A::u", "E", "E::e", "B", "B::t", "v", "f", "f::go"]);
    expect(errors).toEqual([]);
    // Each reading takes another one for `v`.
    expect(parses).toBe(4);
  });

  it.each(["c++11", "gnu++11", "c++14", "c++20"])("finds what the names in the condition of noexcept refer to in %s", (std) => {
    const { decls } = readText("struct A { static const bool ok = true; };\nvoid go() noexcept(A::ok);\nstruct B { void m() noexcept(A::ok) {} };\n", { std });
    for (const name of ["go", "B::m"]) {
      const signature = decls.find(({ qualifiedName }) => qualifiedName === name)?.signature.filter(({ kind }) => kind === "symbol");
      expect(signature?.map(({ text }) => text)).toEqual([name.replace("B::", ""), "A", "ok"]);
    }
  });

  it("finishes with a header in which a class hides a namespace", () => {
    let program: ReturnType<typeof readText> | undefined;
    const time = processorTime(() => {
      program = readText(`namespace a {
namespace b {
}
}
struct b {
};
namespace a {
struct P0 { struct Q {
using p0 = b;
/// \`b\`
static int v0;
}; };
}
`);
    });
    expect(time).toBeLessThan(10_000);
    const { diagnostics = [], decls = [] } = program ?? {};
    expect(diagnostics).toMatchObject([
      { severity: "error", file: "a.hpp", line: 9, message: "must use 'struct' tag to refer to type 'b' in this scope" },
    ]);
    expect(decls.map(({ qualifiedName }) => qualifiedName)).toContain("a::P0::Q::v0");
  });

  it("reports problems with the command line", () => {
    const { diagnostics } = readText("int a;", { arguments: ["-Wunknown-varde-warning"] });
    expect(diagnostics).toEqual([expect.objectContaining({ severity: "warning", file: null, line: 0 })]);
  });

  it("keeps the errors of a header without include guard that has some of its own", () => {
    const root = project({ "a.hpp": "struct A { Gone x; };\n", "b.hpp": '#include "a.hpp"\nA b;\n' });
    const program = readProgram(parseOptions({ headers: ["*.hpp"], namespaces: ["f"], compile: {} }), root);
    expect(program.diagnostics).toEqual([
      { severity: "error", message: "unknown type name 'Gone'", file: "a.hpp", line: 1, column: 12 },
    ]);
    expect(program.decls.map(({ qualifiedName }) => qualifiedName)).toEqual(["A", "A::x", "b"]);
  });
});

describe("Fugacity (SPEC.md 11.8)", () => {
  let program: RawProgram;
  beforeAll(() => {
    program = readFugacity();
  });
  const readFugacity = (): RawProgram =>
    readProgram(
      parseOptions({
        headers: ["include/**/*.hpp"], namespaces: ["fugacity"],
        compile: { std: "c++23", includes: ["include"], defines: ["FUGACITY_DOCUMENTATION"] },
      }),
      fugacity(),
    );
  const ofKind = (kind: string): RawDecl[] => program.decls.filter((decl) => decl.kind === kind);
  const isDetail = ({ qualifiedName }: RawDecl): boolean => qualifiedName.startsWith("fugacity::detail::");
  const isEnzyme = ({ name }: RawDecl): boolean => /^(__)?enzyme_/.test(name);
  const freeFunctions = (): RawDecl[] => ofKind("function").filter((decl) => !isDetail(decl) && !isEnzyme(decl));

  it("is read without errors, and nothing is left unhandled", () => {
    expect(program.diagnostics).toEqual([]);
    expect(program.unhandled).toEqual([]);
    checkInvariants(program);
  });

  it("gives the same output again", () => {
    expect(JSON.stringify(readFugacity())).toBe(JSON.stringify(program));
  });

  it("has the right numbers of declarations", () => {
    expect(ofKind("class")).toHaveLength(11);
    expect(ofKind("struct")).toHaveLength(6);
    expect(ofKind("concept").map(({ name }) => name).sort()).toEqual(["EquationOfState", "IdealEoS", "ResidualEoS"]);
    expect(freeFunctions()).toHaveLength(94);
    expect(new Set(freeFunctions().map(({ id }) => id)).size).toBe(94);
    expect(new Set(freeFunctions().map(({ name }) => name)).size).toBe(49);
    expect(ofKind("function").filter(isDetail)).toHaveLength(9);
    expect(ofKind("function").filter(isEnzyme)).toHaveLength(2);
    expect(ofKind("variable").filter(isEnzyme)).toHaveLength(4);
  });

  it("links all 182 constraints on free function templates with Fugacity's concepts", () => {
    const concepts = new Map(ofKind("concept").map(({ id, name }) => [id, name]));
    const linked = freeFunctions().flatMap(({ templateParams }) =>
      templateParams.flatMap(({ introducer }) =>
        introducer.flatMap((token) => (token.kind === "symbol" && concepts.get(token.target) === token.text ? [token.text] : [])),
      ),
    );
    expect(linked).toHaveLength(182);
    // The text of the headers says the same: those, and the two of the class `EoS`.
    const written = program.files.flatMap(({ text }) => text.match(/\b(IdealEoS|ResidualEoS) \w+[,>]/g) ?? []);
    expect(written).toHaveLength(182 + 2);
  });

  it("tells a parameter from the class with the same name", () => {
    const [eos] = program.decls.filter(({ qualifiedName, kind }) => qualifiedName === "fugacity::EoS" && kind === "class");
    const uses = program.decls.flatMap((decl) =>
      decl.params.flatMap(({ type }) => type.filter(({ text }) => text === "EoS").map((token) => ({ decl, token }))),
    );
    expect(uses.length).toBeGreaterThan(90);
    for (const { decl, token } of uses) {
      const isShadowed = decl.templateParams.some(({ name }) => name === "EoS");
      expect(token).toEqual(isShadowed ? { kind: "param", text: "EoS" } : { kind: "symbol", text: "EoS", target: eos?.id });
    }
    expect(uses.filter(({ token }) => token.kind === "param")).toHaveLength(5);
  });

  it("reads the variable template that libclang gives no kind", () => {
    const [constant] = named(program, "fugacity::ideal_gas_constant") as [RawDecl];
    expect(constant.kind).toBe("variable");
    expect(join(constant.signature)).toBe(
      "template<std::floating_point Number = double> inline constexpr Number ideal_gas_constant{8.31446261815324}",
    );
    expect(constant.templateParams[0]?.introducer.at(-1)).toMatchObject({ kind: "symbol", text: "floating_point" });
  });
});
